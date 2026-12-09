import { expect, test } from '@playwright/test';

test.use({ offline: true });

async function openPreview(
  page,
  { theme = 'light', lang = 'en', frame = 390, scene = 'ready' } = {},
) {
  const url = new URL('../../preview/index.html', import.meta.url);
  url.search = new URLSearchParams({ scene, theme, lang, frame, height: 844 }).toString();
  await page.goto(url.href);
  return page.locator('.dshc-root');
}

function rgba(color) {
  if (color.startsWith('color(srgb ')) {
    const [r, g, b, a = 1] = color
      .slice(11, -1)
      .split(/\s*\/\s*|\s+/)
      .map(Number);
    return [r, g, b, a];
  }
  const [r, g, b, a = 1] = color
    .match(/^rgba?\((.+)\)$/u)[1]
    .split(',')
    .map(Number);
  return [r / 255, g / 255, b / 255, a];
}

function composite(foreground, background) {
  const uncovered = background[3] * (1 - foreground[3]);
  const alpha = foreground[3] + uncovered;
  if (alpha === 0) return [0, 0, 0, 0];
  return [
    ...foreground.slice(0, 3).map((channel, index) => {
      return (channel * foreground[3] + background[index] * uncovered) / alpha;
    }),
    alpha,
  ];
}

