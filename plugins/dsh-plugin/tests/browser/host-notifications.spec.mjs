import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

test('Host alerts span the panel, stay accessible after dismissal and clear on recovery', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const transport = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
  const { community } = await (await transport('status')).json();
  let communityEnabled = false;
  let catalogAvailable = false;
  const detail = 'could not reach http://127.0.0.1:18181/v1/catalog/capabilities';
  try {
    await page.route('**/api/dsh-commons/status?*', (route) =>
      route.fulfill({
        json: {
          configured: true,
          node: { alias: 'local', online: true },
          ...(communityEnabled && { community }),
        },
      }),
    );
    await page.route('**/api/dsh-commons/catalog', (route) =>
      catalogAvailable
        ? route.fulfill({ json: { entries: [] } })
        : route.fulfill({
            status: 502,
            json: { error: { code: 'PEER_UNREACHABLE', message: detail } },
          }),
    );
    await page.clock.install();
    await page.goto(server.origin + '/?lang=zh&width=760');
    const panel = page.locator('.dshc-root');
    const app = panel.locator('.dshc-im-app');
    const sidebar = panel.locator('.dshc-im-section-nav');
    const banner = panel.locator('.dshc-im-notice-banner');
    const open = banner.getByRole('button', { name: /查看解决办法/u });
    const close = banner.getByRole('button', { name: '关闭顶部提示' });
    const back = panel.getByRole('button', { name: '返回', exact: true });
    await expect(open).toContainText('2 条通知');
    await expect(sidebar.getByText('没有可用社区', { exact: true })).toBeVisible();
    await expect(sidebar.getByText(/PEER_UNREACHABLE|127\.0\.0\.1|Host 未提供/u)).toHaveCount(0);
    for (const width of [760, 220]) {
      await page.locator('#fixture').evaluate((fixture, pixels) => {
        fixture.style.width = `${pixels}px`;
      }, width);
      const appBox = await app.boundingBox();
      const bannerBox = await banner.boundingBox();
      expect(bannerBox.x).toBeCloseTo(appBox.x);
      expect(bannerBox.y).toBeCloseTo(appBox.y + 1);
      expect(bannerBox.width).toBeCloseTo(appBox.width);
      await expect(close).toBeInViewport();
    }

    await open.press('Enter');
    const heading = panel.getByRole('heading', { name: '通知面板' });
    await expect(heading).toBeFocused();
    const catalog = panel.getByRole('listitem').filter({ hasText: '无法加载能力频道' });
    await expect(catalog.getByText(/核对节点地址/u)).toBeVisible();
    await catalog.locator('summary').click();
    await expect(catalog.getByText('PEER_UNREACHABLE', { exact: true })).toBeVisible();
    await expect(catalog.getByText(detail, { exact: true })).toBeVisible();
    await back.click();
    await close.click();
    await expect(banner).toHaveCount(0);
    await panel.getByRole('button', { name: '更多', exact: true }).click();
    await panel.getByRole('dialog').getByRole('button', { name: '通知面板' }).click();
    await expect(catalog).toBeVisible();

    const retry = catalog.getByRole('button', { name: '重试' });
    await Promise.all([page.waitForResponse('**/api/dsh-commons/catalog'), retry.click()]);
    await expect(retry).toBeVisible();
    await back.click();
    await expect(banner).toHaveCount(0);

    await panel.getByRole('button', { name: '更多', exact: true }).click();
    await panel.getByRole('dialog').getByRole('button', { name: '通知面板' }).click();
    communityEnabled = true;
    catalogAvailable = true;
    await retry.click();
    await expect(panel.getByText('暂无通知', { exact: true })).toBeVisible();
    await back.click();
    await expect(sidebar.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
    await expect(sidebar.getByText('没有可用社区', { exact: true })).toHaveCount(0);
    communityEnabled = false;
    await page.clock.fastForward(20_100);
    await expect(open).toContainText('当前 Host 未提供社区聊天');
    await sidebar.getByRole('button', { name: '去发现' }).click();
    await expect(panel.getByRole('heading', { name: '发现与加入' })).toBeVisible();
    await expect(panel.getByText(/请检查与 Host 的连接/u)).toBeVisible();
    await expect(panel.getByRole('button', { name: '插件设置' })).toBeVisible();
  } finally {
    await server.close();
  }
});
