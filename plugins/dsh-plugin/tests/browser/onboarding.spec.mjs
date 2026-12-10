import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { serveArtifact } from './artifact-host.mjs';

const status = '/api/dsh-commons/status?imVersion=1';
const progress = async (server) => (await server.host.callJson(status)).body.onboarding.progress;

const test = base.extend({
  server: async ({ browserName }, use) => {
    const profileDir = await mkdtemp(join(tmpdir(), `dsh-commons-${browserName}-`));
    const server = await serveArtifact({ profileDir });
    try {
      await use({ ...server, profileDir });
    } finally {
      await server.close();
      await rm(profileDir, { recursive: true, force: true });
    }
  },
});

async function keyboard(page, name) {
  await page.getByRole('button', { name, exact: true }).press('Enter');
}

function guideEntry(page, help = 'Help', guide = 'Beginner guide') {
  return page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: help, exact: true }) })
    .getByRole('button', { name: guide, exact: true });
}

async function enterPractice(page) {
  await keyboard(page, '练习加入社区');
  await keyboard(page, '添加社区来源');
  const url = page.getByRole('textbox', { name: /社区索引地址/ });
  await url.fill('https://unused.example/index.json');
  await expect(page.getByRole('button', { name: '预览来源' })).toBeDisabled();
  await keyboard(page, '填入示例');
  await keyboard(page, '预览来源');
  await expect(page.getByText('花友通讯', { exact: true })).toBeVisible();
  await keyboard(page, '确认订阅');
  await keyboard(page, '周末花园');
  await keyboard(page, '创建站内账号');
  await expect(page.getByRole('heading', { name: '模拟站点验证' })).toBeFocused();
  await keyboard(page, '填入示例');
  await keyboard(page, '确认示例短码');
  await keyboard(page, '确认加入');
  await page.getByRole('button', { name: /花园公告/ }).press('Enter');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await keyboard(page, '去新手茶座');
  await keyboard(page, '加入群组');
  await expect(page.getByRole('textbox', { name: '发给新手茶座的练习消息' })).toBeVisible();
}

test('the shipped panel completes isolated practice and resumes before the reply', async ({
  page,
  server,
}) => {
  const externalRequests = [];
  const errors = [];
  await page.route('**/*', (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(server.origin + '/')
    )
      return route.continue();
    externalRequests.push(route.request().url());
    return route.abort();
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install();
  await page.goto(server.origin + '/?lang=zh&width=220&theme=dark');
  await enterPractice(page);
  await expect.poll(async () => (await progress(server)).practice).toBe('chat');

  const draft = page.getByRole('textbox', { name: '发给新手茶座的练习消息' });
  await draft.fill('关面板后丢弃本条练习消息');
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await page.getByRole('button', { name: '发送', exact: true }).evaluate((button) => {
    button.click();
    button.click();
  });
  await expect(page.getByText('关面板后丢弃本条练习消息', { exact: true })).toHaveCount(1);
  await expect(page.getByText('发送中…')).toBeVisible();
  await keyboard(page, '暂时离开练习');
  await expect(page.getByRole('button', { name: '继续上次练习' })).toBeFocused();
  await page.clock.runFor(1_000);
  expect((await progress(server)).practice).toBe('chat');

  await page.reload();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await keyboard(page, '继续上次练习');
  await expect(draft).toHaveValue('');
  await keyboard(page, '填入问候');
  await keyboard(page, '发送');
  await expect(page.getByText('大家好，我第一次来！', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('status').getByText('收到啦！欢迎来新手茶座。')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '练习完成', exact: true })).toBeVisible();
  await expect(page.getByText('下一条发在真实群里的消息，群成员能看到。')).toBeVisible();
  await expect.poll(async () => (await progress(server)).practice).toBe('complete');

  const writes = server.calls.filter(({ method }) => method === 'POST');
  expect(writes.every(({ url }) => url === '/api/dsh-commons/onboarding')).toBe(true);
  expect(writes.filter(({ rawBody }) => JSON.parse(rawBody).step === 'complete')).toHaveLength(1);
  expect(
    await readFile(join(server.profileDir, 'dsh-commons-onboarding.json'), 'utf8'),
  ).not.toContain('练习消息');
  expect(server.host.credentials.values.size).toBe(0);
  expect(externalRequests).toEqual([]);
  expect(errors).toEqual([]);
  await keyboard(page, '去加入真实社区');
  await keyboard(page, '发现与加入');
  await expect(page.getByRole('button', { name: /粘贴邀请链接/ })).toBeVisible();
});

