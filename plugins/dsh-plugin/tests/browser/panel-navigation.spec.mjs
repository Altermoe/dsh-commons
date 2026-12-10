import { expect, test } from '@playwright/test';

test.use({ offline: true });

const fade = { duration: 110, x: 0 };
const forward = { duration: 160, x: 10 };
const backward = { duration: 135, x: -10 };

async function openPreview(page, frame) {
  await page.addInitScript(() => {
    window.panelEntries = [];
    document.addEventListener('animationstart', ({ target, animationName }) => {
      if (!animationName.startsWith('dshc-im-page-enter')) return;
      const animation = target
        .getAnimations()
        .find((entry) => entry.animationName === animationName);
      if (!animation) return;
      const [first, last] = animation.effect.getKeyframes();
      window.panelEntries.push({
        duration: animation.effect.getTiming().duration,
        x: first.transform ? new DOMMatrixReadOnly(first.transform).m41 : 0,
        fadesIn: Number(first.opacity) < Number(last.opacity ?? 1),
        pane: target.closest('.dshc-im-section-nav')
          ? 'section'
          : target.closest('.dshc-im-main')
            ? 'detail'
            : 'shell',
      });
    });
  });
  const url = new URL('../../preview/index.html', import.meta.url);
  url.search = new URLSearchParams({
    scene: 'ready',
    theme: 'light',
    lang: 'en',
    frame,
    height: 430,
  });
  await page.goto(url.href);
  const panel = page.locator('.dshc-root');
  await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  return panel;
}

