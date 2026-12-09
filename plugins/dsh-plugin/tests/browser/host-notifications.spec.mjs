import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

test('community rows show per-site status and clear stale badges after a failed refresh', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const transport = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
  const snapshot = await (await transport('status')).json();
  const { community } = snapshot;
  const [indie, lab] = community.communities;
  const labSite = 'https://lab.example.test';
  community.communities = [indie];
  community.offlineCommunities = [{ id: lab.id, title: lab.title, color: lab.color }];
  const allChats = community.chats;
  community.chats = allChats.filter(({ id }) => !lab.chatIds.includes(id));
  community.discovery.accounts = [
    { origin: indie.site, signedIn: true, operator: false },
    { origin: labSite, signedIn: false, operator: false, issue: 'IM_COMMUNITY_OFFLINE' },
  ];
  let hostAvailable = true;
  const probes = [];
  try {
    await page.route(
      (url) => url.origin !== server.origin || /\/(?:health|ready)\/?$/u.test(url.pathname),
      (route) => {
        probes.push(route.request().url());
        return route.abort();
      },
    );
    await page.route('**/api/dsh-commons/status?*', (route) =>
      hostAvailable
        ? route.fulfill({ json: snapshot })
        : route.fulfill({ status: 503, json: { error: { message: 'Host unavailable' } } }),
    );
    await page.route('**/api/dsh-commons/catalog', (route) =>
      route.fulfill({ json: { entries: [] } }),
    );
    await page.clock.install();
    await page.goto(server.origin + '/?lang=zh&width=390');
    const rowFor = (title) =>
      page.locator('.dshc-im-chatrow--community').filter({ hasText: title });
    const indieBadge = rowFor(indie.title).locator('.dshc-im-community-status');
    const labRow = rowFor(lab.title);
    const labBadge = labRow.locator('.dshc-im-community-status');
    await expect(indieBadge).toHaveText('在线');
    await expect(labBadge).toHaveText('离线');
    const colors = [];
    for (const badge of [indieBadge, labBadge]) {
      const dot = await badge.evaluate((element) => {
        const style = getComputedStyle(element, '::before');
        return {
          width: parseFloat(style.width),
          height: parseFloat(style.height),
          radius: parseFloat(style.borderRadius),
          color: style.backgroundColor,
        };
      });
      expect(dot.width).toBeGreaterThan(0);
      expect(dot.height).toBe(dot.width);
      expect(dot.radius).toBeGreaterThanOrEqual(dot.width / 2);
      expect(dot.color).not.toBe('rgba(0, 0, 0, 0)');
      colors.push(dot.color);
    }
    expect(colors[0]).not.toBe(colors[1]);
    await expect(rowFor(indie.title)).not.toContainText(new URL(indie.site).host);
    await expect(rowFor(indie.title)).not.toContainText(/\d+ 个会话/u);
    await expect(labRow.getByRole('button')).toHaveCount(0);

    hostAvailable = false;
    await page.clock.fastForward(20_100);
    await expect(indieBadge).toHaveText('状态未知');
    await expect(labBadge).toHaveText('状态未知');
    hostAvailable = true;
    community.chats = allChats;
    community.communities.push({ ...lab, site: labSite });
    community.offlineCommunities = [];
    community.discovery.accounts = [
      { origin: labSite, signedIn: true, operator: false, issue: 'IM_AUTH_EXPIRED' },
    ];
    await page.clock.fastForward(20_100);
    await expect(indieBadge).toHaveText('状态未知');
    await expect(labBadge).toHaveText('在线');
    await expect(labRow.getByRole('button', { name: '展开社区' })).toBeVisible();
    expect(probes).toEqual([]);
  } finally {
    await server.close();
  }
});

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
    const discover = sidebar.getByRole('button', { name: '发现与加入', exact: true });
    await expect(open).toContainText('2 条通知');
    await expect(discover).toBeVisible();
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
    await expect(discover).toHaveCount(0);
    communityEnabled = false;
    await page.clock.fastForward(20_100);
    await expect(open).toContainText('当前 Host 未提供社区聊天');
    await discover.click();
    await expect(panel.getByRole('heading', { name: '发现与加入' })).toBeVisible();
    await expect(panel.getByText(/请检查与 Host 的连接/u)).toBeVisible();
    await expect(panel.getByRole('button', { name: '插件设置' })).toBeVisible();
  } finally {
    await server.close();
  }
});
