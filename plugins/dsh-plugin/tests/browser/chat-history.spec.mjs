import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';
import { CLOCK, expandIndieCommunity, interceptHost } from './community-panel.mjs';

const room = 'chat-general';
const rows = '[data-message-id]';

async function seedConversation(count) {
  let now = CLOCK.valueOf();
  const state = initialState(() => now);
  const author = createMockTransport(state, { delayMs: 0 });
  const peer = createMockTransport(state, { identityId: 'u-tangguo', delayMs: 0 });
  const command = async (transport, body) => {
    now += 60_000;
    const response = await transport('im/command', {
      method: 'POST',
      body: JSON.stringify({ ...body, chatId: room }),
    });
    expect(response.ok).toBe(true);
    return (await response.json()).id;
  };
  const send = (transport, text) =>
    command(transport, { action: 'im.messages.send', content: { type: 'text', text } });
  const historyText = (i, prefix) =>
    [`${prefix} ${i}`, ...Array(i % 5).fill('Another line')].join('\n');
  const ids = [];
  for (let i = 0; i < count; i++) {
    // Different row heights exercise measurement when previously unmounted text wraps.
    ids.push(await send(author, historyText(i, 'History')));
  }
  return {
    state,
    ids,
    sendIncoming: (text) => send(peer, text),
    editMessage: (id) =>
      command(author, {
        action: 'im.messages.edit',
        messageId: id,
        text: historyText(ids.indexOf(id), 'Revised'),
      }),
  };
}

async function openConversation(page, origin) {
  await page.goto(origin);
  const panel = page.locator('.dshc-root');
  await expandIndieCommunity(panel);
  await panel.getByRole('button', { name: /^综合讨论/u }).click();
  return panel.getByRole('log', { name: 'Messages' });
}

function isHistory(url) {
  const params = new URL(url).searchParams;
  return params.get('view') === 'messages' && params.get('ref') === room;
}

function byId(log, id) {
  return log.locator(`[data-message-id="${id}"]`);
}

async function afterPaint(page) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

async function firstVisible(log) {
  return log.evaluate((el, selector) => {
    const box = el.getBoundingClientRect();
    const row = [...el.querySelectorAll(selector)].find((row) => {
      const bounds = row.getBoundingClientRect();
      return bounds.bottom > box.top && bounds.top < box.bottom;
    });
    return row && { id: row.dataset.messageId, offset: row.getBoundingClientRect().top - box.top };
  }, rows);
}

async function expectAnchor(log, anchor) {
  await expect
    .poll(() =>
      log.evaluate((el, { id, offset }) => {
        const row = el.querySelector(`[data-message-id="${CSS.escape(id)}"]`);
        return row
          ? Math.abs(row.getBoundingClientRect().top - el.getBoundingClientRect().top - offset)
          : Infinity;
      }, anchor),
    )
    .toBeLessThanOrEqual(2);
}

