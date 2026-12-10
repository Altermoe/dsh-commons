import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

const API = '/api/dsh-commons/';
const CLOCK = new Date('2026-11-18T10:30:00+08:00');
let server;

test.beforeAll(async () => {
  server = await serveArtifact({ withHost: false });
});

test.afterAll(async () => {
  await server.close();
});

async function openPanel(page, width, height = 720) {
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
    if (url.origin !== server.origin) return route.abort();
    if (!url.pathname.startsWith(API)) return route.continue();
    const response = await transport(url.pathname.slice(API.length) + url.search, {
      method: request.method(),
      body: request.postData() ?? undefined,
    });
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  await page.clock.setFixedTime(CLOCK);
  const url = new URL('/', server.origin);
  url.search = new URLSearchParams({ width, height, session: 'preview-session' }).toString();
  await page.goto(url.href);
  const panel = page.locator('.dshc-root');
  await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  return panel;
}

async function setWidth(page, width) {
  await page.locator('#fixture').evaluate((element, value) => {
    element.style.width = `${value}px`;
  }, width);
}

async function dragSeparator(page, separator, targetX) {
  const box = await separator.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(targetX, y, { steps: 8 });
  await page.mouse.up();
}

async function expectSelectedButton(button, other) {
  await expect(button).toHaveAttribute('aria-current', 'page');
  await expect(other).not.toHaveAttribute('aria-current', 'page');
  const surface = await button.evaluate(
    (element) => getComputedStyle(element.parentElement).backgroundColor,
  );
  await expect(button).not.toHaveCSS('background-color', surface);
  await expect(button).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(other).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
}

test('the host slot keeps a top inset above the divider and highlights the current page', async ({
  page,
}) => {
  const panel = await openPanel(page, 390);
  const app = panel.locator('.dshc-im-app');
  const nav = panel.getByRole('navigation', { name: 'Main navigation' });
  const chats = nav.getByRole('button', { name: 'Chats', exact: true });
  const favorites = nav.getByRole('button', { name: 'Favorites' });
  const profile = nav.getByRole('button', { name: 'My profile' });
  for (const width of [390, 760]) {
    await setWidth(page, width);
    await expect(nav.getByRole('button').nth(0)).toHaveAccessibleName('Chats');
    await expect(nav.getByRole('button').nth(1)).toHaveAccessibleName('Members');
    await expect(nav.getByRole('button').nth(2)).toHaveAccessibleName('Favorites');
    await expect(nav.getByRole('button').nth(3)).toHaveAccessibleName('My profile');
    await expect(app).toHaveCSS('border-top-width', '1px');
    await expect(app).toHaveCSS('border-top-style', 'solid');
    const slot = await page.locator('#fixture').boundingBox();
    const bounds = await app.boundingBox();
    expect(bounds.y - slot.y).toBeCloseTo(8);
    expect(bounds.x).toBeCloseTo(slot.x);
    expect(bounds.width).toBeCloseTo(slot.width);
    expect(bounds.y + bounds.height).toBeCloseTo(slot.y + slot.height);
    await chats.press('Enter');
    await expectSelectedButton(chats, profile);
    await favorites.press('Enter');
    await expectSelectedButton(favorites, chats);
    await profile.press('Enter');
    await expectSelectedButton(profile, chats);
  }
});

test('the wide profile menu highlights the detail on screen and clears the highlight on back', async ({
  page,
}) => {
  const panel = await openPanel(page, 760);
  const list = panel.locator('.dshc-im-section-nav');
  const main = panel.locator('.dshc-im-main');
  await panel.getByRole('button', { name: 'My profile' }).press('Enter');
  const manage = list.getByRole('button', { name: 'Manage node' });
  const folders = list.getByRole('button', { name: 'Chat folders' });
  await expect(list.locator('[aria-current]')).toHaveCount(0);
  await manage.press('Enter');
  await expect(main.getByRole('heading', { name: 'Manage node' })).toBeVisible();
  await expectSelectedButton(manage, folders);
  await panel.getByRole('button', { name: /View solutions/u }).press('Enter');
  await expect(list.locator('[aria-current]')).toHaveCount(0);
  await main.getByRole('button', { name: 'Back', exact: true }).press('Enter');
  await expectSelectedButton(manage, folders);
  await folders.press('Enter');
  await main.getByRole('button', { name: 'Add folder' }).press('Enter');
  await expect(main.getByRole('banner').getByRole('heading', { name: 'New folder' })).toBeVisible();
  await expectSelectedButton(folders, manage);
  await main.getByRole('button', { name: 'Back', exact: true }).press('Enter');
  await expect(main.getByRole('heading', { name: 'Chat folders' })).toBeVisible();
  await expectSelectedButton(folders, manage);
  await main.getByRole('button', { name: 'Back', exact: true }).press('Enter');
  await expect(list.locator('[aria-current]')).toHaveCount(0);
});

