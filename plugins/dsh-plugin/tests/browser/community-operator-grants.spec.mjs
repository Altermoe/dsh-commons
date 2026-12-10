import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateNodeKeyPair } from '@dsh-commons/protocol';
import { expect, test } from '@playwright/test';
import {
  createNodeApp,
  testConfig,
} from '../../../../apps/node-server/dist/testing/node-harness.js';
import {
  communityBackends,
  matrixAs,
  matrixHs,
} from '../../../../tests/support/community-backends.ts';
import { SiteClient, VirtualPasskey } from '../../../../tests/support/community-client.ts';
import { serveArtifact } from './artifact-host.mjs';

test('grants management from searchable member results only in the selected community', async ({
  page,
}) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-operator-panel-'));
  const matrix = await communityBackends();
  const origin = 'https://operator-panel.example.test';
  const token = 'test-admin-token';
  let node;
  let server;
  try {
    node = await createNodeApp(
      testConfig({
        DSH_NODE_NAME: 'Operator grants node',
        DSH_COMMUNITY_ENABLED: 'true',
        DSH_PUBLIC_BASE_URL: origin,
        DSH_COMMUNITY_MATRIX_URL: matrix.url,
        DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
        DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
        DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
      }),
    );
    const register = async (name) => {
      const site = new SiteClient(node.baseUrl, origin);
      const key = new VirtualPasskey();
      const { accountId } = await site.login(key, 'create', 'Browser test', name);
      return { site, key, accountId };
    };
    const owner = await register('Owner account');
    const first = await register('Taylor');
    const second = await register('Taylor');
    await register('Taylor outsider');
    const bootstrap = await fetch(node.baseUrl + '/v1/community/admin/packages/bootstrap', {
      method: 'POST',
      headers: { 'x-dsh-admin-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({
        key: 'operator-panel',
        title: 'Browser test package',
        ownerAccountId: owner.accountId,
      }),
    });
    expect(bootstrap.ok).toBe(true);
    const { packageId } = await bootstrap.json();
    await owner.site.login(owner.key, 'operate', 'Browser test');
    const createSpace = async (slug, title) => {
      const communityId = await owner.site.run({
        action: 'im.community.create',
        packageId,
        slug,
        title,
      });
      await owner.site.run({
        action: 'im.community.policy',
        communityId,
        listed: false,
        joinPolicy: 'open',
        expectedVersion: 1,
      });
      for (const member of [first, second]) {
        await member.site.run({ action: 'im.community.join', communityId });
      }
      return communityId;
    };
    const selectedId = await createSpace('selected', 'Selected community');
    await createSpace('sibling', 'Sibling community');

    const keyFile = join(profileDir, 'host-key.json');
    await writeFile(keyFile, JSON.stringify(await generateNodeKeyPair()), { mode: 0o600 });
    server = await serveArtifact({
      profileDir,
      config: {
        identity: { keyFile },
        node: { endpoint: node.baseUrl },
        admin: { enabled: true },
        community: { enabled: false },
      },
    });
    const stored = await server.host.callJson('/api/dsh-commons/secrets', {
      method: 'POST',
      body: { value: token },
    });
    expect(stored.status).toBe(200);
    await page.goto(server.origin + '/?width=360');
    const button = (name) => page.getByRole('button', { name, exact: true });
    await button('My profile').click();
    await page.getByRole('button', { name: /^Manage node/ }).click();
    await expect(button('Operator grants node')).toHaveAccessibleDescription('Administrator');
    await button('Operator grants node').click();
    await expect(
      page.getByRole('heading', { name: 'Community operator grants', exact: true }),
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Search communities' }).fill('selected');
    await expect(button('Sibling community')).toHaveCount(0);
    await button('Selected community').click();
    await expect(button('Owner account')).toBeDisabled();
    const memberSearch = page.getByRole('textbox', { name: 'Search members by display name' });
    const memberRow = ({ accountId }) => button('Taylor').filter({ hasText: accountId.slice(-8) });
    await memberSearch.fill('TAYLOR');
    await expect(button('Taylor')).toHaveCount(2);
    await expect(button('Owner account')).toHaveCount(0);
    await expect(button('Taylor outsider')).toHaveCount(0);
    await memberRow(first).click();
    const confirmation = page.getByRole('dialog', { name: 'Grant community management' });
    await expect(confirmation).toContainText(first.accountId.slice(-8));
    await expect(confirmation).toContainText('Selected community');
    await button('Cancel').click();
    await expect(memberRow(first)).toBeEnabled();
    await memberRow(first).click();
    await confirmation.getByRole('button', { name: 'Grant access' }).click();
    await expect(page.getByText('Community management granted to Taylor.')).toBeVisible();
    await expect(memberRow(first)).toBeDisabled();
    await expect(memberRow(first)).toHaveAccessibleDescription(/Already authorized/u);
    await expect(memberRow(second)).toBeEnabled();

    await memberRow(second).click();
    await second.site.run({ action: 'im.community.leave', communityId: selectedId });
    await confirmation.getByRole('button', { name: 'Grant access' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'The community member list changed. Search again and select a current member.',
    );
    await button('Retry').click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(button('Taylor')).toHaveCount(1);
    await expect(memberRow(first)).toBeDisabled();

    await button('Change community').click();
    await button('Sibling community').click();
    await memberSearch.fill('Taylor outsider');
    await expect(page.getByText('No active members match your search.')).toBeVisible();
    await memberSearch.fill('Taylor');
    await expect(memberRow(first)).toBeEnabled();
    await expect(memberRow(second)).toBeEnabled();
  } finally {
    await server?.close();
    await node?.close();
    await matrix.close();
    await rm(profileDir, { recursive: true, force: true });
  }
});
