import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { generateNodeKeyPair } from '@dsh-commons/protocol';
import {
  communityGovernanceAgentGrantSchema,
  communityGovernanceDetailSchema,
  communityGovernanceSchema,
  communityGovernanceTaskSchema,
  communityPackageBootstrapPath,
} from '@dsh-commons/protocol/community';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB_HANDLE } from '../../apps/node-server/src/common/tokens.ts';
import { createPgliteHandle, type DbHandle } from '../../apps/node-server/src/db/db.service.ts';
import {
  createNodeApp,
  testConfig,
  type NodeInstance,
} from '../../apps/node-server/src/testing/node-harness.ts';
import { communityBackends, matrixAs, matrixHs } from '../support/community-backends.ts';
import { SiteClient, VirtualPasskey } from '../support/community-client.ts';

const api = '/v1/community';
const origin = 'http://localhost:18090';
const taskPath = api + '/governance/agent/tasks';
const agentPath = (id: string) => api + '/governance/agent/proposals/' + id;
const rule = 'Retain the circle logo and do not claim to be an official channel.';
const approval = { decision: 'approve', reason: 'The circle logo is present.' };
const denial = { decision: 'deny', reason: 'The image claims this is an official channel.' };
const current = image(30);
const candidate = image(90);
const manual = image(180);

