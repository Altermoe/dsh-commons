import { expect, test } from '@playwright/test';
import { createMockTransport, initialState, PEER_ALIAS } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';
import { CLOCK, expandIndieCommunity, interceptHost } from './community-panel.mjs';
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

function pauseResponse() {
  return { started: Promise.withResolvers(), response: Promise.withResolvers() };
}

function isGeneralHistory(url) {
  const params = new URL(url).searchParams;
  return params.get('view') === 'messages' && params.get('ref') === 'chat-general';
}

// Sample the first paint opportunity after navigation, before allowing the
// history response through. An eventually-visible assertion can miss a flash.
async function openAtFirstFrame(row) {
  return row.evaluate((button) => {
    button.click();
    return new Promise((resolve) => {
      function frame() {
        const log = document.querySelector('[role="log"]');
        if (!log) return requestAnimationFrame(frame);
        resolve({
          ids: Array.from(log.querySelectorAll('[data-message-id]'), (el) => el.dataset.messageId),
          skeleton: log.querySelector('[role="status"]') !== null,
          bottomGap: log.scrollHeight - log.clientHeight - log.scrollTop,
        });
      }
      requestAnimationFrame(frame);
    });
  });
}

function bubbleIds(page) {
  return page.items.filter((item) => item.content.type !== 'service').map((item) => item.id);
}

test('a cold group loads once and reopens at the latest bubbles while the read-back is pending', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const state = initialState(() => CLOCK.valueOf());
  const initial = pauseResponse();
  const refresh = pauseResponse();
  const receipts = [];
  page.on('request', (request) => {
    if (!new URL(request.url()).pathname.endsWith('/im/command')) return;
    const command = request.postDataJSON();
    if (command.chatId === 'chat-general' && ['read', 'mark-read'].includes(command.operation))
      receipts.push(command);
  });
  let gate = initial;
  try {
    await interceptHost(
      page,
      server.origin,
      async (url) => {
        if (!isGeneralHistory(url)) return;
        gate.started.resolve();
        return gate.response.promise;
      },
      state,
    );
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    const general = panel.getByRole('button', { name: /^综合讨论/u });
    const log = panel.getByRole('log', { name: 'Messages' });
    const rows = log.locator('[data-message-id]');
    await expandIndieCommunity(panel);
    const firstFrame = await openAtFirstFrame(general);
    expect(firstFrame.ids).toEqual([]);
    expect(firstFrame.skeleton).toBe(true);
    await initial.started.promise;
    expect(receipts).toEqual([]);
    const initialResponse = page.waitForResponse((response) => isGeneralHistory(response.url()));
    initial.response.resolve();
    const history = (await (await initialResponse).json()).community.page;
    const ids = bubbleIds(history);
    expect(ids.length).toBeGreaterThan(1);
    await expect(rows).toHaveCount(ids.length);
    await expect(log.getByText('Unread messages', { exact: true })).toBeVisible();
    await expect(rows.last()).toBeInViewport();
    await expect.poll(() => receipts.at(-1)?.messageId).toBe(ids.at(-1));

    gate = refresh;
    const back = panel.getByRole('button', { name: 'Back', exact: true });
    await back.click();
    await panel.getByRole('button', { name: /^求助答疑/u }).click();
    await expect(log.locator('[data-message-id^="m-chat-help-"]').first()).toBeVisible();
    await expect(log.locator('[data-message-id^="m-chat-general-"]')).toHaveCount(0);
    await back.click();

    const sender = createMockTransport(state, { identityId: 'u-tangguo', delayMs: 0 });
    const text = 'New message while the group was closed';
    const sent = await sender('im/command', {
      method: 'POST',
      body: JSON.stringify({
        action: 'im.messages.send',
        chatId: 'chat-general',
        content: { type: 'text', text },
      }),
    });
    expect(sent.ok).toBe(true);
    const { id: incomingId } = await sent.json();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(general).toContainText(text);
    await expect(general.getByLabel('1 unread', { exact: true })).toBeVisible();
    const readsBeforeReopening = receipts.length;
    const reopened = await openAtFirstFrame(general);
    expect(reopened.ids).toEqual(ids);
    expect(reopened.skeleton).toBe(false);
    expect(Math.abs(reopened.bottomGap)).toBeLessThanOrEqual(1);
    await refresh.started.promise;
    expect(receipts).toHaveLength(readsBeforeReopening);
    await expect(log.getByText('Unread messages', { exact: true })).toHaveCount(0);
    const lastBubble = await rows.last().elementHandle();
    refresh.response.resolve();
    await expect(rows.last()).toContainText(text);
    expect(await lastBubble.evaluate((el) => el.isConnected)).toBe(true);
    await expect(log.locator('.dshc-im-chat__unread + [data-message-id]')).toHaveAttribute(
      'data-message-id',
      incomingId,
    );
    await expect
      .poll(() => receipts.slice(readsBeforeReopening).map((r) => r.messageId))
      .toEqual([incomingId]);
  } finally {
    initial.response.resolve();
    refresh.response.resolve();
    await server.close();
  }
});

