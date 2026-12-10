import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateNodeKeyPair } from '@dsh-commons/protocol';
import { expect, test } from '@playwright/test';
import {
  createNodeApp,
  testConfig,
} from '../../../../apps/node-server/dist/testing/node-harness.js';
import { serveArtifact } from './artifact-host.mjs';

test('shows each node role and saves management settings only for the administered node', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-managed-panel-'));
  let server;
  const nodes = new Map();
  try {
    const setupCodes = new Map();
    for (const name of ['Alpha', 'Beta']) {
      const node = await createNodeApp(
        testConfig({
          DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
          DSH_KEY_FILE: join(profileDir, `${name}-key.json`),
          DSH_NODE_NAME: name,
        }),
        {
          logger: {
            log(message) {
              const setupCode = String(message).match(/dsh-setup-[A-Za-z0-9_-]{43}/u)?.[0];
              if (setupCode) setupCodes.set(name, setupCode);
            },
            warn() {},
            error() {},
          },
        },
      );
      nodes.set(name, node);
    }
    expect(setupCodes.size).toBe(2);
    const keyFile = join(profileDir, 'host-key.json');
    await writeFile(keyFile, JSON.stringify(await generateNodeKeyPair()), { mode: 0o600 });
    server = await serveArtifact({
      profileDir,
      config: {
        identity: { keyFile },
        node: { alias: 'local', endpoint: nodes.get('Alpha').baseUrl },
        community: { enabled: false },
      },
    });
    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    const list = async () => {
      await button('My profile').click();
      await page.getByRole('button', { name: /^Manage node/ }).click();
      await expect(button('Add node')).toBeVisible();
    };
    await list();
    await expect(button('Alpha')).toHaveAccessibleDescription('Guest');

    const setupCode = page.getByLabel('Setup code', { exact: true });
    const claim = button('Claim root administrator');
    const nodeName = page.getByLabel('Node name', { exact: true });
    await button('Add node').click();
    await page.getByLabel('Connection name', { exact: true }).fill('Beta connection');
    await page.getByLabel('Node address', { exact: true }).fill(nodes.get('Beta').baseUrl);
    await expect(page.locator('form').getByLabel('Admin token', { exact: true })).toHaveCount(0);
    await button('Save node').click();
    await expect(page.getByRole('heading', { name: 'Beta', exact: true })).toBeVisible();
    await expect(claim).toBeVisible();
    await button('Back').click();
    await expect(button('Beta')).toHaveAccessibleDescription('Guest');

    await button('Alpha').click();
    await expect(
      page.getByRole('banner').getByRole('button', { name: 'Plugin settings' }),
    ).toHaveCount(0);
    for (const label of ['Access grants', 'Trusted nodes', 'Call history', 'Publishing']) {
      await expect(page.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(setupCode).toHaveAttribute('type', 'password');
    await setupCode.fill(setupCodes.get('Beta'));
    await claim.click();
    await expect(page.getByRole('alert')).toContainText('That setup code was rejected.');
    await expect(setupCode).toBeEmpty();
    await setupCode.fill(`  ${setupCodes.get('Alpha')}  `);
    await claim.click();
    await expect(nodeName).toHaveValue('Alpha');
    await expect(setupCode).toHaveCount(0);
    await nodeName.fill('Alpha operations');
    const values = {
      'Log size limit (MiB)': '4',
      'Log retention (days)': '30',
      'File upload limit (MiB)': '8',
      'Chat history retention (days)': '180',
    };
    for (const [label, value] of Object.entries(values)) {
      await page.getByLabel(label, { exact: true }).fill(value);
    }
    await button('Save settings').click();
    await expect(page.getByRole('heading', { name: 'Alpha operations' })).toBeVisible();
    await button('Back').click();
    await expect(button('Alpha operations')).toHaveAccessibleDescription('Administrator');
    await expect(
      button('Alpha operations').getByText('Administrator', { exact: true }),
    ).toBeVisible();
    await expect(button('Beta').getByText('Guest', { exact: true })).toBeVisible();
    await button('Beta').click();
    await expect(claim).toBeVisible();
    await expect(nodeName).toHaveCount(0);
    await page.reload();
    await list();
    await button('Alpha operations').click();
    await expect(nodeName).toHaveValue('Alpha operations');
    for (const [label, value] of Object.entries(values)) {
      await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
    }

    const logRetention = page.getByLabel('Log retention (days)', { exact: true });
    await logRetention.fill('31');
    const settingsUrl = new URL('/v1/admin/settings', nodes.get('Alpha').baseUrl);
    const headers = { 'x-dsh-admin-token': 'test-admin-token', 'content-type': 'application/json' };
    const loaded = await fetch(settingsUrl, { headers });
    expect(loaded.ok).toBe(true);
    const { nodeId, revision, settings } = await loaded.json();
    const updated = await fetch(settingsUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ nodeId, revision, settings: { ...settings, logRetentionDays: 90 } }),
    });
    expect(updated.ok).toBe(true);
    await button('Save settings').click();
    await expect(page.getByRole('alert')).toContainText('NODE_SETTINGS_CONFLICT');
    await expect(logRetention).toHaveValue('31');
    await expect(button('Save settings')).toBeDisabled();
    await button('Reload settings').click();
    await expect(logRetention).toHaveValue('90');
    await expect(button('Save settings')).toBeEnabled();
  } finally {
    await server?.close();
    await Promise.all([...nodes.values()].map((node) => node.close()));
    await rm(profileDir, { recursive: true, force: true });
  }
});