function luminance(color) {
  const [r, g, b] = color
    .slice(0, 3)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

async function contrast(locator, { pseudo, focus = false } = {}) {
  const { foreground, surfaces } = await locator.evaluate(
    (element, { pseudo, focus }) => {
      const style = getComputedStyle(element, pseudo);
      const surfaces = [];
      for (let node = element; node; node = node.parentElement) {
        surfaces.push(getComputedStyle(node).backgroundColor);
      }
      return { foreground: focus ? style.outlineColor : style.color, surfaces };
    },
    { pseudo, focus },
  );
  const background = surfaces.map(rgba).reduce(composite);
  expect(background[3], 'opaque panel behind the control').toBe(1);
  const textLuminance = luminance(composite(rgba(foreground), background));
  const backgroundLuminance = luminance(background);
  return {
    ratio:
      (Math.max(textLuminance, backgroundLuminance) + 0.05) /
      (Math.min(textLuminance, backgroundLuminance) + 0.05),
    foreground,
    background: background.slice(0, 3).map((channel) => channel * 255),
  };
}

async function textContrast(locator, pseudo) {
  const colors = await contrast(locator, { pseudo });
  expect(colors.ratio, JSON.stringify(colors)).toBeGreaterThanOrEqual(4.5);
  return colors;
}

async function focusContrast(locator) {
  await expect(locator).toHaveCSS('outline-style', 'solid');
  await expect(locator).toHaveCSS('outline-width', '2px');
  await expect(locator).toHaveCSS('outline-offset', '-2px');
  const colors = await contrast(locator, { focus: true });
  expect(colors.ratio, JSON.stringify(colors)).toBeGreaterThanOrEqual(3);
  return colors;
}

async function controlContrast(page, control) {
  await page.mouse.move(0, 0);
  const normal = await textContrast(control);
  const focused = await focusContrast(control);
  await control.hover();
  const hover = await textContrast(control);
  const focusAndHover = await focusContrast(control);
  await page.mouse.down();
  try {
    const active = await textContrast(control);
    expect(hover.background).not.toEqual(normal.background);
    expect(active.background).not.toEqual(hover.background);
    return { normal, focused, hover, focusAndHover, active };
  } finally {
    // Release outside the control so a color sample doesn't submit a form.
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
}

for (const theme of ['light', 'dark']) {
  test(`P0 controls keep readable colors in ${theme} theme`, async ({ page }, testInfo) => {
    const panel = await openPreview(page, { theme });
    const search = panel.getByRole('button', { name: /^Search (?:chats|messages)/ });
    const more = panel.getByRole('button', { name: 'More', exact: true });
    const folders = panel.getByRole('radiogroup', { name: 'Chat folders' });
    const allChats = folders.getByRole('radio', { name: /^All chats/ });
    const chip = allChats.locator('xpath=..');
    await expect(allChats).toBeChecked();

    await search.focus();
    await page.keyboard.press('Tab');
    await expect(more).toBeFocused();
    const moreFocus = await focusContrast(more);
    await page.keyboard.press('Shift+Tab');
    await expect(search).toBeFocused();
    const searchEntry = await controlContrast(page, search);

    await more.focus();
    await page.keyboard.press('Tab');
    await expect(allChats).toBeFocused();
    const filter = await controlContrast(page, chip);
    const badge = await textContrast(chip.locator('.dshc-im-chip__badge'));
    await expect(chip.locator('.dshc-im-chip__label')).toHaveCSS(
      'text-decoration-line',
      'underline',
    );

    await search.click();
    const input = panel.getByRole('searchbox', { name: 'Search' });
    await expect(input).toBeFocused();
    const placeholder = await textContrast(input, '::placeholder');
    const searchFocus = await focusContrast(input.locator('xpath=..'));
    await input.press('Escape');

    await panel.getByRole('button', { name: 'Favorites', exact: true }).click();
    await panel.getByRole('button', { name: /^Saved Messages/ }).click();
    const editor = panel.getByRole('textbox', { name: 'Write a message' });
    await editor.focus();
    await expect(editor).toHaveCSS('content', '"Write a message"', { pseudo: 'before' });
    const editorPlaceholder = await textContrast(editor, '::before');
    const editorFocus = await focusContrast(panel.locator('.dshc-im-composer__bar'));
    await editor.press('Escape');

    await panel.getByRole('button', { name: 'My profile', exact: true }).click();
    await panel.getByRole('button', { name: /^Run a capability/ }).click();
    const capability = panel.getByRole('combobox', { name: 'Capability', exact: true });
    await capability.selectOption({ index: 1 });
    const send = panel.getByRole('button', { name: 'Send request', exact: true });
    await panel.getByText('Advanced request options', { exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(send).toBeFocused();
    const sendRequest = await controlContrast(page, send);

    await testInfo.attach('contrast', {
      body: JSON.stringify({
        moreFocus,
        searchEntry,
        filter,
        badge,
        placeholder,
        searchFocus,
        editorPlaceholder,
        editorFocus,
        sendRequest,
      }),
      contentType: 'application/json',
    });
  });
}

test('chat folders use native arrow selection and one tab stop at 220px', async ({ page }) => {
  const panel = await openPreview(page, { frame: 220, lang: 'zh' });
  const folders = panel.getByRole('radiogroup', { name: '聊天文件夹' });
  const all = folders.getByRole('radio', { name: /^全部聊天/ });
  const unread = folders.getByRole('radio', { name: /^未读/ });
  const readCommunity = panel.getByRole('button', { name: /^AI 工具实验室/ });
  await expect(readCommunity).toBeVisible();
  await all.focus();
  await page.keyboard.press('ArrowRight');
  await expect(unread).toBeFocused();
  await expect(unread).toBeChecked();
  await expect(all).not.toBeChecked();
  await expect(readCommunity).toHaveCount(0);
  await focusContrast(unread.locator('xpath=..'));
  const bounds = await folders.boundingBox();
  const selected = await unread.boundingBox();
  expect(selected.x).toBeGreaterThanOrEqual(bounds.x - 1);
  expect(selected.x + selected.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);

  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: '管理文件夹' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(unread).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(all).toBeChecked();
  await expect(readCommunity).toBeVisible();

  await expect(panel.getByRole('button', { name: /^收藏夹/ })).toHaveCount(0);
  await panel.getByRole('button', { name: '收藏', exact: true }).press('Enter');
  const categories = panel.getByRole('radiogroup', { name: '收藏分类' });
  const messages = categories.getByRole('radio', { name: '消息' });
  await expect(messages).toBeChecked();
  await messages.focus();
  for (const name of ['社区', '频道', '群组', '用户']) {
    await page.keyboard.press('ArrowRight');
    const category = categories.getByRole('radio', { name, exact: true });
    await expect(category).toBeFocused();
    await expect(category).toBeChecked();
    await expect(panel.getByText(`暂无收藏的${name}`, { exact: true })).toBeVisible();
  }

  await panel.getByRole('button', { name: '聊天', exact: true }).click();

  await panel.getByRole('button', { name: '搜索会话和近期消息', exact: true }).click();
  const search = panel.getByRole('searchbox', { name: '搜索' });
  await search.fill('找不到的会话');
  const clear = panel.getByRole('button', { name: '清除搜索', exact: true });
  await clear.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(panel.getByRole('button', { name: '返回', exact: true })).toBeVisible();
});

test('More loops through enabled actions and returns focus on close', async ({ page }) => {
  const panel = await openPreview(page);
  const more = panel.getByRole('button', { name: 'More', exact: true });
  const dialog = panel.getByRole('dialog', { name: 'Commons' });
  const archived = dialog.getByRole('button', { name: /^Archived chats/ });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  const devTools = await page.context().newCDPSession(page);
  const navigationIsExposed = async () => {
    const { nodes } = await devTools.send('Accessibility.getFullAXTree');
    return nodes.some(
      (node) =>
        !node.ignored &&
        node.role?.value === 'navigation' &&
        node.name?.value === 'Main navigation',
    );
  };
  await expect(panel.getByRole('button', { name: 'Favorites', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Discover & join', exact: true })).toHaveCount(0);
  expect(await navigationIsExposed()).toBe(true);
  await more.press('Enter');
  await expect(archived).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Mark all as read' })).toBeEnabled();
  expect(await navigationIsExposed()).toBe(false);
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(archived).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
  expect(await navigationIsExposed()).toBe(true);

  await more.press('Space');
  await cancel.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();

  await more.press('Enter');
  await archived.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Archived chats' })).toBeFocused();
});

test('opening discovery from More works after joining a community', async ({ page }) => {
  const panel = await openPreview(page);
  await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  await panel.getByRole('button', { name: 'More', exact: true }).press('Enter');
  await panel
    .getByRole('dialog', { name: 'Commons' })
    .getByRole('button', { name: 'Discover & join', exact: true })
    .press('Enter');
  await expect(panel.getByRole('heading', { name: 'Discover & join', exact: true })).toBeFocused();
});

test('the discovery button is centered in the empty chat list', async ({ page }) => {
  const panel = await openPreview(page, { scene: 'empty', frame: 220, lang: 'zh' });
  const discover = panel.getByRole('button', { name: '发现与加入', exact: true });
  await expect(discover).toBeVisible();
  await expect(panel.getByRole('region', { name: '能力频道' })).toHaveCount(0);
  const list = await panel.locator('.dshc-im-chats').boundingBox();
  const folders = await panel.locator('.dshc-im-folderbar').boundingBox();
  const button = await discover.boundingBox();
  const emptyTop = folders.y + folders.height;
  const emptyBottom = list.y + list.height;
  expect(Math.abs(button.x + button.width / 2 - (list.x + list.width / 2))).toBeLessThan(4);
  expect(Math.abs(button.y + button.height / 2 - (emptyTop + emptyBottom) / 2)).toBeLessThan(4);

  await discover.press('Enter');
  await expect(panel.getByRole('heading', { name: '发现与加入', exact: true })).toBeVisible();
});

test('Escape and radio selection are isolated between two mounted panels', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 980 });
  const panels = await openPreview(page);
  await expect(panels.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  await page.evaluate(() => {
    const root = document.getElementById('root');
    const sibling = document.createElement('div');
    document.body.style.display = 'flex';
    root.style.width = '50%';
    sibling.style.width = '50%';
    root.after(sibling);
    window.DshcPreview.mountPreview(sibling);
  });
  await expect(panels).toHaveCount(2);
  const first = panels.nth(0);
  const second = panels.nth(1);
  await expect(second.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  const firstAll = first.getByRole('radio', { name: /^All chats/ });
  const secondAll = second.getByRole('radio', { name: /^All chats/ });
  await expect(secondAll).toBeChecked();
  await firstAll.press('ArrowRight');
  await expect(first.getByRole('radio', { name: /^Unread/ })).toBeChecked();
  await expect(secondAll).toBeChecked();

  const firstMore = first.getByRole('button', { name: 'More', exact: true });
  const secondMore = second.getByRole('button', { name: 'More', exact: true });
  await firstMore.press('Enter');
  await secondMore.press('Enter');
  await expect(first.getByRole('dialog')).toBeVisible();
  await expect(second.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(secondMore).toBeFocused();
  await expect(second.getByRole('dialog')).toHaveCount(0);
  await expect(first.getByRole('dialog')).toBeVisible();
  await first.getByRole('button', { name: 'Cancel', exact: true }).press('Escape');
  await expect(firstMore).toBeFocused();
  await expect(first.getByRole('dialog')).toHaveCount(0);
});

test('selected shape and keyboard focus survive forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const panel = await openPreview(page);
  await expect(panel.getByRole('button', { name: /^独立开发者社区/u })).toBeVisible();
  const all = panel.getByRole('radio', { name: /^All chats/ });
  const chip = all.locator('xpath=..');
  await all.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(all).toBeChecked();
  await expect(all).toBeFocused();
  await expect(chip.locator('.dshc-im-chip__label')).toHaveCSS('text-decoration-line', 'underline');
  await focusContrast(chip);
  await panel.getByRole('button', { name: 'More', exact: true }).press('Enter');
  const dialog = panel.getByRole('dialog');
  await expect(dialog).toHaveCSS('animation-duration', '1e-05s');
  await expect(dialog.getByRole('button', { name: /^Archived chats/ })).toBeFocused();
});
