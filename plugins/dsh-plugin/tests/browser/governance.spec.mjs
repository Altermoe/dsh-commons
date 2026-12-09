import { expect, test } from '@playwright/test';
import { createMockTransport, initialState } from '../../src/client/mock/fixtures.ts';
import { serveArtifact } from './artifact-host.mjs';
import { API, CLOCK } from './community-panel.mjs';

let server;
test.beforeAll(async () => {
  server = await serveArtifact({ withHost: false });
});
test.afterAll(async () => {
  await server.close();
});

async function fixture(page, { lang = 'en', owner = false } = {}) {
  const [oldImage, newImage] = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const context = canvas.getContext('2d');
    return ['#123456', '#fedcba'].map((color) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 128, 128);
      return canvas.toDataURL('image/png').split(',')[1];
    });
  });
  const proposal = {
    id: 'd9509bd6-f4ba-49be-af87-4d1773dc7cdc',
    text: 'Celebrate the new model',
    eligible: 5,
    yes: 2,
    no: 0,
    status: 'voting',
    myVote: null,
    canVote: true,
    closesAt: new Date(CLOCK.valueOf() + 600_000).toISOString(),
    restoreAt: new Date(CLOCK.valueOf() + 3_600_000).toISOString(),
    ruleVersion: 1,
  };
  const state = {
    read: owner
      ? { proposals: [] }
      : {
          rule: { text: 'Keep the club mark on the avatar.', version: 1 },
          agent: { name: 'Channel reviewer' },
          proposals: [proposal],
        },
    avatar: { image: oldImage, version: 1 },
    archived: false,
    operator: !owner,
    writes: [],
  };
  const transport = createMockTransport(
    initialState(() => CLOCK.valueOf()),
    {
      scenario: 'ready',
      contract: 'v1',
      clientId: 'pv-client-home',
      delayMs: 0,
    },
  );
  await page.route(`${server.origin}${API}**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(API.length);
    if (path === 'im/governance') {
      const view = url.searchParams.get('view');
      const proposalId = url.searchParams.get('proposal');
      if (request.method() === 'GET') {
        if (view === 'avatar')
          return route.fulfill({
            contentType: 'image/png',
            body: Buffer.from(state.avatar.image, 'base64'),
          });
        if (view === 'proposal') {
          const item = state.read.proposals.find(({ id }) => id === proposalId);
          return route.fulfill({
            json: { proposal: item, originalImage: oldImage, candidateImage: newImage },
          });
        }
        return route.fulfill({ json: state.read });
      }
      const body = request.postDataJSON();
      state.writes.push({ view, body, proposalId });
      if (view === 'rule') {
        if (!state.operator)
          return route.fulfill({ status: 403, json: { error: { code: 'IM_OPERATOR_REQUIRED' } } });
        state.read.rule = { text: body.text, version: 1 };
        return route.fulfill({ json: state.read.rule });
      }
      if (view === 'agent') {
        state.read.agent = { name: body.name };
        return route.fulfill({
          json: { agent: state.read.agent, token: 'fixture-room-credential' },
        });
      }
      if (view === 'avatar') {
        state.avatar = { image: body.image, version: body.expectedVersion + 1 };
        return route.fulfill({ json: state.avatar });
      }
      if (view === 'proposal') {
        const item = { ...proposal, ...body, yes: 0 };
        state.read.proposals.unshift(item);
        return route.fulfill({ json: { proposal: item } });
      }
      if (view === 'vote') {
        proposal.myVote = body.vote;
        proposal.yes = body.vote === 'yes' ? 3 : 2;
        return route.fulfill({ json: { proposal } });
      }
      return route.fulfill({ status: 400, json: {} });
    }
    const response = await transport(path + url.search, {
      method: request.method(),
      body: request.postData() ?? undefined,
    });
    const body = await response.json();
    if (path === 'status' && body.community?.chats) {
      const channel = body.community.chats.find(({ title }) => title === '社区公告');
      const role = body.community.memberships.find(
        ({ chatId, userId }) => chatId === channel.id && userId === body.community.me.id,
      );
      role.role = owner ? 'owner' : 'member';
      channel.governance = true;
      channel.sharedArchived = state.archived;
      channel.avatarVersion = state.avatar.version;
      channel.avatarUrl = `${API}im/governance?chat=${channel.id}&view=avatar&version=${state.avatar.version}`;
    }
    return route.fulfill({ status: response.status, json: body });
  });
  await page.clock.setFixedTime(CLOCK);
  await page.goto(`${server.origin}/?width=390&lang=${lang}&session=governance-test`);
  return { state, proposal, newImage };
}

async function openChannel(page, lang = 'en') {
  const panel = page.locator('.dshc-root');
  await panel
    .getByRole('button', { name: lang === 'en' ? 'Expand community' : '展开社区' })
    .first()
    .click();
  const row = panel.locator('.dshc-im-chatrow').filter({ hasText: '社区公告' });
  await expect(row.locator('img')).toHaveAttribute('src', /view=avatar&version=1$/u);
  await row.getByRole('button', { name: /^社区公告/u }).click();
  const header = panel.locator('.dshc-im-chat__header');
  await expect(header.locator('img')).toHaveAttribute('src', /view=avatar&version=1$/u);
  await header.getByRole('button', { name: /^社区公告/u }).click();
  const governance = lang === 'en' ? 'Channel governance' : '频道治理';
  await panel.getByRole('button', { name: governance }).click();
  await expect(panel.getByRole('heading', { name: governance })).toBeFocused();
  return panel;
}

test('a member can propose an avatar, change and withdraw a vote, then see the site receipt', async ({
  page,
}) => {
  const { state, proposal, newImage } = await fixture(page);
  const panel = await openChannel(page);
  const card = panel.locator('article.dshc-im-governance-card');
  await expect(card.locator('figure')).toHaveCount(2);
  await expect(card).toContainText('2/5 in favor');
  await expect(panel.getByRole('button', { name: 'Save rule' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Vote in favor' }).click();
  await expect(card).toContainText('3/5 in favor');
  await expect(card).toContainText('Majority reached · Waiting for the deadline');
  await expect(panel.getByRole('button', { name: 'Vote in favor' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel.getByRole('button', { name: 'Vote against' }).click();
  await expect(panel.getByRole('button', { name: 'Vote against' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel.getByRole('button', { name: 'Withdraw vote' }).click();
  await expect(card).toContainText('2/5 in favor');
  expect(state.writes.slice(0, 3).map(({ body }) => body.vote)).toEqual(['yes', 'no', null]);

  Object.assign(proposal, {
    status: 'applied',
    canVote: false,
    reason: 'The club mark is retained.',
    receipt: 'The site applied the approved temporary avatar.',
  });
  state.avatar = { image: newImage, version: 2 };
  await panel.getByRole('button', { name: 'Refresh proposals' }).click();
  await expect(card).toContainText('Temporary avatar applied');
  await expect(card).toContainText('The club mark is retained.');
  await expect(card).toContainText('The site applied the approved temporary avatar.');
  await expect(panel.getByRole('button', { name: 'Vote in favor' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(panel.locator('.dshc-im-hero img')).toHaveAttribute(
    'src',
    /view=avatar&version=2$/u,
  );
  await panel.getByRole('button', { name: 'Channel governance' }).click();

  await panel.getByRole('button', { name: 'New proposal' }).click();
  await panel.getByLabel('Reason for the proposal').fill('Celebrate another release');
  await panel.getByLabel('Candidate avatar').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(newImage, 'base64'),
  });
  await panel.getByRole('button', { name: 'Start vote' }).click();
  await expect(card).toContainText('Celebrate another release');
  expect(state.writes.at(-1)).toMatchObject({
    view: 'proposal',
    body: { id: expect.any(String), image: newImage, text: 'Celebrate another release' },
  });
});

test('a channel owner can save the rule and issue a scoped Agent credential in Chinese', async ({
  page,
}) => {
  const { state, newImage } = await fixture(page, { lang: 'zh', owner: true });
  const panel = await openChannel(page, 'zh');
  await panel.getByLabel('候选头像须遵守的规则').fill('保留圈子标识');
  await panel.getByRole('button', { name: '保存规则' }).click();
  await expect(panel.getByRole('alert')).toContainText('验证该频道所属站点的运营权限');
  state.operator = true;
  await panel.getByRole('button', { name: '保存规则' }).click();
  await expect.poll(() => state.read.rule?.text).toBe('保留圈子标识');
  await panel.getByLabel('Agent 名称').fill('圈子审核员');
  await panel.getByRole('button', { name: '委派给 Agent' }).click();
  await expect(panel.getByLabel('Agent 凭证')).toHaveAttribute('type', 'password');
  await panel.getByRole('button', { name: '显示凭证' }).click();
  await expect(panel.getByLabel('Agent 凭证')).toHaveValue('fixture-room-credential');
  await expect(panel.getByRole('button', { name: '新提案', exact: true })).toBeVisible();
  await panel.getByLabel('选择频道头像').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(newImage, 'base64'),
  });
  await panel.getByRole('button', { name: '保存频道头像' }).click();
  await expect.poll(() => state.avatar.version).toBe(2);
});

test('readonly governance keeps receipts visible and restores controls after refreshing permissions', async ({
  page,
}) => {
  const { state } = await fixture(page);
  const panel = await openChannel(page);
  const vote = panel.getByRole('button', { name: 'Vote in favor' });
  const create = panel.getByRole('button', { name: 'New proposal', exact: true });
  const refresh = panel.getByRole('button', { name: 'Refresh proposals', exact: true });
  await expect(vote).toBeVisible();
  await expect(create).toBeEnabled();

  state.read.writeBlockedBy = 'inactive-package';
  await refresh.click();
  await expect(panel.getByText(/service package is paused or retired/u)).toBeVisible();
  await expect(vote).toHaveCount(0);
  await expect(create).toBeDisabled();
  await expect(panel.getByText('2/5 in favor · 0 against')).toBeVisible();

  delete state.read.writeBlockedBy;
  state.archived = true;
  await refresh.click();
  await expect(panel.getByText(/channel is archived/u)).toBeVisible();
  await expect(vote).toHaveCount(0);
  await expect(create).toBeDisabled();

  state.archived = false;
  await refresh.click();
  await expect(vote).toBeVisible();
  await expect(create).toBeEnabled();
  expect(state.writes).toHaveLength(0);
});
