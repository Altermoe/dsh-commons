import { expect, test } from '@playwright/test';
import { generateNodeKeyPair } from '@dsh-commons/protocol';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';

const API = '/api/dsh-commons/';

function button(scope, name) {
  return scope.getByRole('button', { name, exact: true });
}

async function openProfile(page, origin, width) {
  await page.goto(`${origin}/?width=${width}&session=preview-session`);
  const panel = page.locator('.dshc-root');
  await button(panel.getByRole('navigation', { name: 'Main navigation' }), 'My profile').click();
  return panel;
}

async function expectSettingsInset(detail, title) {
  await expect(detail.getByRole('banner').getByRole('heading', { name: title })).toBeVisible();
  const body = detail.locator('.dshc-im-settings-pane:visible');
  await expect(body).toBeVisible();
  const inset = await body.evaluate((pane) => {
    const scroll = pane.closest('.dshc-im-screen__scroll');
    return pane.firstElementChild.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
  });
  expect(inset, title).toBeGreaterThanOrEqual(8);
}

const sharedPages = [
  ['Plugin settings', 'Plugin settings'],
  ['Appearance', 'Appearance'],
  ['Chat folders', 'Chat folders'],
  ['Language', 'Language'],
  ['About', 'About'],
];

for (const { contract, width, kind, pages } of [
  {
    contract: 'v1',
    width: 760,
    kind: 'community',
    pages: [
      ['Account', 'Community accounts'],
      ['Message preview', 'Message preview'],
      ['Devices', 'Community accounts'],
      ['Edit profile', 'Edit profile'],
    ],
  },
  {
    contract: undefined,
    width: 390,
    kind: 'local',
    pages: [
      ['Account', 'Account'],
      ['Notifications', 'Notifications and sounds'],
      ['Privacy', 'Privacy and security'],
      ['Data and storage', 'Data and storage'],
      ['Devices', 'Devices'],
      ['Stickers', 'Stickers and emoji'],
      ['Edit profile', 'Edit profile'],
    ],
  },
]) {
  test(`${kind} settings have space below the header at ${width}px`, async ({ page }) => {
    const server = await serveArtifact({ withHost: false });
    try {
      const transport = createMockTransport(initialState(), { contract, delayMs: 0 });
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
      const panel = await openProfile(page, server.origin, width);
      const menu = panel.locator('.dshc-im-section-nav');
      const detail = panel.locator('.dshc-im-main');
      const back = button(detail, 'Back');
      await expect(button(menu, 'Account')).toBeVisible();
      await expect(menu.getByRole('button', { name: /^Admin token/ })).toHaveCount(0);
      for (const [entry, title] of [...sharedPages, ...pages]) {
        await button(menu, entry).click();
        await expectSettingsInset(detail, title);
        if (entry === 'Chat folders') {
          await button(detail, 'Add folder').click();
          await expectSettingsInset(detail, 'New folder');
          await back.click();
        }
        if (entry === 'Edit profile' && contract) {
          await detail.getByRole('tab', { name: 'Community profiles' }).click();
          await expectSettingsInset(detail, title);
        }
        await back.click();
      }
      if (!contract) {
        await button(menu, 'Account').click();
        for (const title of ['Profile photo', 'Passkeys']) {
          await button(detail, title).click();
          await expectSettingsInset(detail, title);
          await back.click();
        }
      }
    } finally {
      await server.close();
    }
  });
}

