import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
