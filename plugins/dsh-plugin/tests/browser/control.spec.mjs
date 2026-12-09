import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { serveArtifact } from './artifact-host.mjs';

const api = '/api/dsh-commons/';
const tokenKey = 'DSH_COMMONS_CONTROL_TEST_ADMIN_TOKEN';

async function propose(host, action, input) {
  const response = await host.callJson(`${api}control`, {
    method: 'POST',
    body: { action, input, operationId: randomUUID() },
  });
  expect(response.body.state, JSON.stringify(response.body)).toBe('pending-confirmation');
  return response.body.id;
}

test('the installed panel confirms and cancels AI control operations', async ({ page }) => {
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-control-browser-'));
  const config = { admin: { enabled: false, tokenKey } };
  const server = await serveArtifact({ profileDir, config });
  try {
    const { host } = server;
    const entry = { options: { config } };
    const editor = {
      entries: () => [entry],
      async edit(selected, change) {
        expect(selected).toBe(entry);
        entry.options.config = change(entry.options.config);
      },
    };
    const get = host.ctx.get.bind(host.ctx);
    host.ctx.fiber = { entry };
    host.ctx.get = (key) => (key === 'configEditor' ? editor : get(key));
    const { body: before } = await host.callJson(`${api}settings`);
    const desired = {
      ...before.config,
      limits: { ...before.config.limits, timeoutMs: 13_001 },
    };
    const settingsInput = { config: desired, revision: before.revision };
    await propose(host, 'settings.write', settingsInput);

    await page.goto(`${server.origin}/?width=390&lang=zh`);
    const panel = page.locator('.dshc-root');
    await panel.getByRole('button', { name: '我的', exact: true }).click();
    await panel.getByRole('button', { name: /^AI 控制/u }).press('Enter');
    await expect(panel.getByRole('heading', { name: 'AI 控制' })).toBeFocused();

    const detail = panel.locator('.dshc-im-main');
    const settings = detail.getByRole('listitem').filter({ hasText: '保存插件设置' });
    await expect(settings).toContainText('等待确认');
    expect((await host.callJson(`${api}settings`)).body.revision).toBe(before.revision);
    await settings.getByRole('button', { name: '取消', exact: true }).press('Enter');
    await expect(settings.getByText('操作已取消')).toBeFocused();
    expect((await host.callJson(`${api}settings`)).body.revision).toBe(before.revision);

    await propose(host, 'settings.write', settingsInput);
    await detail.getByRole('button', { name: '刷新', exact: true }).click();
    const pendingSettings = settings.filter({ hasText: '等待确认' });
    const statusAfterConfirm = page.waitForResponse((response) =>
      response.url().includes(`${api}status?`),
    );
    await pendingSettings.getByRole('button', { name: '确认', exact: true }).press('Enter');
    await statusAfterConfirm;
    await expect(settings.filter({ hasText: '操作已完成' })).toHaveCount(1);
    const { body: saved } = await host.callJson(`${api}settings`);
    expect(saved.config.limits.timeoutMs).toBe(13_001);

    await propose(host, 'settings.write', {
      config: { ...saved.config, limits: { ...saved.config.limits, timeoutMs: 13_002 } },
      revision: saved.revision,
    });
    const newerConfig = { ...saved.config, limits: { ...saved.config.limits, timeoutMs: 13_003 } };
    const newerSettings = await host.callJson(`${api}settings`, {
      method: 'POST',
      body: { config: newerConfig, revision: saved.revision },
    });
    expect(newerSettings.status).toBe(200);
    await detail.getByRole('button', { name: '刷新', exact: true }).click();
    await pendingSettings.getByRole('button', { name: '确认', exact: true }).press('Enter');
    await expect(settings.getByText('COMMONS_PLUGIN_SETTINGS_CONFLICT')).toBeVisible();
    expect((await host.callJson(`${api}settings`)).body.config.limits.timeoutMs).toBe(13_003);

    const tokenId = await propose(host, 'admin-token.set', {});
    await detail.getByRole('button', { name: '刷新', exact: true }).click();
    const tokenCard = detail.getByRole('listitem').filter({ hasText: '保存管理令牌' });
    await expect(tokenCard.getByRole('button', { name: '确认', exact: true })).toBeVisible();
    expect(host.credentials.values.has(tokenKey)).toBe(false);
    const token = `test-only-token-${randomUUID()}`;
    const credential = tokenCard.getByLabel('新管理令牌');
    await expect(credential).toHaveAttribute('type', 'password');
    await credential.fill(token);
    const decisionFinished = page.waitForResponse(`**${api}control/decision`);
    await credential.press('Enter');
    const decision = await decisionFinished;
    expect(decision.request().postDataJSON()).toEqual({
      id: tokenId,
      decision: 'confirm',
      secret: token,
    });
    expect(await decision.text()).not.toContain(token);
    await expect(tokenCard).toContainText('操作已完成');
    await expect(credential).toHaveCount(0);
    expect(host.credentials.values.get(tokenKey)).toBe(token);
    expect(JSON.stringify((await host.callJson(`${api}control`)).body)).not.toContain(token);
  } finally {
    await server.close();
    await rm(profileDir, { recursive: true, force: true });
  }
});