function image(color: number) {
  const chunk = (type: string, data: Buffer) => {
    const name = Buffer.from(type);
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    name.copy(bytes, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(128);
  header.writeUInt32BE(128, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.alloc(128 * 3 + 1, color);
  row[0] = 0;
  const pixels = Buffer.concat(Array.from({ length: 128 }, () => row));
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

function reconnect(node: NodeInstance, previous?: SiteClient) {
  const client = new SiteClient(node.baseUrl, origin);
  client.access = previous?.access;
  client.operator = previous?.operator;
  return client;
}

function proposal(text: string, png = candidate) {
  return {
    id: randomUUID(),
    text,
    image: png,
    closesAt: new Date(Date.now() + 3_600_000).toISOString(),
    restoreAt: new Date(Date.now() + 7_200_000).toISOString(),
  };
}

describe('channel governance using the community HTTP service', () => {
  let directory: string;
  let node: NodeInstance;
  let backend: Awaited<ReturnType<typeof communityBackends>>;
  let config: ReturnType<typeof testConfig>;
  const db = () => node.app.get<DbHandle>(DB_HANDLE);

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dsh-channel-governance-'));
    backend = await communityBackends();
    const identity = await generateNodeKeyPair();
    config = testConfig({
      DSH_PGLITE_DIR: directory,
      DSH_COMMUNITY_ENABLED: 'true',
      DSH_PUBLIC_BASE_URL: origin,
      DSH_PRIVATE_KEY_JWK: JSON.stringify(identity.privateKeyJwk),
      DSH_COMMUNITY_MATRIX_URL: backend.url,
      DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
      DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
      DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
    });
    node = await createNodeApp(config);
  });

  afterAll(async () => {
    await node?.close();
    await backend?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  async function account(name: string, operator = false) {
    const site = reconnect(node);
    const key = new VirtualPasskey();
    const account = await site.login(key, 'create', name, name);
    if (operator) await site.login(key, 'operate', name);
    return { site, key, id: account.accountId };
  }

  async function room(title: string, memberCount = 0) {
    const owner = await account(title + ' owner', true);
    const reply = await owner.site.raw(communityPackageBootstrapPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-admin-token': 'test-admin-token' },
      body: JSON.stringify({ key: randomUUID(), title, ownerAccountId: owner.id }),
    });
    expect(reply.status).toBe(200);
    const { packageId } = (await reply.json()) as { packageId: string };
    const roomId = await owner.site.run({
      action: 'im.channel.create',
      packageId,
      title,
      kind: 'channel',
      isPublic: true,
    });
    const path = api + '/rooms/' + roomId + '/governance';
    const avatar = api + '/rooms/' + roomId + '/avatar';
    expect(
      await owner.site.good(path + '/rule', { method: 'PUT', body: { text: rule } }),
    ).toMatchObject({ text: rule, version: 1 });
    const grant = communityGovernanceAgentGrantSchema.parse(
      await owner.site.good(path + '/agent', {
        method: 'PUT',
        body: { name: title + ' agent' },
      }),
    );
    const agent = reconnect(node);
    agent.access = grant.token;
    const members = await Promise.all(
      Array.from({ length: memberCount }, (_, index) => account(title + ' member ' + index)),
    );
    await Promise.all(
      members.map(({ site }) => site.run({ action: 'im.members.join', chatId: roomId })),
    );
    return { owner, members, agent, roomId, packageId, path, avatar };
  }

  const propose = (site: SiteClient, path: string, input: ReturnType<typeof proposal>) =>
    site.good(path + '/proposals', { method: 'POST', body: input });
  const vote = (site: SiteClient, path: string, id: string, vote: 'yes' | 'no' | null) =>
    site.good(`${path}/proposals/${id}/vote`, { method: 'PUT', body: { vote } });
  const close = (id: string) =>
    db().query(
      'UPDATE community_governance_proposals SET closes_at = clock_timestamp() WHERE id = $1',
      [id],
    );
  const restore = (id: string) =>
    db().query(
      'UPDATE community_governance_proposals SET restore_at = clock_timestamp() WHERE id = $1',
      [id],
    );

  it('reports read-only governance while the package is paused or the channel is archived', async () => {
    const {
      owner,
      members: [member],
      roomId,
      packageId,
      path,
    } = await room('Write availability', 1);
    const input = proposal('Restore voting when writes resume');
    await propose(member!.site, path, input);
    const detail = `${path}/proposals/${input.id}`;
    const summary = async () => communityGovernanceSchema.parse(await member!.site.good(path));
    const ballot = async () =>
      communityGovernanceDetailSchema.parse(await member!.site.good(detail));
    expect((await summary()).proposals[0]?.canVote).toBe(true);

    await owner.site.run({
      action: 'im.package.state',
      packageId,
      state: 'paused',
      expectedVersion: 1,
    });
    expect(await summary()).toMatchObject({
      writeBlockedBy: 'inactive-package',
      proposals: [{ status: 'voting', canVote: false }],
    });
    expect((await ballot()).proposal.canVote).toBe(false);
    expect((await propose(member!.site, path, input)).proposal.canVote).toBe(false);
    expect(
      await member!.site.request(`${detail}/vote`, { method: 'PUT', body: { vote: 'yes' } }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: 'IM_CONFLICT' } },
    });

    await owner.site.run({
      action: 'im.package.state',
      packageId,
      state: 'active',
      expectedVersion: 2,
    });
    expect((await summary()).writeBlockedBy).toBeUndefined();
    expect((await vote(member!.site, path, input.id, 'yes')).proposal).toMatchObject({
      yes: 1,
      canVote: true,
    });

    await owner.site.run({
      action: 'im.channel.archive',
      chatId: roomId,
      archived: true,
      expectedVersion: 1,
    });
    expect(await summary()).toMatchObject({
      writeBlockedBy: 'archived',
      proposals: [{ yes: 1, canVote: false }],
    });
    expect((await ballot()).proposal.canVote).toBe(false);
    expect(
      await member!.site.request(`${detail}/vote`, { method: 'PUT', body: { vote: null } }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: 'IM_ROOM_ARCHIVED' } },
    });
    expect(
      await member!.site.request(`${path}/proposals`, {
        method: 'POST',
        body: proposal('Create while archived'),
      }),
    ).toMatchObject({
      status: 409,
      body: { error: { code: 'IM_ROOM_ARCHIVED' } },
    });
    await owner.site.run({
      action: 'im.channel.archive',
      chatId: roomId,
      archived: false,
      expectedVersion: 2,
    });
    expect((await summary()).writeBlockedBy).toBeUndefined();
    expect((await ballot()).proposal.canVote).toBe(true);
  });

  it('seals fixed-electorate votes across a restart and restores the approved avatar exactly once', async () => {
    const {
      owner,
      members: [first, second, third],
      agent,
      roomId,
      path,
      avatar,
    } = await room('Circle', 4);
    const initial = await owner.site.good(path + '/avatar', {
      method: 'PUT',
      body: { expectedVersion: 0, image: current },
    });
    expect(initial).toEqual({ version: 1, image: current });
    const input = proposal('Celebrate the model release');
    const [submission, retry] = await Promise.all([
      propose(first!.site, path, input),
      propose(first!.site, path, input),
    ]);
    expect(retry).toEqual(submission);
    expect(submission.proposal).toMatchObject({ status: 'voting', eligible: 5 });
    expect(
      await first!.site.request(path + '/proposals', {
        method: 'POST',
        body: { ...input, image: manual },
      }),
    ).toMatchObject({ status: 409, body: { error: { code: 'IM_CONFLICT' } } });
    const duplicate = reconnect(node);
    await duplicate.login(first!.key, 'existing', 'Second device');
    await vote(first!.site, path, input.id, 'yes');
    expect((await vote(duplicate, path, input.id, 'no')).proposal).toMatchObject({ yes: 0, no: 1 });
    await vote(duplicate, path, input.id, null);
    await vote(first!.site, path, input.id, 'yes');
    await vote(owner.site, path, input.id, 'yes');
    await vote(second!.site, path, input.id, 'yes');
    await vote(third!.site, path, input.id, 'yes');
    await first!.site.run({ action: 'im.members.leave', chatId: roomId });
    const newcomer = await account('New after nomination');
    await newcomer.site.run({ action: 'im.members.join', chatId: roomId });
    expect(
      await newcomer.site.request(`${path}/proposals/${input.id}/vote`, {
        method: 'PUT',
        body: { vote: 'yes' },
      }),
    ).toMatchObject({ status: 403, body: { error: { code: 'IM_FORBIDDEN' } } });
    const live = communityGovernanceSchema.parse(await third!.site.good(path));
    expect(live.proposals[0]).toMatchObject({ yes: 3, eligible: 5, status: 'voting' });
    expect(live.agent).toEqual({ name: 'Circle agent' });
    expect(await third!.site.good(avatar)).toEqual(initial);
    expect(await agent.good(taskPath)).toEqual({ task: null });
    expect(await first!.site.request(avatar)).toMatchObject({ status: 404 });

    await node.close();
    const offline = await createPgliteHandle(directory);
    try {
      await offline.query(
        'UPDATE community_governance_proposals SET closes_at = clock_timestamp() WHERE id = $1',
        [input.id],
      );
      await offline.query(
        "UPDATE community_room_members SET state = 'left' WHERE room_id = $1 AND account_id = $2",
        [roomId, second!.id],
      );
    } finally {
      await offline.close();
    }
    node = await createNodeApp(config);
    const reviewer = reconnect(node, agent);
    const observer = reconnect(node, third!.site);
    const operator = reconnect(node, owner.site);
    const sealed = communityGovernanceDetailSchema.parse(
      await observer.good(`${path}/proposals/${input.id}`),
    );
    expect(sealed).toMatchObject({
      originalImage: current,
      candidateImage: candidate,
      proposal: { yes: 3, eligible: 5, status: 'pending', canVote: false },
    });
    expect(
      await observer.request(`${path}/proposals/${input.id}/vote`, {
        method: 'PUT',
        body: { vote: 'no' },
      }),
    ).toMatchObject({ status: 409, body: { error: { code: 'IM_CONFLICT' } } });
    expect(communityGovernanceTaskSchema.parse((await reviewer.good(taskPath)).task)).toMatchObject(
      {
        proposalId: input.id,
        roomId,
        candidateImage: candidate,
        status: 'pending',
        rule: { text: rule, version: 1 },
      },
    );
    expect(
      await reviewer.request(agentPath(input.id) + '/apply', { method: 'POST' }),
    ).toMatchObject({ status: 409 });
    await reviewer.good(agentPath(input.id) + '/decision', { method: 'PUT', body: approval });
    const both = await Promise.all([
      reviewer.good(agentPath(input.id) + '/apply', { method: 'POST' }),
      reviewer.good(agentPath(input.id) + '/apply', { method: 'POST', body: {} }),
    ]);
    expect(both[0]).toEqual(both[1]);
    expect(both[0].proposal).toMatchObject({ status: 'applied', reason: approval.reason });
    expect(await observer.good(avatar)).toEqual({ version: 2, image: candidate });
    expect(await observer.good(api + '/rooms/' + roomId)).toMatchObject({
      avatarVersion: 2,
      hasAvatar: true,
    });
    expect(
      await observer.request(path + '/proposals', {
        method: 'POST',
        body: proposal('A conflicting proposal'),
      }),
    ).toMatchObject({ status: 409 });
    await restore(input.id);
    // Query the database until the background worker acts, without a member or Agent request.
    await expect
      .poll(async () => {
        const rows = await db().query<{ status: string }>(
          'SELECT status FROM community_governance_proposals WHERE id = $1',
          [input.id],
        );
        return rows[0]?.status;
      })
      .toBe('restored');
    expect(await observer.good(avatar)).toEqual({ version: 3, image: current });
    expect(
      (await reviewer.good(agentPath(input.id) + '/apply', { method: 'POST' })).proposal.status,
    ).toBe('restored');
    expect(await operator.good(avatar)).toEqual({ version: 3, image: current });
  });

  it('enforces minority, denial, room scope, rule invalidation and delegation revocation', async () => {
    const {
      owner,
      members: [first, second],
      agent,
      path,
      avatar,
    } = await room('Scope', 4);
    const other = await room('Other');
    const minority = proposal('Only two of five');
    await propose(owner.site, path, minority);
    await vote(owner.site, path, minority.id, 'yes');
    await vote(first!.site, path, minority.id, 'yes');
    await vote(second!.site, path, minority.id, 'yes');
    await vote(second!.site, path, minority.id, null);
    await close(minority.id);
    expect((await owner.site.good(`${path}/proposals/${minority.id}`)).proposal).toMatchObject({
      status: 'rejected',
      eligible: 5,
      yes: 2,
    });
    expect(await agent.good(taskPath)).toEqual({ task: null });
    const majority = async (description: string) => {
      const input = proposal(description);
      await propose(first!.site, path, input);
      for (const site of [owner.site, first!.site, second!.site])
        await vote(site, path, input.id, 'yes');
      await close(input.id);
      return input.id;
    };
    const denied = await majority('Unofficial picture');
    expect(
      await other.agent.request(agentPath(denied) + '/decision', { method: 'PUT', body: approval }),
    ).toMatchObject({ status: 404 });
    expect(await first!.site.request(taskPath)).toMatchObject({ status: 403 });
    expect(await agent.request(avatar)).toMatchObject({ status: 401 });
    const report = await agent.good(agentPath(denied) + '/decision', {
      method: 'PUT',
      body: denial,
    });
    expect(report.proposal).toMatchObject({ status: 'denied', reason: denial.reason });
    expect(
      (await agent.good(agentPath(denied) + '/apply', { method: 'POST' })).proposal.status,
    ).toBe('denied');
    expect(await owner.site.good(avatar)).toEqual({ image: null, version: 0 });
    const changed = await majority('Original rule');
    await agent.good(agentPath(changed) + '/decision', { method: 'PUT', body: approval });
    await owner.site.good(path + '/rule', {
      method: 'PUT',
      body: { text: 'Use a different logo.' },
    });
    expect(await agent.request(agentPath(changed) + '/apply', { method: 'POST' })).toMatchObject({
      status: 409,
    });
    expect((await first!.site.good(`${path}/proposals/${changed}`)).proposal.status).toBe(
      'invalidated',
    );
    const revoked = await majority('Original delegated identity');
    await agent.good(agentPath(revoked) + '/decision', { method: 'PUT', body: approval });
    expect(await owner.site.good(path + '/agent', { method: 'PUT', body: { name: null } })).toEqual(
      {},
    );
    expect(await agent.request(agentPath(revoked) + '/apply', { method: 'POST' })).toMatchObject({
      status: 403,
    });
    expect((await first!.site.good(`${path}/proposals/${revoked}`)).proposal.status).toBe(
      'invalidated',
    );
    expect(
      await owner.site.good(path + '/rule', { method: 'PUT', body: { text: null } }),
    ).toBeNull();
  });

  it('rejects invalid images and stale versions, and keeps a later manual avatar through restoration', async () => {
    const {
      owner,
      members: [member],
      agent,
      path,
      avatar,
    } = await room('Manual', 1);
    const corrupt = Buffer.from(candidate, 'base64');
    corrupt[44] = corrupt[44]! ^ 1;
    expect(
      await member!.site.request(path + '/proposals', {
        method: 'POST',
        body: proposal('Corrupt image', corrupt.toString('base64')),
      }),
    ).toMatchObject({ status: 415, body: { error: { code: 'IM_MEDIA_TYPE_UNSUPPORTED' } } });
    expect(
      await owner.site.request(path + '/proposals', {
        method: 'POST',
        body: { ...proposal('Times reversed'), restoreAt: new Date().toISOString() },
      }),
    ).toMatchObject({ status: 400, body: { error: { code: 'IM_INVALID_INPUT' } } });
    expect(
      await member!.site.request(path + '/avatar', {
        method: 'PUT',
        body: { expectedVersion: 0, image: current },
      }),
    ).toMatchObject({ status: 403 });
    const input = proposal('Later change');
    await propose(owner.site, path, input);
    await vote(owner.site, path, input.id, 'yes');
    await vote(member!.site, path, input.id, 'yes');
    await close(input.id);
    await agent.good(agentPath(input.id) + '/decision', { method: 'PUT', body: approval });
    await agent.good(agentPath(input.id) + '/apply', { method: 'POST' });
    expect(
      await owner.site.request(path + '/avatar', {
        method: 'PUT',
        body: { expectedVersion: 0, image: manual },
      }),
    ).toMatchObject({ status: 409 });
    await owner.site.good(path + '/avatar', {
      method: 'PUT',
      body: { expectedVersion: 1, image: manual },
    });
    await restore(input.id);
    expect((await member!.site.good(`${path}/proposals/${input.id}`)).proposal).toMatchObject({
      status: 'superseded',
      reason: approval.reason,
      receipt: expect.stringContaining('newer avatar'),
    });
    expect(await member!.site.good(avatar)).toEqual({ image: manual, version: 2 });
  });
});