test('plugin settings save switch changes and preserve fields in collapsed sections', async ({
  page,
}) => {
  const { nodeId, publicKeyJwk } = await generateNodeKeyPair();
  const config = {
    community: {
      enabled: false,
      recommendedSources: ['https://index.example.test'],
      allowPrivateOrigins: ['http://127.0.0.1:18090'],
    },
    peers: [{ alias: 'neighbor', endpoint: 'https://node.example.test', nodeId, publicKeyJwk }],
    admin: { enabled: true, auth: 'iam', tokenKey: 'COMMONS_TEST_ADMIN_TOKEN' },
    tools: { autoEnable: ['neighbor/tools.read@1.0.0'] },
    limits: { timeoutMs: 12000, envelopeTtlSeconds: 32, maxOutputChars: 2048 },
  };
  const server = await serveArtifact({ config });
  try {
    // Model the Loader row and editor. The shipped client still uses the real plugin routes.
    const { ctx } = server.host;
    const entry = { options: { config } };
    const editor = {
      entries: () => [entry],
      async edit(selected, change) {
        expect(selected).toBe(entry);
        entry.options.config = change(entry.options.config);
      },
    };
    const get = ctx.get;
    ctx.fiber = { entry };
    ctx.get = (key) => (key === 'configEditor' ? editor : get(key));

    const panel = await openProfile(page, server.origin, 390);
    const detail = panel.locator('.dshc-im-main');
    await button(panel.locator('.dshc-im-section-nav'), 'Plugin settings').click();
    const community = detail.getByRole('switch', { name: 'Enable community discovery and chats' });
    await expect(community).not.toBeChecked();
    await community.press('Space');
    await expect(community).toBeChecked();

    const peerDisclosure = detail.locator('summary').filter({ hasText: 'Capability peers' });
    const peerAlias = detail.getByLabel('Node alias', { exact: true });
    await expect(peerAlias).toBeHidden();
    await peerDisclosure.press('Enter');
    await expect(peerAlias).toHaveValue('neighbor');
    await button(detail, 'Add peer').click();
    await expect(peerAlias).toHaveCount(2);
    await peerDisclosure.press('Enter');
    await button(detail, 'Save settings').click();
    await expect(peerAlias.last()).toBeVisible();
    expect(entry.options.config).toBe(config);
    await button(detail, 'Remove peer').last().click();
    await expect(peerDisclosure).toHaveText('Capability peers (1)');
    await peerDisclosure.press('Enter');
    await expect(peerAlias).toBeHidden();

    const advanced = detail.locator('summary').filter({ hasText: 'Advanced settings' });
    const timeout = detail.getByLabel('Request timeout (ms)', { exact: true });
    const admin = detail.getByRole('switch', { name: 'Enable node administration' });
    const authentication = detail.getByRole('combobox', { name: 'Admin authentication' });
    await expect(timeout).toBeHidden();
    await advanced.press('Enter');
    await expect(admin).toBeChecked();
    await admin.press('Space');
    await expect(admin).not.toBeChecked();
    await expect(authentication).toHaveValue('iam');
    await authentication.selectOption('token');
    await timeout.fill('13500');
    await advanced.press('Enter');
    await expect(timeout).toBeHidden();

    await button(detail, 'Save settings').click();
    await expect(detail.getByRole('status').filter({ hasText: 'Settings saved.' })).toBeVisible();
    await expect(button(detail, 'Save settings')).toBeEnabled();
    expect(entry.options.config).toEqual({
      ...config,
      community: { ...config.community, enabled: true },
      admin: { ...config.admin, enabled: false, auth: 'token' },
      limits: { ...config.limits, timeoutMs: 13500 },
    });
    await advanced.press('Enter');
    await expect(timeout).toHaveValue('13500');
    await expect(authentication).toHaveValue('token');
    await expect(admin).not.toBeChecked();
    await expect(community).toBeChecked();

    const tokenField = detail.getByLabel('New admin token', { exact: true });
    await expect(tokenField).toBeHidden();
    await detail
      .locator('summary')
      .filter({ hasText: /^Admin token$/u })
      .press('Enter');
    await tokenField.fill('test-only-token');
    await button(detail, 'Save token').click();
    await expect(tokenField).toBeEmpty();
    await expect(detail.getByRole('status').filter({ hasText: 'Token saved.' })).toBeVisible();
    expect(await server.host.credentials.resolve(config.admin.tokenKey)).toEqual({
      value: 'test-only-token',
    });
  } finally {
    await server.close();
  }
});
