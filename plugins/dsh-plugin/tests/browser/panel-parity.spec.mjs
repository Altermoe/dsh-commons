import { expect, test } from '@playwright/test';
import { createMockTransport, initialState, PEER_ALIAS } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

const API = '/api/dsh-commons/';
const CLOCK = new Date('2026-11-18T10:30:00+08:00');
const STYLE_PROPERTIES = [
  'backgroundColor',
  'borderRadius',
  'boxSizing',
  'color',
  'display',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'gap',
  'lineHeight',
  'outlineOffset',
  'outlineStyle',
  'outlineWidth',
  'overflowX',
  'overflowY',
  'padding',
];

async function visualState(panel, selectors) {
  return panel.evaluate(
    (root, { selectors, properties }) => {
      const panelBox = root.getBoundingClientRect();
      return Object.fromEntries(
        selectors.map((selector) => {
          const element = selector === ':scope' ? root : root.querySelector(selector);
          if (!element) throw new Error(`Missing panel element ${selector}`);
          const { left, top, width, height } = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return [
            selector,
            {
              bounds: [left - panelBox.left, top - panelBox.top, width, height].map(
                (coordinate) => Math.round(coordinate * 10) / 10,
              ),
              styles: Object.fromEntries(properties.map((property) => [property, style[property]])),
            },
          ];
        }),
      );
    },
    { selectors, properties: STYLE_PROPERTIES },
  );
}

async function comparePanels(preview, artifact, selectors) {
  await expect(async () => {
    const [expected, actual] = await Promise.all([
      visualState(preview, selectors),
      visualState(artifact, selectors),
    ]);
    expect(actual).toEqual(expected);
  }).toPass({ timeout: 5_000 });
}

async function interceptHost(page, origin) {
  const requests = [];
  const transport = createMockTransport(
    initialState(() => CLOCK.valueOf()),
    {
      scenario: 'ready',
      contract: 'v1',
      clientId: 'pv-client-home',
      delayMs: 0,
    },
  );
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith(API)) return route.continue();
    const path = url.pathname.slice(API.length);
    const method = request.method();
    const body = request.postData() ?? undefined;
    requests.push({ path, method, view: url.searchParams.get('view') });
    const response = await transport(path + url.search, { method, body });
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  return requests;
}

const CASES = [
  {
    theme: 'light',
    lang: 'en',
    width: 390,
    more: 'More',
    back: 'Back',
    members: 'Members',
    profile: 'My profile',
    search: 'Search',
    searchEntry: 'Search chats and recent messages',
    expand: 'Expand community',
    write: 'Write a message',
    attach: 'Attach',
    actions: ['Photo', 'File', 'Poll'],
  },
  {
    theme: 'dark',
    lang: 'zh',
    width: 220,
    target: PEER_ALIAS,
    more: '更多',
    back: '返回',
    members: '成员',
    profile: '我的',
    search: '搜索',
    searchEntry: '搜索会话和近期消息',
    expand: '展开社区',
    write: '写消息',
    attach: '附件',
    actions: ['图片', '文件', '投票'],
  },
];

test.use({ reducedMotion: 'reduce' });

