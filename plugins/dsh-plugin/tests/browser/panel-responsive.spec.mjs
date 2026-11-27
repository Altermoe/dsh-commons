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
  await expect(panel.getByRole('button', { name: /^Saved Messages/u })).toBeVisible();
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
  await expect(composer).toHaveValue('Keep this draft when the panel resizes');
  await expect(main).toHaveCSS('width', '500px');

  await setWidth(page, 760);
  await expect(nav).toBeVisible();
  await expect(saved).toBeVisible();
  await expect(composer).toHaveValue('Keep this draft when the panel resizes');
  expect((await nav.boundingBox()).width).toBeCloseTo(railBox.width);

  await nav.getByRole('button', { name: 'Members' }).click();
  await expect(list.getByRole('heading', { name: 'Members' })).toBeVisible();
  await list.getByRole('button', { name: /^Saved Messages/u }).click();
  await expect(composer).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Members' })).toBeVisible();

  await nav.getByRole('button', { name: 'My profile' }).click();
  await expect(list.getByRole('heading', { name: 'My profile' })).toBeVisible();
  await list.getByRole('button', { name: /^About\b/u }).click();
  await expect(main.getByRole('heading', { name: 'About' })).toBeVisible();
  await expect(list.getByRole('heading', { name: 'My profile' })).toBeVisible();
});

test('pointer and keyboard resizing obey the sidebar limits', async ({ page }) => {
  const panel = await openPanel(page, 560);
  const sidebar = panel.locator('.dshc-im-section-nav');
  const separator = panel.getByRole('separator', { name: 'Resize section navigation' });
  await expect(separator).toBeVisible();
  await expect(separator).toHaveAttribute('aria-orientation', 'vertical');
  const initialWidth = (await sidebar.boundingBox()).width;

  await dragSeparator(page, separator, 1_100);
  await expect(sidebar).toHaveCSS('width', '280px');
  await expect(separator).toHaveAttribute('aria-valuenow', '280');
  expect(initialWidth).toBeLessThan(280);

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
