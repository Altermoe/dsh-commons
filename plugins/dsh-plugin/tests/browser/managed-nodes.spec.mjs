import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  createNodeApp,
  testConfig,
} from '../../../../apps/node-server/dist/testing/node-harness.js';
import { serveArtifact } from './artifact-host.mjs';

test('adds nodes without credentials and claims root access for only the selected node', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-managed-panel-'));
  const server = await serveArtifact({
    profileDir,
    config: { community: { enabled: false } },
  });
  const nodes = [];
  try {
    const setupCodes = new Map();
    for (const name of ['Alpha', 'Beta']) {
      const node = await createNodeApp(
        testConfig({
          DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
          DSH_KEY_FILE: join(profileDir, `${name}-key.json`),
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
      nodes.push({ name, node });
    }
    expect(setupCodes.size).toBe(2);
    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    const list = async () => {
      await button('My profile').click();
      await page.getByRole('button', { name: /^Manage node/ }).click();
      await expect(button('Add node')).toBeVisible();
    };
    await list();
    await expect(page.getByText('No nodes have been added yet.')).toBeVisible();

    const setupCode = page.getByLabel('Setup code', { exact: true });
    const claim = button('Claim root administrator');
    const success = page.getByText('You are the root administrator', { exact: true });
    for (const { name, node } of nodes) {
      await button('Add node').click();
      await page.getByLabel('Node name', { exact: true }).fill(name);
      await page.getByLabel('Node address', { exact: true }).fill(node.baseUrl);
      await expect(page.getByLabel('Admin token', { exact: true })).toHaveCount(0);
      await button('Save node').click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(claim).toBeVisible();
      await button('Back').click();
      await expect(button(name)).toBeVisible();
    }
    await button('Alpha').click();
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
    await expect(success).toBeVisible();
    await expect(setupCode).toHaveCount(0);
    await button('Edit node').click();
    await page.getByLabel('Node name', { exact: true }).fill('Alpha operations');
    await button('Save node').click();
    await expect(page.getByRole('heading', { name: 'Alpha operations' })).toBeVisible();
    await expect(success).toBeVisible();
    await button('Back').click();
    await button('Beta').click();
    await expect(claim).toBeVisible();
    await expect(success).toHaveCount(0);
    await page.reload();
    await list();
    await button('Alpha operations').click();
    await expect(success).toBeVisible();
  } finally {
    await server.close();
    await Promise.all(nodes.map(({ node }) => node.close()));
    await rm(profileDir, { recursive: true, force: true });
  }
});