test('recovers node settings access after a server rotates its management token', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-rotated-node-panel-'));
  const oldToken = 'old-remote-admin-token';
  const newToken = 'new-remote-admin-token';
  const wrongToken = 'wrong-remote-admin-token';
  const localToken = 'local-admin-token';
  const api = '/api/dsh-commons';
  const startRemote = (token, port) =>
    createNodeApp(
      testConfig({
        DSH_NODE_NAME: 'Remote node',
        DSH_KEY_FILE: join(profileDir, 'remote-key.json'),
        DSH_PGLITE_DIR: join(profileDir, 'remote-database'),
        DSH_ADMIN_TOKEN: token,
      }),
      { port },
    );
  let remote;
  let local;
  let server;
  try {
    remote = await startRemote(oldToken);
    local = await createNodeApp(
      testConfig({ DSH_NODE_NAME: 'Local node', DSH_ADMIN_TOKEN: localToken }),
    );
    const keyFile = join(profileDir, 'host-key.json');
    await writeFile(keyFile, JSON.stringify(await generateNodeKeyPair()), { mode: 0o600 });
    server = await serveArtifact({
      profileDir,
      config: {
        identity: { keyFile },
        node: { endpoint: local.baseUrl },
        admin: { enabled: true },
        community: { enabled: false },
      },
    });
    const { host } = server;
    const configured = await host.callJson(`${api}/secrets`, {
      method: 'POST',
      body: { value: localToken },
    });
    expect(configured.status).toBe(200);
    const saved = await host.callJson(`${api}/admin/nodes`, {
      method: 'POST',
      body: { name: 'Remote node', endpoint: remote.baseUrl, token: oldToken },
    });
    expect(saved.status).toBe(200);

    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    const localRow = button('Local node');
    const remoteRow = button('Remote node');
    const nodeName = page.getByLabel('Node name', { exact: true });
    await button('My profile').click();
    await page.getByRole('button', { name: /^Manage node/ }).click();
    await expect(localRow).toHaveAccessibleDescription('Administrator');
    await expect(remoteRow).toHaveAccessibleDescription('Administrator');
    await remoteRow.click();
    await expect(nodeName).toHaveValue('Remote node');
    await nodeName.fill('Renamed remote node');

    const { baseUrl, nodeId } = remote;
    await remote.close();
    remote = undefined;
    remote = await startRemote(newToken, Number(new URL(baseUrl).port));
    expect(remote.baseUrl).toBe(baseUrl);
    expect(remote.nodeId).toBe(nodeId);
    await expect
      .poll(async () => (await fetch(`${baseUrl}/health`).catch(() => null))?.ok)
      .toBe(true);

    await button('Save settings').click();
    await expect(page.getByRole('alert')).toContainText('UNAUTHENTICATED');
    await button('Return to node list').click();
    await expect(remoteRow).toHaveAccessibleDescription('Credential verification failed');
    await expect(localRow).toHaveAccessibleDescription('Administrator');
    const retry = page.waitForResponse(`**${api}/admin/nodes/status`);
    await button('Retry verification').click();
    const retryStatus = await (await retry).json();
    expect(retryStatus.nodes).toEqual([
      expect.objectContaining({
        target: { id: saved.body.id, revision: saved.body.revision },
        administrator: false,
        credentialRejected: true,
      }),
    ]);
    await expect(remoteRow).toHaveAccessibleDescription('Credential verification failed');

    await button('Replace credential').click();
    const credential = page.getByLabel('New management credential', { exact: true });
    await expect(credential).toHaveAttribute('type', 'password');
    await credential.fill(wrongToken);
    const rejected = page.waitForResponse(`**${api}/admin/nodes/credential`);
    await button('Verify and save credential').click();
    const rejection = await rejected;
    expect(rejection.status()).toBe(401);
    expect(await rejection.text()).not.toContain(wrongToken);
    await expect(page.getByRole('alert')).toContainText('UNAUTHENTICATED');
    expect((await host.callJson(`${api}/admin/nodes`)).body.nodes).toEqual([saved.body]);
    expect([...host.credentials.values.values()].sort()).toEqual([localToken, oldToken].sort());

    await credential.fill(newToken);
    await button('Verify and save credential').click();
    await expect(remoteRow).toHaveAccessibleDescription('Administrator');
    await expect(localRow).toHaveAccessibleDescription('Administrator');
    await expect(button('Retry verification')).toHaveCount(0);
    await expect(button('Replace credential')).toHaveCount(0);
    await remoteRow.click();
    await expect(nodeName).toHaveValue('Remote node');
    await nodeName.fill('Renamed remote node');
    await button('Save settings').click();
    await expect(page.getByRole('heading', { name: 'Renamed remote node' })).toBeVisible();

    const settings = await fetch(`${remote.baseUrl}/v1/admin/settings`, {
      headers: { 'x-dsh-admin-token': newToken },
    });
    expect(settings.status).toBe(200);
    expect((await settings.json()).settings.nodeName).toBe('Renamed remote node');
  } finally {
    await server?.close();
    await Promise.all([local?.close(), remote?.close()]);
    await rm(profileDir, { recursive: true, force: true });
  }
});

