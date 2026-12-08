import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  createNodeApp,
  testConfig,
} from '../../../../apps/node-server/dist/testing/node-harness.js';
import { serveArtifact } from './artifact-host.mjs';

test('selects, edits and administers saved nodes from a profile without a local node', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-managed-panel-'));
  const server = await serveArtifact({
    profileDir,
    config: { admin: { enabled: true }, community: { enabled: false } },
  });
  const nodes = [];
  try {
    const alpha = await createNodeApp(
      testConfig({
        DSH_ADMIN_TOKEN: 'alpha-admin-token',
        DSH_KEY_FILE: join(profileDir, 'alpha-key.json'),
      }),
    );
    nodes.push(alpha);
    const beta = await createNodeApp(
      testConfig({
        DSH_ADMIN_TOKEN: 'beta-admin-token',
        DSH_KEY_FILE: join(profileDir, 'beta-key.json'),
      }),
    );
    nodes.push(beta);
    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    const list = async () => {
      await button('My profile').click();
      await page.getByRole('button', { name: /^Manage node/ }).click();
      await expect(button('Add node')).toBeVisible();
    };
    await list();
    await expect(page.getByText('No nodes have been added yet.')).toBeVisible();

    for (const { name, node, token } of [
      { name: 'Alpha', node: alpha, token: 'alpha-admin-token' },
      { name: 'Beta', node: beta, token: 'beta-admin-token' },
    ]) {
      await button('Add node').click();
      await page.getByLabel('Node name', { exact: true }).fill(name);
      await page.getByLabel('Node address', { exact: true }).fill(node.baseUrl);
      await page.getByLabel('Admin token', { exact: true }).fill(token);
      await button('Save node').click();
      await expect(button(name)).toBeVisible();
    }
    await expect(page.getByText('Access grants', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^Beta/ }).click();
    const newGrant = page.getByText('New access grant', { exact: true });
    await newGrant.click();
    const subject = page.getByLabel('Who gets access (identity ID)');
    await subject.fill('user:beta-only');
    await page.getByLabel('Capability ID', { exact: true }).fill('echo.echo');
    await page.getByLabel('Allowed permissions (comma separated)').fill('echo.read');
    await button('Grant access').click();
    await expect(page.getByText('user:beta-only', { exact: true })).toBeVisible();
    await button('Edit node').click();
    await expect(page.getByLabel('Admin token', { exact: true })).toBeEmpty();
    await page.getByLabel('Node name', { exact: true }).fill('Beta operations');
    await button('Save node').click();
    await expect(page.getByRole('button', { name: /^Beta operations/ })).toBeVisible();
    await page.getByRole('button', { name: /^Alpha/ }).click();
    await expect(page.getByText('No access grants yet.')).toBeVisible();
    await newGrant.click();
    await expect(subject).toBeEmpty();
    await page.reload();
    await list();
    await page.getByRole('button', { name: /^Beta operations/ }).click();
    await expect(page.getByText('user:beta-only', { exact: true })).toBeVisible();
  } finally {
    await server.close();
    await Promise.all(nodes.map((node) => node.close()));
    await rm(profileDir, { recursive: true, force: true });
  }
});