async function expectEntries(page, entries) {
  // Let the browser dispatch animationstart even when the previous keyboard action returns
  // before the next paint. This also checks for unwanted animations without a fixed delay.
  const observed = await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.panelEntries;
  });
  expect(observed).toEqual(entries.map(([pane, motion]) => ({ pane, ...motion, fadesIn: true })));
}

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`narrow navigation restores the list after quick round trips with motion set to ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    const panel = await openPreview(page, 390);
    const navigation = panel.getByRole('navigation', { name: 'Main navigation' });
    const profile = navigation.getByRole('button', { name: 'My profile', exact: true });
    const chats = navigation.getByRole('button', { name: 'Chats', exact: true });
    const section = panel.locator('.dshc-im-section-nav');
    const folders = section.getByRole('button', { name: /^Chat folders/u });
    const detailTitle = panel.getByRole('heading', { name: 'Chat folders', exact: true });
    const scroll = section.locator('.dshc-im-screen__scroll');
    const entries = [];
    const record = (pane, motion) => {
      if (reducedMotion === 'no-preference') entries.push([pane, motion]);
    };

    await expectEntries(page, entries);
    await profile.press('Enter');
    record('section', fade);
    await expect(profile).toHaveAttribute('aria-current', 'page');
    await expect(profile).toBeFocused();
    await expectEntries(page, entries);

    await profile.press('Enter');
    await expectEntries(page, entries);
    await folders.scrollIntoViewIfNeeded();
    await folders.focus();
    const scrollTop = await scroll.evaluate((el) => el.scrollTop);
    expect(scrollTop).toBeGreaterThan(0);

    await folders.press('Enter');
    record('detail', forward);
    await expect(detailTitle).toBeFocused();
    await expect(folders).toHaveCount(0);
    await expectEntries(page, entries);
    await page.keyboard.press('Escape');
    record('section', backward);
    await expect(folders).toBeFocused();
    await expect(detailTitle).toHaveCount(0);
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(scrollTop);
    await expectEntries(page, entries);

    for (let index = 0; index < 3; index++) {
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
    }
    await expect(folders).toBeFocused();
    await expect(detailTitle).toHaveCount(0);
    await chats.press('Enter');
    await expect(chats).toBeFocused();
    await expect(chats).toHaveAttribute('aria-current', 'page');
    await expect(folders).toHaveCount(0);
    if (reducedMotion === 'reduce') await expectEntries(page, []);
  });
}

test('only the incoming detail animates when switching rooms or going back in the split panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 960 });
  const panel = await openPreview(page, 1200);
  const section = panel.locator('.dshc-im-section-nav');
  const community = section.locator('.dshc-im-chatrow--community').filter({
    hasText: '独立开发者社区',
  });
  await community.getByRole('button', { name: 'Expand community' }).press('Enter');
  const general = section.getByRole('button', { name: /^综合讨论/u });
  const announcements = section.getByRole('button', { name: /^社区公告/u });
  const main = panel.locator('.dshc-im-main');
  const back = main.getByRole('button', { name: 'Back', exact: true });

  await general.press('Enter');
  await expect(main.getByRole('button', { name: /^综合讨论/u })).toBeVisible();
  await expect(general).toHaveAttribute('aria-current', 'page');
  await expectEntries(page, [['detail', forward]]);
  await announcements.press('Enter');
  await expect(main.getByRole('button', { name: /^综合讨论/u })).toHaveCount(0);
  await expect(announcements).toHaveAttribute('aria-current', 'page');
  await expectEntries(page, [
    ['detail', forward],
    ['detail', forward],
  ]);
  await announcements.press('Enter');
  await expectEntries(page, [
    ['detail', forward],
    ['detail', forward],
  ]);
  await back.press('Enter');
  await expect(announcements).toBeFocused();
  await expect(announcements).not.toHaveAttribute('aria-current', 'page');
  await expectEntries(page, [
    ['detail', forward],
    ['detail', forward],
    ['detail', backward],
  ]);
});

test('a search jump fades into the same room, keeping the hit and the draft', async ({ page }) => {
  const panel = await openPreview(page, 390);
  const community = panel.locator('.dshc-im-chatrow--community').filter({
    hasText: '独立开发者社区',
  });
  await community.getByRole('button', { name: 'Expand community' }).press('Enter');
  await panel.getByRole('button', { name: /^综合讨论/u }).press('Enter');
  const entries = [['detail', forward]];
  await expectEntries(page, entries);
  const editor = panel.getByRole('textbox', { name: 'Write a message' });
  const log = panel.getByRole('log', { name: 'Messages' });
  await editor.fill('Keep this draft while looking up an older message');
  await panel.getByRole('button', { name: 'Search in chat', exact: true }).press('Enter');
  const search = panel.getByRole('searchbox', { name: 'Search messages' });
  await expect(search).toBeFocused();
  entries.push(['detail', forward]);
  await expectEntries(page, entries);
  await search.fill('重写了订阅页');
  const hit = panel.getByRole('button', { name: /^Jump to message from/u });
  await expect(hit).toHaveCount(1);
  await expect(search).toBeFocused();
  await expectEntries(page, entries);

  await hit.press('Enter');
  entries.push(['detail', fade]);
  await expect(search).toHaveCount(0);
  const highlighted = log.locator('.dshc-im-msg--highlight');
  await expect(highlighted).toContainText('重写了订阅页');
  await expect(highlighted).toBeInViewport();
  await expect(editor).toHaveText('Keep this draft while looking up an older message');
  await expectEntries(page, entries);

  await panel.getByRole('button', { name: 'Jump to latest' }).press('Enter');
  await expect(editor).toHaveText('Keep this draft while looking up an older message');
  await expectEntries(page, entries);
});

test('returning from a global search result restores the query, filter and focused result', async ({
  page,
}) => {
  const panel = await openPreview(page, 390);
  await panel.getByRole('button', { name: /^Search (?:chats|messages)/u }).press('Enter');
  const search = panel.getByRole('searchbox', { name: 'Search', exact: true });
  const chats = panel.getByRole('radio', { name: 'Chats', exact: true });
  const result = panel.getByRole('button', { name: /^综合讨论/u });
  await expect(search).toBeFocused();
  await search.fill('综合讨论');
  await chats.press('Space');
  await expect(chats).toBeChecked();
  await result.press('Enter');
  await expect(search).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back', exact: true }).press('Enter');
  await expect(search).toHaveValue('综合讨论');
  await expect(chats).toBeChecked();
  await expect(result).toBeFocused();
});
