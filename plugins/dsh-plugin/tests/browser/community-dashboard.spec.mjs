import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';
import { CLOCK, interceptHost } from './community-panel.mjs';

test.use({ offline: true });

async function openPreview(page, frame = 390) {
  const url = new URL('../../preview/index.html', import.meta.url);
  url.search = new URLSearchParams({ scene: 'ready', lang: 'en', frame, height: 720 }).toString();
  await page.goto(url.href);
  return page.locator('.dshc-root');
}

test('the community dashboard clears only its own unread chats and keeps room mute preferences', async ({
  page,
}) => {
  const panel = await openPreview(page, 830);
  const sidebar = panel.locator('.dshc-im-section-nav');
  const detail = panel.locator('.dshc-im-main');
  const indie = sidebar
    .locator('.dshc-im-chatrow--community')
    .filter({ hasText: '独立开发者社区' });
  const lab = sidebar.locator('.dshc-im-chatrow--community').filter({ hasText: 'AI 工具实验室' });
  await lab.getByRole('button', { name: 'Expand community', exact: true }).click();
  await sidebar
    .locator('.dshc-im-chatrow')
    .filter({ hasText: 'AI 工具观察' })
    .getByRole('button', { name: 'Chat actions' })
    .click();
  await panel
    .getByRole('dialog')
    .getByRole('button', { name: 'Mark as unread', exact: true })
    .click();
  await expect(lab.getByLabel('1 unread', { exact: true })).toBeVisible();

  await indie.getByRole('button', { name: /^独立开发者社区/u }).press('Enter');
  const hub = detail.getByRole('heading', { name: 'Community control panel' });
  const back = detail.getByRole('button', { name: 'Back', exact: true });
  const markRead = detail.getByRole('button', { name: 'Mark all as read', exact: true });
  await expect(hub).toBeFocused();
  await expect(detail.getByLabel('18 unread', { exact: true })).toBeVisible();
  await markRead.press('Enter');
  await expect(markRead).toBeDisabled();
  await expect(detail.locator('[aria-label$=" unread"]')).toHaveCount(0);
  await expect(lab.getByLabel('1 unread', { exact: true })).toBeVisible();

  const notifications = detail.getByRole('button', { name: 'Notifications', exact: true });
  await notifications.press('Enter');
  await expect(detail.getByRole('heading', { name: 'Community notifications' })).toBeFocused();
  const general = detail.getByRole('switch', { name: '综合讨论', exact: true });
  const help = detail.getByRole('switch', { name: '求助答疑', exact: true });
  await expect(general).not.toBeChecked();
  await expect(help).toBeChecked();
  await expect(detail.getByRole('switch', { name: 'AI 工具观察' })).toHaveCount(0);
  await general.press('Space');
  await expect(general).toBeChecked();
  await back.press('Enter');
  await expect(hub).toBeVisible();
  await expect(notifications).toBeFocused();
  await notifications.press('Enter');
  await expect(general).toBeChecked();
  await expect(help).toBeChecked();
});

test('the community dashboard opens its member directory and preselects the community for creation', async ({
  page,
}) => {
  const panel = await openPreview(page);
  const detail = panel.locator('.dshc-im-main');
  await panel.getByRole('button', { name: /^独立开发者社区/u }).press('Enter');
  const hub = detail.getByRole('heading', { name: 'Community control panel' });
  const back = detail.getByRole('button', { name: 'Back', exact: true });
  const members = detail.getByRole('button', { name: 'Members', exact: true });
  await members.press('Enter');
  await expect(detail.getByRole('heading', { name: 'Members', exact: true })).toBeFocused();
  await expect(detail.getByRole('button', { name: /^沈亦/u })).toBeVisible();
  await expect(detail.getByRole('button', { name: /^林晚/u })).toBeVisible();
  await expect(detail.getByRole('button', { name: /^Hanna Li/u })).toHaveCount(0);
  await back.press('Enter');
  await expect(members).toBeFocused();

  for (const room of ['group', 'channel']) {
    await detail.getByRole('button', { name: `Create ${room}`, exact: true }).press('Enter');
    await expect(detail.getByRole('heading', { name: `New ${room}`, exact: true })).toBeFocused();
    await expect(
      detail.getByRole('button', { name: 'Community 独立开发者社区', exact: true }),
    ).toBeVisible();
    await back.press('Enter');
    await expect(hub).toBeVisible();
  }
  await detail.getByRole('button', { name: 'Channel operations', exact: true }).press('Enter');
  await expect(
    detail.getByRole('heading', { name: 'Channel operations', exact: true }),
  ).toBeFocused();
  await back.press('Enter');

  await detail.getByRole('button', { name: 'Edit community profile', exact: true }).press('Enter');
  await expect(detail.getByRole('tab', { name: 'Community profiles' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    detail.getByRole('button', { name: 'Community site commons.example.test' }),
  ).toBeVisible();
  await back.press('Enter');

  const leave = detail.getByRole('button', { name: 'Leave community', exact: true });
  await leave.press('Enter');
  const confirmation = panel.getByRole('dialog', { name: 'Leave community' });
  await expect(confirmation.getByRole('button', { name: 'Leave community' })).toBeVisible();
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  await expect(leave).toBeFocused();
  await expect(detail.getByText('Joined', { exact: true })).toBeVisible();
  await back.press('Enter');

  await panel.getByRole('button', { name: /^AI 工具实验室/u }).press('Enter');
  await expect(hub).toBeFocused();
  for (const name of ['Create group', 'Create channel', 'Channel operations', 'Invitations']) {
    await expect(detail.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
});

test.describe('community dashboard layout in the plugin artifact', () => {
  test.use({ offline: false });

  test('four authorized shortcuts wrap evenly in narrow panes and fit in split detail', async ({
    page,
  }) => {
    const host = await serveArtifact({ withHost: false });
    try {
      const state = initialState(() => CLOCK.valueOf());
      const transport = createMockTransport(state, {
        scenario: 'ready',
        contract: 'v1',
        clientId: 'pv-client-home',
        delayMs: 0,
      });
      const response = await transport('status');
      const snapshot = await response.json();
      const indie = snapshot.community.communities.find(({ id }) => id === 'comm-indie');
      indie.canManage = true;
      indie.joinPolicy = 'invite';
      await interceptHost(
        page,
        host.origin,
        (url) => (url.pathname.endsWith('/status') ? { json: snapshot } : undefined),
        state,
      );
      const panel = page.locator('.dshc-root');
      const detail = panel.locator('.dshc-im-main');
      for (const { width, expected } of [
        { width: 220, expected: [2, 2] },
        { width: 620, expected: [4] },
      ]) {
        await page.goto(`${host.origin}/?width=${width}&lang=zh`);
        await panel.getByRole('button', { name: /^独立开发者社区/u }).click();
        const shortcuts = detail.locator('.dshc-im-quick').getByRole('button');
        await expect(shortcuts).toHaveCount(4);
        await expect
          .poll(() =>
            shortcuts.evaluateAll((buttons) => {
              const rows = new Map();
              for (const button of buttons) {
                const top = button.getBoundingClientRect().top;
                rows.set(top, (rows.get(top) ?? 0) + 1);
              }
              return [...rows.values()];
            }),
          )
          .toEqual(expected);
      }
      await detail.getByRole('button', { name: '邀请', exact: true }).press('Enter');
      await expect(detail.getByRole('heading', { name: '发现与邀请' })).toBeFocused();
      await expect(detail.getByRole('button', { name: '生成邀请', exact: true })).toBeVisible();
    } finally {
      await host.close();
    }
  });
});