test('the wide chat sidebar highlights the open community or conversation', async ({ page }) => {
  const panel = await openPanel(page, 760);
  const list = panel.locator('.dshc-im-section-nav');
  const main = panel.locator('.dshc-im-main');
  const back = main.getByRole('button', { name: 'Back', exact: true });
  const community = page.getByRole('button', { name: /^独立开发者社区/u });
  const channel = page.getByRole('button', { name: /^社区公告/u });
  const communityRow = list.locator('.dshc-im-chatrow').filter({ has: community });
  const channelRow = list.locator('.dshc-im-chatrow').filter({ has: channel });
  const nav = panel.getByRole('navigation', { name: 'Main navigation' });
  const { backgroundColor, color } = await nav
    .getByRole('button', { name: 'Chats', exact: true })
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { backgroundColor: style.backgroundColor, color: style.color };
    });

  await communityRow.getByRole('button', { name: 'Expand community' }).press('Enter');
  await expect(channelRow.locator(channel)).toBeVisible();
  await expect(communityRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await communityRow.locator(community).press('Enter');
  await expect(communityRow.locator(community)).toHaveAttribute('aria-current', 'page');
  await expect(communityRow).toHaveCSS('background-color', backgroundColor);
  await expect(communityRow.locator('.dshc-im-chatrow__title')).toHaveCSS('color', color);

  await main.getByRole('button', { name: /^社区公告/u }).press('Enter');
  await expect(channelRow.locator(channel)).toHaveAttribute('aria-current', 'page');
  await expect(channelRow).toHaveCSS('background-color', backgroundColor);
  await expect(channelRow.locator('.dshc-im-chatrow__title')).toHaveCSS('color', color);
  await expect(communityRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  await back.press('Enter');
  await expect(communityRow).toHaveCSS('background-color', backgroundColor);
  await expect(channelRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await back.press('Enter');
  await expect(list.locator('[aria-current]')).toHaveCount(0);
  await expect(communityRow).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('community rows have even insets in the chat list and split sidebar', async ({ page }) => {
  const panel = await openPanel(page, 390);
  const row = panel.locator('.dshc-im-chatrow--community').filter({ hasText: '独立开发者社区' });
  for (const width of [220, 390, 760]) {
    await setWidth(page, width);
    const bounds = await row.boundingBox();
    const avatar = await row.locator('.dshc-im-avatar').boundingBox();
    const body = await row.locator('.dshc-im-chatrow__body').boundingBox();
    const chevron = await row.getByRole('button', { name: 'Expand community' }).boundingBox();
    const content = [avatar, body, chevron];
    const insets = [
      avatar.x - bounds.x,
      bounds.x + bounds.width - chevron.x - chevron.width,
      Math.min(...content.map((box) => box.y)) - bounds.y,
      bounds.y + bounds.height - Math.max(...content.map((box) => box.y + box.height)),
    ];
    for (const inset of insets) expect(inset).toBeCloseTo(8);
    expect(bounds.height).toBeLessThan(70);
  }
});

test('the shipped panel switches above 500 CSS pixels and preserves the open chat', async ({
  page,
}) => {
  const panel = await openPanel(page, 500);
  const nav = panel.getByRole('navigation', { name: 'Main navigation' });
  const list = panel.locator('.dshc-im-section-nav');
  const main = panel.locator('.dshc-im-main');
  const separator = panel.getByRole('separator', { name: 'Resize section navigation' });
  const saved = list.getByRole('button', { name: /^Saved Messages/u });

  await expect(panel).toHaveCSS('width', '500px');
  await expect(nav).toHaveCSS('position', 'absolute');
  await expect(separator).toBeHidden();

  await setWidth(page, 500.5);
  await expect(separator).toBeVisible();
  await expect(nav).toBeVisible();
  await nav.getByRole('button', { name: 'Favorites' }).click();
  await saved.click();
  const composer = main.getByRole('textbox', { name: 'Write a message' });
  await expect(composer).toBeVisible();
  await expect(saved).toHaveAttribute('aria-current', 'page');
  await composer.fill('Keep this draft when the panel resizes');
  const railBox = await nav.boundingBox();
  const listBox = await list.boundingBox();
  const mainBox = await main.boundingBox();
  const panelBox = await panel.boundingBox();
  expect(railBox.x).toBeCloseTo(panelBox.x);
  expect(listBox.x).toBeGreaterThanOrEqual(railBox.x + railBox.width);
  expect(mainBox.x).toBeGreaterThanOrEqual(listBox.x + listBox.width);
  expect(mainBox.x + mainBox.width).toBeCloseTo(panelBox.x + panelBox.width);

  await setWidth(page, 500);
  await expect(nav).toBeHidden();
  await expect(list).toBeHidden();
  await expect(composer).toHaveText('Keep this draft when the panel resizes');
  await expect(main).toHaveCSS('width', '500px');

  await setWidth(page, 760);
  await expect(nav).toBeVisible();
  await expect(saved).toBeVisible();
  await expect(composer).toHaveText('Keep this draft when the panel resizes');
  expect((await nav.boundingBox()).width).toBeCloseTo(railBox.width);

  await nav.getByRole('button', { name: 'Members' }).click();
  await expect(list.getByRole('heading', { name: 'Members', exact: true })).toHaveCount(0);
  await expect(
    list.getByRole('banner').getByRole('searchbox', { name: 'Search members' }),
  ).toBeVisible();
  await expect(saved).toHaveCount(0);
  await nav.getByRole('button', { name: 'Favorites' }).click();
  const categories = list.getByRole('radiogroup', { name: 'Favorite categories' });
  await expect(categories).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Favorites', exact: true })).toHaveCount(0);
  await list.getByRole('button', { name: /^Saved Messages/u }).click();
  await expect(composer).toBeVisible();
  await expect(categories).toBeVisible();

  await nav.getByRole('button', { name: 'My profile' }).click();
  const about = list.getByRole('button', { name: /^About\b/u });
  await expect(list.getByRole('heading', { name: 'My profile', exact: true })).toHaveCount(0);
  await about.click();
  await expect(main.getByRole('heading', { name: 'About' })).toBeVisible();
  await expect(about).toBeVisible();
});

test('favorites reopen saved messages, communities, channels, groups and users after a reload', async ({
  page,
}) => {
  const panel = await openPanel(page, 760);
  const list = panel.locator('.dshc-im-section-nav');
  const main = panel.locator('.dshc-im-main');
  const nav = panel.getByRole('navigation', { name: 'Main navigation' });
  const back = main.getByRole('button', { name: 'Back', exact: true });
  const dialog = panel.getByRole('dialog');

  await expect(list.getByRole('button', { name: 'Saved Messages', exact: true })).toHaveCount(0);
  await list.getByRole('button', { name: /^独立开发者社区/u }).click();
  const communityStar = main.getByRole('button', { name: 'Favorite 独立开发者社区' });
  await expect(communityStar).toHaveAttribute('aria-pressed', 'false');
  await communityStar.click();
  await expect(communityStar).toHaveAttribute('aria-pressed', 'true');

  await main.getByRole('button', { name: /^社区公告/u }).click();
  await main.getByRole('button', { name: 'More', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add to favorites', exact: true }).click();
  const text = '维护通知：本周四 10:00–10:15 服务维护，社区站点可能短暂不可用。';
  await main
    .getByRole('group', { name: 'Message actions' })
    .filter({ hasText: text })
    .click({ button: 'right' });
  await dialog.getByRole('button', { name: 'Save message', exact: true }).click();
  await expect(panel.getByText('Message saved', { exact: true })).toBeVisible();
  await back.click();

  await main.getByRole('button', { name: /^综合讨论/u }).click();
  await main
    .getByRole('banner')
    .getByRole('button', { name: /^综合讨论/u })
    .click();
  const groupStar = main.getByRole('button', { name: 'Favorite 综合讨论' });
  await groupStar.click();
  await expect(groupStar).toHaveAttribute('aria-pressed', 'true');
  await back.click();
  await back.click();

  await main.getByRole('button', { name: 'Members', exact: true }).click();
  await main.getByRole('button', { name: /^沈亦/u }).click();
  const userStar = main.getByRole('button', { name: 'Favorite 沈亦' });
  await userStar.click();
  await expect(userStar).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await nav.getByRole('button', { name: 'Favorites', exact: true }).click();
  const categories = list.getByRole('radiogroup', { name: 'Favorite categories' });
  await expect(categories.getByRole('radio', { name: 'Messages' })).toBeChecked();
  await list.getByRole('button', { name: text, exact: true }).click();
  await expect(main.getByRole('heading', { name: 'Saved Messages' })).toBeVisible();
  await expect(main.getByText(text, { exact: true })).toBeVisible();

  for (const [category, title] of [
    ['Communities', '独立开发者社区'],
    ['Channels', '社区公告'],
    ['Groups', '综合讨论'],
    ['Users', '沈亦'],
  ]) {
    await categories.getByRole('radio', { name: category, exact: true }).check();
    await list.getByRole('button', { name: title, exact: true }).click();
    await expect(main).toContainText(title);
    if (category === 'Channels') {
      await main.getByRole('button', { name: 'More', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Remove from favorites' })).toBeEnabled();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    }
  }
  await expect(userStar).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: 'Remove 沈亦 from favorites' }).click();
  await expect(list.getByText('No favorite users')).toBeVisible();
  await expect(userStar).toHaveAttribute('aria-pressed', 'false');
});

test('pointer and keyboard resizing obey the sidebar limits', async ({ page }) => {
  const panel = await openPanel(page, 560);
  const sidebar = panel.locator('.dshc-im-section-nav');
  const main = panel.locator('.dshc-im-main');
  const separator = panel.getByRole('separator', { name: 'Resize section navigation' });
  await expect(separator).toBeVisible();
  await expect(separator).toHaveAttribute('aria-orientation', 'vertical');
  const sidebarBox = await sidebar.boundingBox();
  const sidebarContent = await sidebar.locator('.dshc-im-screen').boundingBox();
  const separatorBox = await separator.boundingBox();
  const boundary = sidebarBox.x + sidebarBox.width;
  expect(sidebarContent.width).toBeCloseTo(sidebarBox.width);
  expect(separatorBox.x + separatorBox.width / 2).toBeCloseTo(boundary);
  expect((await main.boundingBox()).x).toBeCloseTo(boundary);
  const line = await separator.evaluate((handle) => {
    const style = getComputedStyle(handle, '::before');
    return { left: parseFloat(style.left), width: parseFloat(style.borderLeftWidth) };
  });
  expect(line.width).toBe(1);
  expect(line.left + line.width / 2).toBeCloseTo(separatorBox.width / 2);

  await panel.getByRole('button', { name: 'Favorites', exact: true }).click();
  await sidebar.getByRole('button', { name: /^Saved Messages/u }).click();
  await expect(panel.getByRole('textbox', { name: 'Write a message' })).toBeVisible();
  const mainContent = main.locator('.dshc-im-screen');
  await expect.poll(async () => (await mainContent.boundingBox()).x).toBeCloseTo(boundary);
  expect((await mainContent.boundingBox()).width).toBeCloseTo((await main.boundingBox()).width);
  await separator.hover({ position: { x: 1, y: 5 } });
  await separator.hover({ position: { x: separatorBox.width - 1, y: 5 } });

  await dragSeparator(page, separator, 1_100);
  await expect(sidebar).toHaveCSS('width', '280px');
  await expect(separator).toHaveAttribute('aria-valuenow', '280');
  expect(sidebarBox.width).toBeLessThan(280);

  await separator.press('ArrowLeft');
  await expect.poll(async () => (await sidebar.boundingBox()).width).toBeLessThan(280);
  await separator.press('ArrowRight');
  await expect(sidebar).toHaveCSS('width', '280px');

  await setWidth(page, 760);
  await dragSeparator(page, separator, 1_100);
  await expect(sidebar).toHaveCSS('width', '320px');
  await setWidth(page, 550);
  await expect(sidebar).toHaveCSS('width', '275px');
  await dragSeparator(page, separator, 0);
  await expect(sidebar).toHaveCSS('width', '144px');
  await separator.press('End');
  await expect(sidebar).toHaveCSS('width', '275px');
  await separator.press('Home');
  await expect(sidebar).toHaveCSS('width', '144px');

  await setWidth(page, 500);
  await expect(panel.locator('.dshc-im-section-resize')).toBeHidden();
  await expect(separator).toHaveCount(0);
});

test('the narrow floating navigation leaves the scroll area full height and its last entry usable', async ({
  page,
}) => {
  const panel = await openPanel(page, 500, 440);
  const nav = panel.getByRole('navigation', { name: 'Main navigation' });
  const shell = panel.locator('.dshc-im-shell');
  const list = panel.locator('.dshc-im-section-nav');
  const scroll = list.locator('.dshc-im-screen__scroll');

  await nav.getByRole('button', { name: 'My profile' }).click();
  await expect(nav).toHaveCSS('position', 'absolute');
  const shellBox = await shell.boundingBox();
  const scrollBox = await scroll.boundingBox();
  const navBox = await nav.boundingBox();
  expect(scrollBox.y + scrollBox.height).toBeCloseTo(shellBox.y + shellBox.height);
  expect(navBox.y).toBeLessThan(scrollBox.y + scrollBox.height);

  const about = list.getByRole('button', { name: /^About\b/u });
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const aboutBox = await about.boundingBox();
  expect(aboutBox.y + aboutBox.height).toBeLessThanOrEqual(navBox.y);
  await about.click();
  await expect(panel.getByRole('heading', { name: 'About' })).toBeVisible();
});
