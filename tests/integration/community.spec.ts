import { randomUUID } from 'node:crypto';
import { describe, expect, beforeAll, afterAll, it } from 'vitest';
import {
  generateNodeKeyPair,
  nodeRootAdminPath,
  nodeRootSetupCodeSchema,
  nodeSettingsPath,
  nodeSettingsResponseSchema,
  type NodeSettings,
} from '@dsh-commons/protocol';
import {
  communityAdminMemberSchema,
  communityAdminMembersSchema,
  communityAdminSpacesPath,
  communityAdminSpacesSchema,
  communityPackageBootstrapPath,
  communityPackageBootstrapResultSchema,
  verifyCommunityCard,
} from '@dsh-commons/protocol/community';
import { DB_HANDLE } from '../../apps/node-server/src/common/tokens.ts';
import type { DbHandle } from '../../apps/node-server/src/db/db.service.ts';
import { CommunityDirectory } from '../../apps/node-server/src/community/spaces.ts';
import { CommunityMedia } from '../../apps/node-server/src/community/media.ts';
import { pruneChatHistory } from '../../apps/node-server/src/community/retention.ts';
import { NodeSettingsService } from '../../apps/node-server/src/identity/node-settings.service.ts';
import {
  createNodeApp,
  testConfig,
  type NodeInstance,
} from '../../apps/node-server/src/testing/node-harness.ts';
import {
  communityBackends,
  matrixAs,
  matrixHs,
  s3Access,
  s3Secret,
} from '../support/community-backends.ts';
import {
  SiteClient,
  VirtualPasskey,
  digest,
  inviteCode,
  png,
} from '../support/community-client.ts';

const api = '/v1/community';
const origin = 'http://localhost:18090';
const expiry = () => new Date(Date.now() + 3600_000).toISOString();
const label = 'Desktop';
const globalOptions = {
  DSH_COMMUNITY_ENABLED: 'true',
  DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
  DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
  DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
};

