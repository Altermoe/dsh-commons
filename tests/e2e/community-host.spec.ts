import { createHmac, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request as upstreamRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { apply } from '@dsh-commons/dsh-plugin';
import type {
  CommunityAdminMember,
  CommunityAdminSpaces,
  CommunityGovernance,
  CommunityGovernanceAgentGrant,
  CommunityGovernanceDetail,
  CommunityGovernanceProposal,
  CommunityRoomAvatar,
} from '@dsh-commons/protocol/community';
import { expect, it } from 'vitest';
import { CommunityDirectory } from '../../apps/node-server/src/community/spaces.ts';
import type { ImBootstrap, ImResourcePage } from '../../plugins/dsh-plugin/src/client/im/types.ts';
import { CommunityBridge } from '../../plugins/dsh-plugin/src/community/bridge.ts';
import { DEFAULT_SETTINGS } from '../../plugins/dsh-plugin/src/community/preferences.ts';
import { CommunityStorage } from '../../plugins/dsh-plugin/src/community/storage.ts';
import {
  executeCommunityControl,
  type CommunityControlAction,
} from '../../plugins/dsh-plugin/src/control-community.ts';
import { FakeCredentialStore, FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';
import type { ManagedNode } from '../../plugins/dsh-plugin/src/managed-nodes.ts';
import {
  communityBackends,
  matrixAs,
  matrixHs,
  s3Access,
  s3Secret,
} from '../support/community-backends.ts';
import { SiteClient, VirtualPasskey } from '../support/community-client.ts';
import { ADMIN_TOKEN, startNode, type TestNode } from './helpers.ts';

const ROOT = '/api/dsh-commons';
const STATUS = ROOT + '/status?imVersion=1';

function pngPortrait(pixel = 0) {
  const chunk = (type: string, data: Buffer) => {
    const name = Buffer.from(type, 'ascii');
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([size, name, data, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(128, 0);
  header.writeUInt32BE(128, 4);
  header[8] = 8;
  header[9] = 2;
  const rowLength = 128 * 3 + 1;
  const pixels = Buffer.alloc(128 * rowLength, pixel);
  for (let offset = 0; offset < pixels.length; offset += rowLength) pixels[offset] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function edge() {
  const state = {
    backend: '',
    index: '',
    drop: false,
    offline: false,
    leaked: false,
    communityRootRequests: new Set<string>(),
  };
  const server = createServer((req, res) => {
    if (state.offline) return res.destroy();
    if (
      req.url?.startsWith('/v1/community') &&
      req.headers['x-dsh-admin-token']?.toString().startsWith('dsh-root-')
    ) {
      state.communityRootRequests.add(req.url);
    }
    if (req.url?.startsWith('/index')) {
      state.leaked ||= req.headers.authorization !== undefined;
      res.setHeader('content-type', 'application/json');
      res.end(state.index);
      return;
    }
    const upstream = upstreamRequest(
      new URL(req.url ?? '/', state.backend),
      {
        method: req.method,
        headers: req.headers,
      },
      (response) => {
        if (state.drop && req.url === '/v1/community/commands') {
          state.drop = false;
          response.resume();
          response.on('end', () => res.destroy());
          return;
        }
        res.writeHead(response.statusCode!, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function command(host: FakeDsh, body: object, key = randomUUID()) {
  return host.callRoute(ROOT + '/im/command', {
    method: 'POST',
    body,
    headers: { 'idempotency-key': key },
  });
}
async function good<T = { id: string }>(response: Promise<Response>): Promise<T> {
  const reply = await response;
  const data = await reply.json();
  expect(reply.ok, JSON.stringify(data)).toBe(true);
  return data as T;
}
async function view(host: FakeDsh) {
  const reply = await good<{ community: ImBootstrap }>(host.callRoute(STATUS));
  expect(reply.community?.features).toEqual({ version: 1 });
  return reply.community;
}
function operation(host: FakeDsh, operationId: string) {
  return host.callRoute(ROOT + '/im/operation', { method: 'POST', body: { operationId } });
}
async function done(host: FakeDsh, request: object, key = randomUUID()) {
  const result = await command(host, request, key);
  if (result.status === 200) return good(Promise.resolve(result));
  expect(result.status, await result.text()).toBe(202);
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await operation(host, key);
        if (response.status === 200) id = ((await response.json()) as { id?: string }).id;
        return response.status;
      },
      { timeout: 7_000 },
    )
    .toBe(200);
  return { id: id! };
}
async function approve(
  host: FakeDsh,
  site: SiteClient,
  key: VirtualPasskey,
  mode: 'create' | 'existing' | 'operate',
  name?: string,
) {
  await good(command(host, { action: 'im.discovery.sign-in', origin: site.origin, mode }));
  const initial = (await view(host)).discovery!.accounts!.find(
    (item) => item.origin === site.origin,
  )!;
  const flow = initial.verification!;
  expect(Object.keys(flow).sort()).toEqual(['code', 'expiresAt', 'mode', 'uri']);
  expect(flow.uri).toBe(site.origin + '/community/verify');
  const ceremony = await site.options(flow.code, name);
  expect(
    (await site.proof(flow.code, ceremony.options.challenge, key.reply(ceremony, site.origin)))
      .status,
  ).toBe(200);
  await expect
    .poll(
      async () => {
        const account = (await view(host)).discovery!.accounts!.find(
          (item) => item.origin === site.origin,
        );
        return (
          !account?.verification && (mode === 'operate' ? account?.operator : account?.signedIn)
        );
      },
      { timeout: 8_000 },
    )
    .toBe(true);
}

async function readPage<T extends ImResourcePage['view']>(
  host: FakeDsh,
  type: T,
  ref: string,
  params = '',
) {
  const body = await good<{ community: { page: Extract<ImResourcePage, { view: T }> } }>(
    host.callRoute(`${STATUS}&view=${type}&ref=${ref}${params}`),
  );
  return body.community.page;
}

it('completes the control handle community handoffs and retries sample creation through the site', async () => {
  const [endpoint, matrix] = await Promise.all([edge(), communityBackends()]);
  const profile = await mkdtemp(join(tmpdir(), 'dsh-commons-control-'));
  let node: TestNode | undefined;
  try {
    const { origin } = endpoint;
    node = await startNode({
      DSH_COMMUNITY_ENABLED: 'true',
      DSH_PUBLIC_BASE_URL: origin,
      DSH_COMMUNITY_MATRIX_URL: matrix.url,
      DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
      DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
      DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
      DSH_S3_ENDPOINT: matrix.url,
      DSH_S3_BUCKET: 'media-fixture',
      DSH_S3_ACCESS_KEY_ID: s3Access,
      DSH_S3_SECRET_ACCESS_KEY: s3Secret,
    });
    endpoint.state.backend = node.baseUrl;
    const credentials = new FakeCredentialStore();
    const bridge = new CommunityBridge(
      { enabled: true, allowPrivateOrigins: [origin], recommendedSources: [] },
      { dir: profile },
      () => credentials,
    );
    const control = (
      action: CommunityControlAction,
      input: object,
      mode: 'ui' | 'headless' = 'headless',
      operationId?: string,
    ) => executeCommunityControl(bridge, action, input, { mode, operationId });
    const site = new SiteClient(origin);
    const key = new VirtualPasskey();
    const started = await control('sign-in.start', { origin, mode: 'create' });
    if (!('state' in started) || started.state !== 'verification-required')
      throw new Error('Expected registration handoff');
    expect(started).toEqual({
      state: 'verification-required',
      verificationUri: `${origin}/community/verify`,
      userCode: expect.stringMatching(/^[2-9A-Z]{8}$/),
      expiresAt: expect.any(String),
    });
    expect(await control('sign-in.start', { origin, mode: 'create' })).toEqual(started);
    expect(JSON.stringify(await control('site.list', {}))).not.toContain(started.userCode);
    const registration = await site.options(started.userCode, 'Control sample owner');
    expect(
      (
        await site.proof(
          started.userCode,
          registration.options.challenge,
          key.reply(registration, origin),
        )
      ).status,
    ).toBe(200);
    await expect
      .poll(() => control('sign-in.complete', { origin }), { timeout: 6_000 })
      .toEqual({
        state: 'signed-in',
        origin,
        account: { id: expect.stringMatching(/^[a-f0-9]{64}$/), name: 'Control sample owner' },
      });

    const bootstrap = (owner: { ownerAccountId: string }) =>
      site
        .raw('/v1/community/admin/packages/bootstrap', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dsh-admin-token': ADMIN_TOKEN },
          body: JSON.stringify({
            key: 'sample-package',
            title: 'Control sample package',
            ownerAccountId: owner.ownerAccountId,
          }),
        })
        .then((reply) => good<{ packageId: string }>(Promise.resolve(reply)));
    const pack = await bridge.controlBootstrap(origin, bootstrap);
    expect(await bridge.controlBootstrap(origin, bootstrap)).toEqual(pack);
    expect(pack.packageId).toMatch(/^[a-f0-9]{64}$/);
    expect(await control('operator.step-up', { origin })).toEqual({
      state: 'interaction-required',
      origin,
    });
    const sample = {
      packageId: pack.packageId,
      communityTitle: 'Sample community',
      roomTitle: 'Sample group',
      message: 'Hello from the control test',
    };
    const operationId = randomUUID();
    await expect(control('community.seed', sample, 'headless', operationId)).rejects.toMatchObject({
      code: 'IM_OPERATOR_REQUIRED',
    });
    const stepUp = await control('operator.step-up', { origin }, 'ui');
    if (!('state' in stepUp) || stepUp.state !== 'verification-required')
      throw new Error('Expected operator handoff');
    expect(await control('operator.step-up', { origin })).toEqual({
      state: 'interaction-required',
      origin,
    });
    const assertion = await site.options(stepUp.userCode);
    expect(
      (await site.proof(stepUp.userCode, assertion.options.challenge, key.reply(assertion, origin)))
        .status,
    ).toBe(200);
    await expect
      .poll(() => control('operator.step-up', { origin }), { timeout: 6_000 })
      .toMatchObject({
        state: 'authorized',
        origin,
        packages: [{ id: pack.packageId, scopes: ['create', 'communities', 'rooms'] }],
      });
    const run = () => control('community.seed', sample, 'headless', operationId);
    await expect.poll(run, { timeout: 9_000 }).toMatchObject({
      state: 'completed',
      packageId: pack.packageId,
      communityId: expect.stringMatching(/^[a-f0-9]{64}$/),
      roomId: expect.stringMatching(/^[a-f0-9]{64}$/),
      messageId: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(await run()).toEqual(await run());
    await expect(
      control('community.seed', { ...sample, roomTitle: 'Other group' }, 'headless', operationId),
    ).rejects.toMatchObject({ code: 'IM_CONFLICT' });
    const view = (await bridge.snapshot(new URLSearchParams({ imVersion: '1' })))!.community;
    const rooms = view.chats.filter(({ title }) => title === sample.roomTitle);
    expect(rooms).toHaveLength(1);
    expect(view.communities.filter(({ title }) => title === sample.communityTitle)).toHaveLength(1);
    expect(view.messages[rooms[0]!.id]).toHaveLength(1);
    const page = await bridge.page(
      new URLSearchParams({ imVersion: '1', view: 'messages', ref: rooms[0]!.id }),
    );
    expect(page.items).toHaveLength(1);

    expect(await control('site.forget', { origin })).toEqual({ origin, forgotten: true });
    expect(await control('site.list', {})).toEqual({ sites: [] });
    await expect(control('sign-in.complete', { origin })).rejects.toMatchObject({
      code: 'IM_COMMUNITY_SIGN_IN_REQUIRED',
    });
    const denied = await control('sign-in.start', { origin });
    if (!('state' in denied) || denied.state !== 'verification-required')
      throw new Error('Expected sign-in handoff');
    await site.post('/auth/deny', { code: denied.userCode });
    await expect
      .poll(() => control('sign-in.complete', { origin }).catch((error: unknown) => error), {
        timeout: 6_000,
      })
      .toMatchObject({ code: 'IM_AUTH_EXPIRED' });
  } finally {
    await node?.close();
    await Promise.all([
      endpoint.close(),
      matrix.close(),
      rm(profile, { recursive: true, force: true }),
    ]);
  }
});

it('inherits root community management and can separately grant it to an active member', async () => {
  const [endpoint, matrix] = await Promise.all([edge(), communityBackends()]);
  const profileDir = await mkdtemp(join(tmpdir(), 'dsh-community-operator-'));
  const host = new FakeDsh({ profileDir });
  let node: TestNode | undefined;
  try {
    const { origin } = endpoint;
    node = await startNode({
      DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
      DSH_COMMUNITY_ENABLED: 'true',
      DSH_PUBLIC_BASE_URL: origin,
      DSH_COMMUNITY_MATRIX_URL: matrix.url,
      DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
      DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
      DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
      DSH_S3_ENDPOINT: matrix.url,
      DSH_S3_BUCKET: 'media-fixture',
      DSH_S3_ACCESS_KEY_ID: s3Access,
      DSH_S3_SECRET_ACCESS_KEY: s3Secret,
    });
    endpoint.state.backend = node.baseUrl;
    const owner = new SiteClient(origin);
    const member = new SiteClient(origin);
    const ownerKey = new VirtualPasskey();
    const memberKey = new VirtualPasskey();
    const [{ accountId: ownerId }, { accountId: memberId }] = await Promise.all([
      owner.login(ownerKey, 'create', 'DSH', 'Host owner'),
      member.login(memberKey, 'create', 'DSH', 'Host member'),
    ]);
    const packageId = await node.app
      .get(CommunityDirectory)
      .bootstrap('operator-grants', 'Test package', ownerId);
    await owner.login(ownerKey, 'operate', 'DSH');
    const communityId = await owner.run({
      action: 'im.community.create',
      title: 'Observatory',
      packageId,
      slug: 'observatory',
    });
    await owner.run({
      action: 'im.community.policy',
      communityId,
      expectedVersion: 1,
      listed: false,
      joinPolicy: 'open',
    });
    await member.run({ action: 'im.community.join', communityId });

    await apply(host.ctx, { community: { enabled: true, allowPrivateOrigins: [origin] } });
    const add = (body: object) =>
      host.callJson<ManagedNode>(ROOT + '/admin/nodes', { method: 'POST', body });
    const initial = await add({ name: 'Observatory node', endpoint: origin });
    expect(initial.status).toBe(200);
    const operators = <T = unknown>({ id, revision }: ManagedNode, input: object) =>
      host.callJson<T>(ROOT + '/admin/community-operators', {
        method: 'POST',
        body: { ...input, target: { id, revision } },
      });
    expect(await operators(initial.body, { action: 'spaces' })).toMatchObject({
      status: 403,
      body: { error: { code: 'FORBIDDEN' } },
    });
    const saved = await add({ ...initial.body, token: ADMIN_TOKEN, nodeId: undefined });
    expect(saved.status).toBe(200);
    const setupCode = `dsh-setup-${createHmac(
      'sha256',
      Buffer.from(node.identity.privateKeyJwk.d, 'base64url'),
    )
      .update('dsh:node-root-admin:setup:v1')
      .digest('base64url')}`;
    expect(
      await host.callJson(ROOT + '/admin/root', {
        method: 'POST',
        body: {
          action: 'claim',
          target: { id: saved.body.id, revision: saved.body.revision },
          setupCode,
        },
      }),
    ).toEqual({
      status: 200,
      body: { nodeId: node.nodeId, state: 'claimed', administrator: true },
    });
    await approve(host, member, memberKey, 'existing');
    const before = (await view(host)).communities[0]!;
    expect(before).toMatchObject({ title: 'Observatory', canManage: false, canAddChats: false });
    const listInvites = () =>
      command(host, { action: 'im.community.list-invites', communityId: before.id });
    expect((await listInvites()).status).toBe(403);
    expect(endpoint.state.communityRootRequests.size).toBe(0);
    await approve(host, member, memberKey, 'operate');
    const after = await view(host);
    expect(after.communities).toMatchObject([
      { id: before.id, canManage: true, canManageRooms: false, canAddChats: false },
    ]);
    expect(after.permissions!.createPackages).toEqual([]);
    const inviteKey = randomUUID();
    const invite = await good<{ id: string; data: { url: string } }>(
      command(
        host,
        {
          action: 'im.community.invite',
          communityId: before.id,
          maxUses: 1,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        inviteKey,
      ),
    );
    expect(await good(operation(host, inviteKey))).toEqual(invite);
    expect(await good(listInvites())).toMatchObject({ data: { items: [{ id: invite.id }] } });
    expect(endpoint.state.communityRootRequests).toEqual(
      new Set([
        '/v1/community/me',
        '/v1/community/commands',
        `/v1/community/operations/${inviteKey}`,
        `/v1/community/communities/${communityId}/invites`,
      ]),
    );

    expect(
      await operators<CommunityAdminSpaces>(saved.body, { action: 'spaces', q: 'OBSERVATORY' }),
    ).toEqual({ status: 200, body: { items: [{ title: 'Observatory', id: communityId }] } });
    const row = { id: memberId, displayName: 'Host member', role: 'member', canManage: false };
    expect(
      await operators(saved.body, { action: 'members', communityId, q: 'Host member' }),
    ).toEqual({ status: 200, body: { items: [row] } });
    expect(
      await operators<CommunityAdminMember>(saved.body, {
        action: 'grant',
        communityId,
        accountId: memberId,
      }),
    ).toEqual({ status: 200, body: { ...row, role: 'admin', canManage: true } });
    expect(await member.good('/v1/community/me')).toMatchObject({
      operatorValid: false,
      communities: { items: [{ id: communityId, canManage: false }] },
    });
    await member.login(memberKey, 'operate', 'DSH');
    expect(await member.good('/v1/community/me')).toMatchObject({
      operatorValid: true,
      communities: { items: [{ id: communityId, canManage: true }] },
    });
  } finally {
    host.dispose();
    await node?.close();
    await Promise.all([
      endpoint.close(),
      matrix.close(),
      rm(profileDir, { recursive: true, force: true }),
    ]);
  }
});

it('bridges discovery, Passkeys, operations, media, and two installations without capability peer trust', async () => {
  const [a, b, alias, matrix] = await Promise.all([edge(), edge(), edge(), communityBackends()]);
  const leaves: TestNode[] = [];
  const hosts: FakeDsh[] = [];
  const dirs: string[] = [];
  try {
    for (const site of [a, b]) {
      const node = await startNode({
        DSH_COMMUNITY_ENABLED: 'true',
        DSH_PUBLIC_BASE_URL: site.origin,
        DSH_COMMUNITY_MATRIX_URL: matrix.url,
        DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
        DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
        DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
        DSH_S3_ENDPOINT: matrix.url,
        DSH_S3_BUCKET: 'media-fixture',
        DSH_S3_ACCESS_KEY_ID: s3Access,
        DSH_S3_SECRET_ACCESS_KEY: s3Secret,
      });
      leaves.push(node);
      site.state.backend = node.baseUrl;
    }
    const peerList = await fetch(b.origin + '/v1/peers', {
      headers: { 'x-dsh-admin-token': 'test-admin-token' },
    });
    expect(await peerList.json()).toEqual({ peers: [] });
    const credentials = new FakeCredentialStore();
    alias.state.backend = b.state.backend;
    const config = {
      community: { enabled: true, allowPrivateOrigins: [a.origin, b.origin, alias.origin] },
    };
    async function startHost(dir?: string) {
      const profileDir = dir ?? (await mkdtemp(join(tmpdir(), 'dsh-commons-community-')));
      if (!dir) dirs.push(profileDir);
      const host = new FakeDsh({ profileDir, credentials });
      hosts.push(host);
      await apply(host.ctx, config);
      return host;
    }
    const owner = await startHost();
    const member = await startHost();
    const second = await startHost();
    const site = new SiteClient(b.origin);
    const ownerKey = new VirtualPasskey();
    const memberKey = new VirtualPasskey();
    const ownerSession = await site.login(ownerKey, 'create', 'Provisioning', 'Host owner');
    const bootstrapId = await leaves[1]!.app
      .get(CommunityDirectory)
      .bootstrap('host-package', 'Test package', ownerSession.accountId);
    expect(
      await good<{ community?: unknown }>(owner.callRoute(ROOT + '/status')),
    ).not.toHaveProperty('community');
    expect([...owner.globalTools.keys()]).toEqual(['commons_control']);
    await approve(owner, site, ownerKey, 'existing');
    expect((await view(owner)).servicePackages).toEqual([
      expect.objectContaining({
        site: b.origin,
        packageId: bootstrapId,
        owner: true,
        operator: false,
      }),
    ]);
    await approve(owner, site, ownerKey, 'operate');
    expect((await view(owner)).servicePackages).toEqual([
      expect.objectContaining({
        site: b.origin,
        packageId: bootstrapId,
        owner: true,
        operator: true,
      }),
    ]);
    const localKey = join(dirs[0]!, 'node-key.json');
    await writeFile(localKey, JSON.stringify(leaves[1]!.identity), { mode: 0o600 });
    const admin = new FakeDsh({ profileDir: dirs[0] });
    hosts.push(admin);
    await apply(admin.ctx, {
      identity: { keyFile: localKey },
      node: { endpoint: b.origin },
      admin: { enabled: true, tokenKey: 'COMMONS_GUIDE_TEST_ADMIN' },
    });
    site.operator = ADMIN_TOKEN;
    const wrongOperator = await site.raw('/v1/community/packages/' + bootstrapId + '/audit');
    expect(wrongOperator.status).toBe(403);
    const { operatorToken } = await site.login(ownerKey, 'operate', 'Provisioning');
    expect(operatorToken).toBeDefined();
    const saveToken = (value: string) =>
      admin.callJson(ROOT + '/secrets', { method: 'POST', body: { value } });
    const listPeers = () =>
      admin.callJson(ROOT + '/admin', { method: 'POST', body: { action: 'peers.list' } });
    expect((await saveToken(operatorToken!)).status).toBe(200);
    expect(await listPeers()).toMatchObject({
      status: 401,
      body: { error: { code: 'UNAUTHENTICATED' } },
    });
    expect((await saveToken(ADMIN_TOKEN)).status).toBe(200);
    expect(await listPeers()).toEqual({ status: 200, body: { peers: [] } });
    const pack = (await view(owner)).permissions!.createPackages[0]!;
    const { id: space } = await done(owner, {
      action: 'im.community.create',
      title: 'Observatory',
      packageId: pack.id,
      slug: 'observatory',
    });
    const spaceState = (await view(owner)).communities.find((item) => item.id === space)!;
    await done(owner, {
      action: 'im.community.policy',
      communityId: space,
      listed: true,
      joinPolicy: 'invite',
      expectedVersion: spaceState.version,
    });
    const tokenKey = randomUUID();
    const invite = await good<{ data: { url: string } }>(
      command(
        owner,
        {
          action: 'im.community.invite',
          communityId: space,
          maxUses: 1,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        tokenKey,
      ),
    );
    expect((await good<{ data: unknown }>(operation(owner, tokenKey))).data).toEqual(invite.data);

    const { id: room } = await done(owner, {
      action: 'im.channel.create',
      packageId: pack.id,
      communityId: space,
      title: 'Discussion',
      kind: 'group',
      isPublic: true,
    });
    const { id: channel } = await done(owner, {
      action: 'im.channel.create',
      packageId: pack.id,
      communityId: space,
      title: 'Announcements',
      kind: 'channel',
      isPublic: true,
    });

    a.state.index = JSON.stringify({
      schemaVersion: 'dsh.community-index/1',
      title: 'Observatory sources',
      communities: [{ url: b.origin + '/c/observatory', title: 'Observatory' }],
    });
    for (const action of ['im.discovery.preview-source', 'im.discovery.subscribe']) {
      await good(command(member, { action, url: a.origin + '/index.json' }));
    }
    await good(command(member, { action: 'im.discovery.browse-site', address: b.origin }));
    expect((await view(member)).discovery!.site!.communities[0]!.title).toBe('Observatory');
    const aliasUrl = alias.origin + '/c/observatory';
    await good(
      command(member, {
        action: 'im.discovery.preview-community',
        url: aliasUrl,
        fromDirectory: true,
      }),
    );
    expect((await view(member)).discovery!.verified[aliasUrl]).toEqual({
      url: b.origin + '/c/observatory',
      listed: true,
    });
    const listedPreview = await good(
      command(member, {
        action: 'im.discovery.preview-community',
        url: b.origin + '/c/observatory',
        fromDirectory: true,
      }),
    );
    const participant = new SiteClient(b.origin);
    await approve(member, participant, memberKey, 'create', 'Site member');
    const published = (await view(owner)).communities.find((item) => item.id === space)!;
    await done(owner, {
      action: 'im.community.policy',
      communityId: space,
      listed: false,
      joinPolicy: 'invite',
      expectedVersion: published.version,
    });
    const withdrawn = await command(member, {
      action: 'im.discovery.join',
      previewId: listedPreview.id,
    });
    expect(withdrawn.status).toBe(404);
    expect(await withdrawn.json()).toMatchObject({ error: { code: 'IM_COMMUNITY_NOT_LISTED' } });
    const preview = await good(
      command(member, {
        action: 'im.discovery.preview-community',
        url: invite.data.url,
        fromDirectory: false,
      }),
    );
    const avatar = pngPortrait();
    await good(
      command(member, {
        action: 'im.account.avatar',
        origin: b.origin,
        image: avatar.toString('base64'),
      }),
    );
    const avatarUrl = (await view(member)).me.avatarUrl!;
    expect(Buffer.from(await (await member.callRoute(avatarUrl)).arrayBuffer())).toEqual(avatar);
    expect((await second.callRoute(avatarUrl)).status).toBe(404);
    expect(
      (
        await command(member, {
          action: 'im.account.avatar',
          origin: b.origin,
          image: Buffer.from('not-an-image').toString('base64'),
        })
      ).status,
    ).toBe(415);
    const claimKey = randomUUID();
    const joinIntent = { action: 'im.discovery.join', previewId: preview.id };
    expect(await done(member, joinIntent, claimKey)).toEqual(
      await done(member, joinIntent, claimKey),
    );
    expect((await command(second, joinIntent)).status).toBe(422);
    const membership = (await view(member)).communities[0]!;
    expect(membership.title).toBe('Observatory');
    expect(membership.memberCount).toBe(2);
    expect(membership.id).not.toBe(space);
    expect((await view(second)).communities).toHaveLength(0);
    expect(a.state.leaked).toBe(false);

    const ownerDirectory = (await view(owner)).discovery!.accounts![0]!.directoryRef!;
    const known = (await readPage(owner, 'members', space)).items.find(
      (person) => person.name === 'Site member',
    )!;
    const profile = await readPage(owner, 'member', known.id);
    expect(profile.user).toMatchObject({
      name: 'Site member',
      site: b.origin,
      avatarUrl: expect.any(String),
    });
    expect(profile.items).toEqual([]);
    expect((await readPage(owner, 'directory', ownerDirectory)).items).toEqual([]);
    expect((await second.callRoute(`${STATUS}&view=member&ref=${known.id}`)).status).toBe(404);

    a.state.index = '{';
    await good(
      command(member, { action: 'im.discovery.refresh-source', url: a.origin + '/index.json' }),
    );
    expect((await view(member)).discovery!.sources[0]).toMatchObject({
      error: 'IM_SOURCE_INVALID',
      entries: [{ title: 'Observatory' }],
    });
    a.state.index = JSON.stringify({
      schemaVersion: 'dsh.community-index/1',
      title: 'Withdrawn',
      communities: [],
    });
    await good(
      command(member, { action: 'im.discovery.refresh-source', url: a.origin + '/index.json' }),
    );
    expect((await view(member)).discovery!.sources[0]!.entries).toEqual([]);

    const memberRooms = (await view(member)).chats;
    const memberRoom = memberRooms.find((item) => item.title === 'Discussion')!.id;
    const memberChannel = memberRooms.find((item) => item.title === 'Announcements')!.id;
    await done(member, { action: 'im.members.join', chatId: memberRoom });
    await done(member, { action: 'im.members.join', chatId: memberChannel });
    const ownerGovernance = `${ROOT}/im/governance?chat=${channel}`;
    const memberGovernance = `${ROOT}/im/governance?chat=${memberChannel}`;
    const rule = { text: 'Keep the Observatory mark visible.' };
    expect((await view(owner)).chats.find(({ id }) => id === channel)).toMatchObject({
      governance: true,
      avatarVersion: 0,
    });
    expect((await view(owner)).chats.find(({ id }) => id === room)?.governance).toBe(false);
    expect(
      await good(owner.callRoute(`${ownerGovernance}&view=rule`, { method: 'PUT', body: rule })),
    ).toEqual({ ...rule, version: 1 });
    expect(
      (await member.callRoute(`${memberGovernance}&view=rule`, { method: 'PUT', body: rule }))
        .status,
    ).toBe(403);
    const grantResponse = await owner.callRoute(`${ownerGovernance}&view=agent`, {
      method: 'PUT',
      body: { name: 'Observatory reviewer' },
    });
    expect(grantResponse.status).toBe(200);
    expect(grantResponse.headers.get('cache-control')).toBe('no-store');
    const grant = (await grantResponse.json()) as CommunityGovernanceAgentGrant;
    expect(grant).toEqual({ agent: { name: 'Observatory reviewer' }, token: expect.any(String) });

    const original = avatar.toString('base64');
    expect(
      await good<CommunityRoomAvatar>(
        owner.callRoute(`${ownerGovernance}&view=avatar`, {
          method: 'PUT',
          body: { image: original, expectedVersion: 0 },
        }),
      ),
    ).toEqual({ image: original, version: 1 });
    const avatarPath = (await view(member)).chats.find(({ id }) => id === memberChannel)?.avatarUrl;
    expect(avatarPath).toBe(`${memberGovernance}&view=avatar&version=1`);
    const currentAvatar = await member.callRoute(avatarPath!);
    expect(currentAvatar.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await currentAvatar.arrayBuffer())).toEqual(avatar);
    expect((await second.callRoute(avatarPath!)).status).toBe(404);

    const avatarProposal = {
      id: randomUUID(),
      text: 'Celebrate a model release',
      image: pngPortrait(140).toString('base64'),
      closesAt: new Date(Date.now() + 60_000).toISOString(),
      restoreAt: new Date(Date.now() + 120_000).toISOString(),
    };
    const propose = () =>
      good<{ proposal: CommunityGovernanceProposal }>(
        member.callRoute(`${memberGovernance}&view=proposal`, {
          method: 'POST',
          body: avatarProposal,
        }),
      );
    const created = await propose();
    expect(created.proposal).toMatchObject({
      id: avatarProposal.id,
      status: 'voting',
      eligible: 2,
    });
    expect(await propose()).toEqual(created);
    const proposalId = created.proposal.id;
    const summary = await good<CommunityGovernance>(owner.callRoute(ownerGovernance));
    expect(summary.proposals).toHaveLength(1);
    expect(summary.proposals[0]?.authorId).not.toBe(created.proposal.authorId);
    expect(JSON.stringify(summary)).not.toContain(grant.token!);
    const detail = await good<CommunityGovernanceDetail>(
      owner.callRoute(`${ownerGovernance}&view=proposal&proposal=${proposalId}`),
    );
    expect(detail).toMatchObject({ originalImage: original, candidateImage: avatarProposal.image });
    const vote = (choice: 'yes' | 'no' | null) =>
      good<{ proposal: CommunityGovernanceProposal }>(
        owner.callRoute(`${ownerGovernance}&view=vote&proposal=${proposalId}`, {
          method: 'PUT',
          body: { vote: choice },
        }),
      );
    expect((await vote('yes')).proposal).toMatchObject({ yes: 1, no: 0, myVote: 'yes' });
    expect((await vote('no')).proposal).toMatchObject({ yes: 0, no: 1, myVote: 'no' });
    expect((await vote(null)).proposal).toMatchObject({ yes: 0, no: 0, myVote: null });
    expect(
      (await second.callRoute(`${ownerGovernance}&view=proposal&proposal=${proposalId}`)).status,
    ).toBe(404);

    expect((await view(owner)).chats.find((item) => item.id === room)?.memberCount).toBe(2);
    expect((await readPage(owner, 'directory', ownerDirectory, '&q=Site')).items).toEqual([
      profile.user,
    ]);
    expect((await readPage(owner, 'directory', ownerDirectory, '&q=no-match')).items).toEqual([]);
    expect((await readPage(owner, 'member', known.id)).items.toSorted()).toEqual(
      [room, channel].toSorted(),
    );
    expect((await owner.callRoute(`${STATUS}&view=directory&ref=${known.id}`)).status).toBe(404);
    expect(
      (
        await command(member, {
          action: 'im.messages.announce',
          chatId: memberChannel,
          text: 'Forbidden',
        })
      ).status,
    ).toBe(403);

    const announce = {
      action: 'im.messages.announce',
      chatId: channel,
      text: 'Observation at dusk',
    };
    const announceKey = randomUUID();
    b.state.drop = true;
    expect((await command(owner, announce, announceKey)).status).toBe(503);
    await expect
      .poll(async () => (await operation(owner, announceKey)).status, { timeout: 6_000 })
      .toBe(200);
    expect(
      (await readPage(member, 'messages', memberChannel)).items.map((item) => item.content),
    ).toEqual([{ type: 'text', text: 'Observation at dusk' }]);
    expect(
      (await readPage(owner, 'audit', channel)).items.filter(
        (item) => item.action === announce.action,
      ),
    ).toHaveLength(1);
    expect((await member.callRoute(`${STATUS}&view=audit&ref=${memberChannel}`)).status).toBe(403);

    const uploadId = randomUUID();
    const mediaPath = ROOT + '/im/media?chat=' + memberRoom;
    const binary = Buffer.from('community-file');
    await good(
      member.callRoute(mediaPath, {
        method: 'POST',
        body: { uploadId, size: binary.length, kind: 'file', name: 'notes.txt' },
      }),
    );
    await good(
      member.callRoute(mediaPath + '&upload=' + uploadId + '&part=0', {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        rawBody: binary,
      }),
    );
    const { mediaId } = await good<{ mediaId: string }>(
      member.callRoute(mediaPath + '&upload=' + uploadId, { method: 'POST' }),
    );
    await done(member, {
      action: 'im.messages.send',
      chatId: memberRoom,
      content: { type: 'text', text: 'My notes' },
      mediaIds: [mediaId],
    });
    const messages = await readPage(owner, 'messages', room, '&q=notes');
    const message = messages.items[0]!;
    expect(message.attachments?.[0]?.name).toBe('notes.txt');
    const download = await owner.callRoute(message.attachments![0]!.url);
    expect(download.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await download.arrayBuffer())).toEqual(binary);
    expect((await second.callRoute(message.attachments![0]!.url)).status).toBe(404);
    await good(
      command(owner, {
        action: 'im.personal.update',
        chatId: room,
        operation: 'read',
        messageId: message.id,
      }),
    );
    await good(
      command(owner, { action: 'im.personal.update', chatId: room, operation: 'mark-unread' }),
    );
    expect((await view(owner)).chats.find((item) => item.id === room)).toMatchObject({
      unreadCount: 0,
      manuallyUnread: true,
    });
    await good(
      command(owner, { action: 'im.personal.update', chatId: room, operation: 'mark-read' }),
    );
    expect((await view(owner)).chats.find((item) => item.id === room)).toMatchObject({
      unreadCount: 0,
      manuallyUnread: false,
    });

    await good(
      command(owner, {
        action: 'im.messages.forward',
        chatId: 'saved',
        fromChatId: room,
        messageIds: [message.id],
      }),
    );
    const favorite = (await view(owner)).messages['saved']![0]!;
    expect(favorite.content).toEqual({ type: 'text', text: 'My notes' });
    const savedFile = favorite.attachments![0]!;
    expect(savedFile.name).toBe('notes.txt');
    expect(Buffer.from(await (await owner.callRoute(savedFile.url)).arrayBuffer())).toEqual(binary);
    expect((await second.callRoute(savedFile.url)).status).toBe(404);

    const favorites = [
      { kind: 'community', id: space, title: 'Observatory', site: b.origin },
      { kind: 'channel', id: channel, title: 'Announcements', site: b.origin },
      { kind: 'group', id: room, title: 'Discussion', site: b.origin },
      { kind: 'user', id: known.id, title: 'Site member', site: b.origin },
    ];
    const updateFavorite = (host: FakeDsh, kind: string, targetId: string, selected = true) =>
      command(host, { action: 'im.favorites.update', kind, targetId, selected });
    const wrongKind = await updateFavorite(owner, 'group', channel);
    expect(wrongKind.status).toBe(404);
    expect(await wrongKind.json()).toMatchObject({ error: { code: 'IM_NOT_FOUND' } });
    const invalidFavorite = await updateFavorite(owner, 'message', favorite.id);
    expect(invalidFavorite.status).toBe(400);
    expect(await invalidFavorite.json()).toMatchObject({ error: { code: 'IM_INVALID_INPUT' } });
    await Promise.all(favorites.map(({ kind, id }) => good(updateFavorite(owner, kind, id))));
    await good(updateFavorite(owner, 'channel', channel));
    expect((await view(owner)).favorites).toHaveLength(favorites.length);
    expect((await view(member)).favorites).toEqual([]);
    expect((await updateFavorite(member, 'community', space)).status).toBe(404);

    const reopened = await startHost(dirs[0]!);
    const restored = await view(reopened);
    expect(restored.favorites).toHaveLength(favorites.length);
    expect(restored.favorites).toEqual(expect.arrayContaining(favorites));
    expect(restored.messages['saved']![0]!.content).toEqual(favorite.content);
    expect((await readPage(reopened, 'member', known.id)).user).toEqual(profile.user);
    await good(updateFavorite(reopened, 'user', known.id, false));
    await good(updateFavorite(reopened, 'user', known.id, false));
    expect((await view(reopened)).favorites).toHaveLength(favorites.length - 1);

    await done(member, {
      action: 'im.messages.poll',
      chatId: memberRoom,
      poll: { question: 'Meet when?', options: ['Dawn', 'Dusk'], multiple: false, anonymous: true },
    });
    const ballot = (await readPage(owner, 'messages', room)).items.at(-1)!;
    expect(ballot.content.type).toBe('poll');
    expect((await readPage(owner, 'messages', room, '&q=.txt')).items).toMatchObject([
      { id: message.id },
    ]);
    expect(
      (await readPage(owner, 'messages', room, `&anchor=${message.id}`)).items.map(({ id }) => id),
    ).toEqual([message.id]);
    expect(
      (await owner.callRoute(`${STATUS}&view=messages&ref=${channel}&anchor=${message.id}`)).status,
    ).toBe(404);
    await good(
      command(owner, {
        action: 'im.messages.vote',
        chatId: room,
        messageId: ballot.id,
        choices: [1],
      }),
    );
    await good(
      command(owner, {
        action: 'im.messages.react',
        chatId: room,
        messageId: ballot.id,
        emoji: '👍',
        selected: true,
      }),
    );
    const memberHistory = await readPage(member, 'messages', memberRoom);
    const visiblePoll = memberHistory.items.at(-1)!;
    expect(memberHistory.polls?.[visiblePoll.id]).toMatchObject({
      options: [{ votes: 0 }, { votes: 1 }],
      myVotes: [],
    });
    expect(visiblePoll.reactions).toEqual([{ emoji: '👍', count: 1, mine: false }]);
    const exported = await good<{ data: { sites: string[] } }>(
      command(member, { action: 'im.discovery.export-sites' }),
    );
    expect(exported.data).toEqual({ sites: [b.origin] });
    await good(
      command(second, { action: 'im.discovery.import-sites', sites: exported.data.sites }),
    );
    expect((await view(second)).discovery!.accounts![0]!.signedIn).toBe(false);
    await approve(second, participant, memberKey, 'existing');
    const joined = (await view(second)).communities[0]!;
    expect(joined.id).toBe(membership.id);
    b.state.offline = true;
    const offline = await view(second);
    expect(offline.offlineCommunities).toEqual([
      { id: joined.id, title: joined.title, color: joined.color },
    ]);
    expect(offline.communities).toEqual([]);
    expect(offline.chats.filter((chat) => chat.kind !== 'saved')).toEqual([]);
    expect((await view(second)).offlineCommunities).toEqual(offline.offlineCommunities);
    expect((await view(await startHost(dirs[2]!))).offlineCommunities).toBeUndefined();

    const storage = new CommunityStorage({ dir: dirs[2]! }, () => credentials);
    const session = (await storage.session(b.origin))!;
    await storage.saveSession(b.origin, { ...session, expiresAt: new Date(0).toISOString() });
    expect((await view(second)).offlineCommunities).toBeUndefined();
    await storage.saveSession(b.origin, session);
    expect((await view(second)).offlineCommunities).toBeUndefined();
    b.state.offline = false;
    const reconnected = await view(second);
    expect(reconnected.communities[0]).toEqual(joined);
    expect(reconnected.offlineCommunities).toBeUndefined();

    const localPreferences = {
      drafts: { [memberRoom]: 'Private draft' },
      folders: [{ id: 'observations', name: 'Observations' }],
      recentSearches: [],
      settings: { ...DEFAULT_SETTINGS, textSize: 120 },
      blockedUsers: [],
    };
    await good(
      command(member, {
        action: 'im.preferences.update',
        principal: (await view(member)).me.id,
        preferences: localPreferences,
      }),
    );
    expect((await view(second)).local).toBeUndefined();
    const restarted = await startHost(dirs[1]!);
    expect((await view(restarted)).communities[0]!.id).toBe(membership.id);
    expect((await view(restarted)).local).toEqual(localPreferences);
    const metadata = await readFile(join(dirs[1]!, 'dsh-commons-community.json'), 'utf8');
    expect(metadata).not.toContain(invite.data.url);
    expect(metadata).not.toMatch(/accessToken|refreshToken|deviceCode|operatorToken/);
    const sessions = await good<{ data: { id: string; current: boolean }[] }>(
      command(restarted, { action: 'im.account.sessions', origin: b.origin }),
    );
    expect(sessions.data).toHaveLength(2);
    const other = sessions.data.find((item) => !item.current)!;
    await good(
      command(restarted, { action: 'im.account.revoke', origin: b.origin, sessionId: other.id }),
    );
    const revoked = await view(second);
    expect(revoked.communities).toHaveLength(0);
    expect(revoked.offlineCommunities).toBeUndefined();
    b.state.offline = true;
    expect((await view(second)).offlineCommunities).toBeUndefined();
    b.state.offline = false;
    expect((await view(restarted)).communities[0]!.id).toBe(membership.id);

    await good(command(owner, { action: 'im.personal.update', chatId: room, operation: 'hide' }));
    expect((await readPage(owner, 'member', known.id)).items).toEqual([channel]);
    await good(command(owner, { action: 'im.personal.update', chatId: room, operation: 'clear' }));
    expect((await owner.callRoute(savedFile.url)).status).toBe(404);
    expect((await view(owner)).messages['saved']?.[0]?.content).toEqual(favorite.content);
    await done(member, { action: 'im.members.leave', chatId: memberChannel });
    expect((await readPage(owner, 'directory', ownerDirectory)).items).toEqual([]);
    await done(member, { action: 'im.community.leave', communityId: membership.id });
    expect((await owner.callRoute(`${STATUS}&view=member&ref=${known.id}`)).status).toBe(404);
    const channelVersion = (await view(owner)).chats.find((item) => item.id === channel)!.version;
    await done(owner, {
      action: 'im.channel.delete',
      chatId: channel,
      expectedVersion: channelVersion,
    });
    expect((await view(owner)).chats.some((item) => item.id === channel)).toBe(false);
    expect((await readPage(owner, 'audit', pack.id)).items).toContainEqual(
      expect.objectContaining({
        action: 'im.channel.delete',
        chatId: channel,
        actorName: 'Host owner',
      }),
    );
    expect((await view(reopened)).favorites).toContainEqual(favorites[1]);
    await good(updateFavorite(reopened, 'channel', channel, false));
    expect((await view(reopened)).favorites?.some(({ id }) => id === channel)).toBe(false);
    await approve(reopened, participant, memberKey, 'existing');
    const switched = await view(reopened);
    expect(switched.me.name).toBe('Site member');
    expect(switched.favorites).toEqual([]);
    // The other Host on this profile saw the prior account and has not refreshed since the switch.
    b.state.offline = true;
    expect((await view(owner)).offlineCommunities).toBeUndefined();
    await good(command(restarted, { action: 'im.account.forget', origin: b.origin }));
    const forgotten = await view(restarted);
    expect(forgotten.discovery?.accounts).toEqual([]);
    expect(forgotten.offlineCommunities).toBeUndefined();
    b.state.offline = false;
    const staleAccount = await updateFavorite(reopened, 'community', space, false);
    expect(staleAccount.status).toBe(404);
    expect(await staleAccount.json()).toMatchObject({ error: { code: 'IM_NOT_FOUND' } });
  } finally {
    await setTimeout(0);
    await Promise.all(leaves.map((node) => node.close()));
    await Promise.all([a.close(), b.close(), alias.close(), matrix.close()]);
    await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
  }
}, 65_000);