test('a long group loads older pages on scroll, preserves the visible message and returns to latest after eviction', async ({
  page,
}) => {
  const { state, ids } = await seedConversation(264);
  const server = await serveArtifact({ withHost: false });
  const cursors = [];
  const release = Promise.withResolvers();
  const releaseNewer = Promise.withResolvers();
  try {
    await interceptHost(
      page,
      server.origin,
      async (url) => {
        const cursor = url.searchParams.get('cursor');
        if (!cursor || !isHistory(url)) return;
        cursors.push(cursor);
        if (cursors.length === 1) await release.promise;
        if (cursors.length === 10) await releaseNewer.promise;
      },
      state,
    );
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    expect(cursors).toEqual([]);

    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect.poll(() => cursors.length).toBe(1);
    const anchor = await firstVisible(log);
    expect(anchor).toBeDefined();
    // More scroll events while the first page is in flight must not fetch it twice.
    for (let i = 0; i < 5; i++) await log.dispatchEvent('wheel', { deltaY: -120 });
    release.resolve();
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
    await expectAnchor(log, anchor);

    // The preview Host pages backwards in groups of 24. Traverse over 200
    // distinct messages so older requests force eviction within the open reader.
    for (let pageNumber = 2; pageNumber <= 9; pageNumber++) {
      const cursor = ids[ids.length - pageNumber * 24];
      await log.evaluate((el) => {
        el.scrollTop = 0;
      });
      await expect.poll(() => cursors.at(-1)).toBe(cursor);
      await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
      expect(await log.locator(rows).count()).toBeLessThan(48);
    }
    expect(new Set(cursors).size).toBe(9);
    expect(cursors).toHaveLength(9);
    await expect(byId(log, ids.at(-1))).toHaveCount(0);

    // Reaching the newer edge retrieves an evicted page. Its former cursor
    // and the preserved reading position distinguish a reload from a jump.
    await log.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => cursors[9]).toBe(ids.at(-24));
    const newerAnchor = await firstVisible(log);
    expect(newerAnchor).toBeDefined();
    releaseNewer.resolve();
    await expect
      .poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeGreaterThan(400);
    await expectAnchor(log, newerAnchor);

    // Revisit both evicted pages across the same boundary in each direction.
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect.poll(() => cursors[10]).toBe(cursors[8]);
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
    await log.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => cursors[11]).toBe(cursors[9]);
    await expect
      .poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeGreaterThan(400);
    expect(cursors).toHaveLength(12);

    const jump = page.getByRole('button', { name: 'Jump to latest' });
    await jump.click();
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    await expect(jump).toHaveCount(0);
  } finally {
    release.resolve();
    releaseNewer.resolve();
    await server.close();
  }
});

test('new group messages follow the bottom and leave the reader in place while looking back', async ({
  page,
}) => {
  const { state, ids, sendIncoming } = await seedConversation(48);
  const server = await serveArtifact({ withHost: false });
  try {
    await interceptHost(page, server.origin, undefined, state);
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    const first = await sendIncoming('Arrived at the bottom');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(byId(log, first)).toBeInViewport();

    await log.evaluate((el) => {
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    });
    const jump = page.getByRole('button', { name: 'Jump to latest' });
    await expect(jump).toBeVisible();
    const anchor = await firstVisible(log);
    expect(anchor).toBeDefined();
    const newest = await sendIncoming('Arrived while reading');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(jump).toContainText('1');
    await expectAnchor(log, anchor);
    await jump.click();
    await expect(byId(log, newest)).toBeInViewport();
    await expect(jump).toHaveCount(0);
  } finally {
    await server.close();
  }
});

for (const arrivals of [12, 30]) {
  test(`reading near the start of the latest page survives ${arrivals} arrivals between polls`, async ({
    page,
  }) => {
    const { state, ids, sendIncoming, editMessage } = await seedConversation(48);
    const server = await serveArtifact({ withHost: false });
    try {
      await interceptHost(page, server.origin, undefined, state);
      const log = await openConversation(page, server.origin);
      await expect(byId(log, ids.at(-1))).toBeInViewport();
      // Stay above the lazy-load threshold, inside the oldest half of this 24-row page.
      await log.evaluate((el) => {
        el.scrollTop = 240;
      });
      const jump = page.getByRole('button', { name: 'Jump to latest' });
      await expect(jump).toBeVisible();
      const anchor = await firstVisible(log);
      expect(ids.slice(-24, -12)).toContain(anchor.id);

      // Only the refreshed range has the edit. Seeing it proves the following
      // position check runs after React commits the recovered page.
      await editMessage(anchor.id);
      let newest;
      for (let i = 0; i < arrivals; i++) newest = await sendIncoming(`Burst ${i}`);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(byId(log, anchor.id)).toContainText('Revised');
      await expectAnchor(log, anchor);
      await jump.click();
      await expect(byId(log, newest)).toBeInViewport();
      await expect(jump).toHaveCount(0);
    } finally {
      await server.close();
    }
  });
}