test('a prefetched group opens immediately and discards its bubbles after a forbidden refresh', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const forbidden = pauseResponse();
  const reopen = pauseResponse();
  let gate = forbidden;
  let served = false;
  try {
    await interceptHost(page, server.origin, async (url) => {
      if (!isGeneralHistory(url)) return;
      if (served) {
        gate.started.resolve();
        return gate.response.promise;
      }
      served = true;
    });
    const prefetched = page.waitForResponse((response) => isGeneralHistory(response.url()));
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    await expandIndieCommunity(panel);
    const ids = bubbleIds((await (await prefetched).json()).community.page);
    expect(ids.length).toBeGreaterThan(1);
    const general = panel.getByRole('button', { name: /^综合讨论/u });
    const frame = await openAtFirstFrame(general);
    expect(frame.ids).toEqual(ids);
    expect(frame.skeleton).toBe(false);
    expect(Math.abs(frame.bottomGap)).toBeLessThanOrEqual(1);
    const log = panel.getByRole('log', { name: 'Messages' });
    await forbidden.started.promise;
    forbidden.response.resolve({
      status: 403,
      json: {
        error: { code: 'IM_FORBIDDEN', message: 'You no longer have access to this group.' },
      },
    });
    await expect(log.getByRole('alert')).toBeVisible();
    await expect(log.locator('[data-message-id]')).toHaveCount(0);
    gate = reopen;
    await panel.getByRole('button', { name: 'Back', exact: true }).click();
    const afterRevocation = await openAtFirstFrame(general);
    expect(afterRevocation.ids).toEqual([]);
    await reopen.started.promise;
    await expect(log.locator('[data-message-id]')).toHaveCount(0);
  } finally {
    forbidden.response.resolve();
    reopen.response.resolve();
    await server.close();
  }
});

test('chat search keeps a settled empty result visible during refresh', async ({ page }) => {
  const server = await serveArtifact({ withHost: false });
  const query = 'no-matching-message';
  const initial = pauseResponse();
  const refresh = pauseResponse();
  const queue = [initial, refresh];
  try {
    await interceptHost(page, server.origin, async ({ searchParams }) => {
      if (searchParams.get('view') !== 'messages' || searchParams.get('q') !== query) return;
      const gate = queue.shift();
      if (!gate) return;
      gate.started.resolve();
      await gate.response.promise;
    });
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    const community = panel.locator('.dshc-im-chatrow--community').filter({
      hasText: '独立开发者社区',
    });
    await community.getByRole('button', { name: 'Expand community', exact: true }).press('Enter');
    await panel.getByRole('button', { name: /^综合讨论/u }).press('Enter');
    await panel.getByRole('button', { name: 'Search in chat', exact: true }).click();
    await panel.getByRole('searchbox', { name: 'Search messages' }).fill(query);

    const skeleton = panel.locator('.dshc-im-screen').locator('.dshc-u-skelrow');
    const count = panel.getByText('0 results', { exact: true });
    const empty = panel.getByText('No messages found', { exact: true });
    await initial.started.promise;
    await expect(skeleton.first()).toBeVisible();
    await expect(count).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    initial.response.resolve();
    await expect(count).toBeVisible();
    await expect(empty).toBeVisible();
    const before = await empty.boundingBox();

    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh.started.promise;
    await expect(count).toBeVisible();
    await expect(empty).toBeVisible();
    await expect(skeleton).toHaveCount(0);
    expect(await empty.boundingBox()).toEqual(before);
    const refreshed = page.waitForResponse((response) => {
      const params = new URL(response.url()).searchParams;
      return params.get('view') === 'messages' && params.get('q') === query;
    });
    refresh.response.resolve();
    await refreshed;
    await expect(empty).toBeVisible();
  } finally {
    initial.response.resolve();
    refresh.response.resolve();
    await server.close();
  }
});

