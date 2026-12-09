import { expect, test } from '@playwright/test';
import { SETTINGS_CHANGED } from '../../src/client/constants.ts';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

test('session tools and capability channels keep their content during refresh', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const transport = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
  const { community } = await (await transport('status')).json();
  let pending = Promise.withResolvers();
  let entries = [{ manifest: { id: 'test.echo', version: '1.0.0', title: 'Echo channel' } }];
  let tools = [{ toolName: 'test_echo', title: 'Echo tool' }];
  try {
    await page.route('**/api/dsh-commons/status?*', (route) =>
      route.fulfill({
        json: { configured: true, node: { alias: 'local', online: true }, community },
      }),
    );
    await page.route('**/api/dsh-commons/catalog', async (route) => {
      await pending.promise;
      await route.fulfill({ json: { entries } });
    });
    await page.route('**/api/dsh-commons/tools', async (route) => {
      await pending.promise;
      await route.fulfill({ json: { tools } });
    });

    const refresh = () =>
      Promise.all([
        page.waitForRequest('**/api/dsh-commons/catalog'),
        page.waitForRequest('**/api/dsh-commons/tools'),
        page.evaluate((name) => window.dispatchEvent(new Event(name)), SETTINGS_CHANGED),
      ]);
    const panel = page.locator('.dshc-root');
    const skeletons = panel.locator('.dshc-u-list[role="status"]');
    const channel = panel.getByText('Echo channel', { exact: true });
    const tool = panel.getByText('Echo tool', { exact: true });
    const noChannels = panel.getByText('This node published no capabilities.', { exact: true });
    const noTools = panel.getByText('No extra tools are enabled.', { exact: false });

    await page.goto(server.origin + '/?width=390&session=preview-session');
    await expect(panel.locator('.dshc-im-caps__skel')).toBeVisible();
    await panel.getByRole('button', { name: 'My profile', exact: true }).click();
    await panel.getByText('Session tools', { exact: true }).click();
    await expect(skeletons).toHaveCount(2);
    await expect(noChannels).toHaveCount(0);
    await expect(noTools).toHaveCount(0);
    pending.resolve();
    await expect(channel).toBeVisible();
    await expect(tool).toBeVisible();

    pending = Promise.withResolvers();
    await refresh();
    await expect(skeletons).toHaveCount(0);
    await expect(channel).toBeVisible();
    await expect(tool).toBeVisible();
    entries = [];
    tools = [];
    pending.resolve();
    await expect(noChannels).toBeVisible();
    await expect(noTools).toBeVisible();

    pending = Promise.withResolvers();
    await refresh();
    await expect(skeletons).toHaveCount(0);
    await expect(noChannels).toBeVisible();
    await expect(noTools).toBeVisible();
  } finally {
    pending.resolve();
    await server.close();
  }
});