describe('community service over HTTP', () => {
  let node: NodeInstance;
  let backend: Awaited<ReturnType<typeof communityBackends>>;
  let publicClient: SiteClient;
  let setupCode: string;
  const client = () => new SiteClient(node.baseUrl, origin);

  async function open(name: string, operator = false) {
    const site = client();
    const key = new VirtualPasskey();
    const account = await site.login(key, 'create', label, name);
    if (operator) await site.login(key, 'operate', label);
    return { site, key, account };
  }

  beforeAll(async () => {
    backend = await communityBackends();
    const key = await generateNodeKeyPair();
    node = await createNodeApp(
      testConfig({
        ...globalOptions,
        DSH_PUBLIC_BASE_URL: origin,
        DSH_COMMUNITY_MATRIX_URL: backend.url,
        DSH_PRIVATE_KEY_JWK: JSON.stringify(key.privateKeyJwk),
        DSH_S3_ENDPOINT: backend.url,
        DSH_S3_BUCKET: 'media-fixture',
        DSH_S3_ACCESS_KEY_ID: s3Access,
        DSH_S3_SECRET_ACCESS_KEY: s3Secret,
        DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
      }),
      {
        logger: {
          log(message: unknown) {
            if (String(message).includes('等待领取 root 管理员')) {
              setupCode = nodeRootSetupCodeSchema.parse(String(message).split('\n').at(-1));
            }
          },
          error: () => {},
          warn: () => {},
        },
      },
    );
    publicClient = client();
  });

  afterAll(async () => {
    await node?.close();
    await backend?.close();
  });

  it('limits package bootstrap to node administrators and reuses the package on concurrent retry', async () => {
    const [owner, another] = await Promise.all([
      open('Bootstrap owner', true),
      open('Another bootstrap account'),
    ]);
    const input = {
      key: randomUUID(),
      title: 'Service package',
      ownerAccountId: owner.account.accountId,
    };
    const provision = (payload: object, token?: string) =>
      owner.site.raw(communityPackageBootstrapPath, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { 'x-dsh-admin-token': token } : {}),
        },
        body: JSON.stringify(payload),
      });
    const denied = await provision(input);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });

    const replies = await Promise.all([
      provision(input, 'test-admin-token'),
      provision(input, 'test-admin-token'),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    const [first, retried] = await Promise.all(
      replies.map(async (reply) => communityPackageBootstrapResultSchema.parse(await reply.json())),
    );
    expect(retried).toEqual(first);
    expect((await owner.site.me()).packages.items).toEqual([
      expect.objectContaining({ id: first!.packageId, owner: true, title: input.title }),
    ]);
    expect((await another.site.me()).packages.items).toEqual([]);

    const conflict = await provision(
      { ...input, ownerAccountId: another.account.accountId },
      'test-admin-token',
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: { code: 'IM_CONFLICT' } });
    const malformed = await provision({ ...input, ownerAccountId: 'unknown' }, 'test-admin-token');
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: 'IM_INVALID_INPUT' } });
  });

  it('finds joined members and grants node-admin operating rights only in the selected community', async () => {
    const [owner, member, outsider] = await Promise.all([
      open('Operator grant owner', true),
      open('Operator grant candidate'),
      open('Operator grant outsider'),
    ]);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap(
      'operator-grants',
      'Operator grants',
      owner.account.accountId,
    );
    const create = (slug: string, title: string) =>
      owner.site.run({ action: 'im.community.create', packageId, slug, title });
    const selected = await create('operator-grants-primary', 'Operator grants primary');
    const sibling = await create('operator-grants-sibling', 'Operator grants sibling');
    for (const communityId of [selected, sibling]) {
      await owner.site.run({
        action: 'im.community.policy',
        communityId,
        listed: false,
        joinPolicy: 'open',
        expectedVersion: 1,
      });
      await member.site.run({ action: 'im.community.join', communityId });
    }
    const apiPath = `${communityAdminSpacesPath}/${selected}`;
    const list = `${apiPath}/members`;
    const write = `${apiPath}/operators`;
    const admin = async (path: string, accountId?: string) => {
      const headers = new Headers({ 'x-dsh-admin-token': 'test-admin-token' });
      if (accountId) headers.set('content-type', 'application/json');
      const response = await publicClient.raw(path, {
        headers,
        method: accountId ? 'PUT' : 'GET',
        body: accountId ? JSON.stringify({ accountId }) : undefined,
      });
      return {
        status: response.status,
        headers: response.headers,
        body: (await response.json()) as unknown,
      };
    };
    expect((await publicClient.good('/.well-known/dsh-commons')).server.features).toContain(
      'community.operator-grants',
    );
    expect(await owner.site.request(list)).toMatchObject({
      status: 401,
      body: { error: { code: 'UNAUTHENTICATED' } },
    });
    expect(
      await owner.site.request(write, {
        method: 'PUT',
        body: { accountId: member.account.accountId },
      }),
    ).toMatchObject({
      status: 401,
      body: { error: { code: 'UNAUTHENTICATED' } },
    });
    const searchSpaces = await admin(`${communityAdminSpacesPath}?q=GRANTS%20PRIMARY`);
    expect(searchSpaces.status).toBe(200);
    expect(communityAdminSpacesSchema.parse(searchSpaces.body).items).toEqual([
      { id: selected, title: 'Operator grants primary' },
    ]);
    const match = await admin(`${list}?q=GRANT%20CANDIDATE`);
    expect(match.headers.get('cache-control')).toBe('no-store');
    expect(communityAdminMembersSchema.parse(match.body).items).toEqual([
      {
        id: member.account.accountId,
        displayName: 'Operator grant candidate',
        role: 'member',
        canManage: false,
      },
    ]);
    expect(communityAdminMembersSchema.parse((await admin(`${list}?q=%25`)).body).items).toEqual(
      [],
    );
    expect(
      communityAdminMembersSchema.parse((await admin(`${list}?q=outsider`)).body).items,
    ).toEqual([]);
    expect(await admin(write, outsider.account.accountId)).toMatchObject({
      status: 404,
      body: { error: { code: 'IM_NOT_FOUND' } },
    });
    expect(await admin(`${communityAdminSpacesPath}/${randomUUID()}/members`)).toMatchObject({
      status: 404,
      body: { error: { code: 'IM_NOT_FOUND' } },
    });
    expect(await admin(write, 'malformed')).toMatchObject({
      status: 400,
      body: { error: { code: 'IM_INVALID_INPUT' } },
    });
    const grantOwner = await admin(write, owner.account.accountId);
    expect(communityAdminMemberSchema.parse(grantOwner.body)).toMatchObject({
      role: 'owner',
      canManage: true,
    });
    const grants = await Promise.all([
      admin(write, member.account.accountId),
      admin(write, member.account.accountId),
    ]);
    for (const grant of grants) {
      expect(grant.status).toBe(200);
      expect(communityAdminMemberSchema.parse(grant.body)).toMatchObject({
        role: 'admin',
        canManage: true,
      });
    }

    const invites = (communityId: string) =>
      member.site.request(`${api}/communities/${communityId}/invites`);
    expect(await invites(selected)).toMatchObject({
      status: 403,
      body: { error: { code: 'IM_OPERATOR_REQUIRED' } },
    });
    await member.site.login(member.key, 'operate', label);
    const permissions = (await member.site.me()).communities.items;
    expect(permissions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: selected, canManage: true, role: 'admin' }),
        expect.objectContaining({ id: sibling, canManage: false, role: 'member' }),
      ]),
    );
    expect((await member.site.me()).packages.items).toEqual([]);
    expect((await invites(selected)).status).toBe(200);
    expect((await invites(sibling)).status).toBe(403);
    const issue = {
      action: 'im.community.invite',
      communityId: selected,
      digest: digest(inviteCode()),
      maxUses: 1,
      expiresAt: expiry(),
    };
    expect((await member.site.command(issue)).status).toBe(200);
    expect((await member.site.command({ ...issue, communityId: sibling })).status).toBe(403);

    await owner.site.run({
      action: 'im.community.role',
      communityId: selected,
      userId: member.account.accountId,
      role: 'member',
    });
    expect((await invites(selected)).status).toBe(403);
    expect((await admin(write, member.account.accountId)).status).toBe(200);
    await member.site.run({ action: 'im.community.leave', communityId: selected });
    expect(
      communityAdminMembersSchema.parse((await admin(`${list}?q=candidate`)).body).items,
    ).toEqual([]);
    expect(await admin(write, member.account.accountId)).toMatchObject({
      status: 404,
      body: { error: { code: 'IM_NOT_FOUND' } },
    });
    await member.site.run({ action: 'im.community.join', communityId: selected });
    expect((await invites(selected)).status).toBe(403);
    await owner.site.run({
      action: 'im.package.state',
      packageId,
      state: 'paused',
      expectedVersion: 1,
    });
    expect(await admin(write, member.account.accountId)).toMatchObject({
      status: 409,
      body: { error: { code: 'IM_CONFLICT' } },
    });
  });

  it('automatically authorizes the claimed root credential only for joined active communities', async () => {
    const [owner, member] = await Promise.all([
      open('Root permissions package owner', true),
      open('Root permissions member'),
    ]);
    const credential = `dsh-root-${inviteCode()}`;
    const claimed = await publicClient.request(nodeRootAdminPath, {
      method: 'POST',
      body: { nodeId: node.nodeId, setupCode, credential },
    });
    expect(claimed).toMatchObject({ status: 200, body: { administrator: true } });
    expect((await publicClient.good('/.well-known/dsh-commons')).server.features).toContain(
      'community.root-operator',
    );

    const packageId = await node.app
      .get(CommunityDirectory)
      .bootstrap('root-operator', 'Root permissions', owner.account.accountId);
    const communityId = await owner.site.run({
      action: 'im.community.create',
      packageId,
      slug: 'root-permissions',
      title: 'Root permissions',
    });
    await owner.site.run({
      action: 'im.community.policy',
      communityId,
      listed: false,
      joinPolicy: 'open',
      expectedVersion: 1,
    });
    const invites = `${api}/communities/${communityId}/invites`;
    const request = async (
      path: string,
      {
        admin = credential,
        site = member.site,
        body,
        key = randomUUID(),
      }: { admin?: string; site?: SiteClient; body?: unknown; key?: string } = {},
    ) => {
      const headers = new Headers({ 'x-dsh-admin-token': admin });
      if (body !== undefined) {
        headers.set('content-type', 'application/json');
        headers.set('idempotency-key', key);
      }
      const res = await site.raw(path, {
        headers,
        method: body === undefined ? 'GET' : 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    };

    expect(await request(invites, { site: publicClient })).toMatchObject({
      status: 401,
      body: { error: { code: 'IM_COMMUNITY_SIGN_IN_REQUIRED' } },
    });
    await member.site.run({ action: 'im.community.join', communityId });
    expect(await request(invites)).toMatchObject({
      status: 403,
      body: { error: { code: 'IM_OPERATOR_REQUIRED' } },
    });
    await member.site.login(member.key, 'operate', label);
    expect(await request(`${api}/me`)).toMatchObject({
      status: 200,
      body: {
        operatorValid: true,
        packages: { items: [] },
        communities: {
          items: [{ id: communityId, canManage: true, canManageRooms: false, role: 'member' }],
        },
      },
    });
    expect(await request(`${api}/communities?limit=1`)).toMatchObject({
      status: 200,
      body: { items: [{ id: communityId, canManage: true, canManageRooms: false }] },
    });
    expect((await member.site.me()).communities.items).toMatchObject([
      { id: communityId, canManage: false, role: 'member' },
    ]);

    const key = randomUUID();
    const issue = {
      action: 'im.community.invite',
      communityId,
      digest: digest(inviteCode()),
      maxUses: 1,
      expiresAt: expiry(),
    };
    const commands = `${api}/commands`;
    for (const admin of ['test-admin-token', `dsh-root-${inviteCode()}`]) {
      expect(await request(commands, { admin, body: issue, key })).toMatchObject({
        status: 403,
        body: { error: { code: 'IM_FORBIDDEN' } },
      });
    }
    const created = await request(commands, { body: issue, key });
    expect(created).toMatchObject({ status: 200, body: { ok: true, id: expect.any(String) } });
    expect(await request(commands, { body: issue, key })).toEqual(created);
    expect(await request(`${api}/operations/${key}`)).toEqual(created);
    expect((await member.site.request(`${api}/operations/${key}`)).status).toBe(403);
    expect(await request(invites)).toMatchObject({
      status: 200,
      body: { items: [{ id: created.body.id, remaining: 1 }] },
    });
    for (const body of [
      { action: 'im.community.role', communityId, userId: member.account.accountId, role: 'admin' },
      { action: 'im.package.state', packageId, state: 'paused', expectedVersion: 1 },
      {
        action: 'im.channel.create',
        packageId,
        communityId,
        title: 'Root room',
        kind: 'group',
        isPublic: false,
      },
    ]) {
      expect(await request(commands, { body })).toMatchObject({
        status: 403,
        body: { error: { code: 'IM_FORBIDDEN' } },
      });
    }

    await owner.site.run({
      action: 'im.package.state',
      packageId,
      state: 'paused',
      expectedVersion: 1,
    });
    expect((await request(invites)).status).toBe(403);
    expect(await request(`${api}/communities`)).toMatchObject({
      status: 200,
      body: { items: [{ id: communityId, canManage: false }] },
    });
    await owner.site.run({
      action: 'im.package.state',
      packageId,
      state: 'active',
      expectedVersion: 2,
    });
    await member.site.run({ action: 'im.community.leave', communityId });
    expect((await request(invites)).status).toBe(403);
    expect((await request(`${api}/operations/${key}`)).status).toBe(403);
  });

  it('uses one-time, origin-bound passkey challenges, refresh rotation, step-up and device recovery', async () => {
    const browserPage = await publicClient.raw('/community/verify');
    expect(await browserPage.text()).toContain('/community/verify.js');
    expect(browserPage.headers.get('referrer-policy')).toBe('no-referrer');
    expect(browserPage.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(await (await publicClient.raw('/community/verify.js')).text()).toContain(
      'navigator.credentials',
    );
    expect((await publicClient.request(api + '/me')).body.error.code).toBe(
      'IM_COMMUNITY_SIGN_IN_REQUIRED',
    );
    const person = client();
    const key = new VirtualPasskey();
    const handoff = await person.device('create', 'Original DSH');
    const pending = await person.request(api + '/auth/token', {
      method: 'POST',
      body: { deviceCode: handoff.deviceCode },
    });
    expect(pending).toMatchObject({ status: 428, body: { error: { code: 'IM_AUTH_PENDING' } } });
    const registration = await person.options(handoff.userCode, 'Person');
    const response = key.reply(registration, origin);
    const wrong = await person.proof(
      handoff.userCode,
      registration.options.challenge,
      key.reply(registration, 'https://other.invalid'),
    );
    expect(wrong).toMatchObject({ status: 403, body: { error: { code: 'IM_FORBIDDEN' } } });
    expect(
      (await person.proof(handoff.userCode, registration.options.challenge, response)).status,
    ).toBe(403);
    const next = await person.options(handoff.userCode, 'Person');
    expect(
      (await person.proof(handoff.userCode, next.options.challenge, key.reply(next, origin)))
        .status,
    ).toBe(200);
    const original = await person.post('/auth/token', { deviceCode: handoff.deviceCode });
    person.access = original.accessToken;
    expect(await person.me()).toMatchObject({
      account: { id: original.accountId },
      rooms: { items: [] },
    });
    expect(
      (
        await person.request(api + '/auth/token', {
          method: 'POST',
          body: { deviceCode: handoff.deviceCode },
        })
      ).status,
    ).toBe(410);
    expect(
      (await person.request(api + '/auth/recovery-codes', { method: 'POST' })).body.error.code,
    ).toBe('IM_OPERATOR_REQUIRED');

    const rotated = await person.post('/auth/refresh', { refreshToken: original.refreshToken });
    expect(rotated.sessionId).toBe(original.sessionId);
    expect((await person.request(api + '/me')).status).toBe(401);
    expect(
      (
        await person.request(api + '/auth/refresh', {
          method: 'POST',
          body: { refreshToken: original.refreshToken },
        })
      ).status,
    ).toBe(401);
    person.access = rotated.accessToken;
    const work = await person.device('operate', label);
    const request = await person.options(work.userCode);
    expect(
      (
        await person.proof(
          work.userCode,
          request.options.challenge,
          key.reply(request, origin, { userVerified: false }),
        )
      ).status,
    ).toBe(403);
    const otherRp = await person.options(work.userCode);
    expect(
      (
        await person.proof(
          work.userCode,
          otherRp.options.challenge,
          key.reply(otherRp, origin, { rpId: 'other.invalid' }),
        )
      ).status,
    ).toBe(403);
    await person.login(key, 'operate', label);
    const { codes } = await person.post('/auth/recovery-codes', {});
    expect(codes).toHaveLength(8);
    const spare = new VirtualPasskey();
    await person.login(spare, 'add-passkey', 'Spare passkey');
    expect(await person.good(api + '/auth/credentials')).toHaveLength(2);
    const otherDevice = client();
    await otherDevice.login(spare, 'existing', 'Other device');
    expect(await person.good(api + '/auth/sessions')).toHaveLength(2);
    await person.good(`${api}/auth/credentials/${spare.id}`, { method: 'DELETE' });
    expect(await person.good(api + '/auth/credentials')).toHaveLength(1);
    expect(
      (await person.request(`${api}/auth/credentials/${key.id}`, { method: 'DELETE' })).status,
    ).toBe(403);
    await person.good(api + '/me/profile', { method: 'PATCH', body: { displayName: 'Renamed' } });
    const newDevice = client();
    const replacement = new VirtualPasskey();
    const recovered = await newDevice.login(
      replacement,
      'recover',
      'Replacement',
      undefined,
      codes[0],
    );
    expect(recovered.accountId).toBe(original.accountId);
    expect((await newDevice.me()).account.displayName).toBe('Renamed');
    expect((await newDevice.good(api + '/auth/credentials'))[0].id).toBe(replacement.id);
    expect((await person.request(api + '/me')).status).toBe(401);
    expect((await otherDevice.request(api + '/me')).status).toBe(401);
    const recoverAgain = await publicClient.device('recover', label);
    expect(
      (
        await publicClient.request(api + '/auth/options', {
          method: 'POST',
          body: { code: recoverAgain.userCode, recoveryCode: codes[0] },
        })
      ).status,
    ).toBe(403);
    await publicClient.post('/auth/deny', { code: recoverAgain.userCode });
    expect(
      (
        await publicClient.request(api + '/auth/token', {
          method: 'POST',
          body: { deviceCode: recoverAgain.deviceCode },
        })
      ).status,
    ).toBe(410);
  });

  it('keeps private cards and invitations at the owning site and retries Matrix writes with stable receipts', async () => {
    const [owner, staff, resident, rival] = await Promise.all([
      open('Owner', true),
      open('Staff', true),
      open('Home'),
      open('Other'),
    ]);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap('primary', 'Primary', owner.account.accountId);
    expect(await directory.bootstrap('primary', 'Ignored', owner.account.accountId)).toBe(
      packageId,
    );
    await expect(
      directory.bootstrap('primary', 'Other', rival.account.accountId),
    ).rejects.toMatchObject({ code: 'IM_CONFLICT' });
    const createSpace = {
      action: 'im.community.create',
      packageId,
      slug: 'primary',
      title: 'Our Space',
      description: '<img>',
    };
    expect((await staff.site.command(createSpace)).status).toBe(403);
    await owner.site.run({
      action: 'im.package.delegate',
      packageId,
      userId: staff.account.accountId,
      scopes: ['create', 'rooms', 'communities'],
      expiresAt: expiry(),
    });
    expect((await staff.site.me()).packages.items[0].canCreate).toBe(true);
    const communityId = await staff.site.run(createSpace);
    expect((await staff.site.me()).rooms.items).toEqual([]);
    expect((await publicClient.request('/c/primary')).status).toBe(404);
    const invite = inviteCode();
    const issue = {
      action: 'im.community.invite',
      communityId,
      digest: digest(invite),
      maxUses: 1,
      expiresAt: expiry(),
    };
    const issueKey = randomUUID();
    const inviteId = await staff.site.run(issue, issueKey);
    expect(await staff.site.run(issue, issueKey)).toBe(inviteId);
    expect((await staff.site.command({ ...issue, maxUses: 2 }, issueKey)).status).toBe(409);
    const descriptor = await publicClient.good('/.well-known/dsh-commons');
    const card = await publicClient.good(`/invite/${invite}`);
    expect(
      await verifyCommunityCard(card, {
        origin,
        nodeId: descriptor.nodeId,
        publicKey: descriptor.publicKey,
      }),
    ).toMatchObject({ communityId });
    const html = await publicClient.raw(`/invite/${invite}`, { headers: { accept: 'text/html' } });
    const source = await html.text();
    expect(source).toContain('&lt;img&gt;');
    expect(source).not.toContain(invite);
    expect(
      (await staff.site.good(`${api}/communities/${communityId}/invites`)).items[0].remaining,
    ).toBe(1);
    const join = { action: 'im.discovery.join', communityId, inviteDigest: digest(invite) };
    const results = await Promise.all([
      resident.site.command(join),
      rival.site.command({ ...join, action: 'im.community.join' }),
    ]);
    expect(results.map((result) => result.status).sort((left, right) => left - right)).toEqual([
      200, 409,
    ]);
    const [member, outsider] = results[0]!.status === 200 ? [resident, rival] : [rival, resident];
    expect((await publicClient.request(`/invite/${invite}`)).body.error.code).toBe(
      'IM_INVITE_EXHAUSTED',
    );
    expect(await member.site.run(join)).toBe(communityId);
    expect(await member.site.good(`/invite/${invite}`)).toEqual(
      expect.objectContaining({ card: expect.objectContaining({ communityId }) }),
    );

    backend.controls.dropCreate = true;
    const roomCount = backend.rooms.size;
    const create = {
      action: 'im.channel.create',
      packageId,
      communityId,
      title: 'Announcements',
      kind: 'channel',
      isPublic: true,
    };
    const cr = await staff.site.command(create);
    expect(cr.status).toBe(202);
    expect((await staff.site.me()).rooms.items).toEqual([]);
    const roomId = await staff.site.waitOperation(cr.body.operationId!);
    expect(await staff.site.run(create, cr.body.operationId)).toBe(roomId);
    expect(backend.rooms.size).toBe(roomCount + 1);
    expect((await outsider.site.request(`${api}/rooms/${roomId}/members`)).status).toBe(404);
    expect((await member.site.room(roomId)).canJoin).toBe(true);
    await member.site.run({ action: 'im.members.join', chatId: roomId });
    expect(await member.site.good(`${api}/rooms/${roomId}/members`)).toMatchObject({
      items: [{}, {}],
    });
    expect(
      (await member.site.command({ action: 'im.messages.send', chatId: roomId, text: 'Denied' }))
        .status,
    ).toBe(403);
    backend.controls.dropSend = true;
    const sends = backend.controls.sends;
    const announce = { action: 'im.messages.announce', chatId: roomId, text: 'Good morning' };
    const commandId = randomUUID();
    const messageId = await staff.site.run(announce, commandId);
    expect(backend.controls.sends).toBe(sends + 1);
    expect(await staff.site.run(announce, commandId)).toBe(messageId);
    expect((await member.site.messages(roomId)).items).toMatchObject([
      { id: messageId, authorId: null, announcement: true, text: 'Good morning' },
    ]);
    expect((await outsider.site.request(`${api}/operations/${commandId}`)).status).toBe(404);
    const audits = await staff.site.good(`${api}/rooms/${roomId}/audit?limit=1`);
    expect(audits.items).toMatchObject([
      { actorId: staff.account.accountId, operationId: commandId },
    ]);
    expect(
      (await staff.site.good(`${api}/rooms/${roomId}/audit?cursor=${audits.next}`)).items,
    ).toMatchObject([{ action: 'im.channel.create' }]);
    expect(
      (await owner.site.request(`${api}/packages/${packageId}/audit?cursor=${audits.next}`)).status,
    ).toBe(400);
    const secondDevice = client();
    const another = await secondDevice.login(member.key, 'existing', 'Office DSH');
    expect(another.accountId).toBe(member.account.accountId);
    expect((await secondDevice.messages(roomId)).items[0].id).toBe(messageId);
    await member.site.good(`${api}/auth/sessions/${another.sessionId}`, { method: 'DELETE' });
    expect((await secondDevice.request(api + '/me')).status).toBe(401);
    expect((await member.site.messages(roomId)).items[0].id).toBe(messageId);

    await staff.site.run({
      action: 'im.community.policy',
      communityId,
      expectedVersion: 1,
      listed: true,
      joinPolicy: 'open',
    });
    expect(
      (await publicClient.good(api + '/directory')).entries.some(
        (entry: any) => entry.card.communityId === communityId,
      ),
    ).toBe(true);
    await staff.site.run({ action: 'im.community.revoke-invite', communityId, inviteId });
    await staff.site.run({
      action: 'im.community.ban',
      communityId,
      userId: member.account.accountId,
    });
    expect((await member.site.request(`${api}/rooms/${roomId}/messages`)).status).toBe(404);
    expect((await member.site.command(join)).status).toBe(404);
    await staff.site.run({ action: 'im.channel.delete', chatId: roomId, expectedVersion: 1 });
    expect((await staff.site.request(`${api}/rooms/${roomId}`)).status).toBe(404);
    expect((await owner.site.good(`${api}/packages/${packageId}/audit`)).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'im.channel.delete', roomId, communityId }),
      ]),
    );

    const otherKey = await generateNodeKeyPair();
    const other = await createNodeApp(
      testConfig({
        ...globalOptions,
        DSH_PUBLIC_BASE_URL: 'https://other.invalid',
        DSH_COMMUNITY_MATRIX_URL: backend.url,
        DSH_PRIVATE_KEY_JWK: JSON.stringify(otherKey.privateKeyJwk),
      }),
    );
    try {
      const anotherSite = new SiteClient(other.baseUrl, 'https://other.invalid');
      anotherSite.access = member.site.access;
      expect((await anotherSite.request(api + '/me')).status).toBe(401);
      const otherDescriptor = await anotherSite.good('/.well-known/dsh-commons');
      expect(otherDescriptor.nodeId).not.toBe(descriptor.nodeId);
      expect(
        await verifyCommunityCard(card, {
          origin: 'https://other.invalid',
          nodeId: otherDescriptor.nodeId,
          publicKey: otherDescriptor.publicKey,
        }),
      ).toBeNull();
    } finally {
      await other.close();
    }
  });

  it('guards group writes, personal projections, media references, cross-package moves, and queued revocation', async () => {
    const [owner, otherOwner, member, queued] = await Promise.all([
      open('Group Owner', true),
      open('Other owner', true),
      open('Reader', true),
      open('Queued sender'),
    ]);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap('gallery', 'Gallery', owner.account.accountId);
    const otherPackage = await directory.bootstrap(
      'outside',
      'Outside',
      otherOwner.account.accountId,
    );
    const space = (packageId: string, slug: string) => ({
      action: 'im.community.create',
      packageId,
      slug,
      title: slug,
    });
    const communityId = await owner.site.run(space(packageId, 'gallery'));
    const destination = await otherOwner.site.run(space(otherPackage, 'outside'));
    const makePublic = (communityId: string) => ({
      action: 'im.community.policy',
      communityId,
      expectedVersion: 1,
      listed: false,
      joinPolicy: 'open',
    });
    await owner.site.run(makePublic(communityId));
    await otherOwner.site.run(makePublic(destination));
    await member.site.run({ action: 'im.community.join', communityId });
    const createRoom = {
      action: 'im.channel.create',
      packageId,
      communityId,
      title: 'Group',
      kind: 'group',
      isPublic: true,
    };
    const main = await owner.site.run(createRoom);
    const second = await owner.site.run({ ...createRoom, title: 'Second group', isPublic: false });
    await member.site.run({ action: 'im.members.join', chatId: main });
    await owner.site.run({
      action: 'im.members.add',
      chatId: second,
      userId: member.account.accountId,
    });
    await owner.site.run({
      action: 'im.package.delegate',
      packageId,
      userId: member.account.accountId,
      scopes: ['rooms'],
      expiresAt: expiry(),
    });
    await owner.site.run({
      action: 'im.members.role',
      chatId: main,
      userId: member.account.accountId,
      role: 'admin',
    });
    expect((await member.site.room(main)).allowedActions.manage).toBe(true);
    expect((await member.site.room(second)).allowedActions.manage).toBe(false);
    expect(
      (
        await member.site.command({
          action: 'im.channel.delete',
          chatId: second,
          expectedVersion: 1,
        })
      ).status,
    ).toBe(403);
    expect(
      (await owner.site.command({ action: 'im.members.leave', chatId: main })).body,
    ).toMatchObject({ error: { code: 'IM_CONFLICT' } });

    const original = await member.site.run({
      action: 'im.messages.send',
      chatId: main,
      text: 'Unedited text',
    });
    await member.site.run({
      action: 'im.messages.edit',
      chatId: main,
      messageId: original,
      text: 'Edited text',
    });
    const reply = await owner.site.run({
      action: 'im.messages.send',
      chatId: main,
      replyToId: original,
      text: 'A reply',
    });
    expect((await member.site.messages(main, '?limit=1')).items).toMatchObject([
      { id: reply, replyToId: original },
    ]);
    const before = await member.site.messages(main, '?q=Edited');
    expect(before.items).toMatchObject([{ id: original, text: 'Edited text' }]);
    const page = await member.site.messages(main, '?limit=1');
    expect((await member.site.messages(main, `?cursor=${page.next}`)).items).toMatchObject([
      { id: original },
    ]);
    expect(
      (await owner.site.request(`${api}/rooms/${main}/messages?cursor=${page.next}`)).status,
    ).toBe(400);
    await owner.site.run({
      action: 'im.messages.pin',
      chatId: main,
      messageId: original,
      expectedVersion: 1,
    });
    expect((await member.site.room(main)).pinnedMessageId).toBe(original);
    const move = (version: number) => ({
      action: 'im.channel.move',
      chatId: main,
      expectedVersion: version,
      communityId: destination,
    });
    expect((await owner.site.command(move(2))).status).toBe(403);
    expect((await owner.site.room(main)).communityId).toBe(communityId);
    await owner.site.run({ action: 'im.community.join', communityId: destination });
    await otherOwner.site.run({
      action: 'im.community.role',
      communityId: destination,
      userId: owner.account.accountId,
      role: 'admin',
    });
    expect((await owner.site.command(move(2))).status).toBe(403);
    await otherOwner.site.run({
      action: 'im.package.delegate',
      packageId: otherPackage,
      userId: owner.account.accountId,
      scopes: ['communities'],
      expiresAt: expiry(),
    });

    const uploadId = randomUUID();
    const mediaBase = `${api}/rooms/${main}/media/${uploadId}`;
    const mediaRequest = { uploadId, name: 'safe.png', size: png.length, kind: 'image' };
    expect((await owner.site.post(`/rooms/${main}/media`, mediaRequest)).ready).toBe(false);
    expect((await owner.site.request(mediaBase + '/finish', { method: 'POST' })).status).toBe(409);
    const put = (buf: Buffer) =>
      owner.site.raw(mediaBase + '/parts/0', {
        method: 'PUT',
        body: buf,
        headers: { 'content-type': 'application/octet-stream' },
      });
    expect((await put(png)).status).toBe(200);
    expect((await put(png)).status).toBe(200);
    expect((await put(Buffer.alloc(png.length))).status).toBe(409);
    await owner.site.good(mediaBase + '/finish', { method: 'POST' });
    await owner.site.good(mediaBase + '/finish', { method: 'POST' });
    expect((await member.site.raw(mediaBase)).status).toBe(404);
    const image = await owner.site.run({
      action: 'im.messages.send',
      chatId: main,
      mediaIds: [uploadId],
    });
    expect((await member.site.messages(main)).items[0].attachments).toMatchObject([
      { id: uploadId, contentType: 'image/png', path: mediaBase },
    ]);
    expect((await member.site.raw(mediaBase, { headers: { range: 'bytes=999999-' } })).status).toBe(
      416,
    );
    const range = await member.site.raw(mediaBase, { headers: { range: 'bytes=-5' } });
    expect(range.status).toBe(206);
    expect(Buffer.from(await range.arrayBuffer())).toEqual(png.subarray(-5));
    const forwardId = await member.site.run({
      action: 'im.messages.forward',
      chatId: second,
      fromChatId: main,
      messageIds: [image],
    });
    expect((await owner.site.messages(second)).items[0]).toMatchObject({
      id: forwardId,
      forwarded: true,
    });
    await owner.site.run({
      action: 'im.personal.update',
      chatId: main,
      change: { operation: 'clear' },
    });
    expect((await owner.site.messages(main)).items).toEqual([]);
    expect((await member.site.messages(main)).items).toHaveLength(3);
    await member.site.run({
      action: 'im.personal.update',
      chatId: main,
      change: { operation: 'hide-messages', messageIds: [image] },
    });
    expect((await member.site.raw(mediaBase)).status).toBe(404);
    await member.site.run({
      action: 'im.personal.update',
      chatId: main,
      change: { operation: 'read', messageId: reply },
    });
    expect((await member.site.room(main)).unreadCount).toBe(0);
    await member.site.run({
      action: 'im.personal.update',
      chatId: main,
      change: { operation: 'mute', value: true },
    });
    expect((await member.site.room(main)).personal.muted).toBe(true);
    await owner.site.run({
      action: 'im.messages.delete',
      chatId: main,
      messageIds: [original, image],
    });
    expect((await member.site.messages(main, '?q=Edited')).items).toEqual([]);
    expect((await member.site.messages(main)).items[0].replyToId).toBeNull();
    expect((await owner.site.raw(`${api}/rooms/${second}/media/${uploadId}`)).status).toBe(200);
    await owner.site.run(move(2));
    expect(await owner.site.room(main)).toMatchObject({
      packageId,
      communityId: destination,
      version: 3,
    });
    expect((await member.site.request(`${api}/rooms/${main}/messages`)).status).toBe(404);
    const logs = await owner.site.good(`${api}/packages/${packageId}/audit`);
    expect(logs.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'im.channel.move', packageId, roomId: main }),
      ]),
    );
    await owner.site.run({
      action: 'im.channel.update',
      chatId: main,
      expectedVersion: 3,
      title: 'Moved',
      kind: 'channel',
    });
    expect(await owner.site.room(main)).toMatchObject({
      kind: 'channel',
      title: 'Moved',
      version: 4,
    });

    await owner.site.run({
      action: 'im.channel.archive',
      chatId: second,
      expectedVersion: 1,
      archived: true,
    });
    expect(
      (await member.site.command({ action: 'im.messages.send', chatId: second, text: 'Archived' }))
        .body,
    ).toMatchObject({ error: { code: 'IM_ROOM_ARCHIVED' } });
    await owner.site.run({
      action: 'im.channel.archive',
      chatId: second,
      expectedVersion: 2,
      archived: false,
    });
    const slow = { action: 'im.channel.slowmode', chatId: second, expectedVersion: 3, seconds: 20 };
    await owner.site.run(slow);
    await queued.site.run({ action: 'im.community.join', communityId });
    await owner.site.run({
      action: 'im.members.add',
      chatId: second,
      userId: queued.account.accountId,
    });
    const send = { action: 'im.messages.send', chatId: second, text: 'Wait for Matrix' };
    const sends = backend.controls.sends;
    backend.controls.offline = true;
    const race = await Promise.all([queued.site.command(send), queued.site.command(send)]);
    expect(race.map((result) => result.status).sort((left, right) => left - right)).toEqual([
      202, 429,
    ]);
    await owner.site.run({
      action: 'im.members.ban',
      chatId: second,
      userId: queued.account.accountId,
    });
    expect((await queued.site.request(`${api}/rooms/${second}/messages`)).status).toBe(404);
    expect((await queued.site.command({ action: 'im.members.join', chatId: second })).status).toBe(
      404,
    );
    expect((await publicClient.request('/ready')).status).toBe(200);
    backend.controls.offline = false;
    const operationId = race.find((result) => result.status === 202)!.body.operationId!;
    const database = node.app.get<DbHandle>(DB_HANDLE);
    // The owner cannot read another account's receipt. A repository assertion
    // also checks that the worker finalized the revoked operation.
    expect((await owner.site.request(`${api}/operations/${operationId}`)).status).toBe(404);
    await expect
      .poll(
        async () =>
          database.query('SELECT state FROM community_operations WHERE id = $1', [operationId]),
        { timeout: 8_000 },
      )
      .toEqual([{ state: 'failed' }]);
    expect(backend.controls.sends).toBe(sends);
    await owner.site.run({ action: 'im.messages.clear', chatId: second, expectedVersion: 4 });
    expect((await owner.site.messages(second)).items).toEqual([]);
    expect((await owner.site.raw(`${api}/rooms/${second}/media/${uploadId}`)).status).toBe(404);
  });

  it('authenticates and deduplicates Matrix batches before projecting redactions, membership and encryption', async () => {
    const [owner, member] = await Promise.all([open('Matrix owner', true), open('Matrix member')]);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap('matrix-inbox', 'Inbox', owner.account.accountId);
    const roomId = await owner.site.run({
      action: 'im.channel.create',
      packageId,
      title: 'Inbox',
      kind: 'group',
      isPublic: true,
    });
    await member.site.run({ action: 'im.members.join', chatId: roomId });
    const messageId = await member.site.run({
      action: 'im.messages.send',
      chatId: roomId,
      text: 'To be redacted',
    });
    const matrixRoom = [...backend.rooms.values()].at(-1)!;
    const message = [...matrixRoom.events.values()][0]!;
    const timestamp = Date.now() + 1_000;
    const redaction = {
      room_id: matrixRoom.id,
      event_id: '$as-redaction',
      type: 'm.room.redaction',
      sender: '@dsh_bot:homeserver.local',
      origin_server_ts: timestamp,
      content: { redacts: message.event_id },
    };
    const batchId = randomUUID();
    const route = `/_matrix/app/v1/transactions/${batchId}`;
    const request = (headers: Record<string, string>, events: unknown[], batchUrl = route) =>
      publicClient.raw(batchUrl, {
        method: 'PUT',
        body: JSON.stringify({ events }),
        headers: { 'content-type': 'application/json', ...headers },
      });
    expect((await request({}, [redaction])).status).toBe(401);
    expect((await request({ authorization: `Bearer ${matrixAs}` }, [redaction])).status).toBe(401);
    expect((await owner.site.messages(roomId)).items[0].id).toBe(messageId);
    const authenticated = { authorization: `Bearer ${matrixHs}` };
    const outbound = {
      ...message,
      type: 'm.room.message',
      room_id: matrixRoom.id,
      origin_server_ts: timestamp,
    };
    expect((await request(authenticated, [outbound, redaction])).status).toBe(200);
    const encryption = {
      ...redaction,
      event_id: '$as-encryption',
      type: 'm.room.encryption',
      content: { algorithm: 'test' },
    };
    expect((await request(authenticated, [encryption])).status).toBe(200);
    await expect.poll(() => owner.site.messages(roomId).then((page) => page.items)).toEqual([]);
    expect((await owner.site.room(roomId)).joined).toBe(true);
    const incarnation = member.account.accountId.replaceAll('-', '');
    const membership = {
      ...redaction,
      event_id: '$as-leave',
      type: 'm.room.member',
      state_key: `@dsh_u_${incarnation}:homeserver.local`,
      content: { membership: 'leave' },
    };
    const sendNew = (events: unknown[]) =>
      request(authenticated, events, `/_matrix/app/v1/transactions/${randomUUID()}`);
    expect((await sendNew([redaction, membership])).status).toBe(200);
    await expect
      .poll(() =>
        member.site.request(`${api}/rooms/${roomId}/messages`).then((result) => result.status),
      )
      .toBe(404);
    expect((await sendNew([encryption])).status).toBe(200);
    await expect
      .poll(() =>
        owner.site.request(`${api}/rooms/${roomId}/messages`).then((result) => result.status),
      )
      .toBe(404);
    const db = node.app.get<DbHandle>(DB_HANDLE);
    expect(
      await db.query('SELECT count(*)::int AS count FROM community_matrix_events WHERE id = $1', [
        redaction.event_id,
      ]),
    ).toEqual([{ count: 1 }]);
  });

  it('verifies file bytes, retries a failed storage write and collects expired, unbound uploads', async () => {
    const owner = await open('Storage owner', true);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap('media-ops', 'Media ops', owner.account.accountId);
    const roomId = await owner.site.run({
      action: 'im.channel.create',
      packageId,
      title: 'Files',
      kind: 'group',
      isPublic: false,
    });
    const start = (input: unknown) =>
      owner.site.request(`${api}/rooms/${roomId}/media`, { method: 'POST', body: input });
    const tooBig = await start({
      uploadId: randomUUID(),
      name: 'large.txt',
      kind: 'file',
      size: 65 * 1024 * 1024,
    });
    expect(tooBig.body.error.code).toBe('IM_MEDIA_TOO_LARGE');
    const badMedia = randomUUID();
    const media = (uploadId: string) => `${api}/rooms/${roomId}/media/${uploadId}`;
    const put = (uploadId: string, data: Buffer, index = 0) =>
      owner.site.raw(media(uploadId) + `/parts/${index}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: data,
      });
    expect(
      (await start({ uploadId: badMedia, name: 'malformed.jpg', kind: 'image', size: 3 })).status,
    ).toBe(200);
    expect((await put(badMedia, Buffer.from('bad'))).status).toBe(200);
    expect(
      (await owner.site.request(media(badMedia) + '/finish', { method: 'POST' })).body.error.code,
    ).toBe('IM_MEDIA_TYPE_UNSUPPORTED');
    const fileId = randomUUID();
    const bytes = Buffer.alloc(512 * 1024 + 5, 109);
    const args = { uploadId: fileId, name: '../regular.txt', kind: 'file', size: bytes.length };
    expect((await start(args)).body.partCount).toBe(2);
    expect((await start({ ...args, size: 10 })).status).toBe(409);
    expect((await put(fileId, bytes, 0)).status).toBe(413);
    expect((await put(fileId, bytes.subarray(512 * 1024), 1)).status).toBe(200);
    expect((await put(fileId, bytes.subarray(0, 512 * 1024), 0)).status).toBe(200);
    backend.controls.storageOffline = true;
    try {
      expect(
        (await owner.site.request(media(fileId) + '/finish', { method: 'POST' })).body.error.code,
      ).toBe('IM_BACKEND_UNAVAILABLE');
    } finally {
      backend.controls.storageOffline = false;
    }
    await owner.site.good(media(fileId) + '/finish', { method: 'POST' });
    expect([...backend.objects.keys()].some((key) => key.endsWith(fileId))).toBe(true);
    const db = node.app.get<DbHandle>(DB_HANDLE);
    await db.query(
      "UPDATE community_uploads SET expires_at = now() - interval '1 second' WHERE id IN ($1, $2)",
      [fileId, badMedia],
    );
    await node.app.get(CommunityMedia).prune();
    expect([...backend.objects.keys()].some((key) => key.endsWith(fileId))).toBe(false);
    expect(
      await db.query('SELECT id FROM community_uploads WHERE id IN ($1, $2)', [fileId, badMedia]),
    ).toEqual([]);
  });

  it('enforces edited upload and chat retention policies without disrupting active uploads or newer messages', async () => {
    const owner = await open('Retention owner', true);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap(
      'node-retention',
      'Retention',
      owner.account.accountId,
    );
    const roomId = await owner.site.run({
      action: 'im.channel.create',
      packageId,
      title: 'Retention',
      kind: 'group',
      isPublic: false,
    });
    const manage = (settings?: NodeSettings, revision = 0) =>
      publicClient.raw(nodeSettingsPath, {
        method: settings ? 'PUT' : 'GET',
        headers: { 'content-type': 'application/json', 'x-dsh-admin-token': 'test-admin-token' },
        body: settings ? JSON.stringify({ nodeId: node.nodeId, revision, settings }) : undefined,
      });
    const initial = nodeSettingsResponseSchema.parse(await (await manage()).json());
    expect(initial.uploadLimitBytes).toBe(20 * 1024 * 1024);
    const start = (input: unknown) =>
      owner.site.request(`${api}/rooms/${roomId}/media`, { method: 'POST', body: input });
    const admission = {
      uploadId: randomUUID(),
      name: 'large.txt',
      kind: 'file',
      size: 2 * 1024 * 1024,
    };
    expect((await start(admission)).status).toBe(200);
    let latestRevision = initial.revision;
    try {
      const updated = nodeSettingsResponseSchema.parse(
        await (
          await manage(
            { ...initial.settings, uploadMaxSizeMb: 1, chatRetentionDays: 1 },
            latestRevision,
          )
        ).json(),
      );
      latestRevision = updated.revision;
      expect(updated.uploadLimitBytes).toBe(1024 * 1024);
      expect((await start(admission)).status).toBe(200);
      const rejected = await start({ ...admission, uploadId: randomUUID() });
      expect(rejected.status).toBe(413);
      expect(rejected.body).toMatchObject({
        error: { code: 'IM_MEDIA_TOO_LARGE', details: { maxBytes: 1024 * 1024 } },
      });
      const original = await owner.site.run({
        action: 'im.messages.send',
        chatId: roomId,
        text: 'Expired',
      });
      await owner.site.run({
        action: 'im.messages.edit',
        chatId: roomId,
        messageId: original,
        text: 'Edited',
      });
      await owner.site.run({
        action: 'im.messages.pin',
        chatId: roomId,
        messageId: original,
        expectedVersion: 1,
      });
      const reply = await owner.site.run({
        action: 'im.messages.send',
        chatId: roomId,
        replyToId: original,
        text: 'Keep me',
      });
      const uploadId = await owner.site.upload(roomId, png, 'image', 'expiring.png');
      const attachment = await owner.site.run({
        action: 'im.messages.send',
        chatId: roomId,
        mediaIds: [uploadId],
      });
      const pollKey = randomUUID();
      const poll = await owner.site.run(
        {
          action: 'im.messages.poll',
          chatId: roomId,
          poll: {
            question: 'Expired poll?',
            options: ['Yes', 'No'],
            multiple: false,
            anonymous: false,
          },
        },
        pollKey,
      );
      await owner.site.run({
        action: 'im.personal.update',
        chatId: roomId,
        change: { operation: 'hide-messages', messageIds: [poll] },
      });

      const database = node.app.get<DbHandle>(DB_HANDLE);
      await database.query(
        `UPDATE community_messages SET created_at = now() - interval '2 days' WHERE id IN ($1, $2, $3)`,
        [original, attachment, poll],
      );
      await database.query(
        `UPDATE community_uploads SET expires_at = now() - interval '1 second' WHERE id = $1`,
        [uploadId],
      );
      const redactions = backend.controls.redactions;
      await pruneChatHistory(database.db, node.app.get(NodeSettingsService));
      expect((await owner.site.messages(roomId)).items).toMatchObject([
        { id: reply, replyToId: null },
      ]);
      expect((await owner.site.room(roomId)).pinnedMessageId).toBeNull();
      expect(
        await database.query('SELECT id FROM community_messages WHERE room_id = $1', [roomId]),
      ).toEqual([{ id: reply }]);
      expect(await owner.site.waitOperation(pollKey)).toBe(poll);
      expect(
        await database.query(
          "SELECT command ? 'poll' AS payload FROM community_operations WHERE id = $1",
          [pollKey],
        ),
      ).toEqual([{ payload: false }]);
      await node.app.get(CommunityMedia).prune();
      expect([...backend.objects.keys()].some((key) => key.endsWith(uploadId))).toBe(false);
      await expect
        .poll(() => backend.controls.redactions, { timeout: 6_000 })
        .toBeGreaterThanOrEqual(redactions + 4);
    } finally {
      expect((await manage(initial.settings, latestRevision)).status).toBe(200);
    }
  });

  it('allows existing members to exit a paused package and retains package ownership history after transfer and retirement', async () => {
    const [first, second] = await Promise.all([
      open('Original owner', true),
      open('Successor', true),
    ]);
    const directory = node.app.get(CommunityDirectory);
    const packageId = await directory.bootstrap('retire', 'Retiring', first.account.accountId);
    const roomId = await first.site.run({
      action: 'im.channel.create',
      packageId,
      title: 'Retiring group',
      kind: 'group',
      isPublic: true,
    });
    await second.site.run({ action: 'im.members.join', chatId: roomId });
    await first.site.run({
      action: 'im.package.state',
      packageId,
      state: 'paused',
      expectedVersion: 1,
    });
    expect((await second.site.messages(roomId)).items).toEqual([]);
    expect(
      (await second.site.command({ action: 'im.messages.send', chatId: roomId, text: 'Denied' }))
        .status,
    ).toBe(409);
    await second.site.run({ action: 'im.members.leave', chatId: roomId });
    expect((await second.site.request(`${api}/rooms/${roomId}`)).status).toBe(404);
    await first.site.run({
      action: 'im.package.transfer',
      packageId,
      userId: second.account.accountId,
      expectedVersion: 2,
    });
    expect((await first.site.request(`${api}/packages/${packageId}/audit`)).status).toBe(403);
    expect((await second.site.good(`${api}/packages/${packageId}/audit`)).items[0].action).toBe(
      'im.package.transfer',
    );
    await second.site.run({
      action: 'im.package.state',
      packageId,
      state: 'retired',
      expectedVersion: 3,
    });
    expect(
      (
        await second.site.command({
          action: 'im.package.state',
          packageId,
          state: 'active',
          expectedVersion: 4,
        })
      ).status,
    ).toBe(409);
  });
});