test('disables unsupported node features and detects an upgrade before enabling them', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-versioned-node-panel-'));
  let setupCode;
  let server;
  let node;
  let proxy;
  try {
    node = await createNodeApp(
      testConfig({
        DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
        DSH_KEY_FILE: join(profileDir, 'node-key.json'),
        DSH_NODE_NAME: 'Upgradeable node',
      }),
      {
        logger: {
          log(message) {
            const candidate = String(message).match(/dsh-setup-[A-Za-z0-9_-]{43}/u)?.[0];
            if (candidate) setupCode = candidate;
          },
          warn() {},
          error() {},
        },
      },
    );
    expect(setupCode).toBeTruthy();
    let advertised;
    let rootAvailable = false;
    let rootReachable = false;
    let settingsAvailable = false;
    const nodeCalls = [];
    proxy = createServer(async (request, response) => {
      const path = request.url;
      const method = request.method;
      nodeCalls.push({ path, method });
      if (path === '/v1/admin/root' && !rootReachable) {
        response.destroy();
        return;
      }
      if (
        (path === '/v1/admin/root' && !rootAvailable) ||
        (path === '/v1/admin/settings' && !settingsAvailable)
      ) {
        response.writeHead(404).end();
        return;
      }
      try {
        const upstream = await fetch(node.baseUrl + path, {
          method,
          headers: {
            ...(request.headers['content-type'] && {
              'content-type': request.headers['content-type'],
            }),
            ...(request.headers['x-dsh-admin-token'] && {
              'x-dsh-admin-token': request.headers['x-dsh-admin-token'],
            }),
          },
          body:
            method === 'POST' || method === 'PUT'
              ? Buffer.concat(await Array.fromAsync(request))
              : undefined,
        });
        response.writeHead(upstream.status, { 'content-type': 'application/json' });
        if (path === '/.well-known/dsh-commons') {
          response.end(JSON.stringify({ ...(await upstream.json()), server: advertised }));
        } else {
          response.end(Buffer.from(await upstream.arrayBuffer()));
        }
      } catch {
        response.destroy();
      }
    });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');

    const keyFile = join(profileDir, 'host-key.json');
    await writeFile(keyFile, JSON.stringify(await generateNodeKeyPair()), { mode: 0o600 });
    server = await serveArtifact({
      profileDir,
      config: {
        identity: { keyFile },
        node: { alias: 'local', endpoint: `http://127.0.0.1:${proxy.address().port}` },
        community: { enabled: false },
      },
    });
    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    const claim = button('Claim root administrator');
    const save = button('Save settings');
    const checkAgain = button('Check again');
    const setupField = page.getByLabel('Setup code', { exact: true });
    const settingsField = page.getByLabel('Node name', { exact: true });
    const status = page.getByRole('status').filter({ hasText: /This feature requires/ });
    const requestedAction = (path) =>
      server.calls.some(
        (call) => call.method === 'POST' && call.url === `/api/dsh-commons/${path}`,
      );

    await button('My profile').click();
    await page.getByRole('button', { name: /^Manage node/ }).click();
    await button('Upgradeable node').click();
    await expect(button('Retry')).toBeVisible();
    await expect(page.getByText('Could not check node features')).toBeVisible();
    await expect(claim).toHaveCount(0);
    expect(requestedAction('admin/root')).toBe(false);

    rootReachable = true;
    nodeCalls.length = 0;
    await button('Retry').click();
    await expect(claim).toBeDisabled();
    await expect(status).toContainText('requires Commons server 0.1.0 or later');
    expect(nodeCalls.filter((call) => call.path === '/v1/admin/root')).toEqual([
      { path: '/v1/admin/root', method: 'GET' },
    ]);
    expect(requestedAction('admin/root')).toBe(false);
    await expect(page.getByRole('alert')).toHaveCount(0);

    advertised = { version: '0.0.9', features: [] };
    nodeCalls.length = 0;
    await checkAgain.click();
    await expect(status).toContainText('0.0.9');
    await expect(status).toContainText('0.1.0');
    await expect(claim).toBeDisabled();
    expect(nodeCalls.some((call) => call.path === '/v1/admin/root')).toBe(false);
    expect(requestedAction('admin/root')).toBe(false);

    advertised = undefined;
    rootAvailable = true;
    await checkAgain.click();
    await expect(claim).toBeEnabled();
    await setupField.fill(setupCode);
    await claim.click();
    await expect(save).toBeDisabled();
    await expect(status).toContainText('requires Commons server 0.1.0 or later');
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(nodeCalls.filter((call) => call.path === '/v1/admin/settings')).toEqual([
      { path: '/v1/admin/settings', method: 'GET' },
    ]);
    expect(requestedAction('admin/settings')).toBe(false);

    settingsAvailable = true;
    await checkAgain.click();
    await expect(settingsField).toHaveValue('Upgradeable node');
    await expect(save).toBeEnabled();
    await expect(checkAgain).toHaveCount(0);
  } finally {
    await server?.close();
    if (proxy) await new Promise((resolve) => proxy.close(resolve));
    await node?.close();
    await rm(profileDir, { recursive: true, force: true });
  }
});