test('a failed older page keeps the visible messages and retries the same cursor', async ({
  page,
}) => {
  const { state, ids } = await seedConversation(48);
  const server = await serveArtifact({ withHost: false });
  const requests = [];
  try {
    await interceptHost(
      page,
      server.origin,
      (url) => {
        const cursor = url.searchParams.get('cursor');
        if (!cursor || !isHistory(url)) return;
        requests.push(cursor);
        if (requests.length === 1)
          return { status: 503, json: { error: { code: 'IM_BACKEND_UNAVAILABLE' } } };
      },
      state,
    );
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    const alert = log.getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(byId(log, ids.at(-24))).toBeInViewport();
    expect(requests).toEqual([ids.at(-24)]);

    await alert.getByRole('button', { name: 'Retry' }).click();
    await expect(alert).toHaveCount(0);
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
    expect(requests).toEqual([ids.at(-24), ids.at(-24)]);
    await expect(byId(log, ids.at(-24))).toBeInViewport();
  } finally {
    await server.close();
  }
});

test('an unavailable reading anchor recovers the live page of a still-accessible group', async ({
  page,
}) => {
  const { state, ids, sendIncoming } = await seedConversation(48);
  const server = await serveArtifact({ withHost: false });
  const anchors = [];
  try {
    await interceptHost(
      page,
      server.origin,
      (url) => {
        const anchor = url.searchParams.get('anchor');
        if (!anchor || !isHistory(url)) return;
        anchors.push(anchor);
        return { status: 404, json: { error: { code: 'IM_NOT_FOUND' } } };
      },
      state,
    );
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    await log.evaluate((el) => {
      el.scrollTop = 240;
    });
    const jump = page.getByRole('button', { name: 'Jump to latest' });
    await expect(jump).toBeVisible();
    let newest;
    for (let i = 0; i < 30; i++) newest = await sendIncoming(`Burst ${i}`);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => anchors.length).toBe(1);
    await expect(byId(log, newest)).toContainText('Burst 29');
    await expect(log.getByRole('alert')).toHaveCount(0);
    if (await jump.isVisible()) await jump.click();
    await expect(byId(log, newest)).toBeInViewport();
  } finally {
    await server.close();
  }
});

test('a pinned message in an unmounted row can still be reached without another history request', async ({
  page,
}) => {
  const { state, ids } = await seedConversation(72);
  const pinned = ids.at(-47);
  const operator = createMockTransport(state, { delayMs: 0 });
  const receipt = await operator('im/command', {
    method: 'POST',
    body: JSON.stringify({ action: 'im.messages.pin', chatId: room, messageId: pinned }),
  });
  expect(receipt.ok).toBe(true);
  const server = await serveArtifact({ withHost: false });
  const requests = [];
  try {
    await interceptHost(
      page,
      server.origin,
      (url) => {
        if (isHistory(url)) requests.push(url.search);
      },
      state,
    );
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect.poll(() => log.evaluate((el) => el.scrollTop)).toBeGreaterThan(400);
    await expect(byId(log, pinned)).toHaveCount(0);
    const before = requests.length;
    await page.getByRole('button', { name: 'Pinned message', exact: true }).click();
    await expect(byId(log, pinned)).toBeInViewport();
    expect(requests).toHaveLength(before);
  } finally {
    await server.close();
  }
});

test('a temporary background refresh failure keeps the page and waits for the next status update', async ({
  page,
}) => {
  const { state, ids, sendIncoming } = await seedConversation(24);
  const server = await serveArtifact({ withHost: false });
  let unavailable = false;
  let failed = 0;
  try {
    await interceptHost(
      page,
      server.origin,
      (url) => {
        if (!unavailable || !isHistory(url)) return;
        failed++;
        return { status: 503, json: { error: { code: 'IM_BACKEND_UNAVAILABLE' } } };
      },
      state,
    );
    const log = await openConversation(page, server.origin);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    await page.waitForLoadState('networkidle');
    unavailable = true;
    const refresh = page.waitForResponse(
      (response) => isHistory(response.url()) && response.status() === 503,
    );
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await (await refresh).finished();
    await afterPaint(page);
    expect(failed).toBe(1);
    await expect(byId(log, ids.at(-1))).toBeInViewport();
    unavailable = false;
    const incoming = await sendIncoming('Refresh recovered');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(byId(log, incoming)).toBeInViewport();
  } finally {
    await server.close();
  }
});