test('skips the card across refresh and opens the guide from Help with or without a target', async ({
  page,
  server,
}) => {
  await page.goto(server.origin + '/?target=archive');
  await expect(page.getByRole('button', { name: 'Discover & join', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practice joining a community' })).toHaveCount(0);
  await keyboard(page, 'Discover & join');
  await expect(page.getByRole('button', { name: /Paste an invitation link/ })).toBeVisible();
  await keyboard(page, 'Back');
  await keyboard(page, 'My profile');
  await guideEntry(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'Beginner guide' })).toBeFocused();
  await keyboard(page, 'Back');
  await expect(guideEntry(page)).toBeFocused();

  await page.goto(server.origin);
  await keyboard(page, 'Skip for now');
  await expect(
    page.getByRole('button', { name: 'Search chats and recent messages' }),
  ).toBeFocused();
  await expect.poll(async () => (await progress(server)).skipped).toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Discover & join', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Practice joining a community' })).toHaveCount(0);
  await keyboard(page, 'My profile');
  await guideEntry(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Practice joining a community' })).toBeVisible();
});

test('Help replays completed practice and discards an unfinished replay', async ({
  page,
  server,
}) => {
  await server.host.callJson('/api/dsh-commons/onboarding', {
    method: 'POST',
    body: { action: 'practice', step: 'complete' },
  });
  const saved = await progress(server);
  expect(saved.practice).toBe('complete');

  await page.clock.install();
  await page.goto(server.origin + '/?lang=zh');
  await keyboard(page, '我的');
  const entry = guideEntry(page, '帮助', '新手引导');
  await entry.press('Enter');
  await enterPractice(page);
  const draft = page.getByRole('textbox', { name: '发给新手茶座的练习消息' });
  await draft.fill('退出后清除这条消息');
  await page.clock.pauseAt(new Date(Date.now() + 100));
  await keyboard(page, '发送');
  await expect(page.getByText('发送中…')).toBeVisible();
  await keyboard(page, '暂时离开练习');
  await expect(entry).toBeFocused();
  await page.clock.runFor(1_000);

  await entry.press('Enter');
  await enterPractice(page);
  await expect(draft).toHaveValue('');
  await expect(page.getByText('退出后清除这条消息')).toHaveCount(0);
  await keyboard(page, '填入问候');
  await keyboard(page, '发送');
  await page.clock.runFor(1_000);
  await expect(page.getByText('收到啦！欢迎来新手茶座。')).toBeVisible();
  await keyboard(page, '结束');
  await expect(entry).toBeFocused();

  await entry.press('Enter');
  await expect(page.getByRole('button', { name: '练习加入社区' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  expect(await progress(server)).toEqual(saved);
  expect(server.calls.filter(({ method }) => method === 'POST')).toEqual([]);
});

test('practice continues if the browser loses its connection to profile storage', async ({
  page,
  server,
}) => {
  await page.goto(server.origin + '/?lang=zh');
  await enterPractice(page);
  await expect.poll(async () => (await progress(server)).practice).toBe('chat');
  await page.context().setOffline(true);
  await keyboard(page, '填入问候');
  await keyboard(page, '发送');
  await expect(page.getByText('收到啦！欢迎来新手茶座。')).toBeVisible();
  await expect(page.getByText(/进度无法保存/)).toBeVisible();
  await keyboard(page, '结束');
  await keyboard(page, '我的');
  await guideEntry(page, '帮助', '新手引导').press('Enter');
  await expect(page.getByRole('button', { name: '练习加入社区' })).toBeVisible();
  expect((await progress(server)).practice).toBe('chat');
});

test('the demo stays local and the live guide resumes at the manually checked step', async ({
  page,
  server,
}) => {
  await page.goto(server.origin);
  await keyboard(page, 'Learn to host a community');
  await keyboard(page, 'Walk through a demo');
  await keyboard(page, 'Next demo step');
  await expect(page.getByText('Site ready', { exact: true })).toBeVisible();
  await keyboard(page, 'Next demo step');
  await expect(page.getByText('Your service package is visible')).toBeVisible();
  await keyboard(page, 'Next demo step');
  await keyboard(page, 'Next demo step');
  await expect(page.getByText('Root administrator', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Root administrators can manage communities they have joined', { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('You are the root administrator', { exact: true })).toHaveCount(0);
  await keyboard(page, 'Work on my computer');
  await expect(page.getByText('docker compose version', { exact: true })).toBeVisible();
  await page
    .context()
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.origin });
  await page
    .locator('.dshc-im-guide__command')
    .filter({ hasText: 'node --version' })
    .getByRole('button')
    .press('Enter');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('node --version');
  await keyboard(page, 'My tools are ready');
  await expect(
    page.getByRole('link', { name: 'Open or retry the readiness page' }),
  ).toHaveAttribute('href', 'http://localhost:18090/v1/community/ready');
  await page.getByText('If the site is still starting').click();
  const output = page.getByRole('textbox', { name: /Paste the readiness result/ });
  await output.fill('{"status":"not_ready","database":"ok","matrix":"error","media":"ok"}');
  await expect(page.getByRole('listitem').filter({ hasText: 'matrix · Waiting' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I saw the ready result' })).toBeDisabled();
  await output.fill('{"status":"ready","database":"ok","matrix":"ok","media":"ok"}');
  await keyboard(page, 'I saw the ready result');
  await expect(page.getByText('Readiness compared by you in the browser')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await expect.poll(async () => (await progress(server)).hosting).toBe('package');
  await page.reload();
  await keyboard(page, 'Resume hosting guide');
  await expect(
    page.getByRole('heading', { name: 'Open your first service package' }),
  ).toBeVisible();
  const writes = server.calls.filter(({ method }) => method === 'POST');
  expect(writes.every(({ url }) => url === '/api/dsh-commons/onboarding')).toBe(true);
});

test('leaving the hosting replay clears its inputs and cancels its status check', async ({
  page,
  server,
}) => {
  await page.goto(server.origin);
  await keyboard(page, 'My profile');
  const entry = guideEntry(page);
  await entry.press('Enter');
  await keyboard(page, 'Learn to host a community');
  await keyboard(page, 'Work on my computer');
  await keyboard(page, 'My tools are ready');

  const address = page.getByRole('textbox', { name: 'Community site address' });
  const packageId = page.getByRole('textbox', { name: 'Package ID returned by the terminal' });
  const ready = page.getByText('Readiness compared by you in the browser');
  await address.fill('https://commons.example');
  await keyboard(page, 'I saw the ready result');
  await packageId.fill('8ddc2d97-ce48-46a2-9e89-992bddfafe38');
  await keyboard(page, 'Plugin settings');
  await keyboard(page, 'Back');
  await expect(packageId).toHaveValue('8ddc2d97-ce48-46a2-9e89-992bddfafe38');
  await expect(ready).toBeVisible();

  const statusUrl = server.origin + '/api/dsh-commons/status?imVersion=1&health=cached';
  const refresh = page.getByRole('button', { name: 'Refresh site and account data' });
  await expect(refresh).toBeEnabled();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(
    statusUrl,
    async (route) => {
      started.resolve();
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const cancelled = page.waitForEvent('requestfailed', (request) => request.url() === statusUrl);
  try {
    await refresh.press('Enter');
    await started.promise;
    await keyboard(page, 'Leave guide for now');
    expect((await cancelled).failure()?.errorText).toBe('net::ERR_ABORTED');
  } finally {
    release.resolve();
  }
  await expect(entry).toBeFocused();
  await keyboard(page, 'Chats');
  await expect(page.getByRole('button', { name: 'Practice joining a community' })).toBeVisible();

  await keyboard(page, 'My profile');
  await entry.press('Enter');
  await keyboard(page, 'Learn to host a community');
  await keyboard(page, 'Work on my computer');
  await keyboard(page, 'My tools are ready');
  await expect(address).toHaveValue('http://localhost:18090');
  await keyboard(page, 'I saw the ready result');
  await expect(packageId).toHaveValue('');
  await keyboard(page, 'Leave guide for now');
  await expect(entry).toBeFocused();
});