for (const scenario of CASES) {
  test(`the shipped panel matches the ${scenario.width}px ${scenario.theme} ${scenario.lang} preview`, async ({
    page: artifactPage,
  }) => {
    const {
      theme,
      lang,
      width,
      target,
      more,
      back,
      members,
      profile,
      search,
      searchEntry,
      expand,
      write,
      attach,
      actions,
    } = scenario;
    const height = 844;
    const server = await serveArtifact({ withHost: false });
    const previewPage = await artifactPage.context().newPage();
    try {
      const runtimeErrors = [];
      for (const page of [previewPage, artifactPage]) {
        page.on('pageerror', (error) => runtimeErrors.push(error.message));
        await page.clock.setFixedTime(CLOCK);
      }
      await previewPage.route(/^https?:/u, (route) => route.abort());
      const requests = await interceptHost(artifactPage, server.origin);
      const previewUrl = new URL('../../preview/index.html', import.meta.url);
      previewUrl.search = new URLSearchParams({
        scene: 'ready',
        theme,
        lang,
        frame: width,
        height,
        ...(target ? { target } : {}),
      }).toString();
      const artifactUrl = new URL('/', server.origin);
      artifactUrl.search = new URLSearchParams({
        theme,
        lang,
        width,
        height,
        ...(target ? { target } : {}),
        session: 'preview-session',
      }).toString();
      await Promise.all([previewPage.goto(previewUrl.href), artifactPage.goto(artifactUrl.href)]);
      const preview = previewPage.locator('.dshc-root');
      const artifact = artifactPage.locator('.dshc-root');
      for (const panel of [preview, artifact]) {
        await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
        await expect(panel.locator('.dshc-im-tabbar__badge')).toHaveCSS(
          'background-color',
          'rgb(72, 104, 178)',
        );
        const header = panel.locator('.dshc-im-tabhead');
        const entry = header.getByRole('button', { name: searchEntry, exact: true });
        const overflow = header.getByRole('button', { name: more, exact: true });
        await expect(header).toHaveText(searchEntry);
        await expect(header.getByRole('button')).toHaveCount(2);
        await expect(entry).toBeVisible();
        await expect(overflow).toBeVisible();
        const entryBounds = await entry.boundingBox();
        const moreBounds = await overflow.boundingBox();
        expect(entryBounds.x + entryBounds.width).toBeLessThan(moreBounds.x);
        expect(entryBounds.y + entryBounds.height / 2).toBeCloseTo(
          moreBounds.y + moreBounds.height / 2,
        );

        await entry.press('Enter');
        const input = panel.getByRole('searchbox', { name: search, exact: true });
        await expect(input).toBeFocused();
        await input.press('Escape');
        await entry.press('Tab');
        await expect(overflow).toBeFocused();
      }
      await comparePanels(preview, artifact, [
        ':scope',
        '.dshc-im-tabhead',
        '.dshc-im-tabhead .dshc-im-iconbtn:focus-visible',
        '.dshc-im-chats__search',
        '.dshc-im-chip--on',
        '.dshc-im-chatrow--community',
        '.dshc-im-tabbar',
        '.dshc-im-tabbar__item--active',
        '.dshc-im-tabbar__badge',
      ]);

      for (const panel of [preview, artifact]) {
        await panel.getByRole('button', { name: more, exact: true }).press('Enter');
        await expect(panel.getByRole('dialog', { name: 'Commons' })).toBeVisible();
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-backdrop',
        '.dshc-im-sheet',
        '.dshc-im-sheet__item',
        '.dshc-im-sheet__cancel',
      ]);

      for (const panel of [preview, artifact]) {
        await panel.getByRole('dialog').press('Escape');
        await expect(panel.getByRole('button', { name: more, exact: true })).toBeFocused();
        const community = panel.locator('.dshc-im-chatrow--community').filter({
          hasText: '独立开发者社区',
        });
        await community.getByRole('button', { name: expand, exact: true }).press('Enter');
        await panel.getByRole('button', { name: /^综合讨论/u }).press('Enter');
        await expect(panel.getByRole('textbox', { name: write, exact: true })).toBeVisible();
        const file = panel.getByRole('link', { name: /preview-notes\.txt/u });
        await expect(file).toHaveAttribute('download', 'preview-notes.txt');
        await expect(file).toHaveAttribute('href', /^data:text\/plain;charset=utf-8,/u);
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-chat__header',
        '.dshc-im-chat__scroll',
        '.dshc-im-composer__bar',
        '.dshc-im-composer__field',
        '.dshc-im-composer__input',
      ]);

      for (const panel of [preview, artifact]) {
        await panel.getByRole('button', { name: attach, exact: true }).press('Enter');
        const attachments = panel.getByRole('dialog', { name: attach });
        for (const action of actions) {
          await expect(
            attachments.getByRole('button', { name: action, exact: true }),
          ).toBeEnabled();
        }
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-backdrop',
        '.dshc-im-sheet',
        '.dshc-im-sheet__item',
        '.dshc-im-sheet__cancel',
      ]);

      for (const [panel, page] of [
        [preview, previewPage],
        [artifact, artifactPage],
      ]) {
        await panel.getByRole('dialog').press('Escape');
        const attachButton = panel.getByRole('button', { name: attach, exact: true });
        await expect(attachButton).toBeFocused();
        await attachButton.press('Enter');
        const file = panel
          .getByRole('dialog')
          .getByRole('button', { name: actions[1], exact: true });
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser', { timeout: 5_000 }),
          file.press('Enter'),
        ]);
        await chooser.setFiles([]);
        await expect(panel.getByRole('dialog', { name: attach })).toHaveCount(0);
        await expect(attachButton).toBeFocused();
        await panel.getByRole('button', { name: back, exact: true }).click();
        await panel.getByRole('button', { name: profile, exact: true }).press('Enter');
        await expect(panel.getByRole('heading', { name: profile, exact: true })).toBeVisible();
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-profilecard',
        '.dshc-im-profilecard__name',
        '.dshc-im-profile-pane .dshc-im-section',
        '.dshc-im-tabbar__item--active',
      ]);

      for (const panel of [preview, artifact]) {
        await panel.getByRole('button', { name: members, exact: true }).press('Enter');
        await expect(panel.getByRole('button', { name: /^江禾/u })).toBeVisible();
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-tabhead',
        '.dshc-im-contactgroup .dshc-im-row',
        '.dshc-im-contactgroup .dshc-im-avatar',
      ]);
      expect(requests).toContainEqual({ path: 'status', method: 'GET', view: null });
      expect(requests).toContainEqual({ path: 'status', method: 'GET', view: 'messages' });
      expect(requests).toContainEqual({ path: 'status', method: 'GET', view: 'directory' });
      expect(runtimeErrors).toEqual([]);
    } finally {
      await previewPage.close();
      await server.close();
    }
  });
}