test('member search and results keep their positions through a failed directory refresh', async ({
  page,
}) => {
  const server = await serveArtifact({ withHost: false });
  const initial = pauseResponse();
  const refresh = pauseResponse();
  const queue = [initial, refresh];
  const isDirectory = (url) => new URL(url).searchParams.get('view') === 'directory';
  try {
    await interceptHost(page, server.origin, async (url) => {
      if (!isDirectory(url)) return;
      const gate = queue.shift();
      if (!gate) return;
      gate.started.resolve();
      await gate.response.promise;
      return gate === initial
        ? {
            status: 200,
            json: {
              community: {
                page: { view: 'directory', ref: url.searchParams.get('ref'), items: [] },
              },
            },
          }
        : {
            status: 503,
            json: { error: { code: 'IM_BACKEND_UNAVAILABLE', message: 'Try again later.' } },
          };
    });
    await page.goto(server.origin);
    const panel = page.locator('.dshc-root');
    await panel.getByRole('button', { name: 'Members', exact: true }).press('Enter');
    const members = panel.locator('.dshc-im-screen');
    const search = members.getByRole('banner').getByRole('searchbox', { name: 'Search members' });
    const empty = members.getByText('No members yet', { exact: true });
    const skeleton = members.locator('.dshc-u-skelrow');

    await initial.started.promise;
    await expect(search).toBeVisible();
    await expect(skeleton.first()).toBeVisible();
    await expect(members.getByRole('heading', { name: 'Members', exact: true })).toHaveCount(0);
    await expect(members.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    initial.response.resolve();
    await expect(empty).toBeVisible();
    await expect(members.getByText('Commons', { exact: true })).toHaveCount(0);
    const bounds = () => Promise.all([search.boundingBox(), empty.boundingBox()]);
    const settled = await bounds();
    expect(settled[0].y + settled[0].height).toBeLessThan(settled[1].y);

    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await refresh.started.promise;
    await expect(skeleton).toHaveCount(0);
    expect(await bounds()).toEqual(settled);
    const failed = page.waitForResponse((response) => isDirectory(response.url()));
    refresh.response.resolve();
    expect((await failed).status()).toBe(503);

    // Let the response handler and React commit the state from the failed read.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect(members.getByRole('alert')).toHaveCount(0);
    expect(await bounds()).toEqual(settled);

    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const member = members.getByRole('button', { name: /^江禾/u });
    const otherMember = members.getByRole('button', { name: /^唐果/u });
    await expect(member).toBeVisible();
    await expect(otherMember).toBeVisible();
    await search.fill(' 江禾 ');
    await expect(member).toBeVisible();
    await expect(otherMember).toHaveCount(0);
    await search.fill('no matching member');
    await expect(members.getByText('No results', { exact: true })).toBeVisible();
    await members.getByRole('button', { name: 'Clear search', exact: true }).click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(otherMember).toBeVisible();
  } finally {
    initial.response.resolve();
    refresh.response.resolve();
    await server.close();
  }
});

const CASES = [
  {
    theme: 'light',
    lang: 'en',
    width: 390,
    more: 'More',
    back: 'Back',
    members: 'Members',
    memberSearch: 'Search members',
    profile: 'My profile',
    search: 'Search',
    searchEntry: 'Search chats and recent messages',
    expand: 'Expand community',
    write: 'Write a message',
    tools: 'Message tools',
    send: 'Send',
    actions: ['Photo', 'File', 'Poll', 'Emoji'],
  },
  {
    theme: 'dark',
    lang: 'zh',
    width: 220,
    target: PEER_ALIAS,
    more: '更多',
    back: '返回',
    members: '成员',
    memberSearch: '搜索成员',
    profile: '我的',
    search: '搜索',
    searchEntry: '搜索会话和近期消息',
    expand: '展开社区',
    write: '写消息',
    tools: '消息工具',
    send: '发送',
    actions: ['图片', '文件', '投票', '表情'],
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
      memberSearch,
      profile,
      search,
      searchEntry,
      expand,
      write,
      tools,
      send,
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
        const bar = panel.locator('.dshc-im-composer__bar');
        const trigger = bar.getByRole('button', { name: tools, exact: true });
        await expect(bar.getByRole('button')).toHaveCount(2);
        await expect(bar.getByRole('button', { name: send, exact: true })).toBeDisabled();
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        const before = await bar.boundingBox();
        const chat = await panel.locator('.dshc-im-chat').boundingBox();
        const log = panel.getByRole('log');
        const bottomGap = () =>
          log.evaluate((el) => Math.abs(el.scrollHeight - el.scrollTop - el.clientHeight));
        await expect.poll(bottomGap).toBeLessThanOrEqual(1);
        expect(before.x).toBeGreaterThan(chat.x);
        expect(before.x + before.width).toBeLessThan(chat.x + chat.width);
        expect(before.y + before.height).toBeLessThan(chat.y + chat.height);

        await trigger.press('Enter');
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        const drawer = panel.getByRole('region', { name: tools, exact: true });
        for (const action of actions) {
          await expect(drawer.getByRole('button', { name: action, exact: true })).toBeEnabled();
        }
        await drawer.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
        const [after, opened] = await Promise.all([bar.boundingBox(), drawer.boundingBox()]);
        expect(after.y).toBeLessThan(before.y);
        expect(after.y + after.height).toBeLessThanOrEqual(opened.y);
        expect(opened.y + opened.height).toBeLessThan(chat.y + chat.height);
        await expect.poll(bottomGap).toBeLessThanOrEqual(1);
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-composer__bar',
        '.dshc-im-composer__drawer',
        '.dshc-im-composer__tools',
        '.dshc-im-composer__tool',
      ]);

      for (const [panel, page] of [
        [preview, previewPage],
        [artifact, artifactPage],
      ]) {
        const drawer = panel.getByRole('region', { name: tools, exact: true });
        await drawer.getByRole('button', { name: actions[0], exact: true }).press('Escape');
        const trigger = panel.getByRole('button', { name: tools, exact: true });
        await expect(trigger).toBeFocused();
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        const log = panel.getByRole('log');
        const scrollRange = await log.evaluate((el) => {
          el.scrollTop = 0;
          return el.scrollHeight - el.clientHeight;
        });
        expect(scrollRange).toBeGreaterThan(0);
        // The first trip to the top loads the fixture's earlier page and
        // preserves its reading anchor. Start the drawer check at the actual beginning.
        await expect(log.getByText('沈亦 创建了群组「综合讨论」', { exact: false })).toBeVisible();
        await log.evaluate((el) => {
          el.scrollTop = 0;
        });
        await trigger.press('Enter');
        const file = drawer.getByRole('button', { name: actions[1], exact: true });
        await expect(file).toBeInViewport();
        expect(await log.evaluate((el) => el.scrollTop)).toBe(0);
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser', { timeout: 5_000 }),
          file.press('Enter'),
        ]);
        await chooser.setFiles([]);
        await expect(drawer).toHaveCount(0);
        await expect(trigger).toBeFocused();
        await panel.getByRole('button', { name: back, exact: true }).click();
        await panel.getByRole('button', { name: profile, exact: true }).press('Enter');
        await expect(panel.getByRole('heading', { name: profile, exact: true })).toHaveCount(0);
        await expect(panel.locator('.dshc-im-profilecard__name')).toBeVisible();
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-profilecard',
        '.dshc-im-profilecard__name',
        '.dshc-im-profile-pane .dshc-im-section',
        '.dshc-im-tabbar__item--active',
      ]);

      for (const panel of [preview, artifact]) {
        await panel.getByRole('button', { name: members, exact: true }).press('Enter');
        await expect(panel.getByRole('searchbox', { name: memberSearch })).toBeVisible();
        await expect(panel.getByRole('button', { name: /^江禾/u })).toBeVisible();
      }
      await comparePanels(preview, artifact, [
        '.dshc-im-tabhead',
        '.dshc-im-search__input',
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
