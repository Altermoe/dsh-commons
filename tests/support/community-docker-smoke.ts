import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { verifyRestore } from './community-backup.ts';
import { SiteClient, VirtualPasskey, digest, inviteCode, png, wav } from './community-client.ts';

const repo = resolve(import.meta.dirname, '../..');
const envFile = resolve(process.argv[2] ?? resolve(repo, '.data/community/compose.env'));
const env = { ...parseEnv(readFileSync(envFile, 'utf8')), ...process.env };
const origin = env.DSH_PUBLIC_BASE_URL!;
const path = '/v1/community';

function compose(...args: string[]) {
  const [action, ...extra] = args;
  const cp = spawnSync(
    process.execPath,
    ['deploy/community.mjs', action!, '--settings', envFile, ...extra],
    { encoding: 'utf8', cwd: repo, env },
  );
  assert.equal(cp.status, 0, cp.stderr);
  return cp.stdout.trim();
}

async function eventually<T>(run: () => Promise<T>) {
  const limit = Date.now() + 60_000;
  for (;;) {
    try {
      return await run();
    } catch (error) {
      if (Date.now() >= limit) throw error;
      await setTimeout(500);
    }
  }
}

async function main() {
  const site = new SiteClient(origin);
  const health = await eventually(() => site.good(path + '/ready'));
  assert.deepEqual(health, { status: 'ready', database: 'ok', matrix: 'ok', media: 'ok' });
  const descriptor = await site.good('/.well-known/dsh-commons');
  const owner = new SiteClient(origin);
  const staff = new SiteClient(origin);
  const first = new SiteClient(origin);
  const second = new SiteClient(origin);
  const firstKey = new VirtualPasskey();
  const secondKey = new VirtualPasskey();
  const ownerKey = new VirtualPasskey();
  const staffKey = new VirtualPasskey();
  const [ownerSession, staffSession] = await Promise.all([
    owner.login(ownerKey, 'create', 'Admin device', 'Package owner'),
    staff.login(staffKey, 'create', 'Operator device', 'Announce operator'),
    first.login(firstKey, 'create', 'Home A', 'Member A'),
    second.login(secondKey, 'create', 'Home B', 'Member B'),
  ]);
  await Promise.all([
    owner.login(ownerKey, 'operate', 'Admin device'),
    staff.login(staffKey, 'operate', 'Operator device'),
  ]);
  const runId = randomUUID().slice(0, 8);
  const bootstrap = [
    'exec',
    '-T',
    'node',
    'node',
    'dist/cli/community.js',
    'bootstrap',
    `smoke-${runId}`,
    'Smoke',
    ownerSession.accountId,
  ];
  const { packageId } = JSON.parse(compose(...bootstrap)) as { packageId: string };
  assert.equal((JSON.parse(compose(...bootstrap)) as { packageId: string }).packageId, packageId);
  const adminHeaders = { 'x-dsh-admin-token': env.DSH_ADMIN_TOKEN ?? '' };
  const apiBootstrap = {
    method: 'POST',
    body: JSON.stringify({
      key: `smoke-${runId}`,
      title: 'Smoke',
      ownerAccountId: ownerSession.accountId,
    }),
    headers: { 'content-type': 'application/json' },
  };
  const endpoint = `${path}/admin/packages/bootstrap`;
  assert.equal((await site.raw(endpoint, apiBootstrap)).status, 401);
  const adminBootstrap = await site.raw(endpoint, {
    ...apiBootstrap,
    headers: { ...apiBootstrap.headers, ...adminHeaders },
  });
  assert.equal(adminBootstrap.status, 200);
  assert.deepEqual(await adminBootstrap.json(), { packageId });
  await owner.run({
    action: 'im.package.delegate',
    packageId,
    userId: staffSession.accountId,
    scopes: ['create', 'communities', 'rooms'],
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
  const slug = `smoke-${runId}`;
  const communityId = await staff.run({
    action: 'im.community.create',
    packageId,
    slug,
    title: 'Smoke community',
  });
  const invite = inviteCode();
  const inviteId = await staff.run({
    action: 'im.community.invite',
    communityId,
    digest: digest(invite),
    maxUses: 1,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
  assert.equal((await site.good(`/invite/${invite}`)).card.communityId, communityId);
  assert.equal((await site.request(`/c/${slug}`)).status, 404);
  const join = { action: 'im.discovery.join', communityId, inviteDigest: digest(invite) };
  const [a, b] = await Promise.all([first.command(join), second.command(join)]);
  assert.deepEqual(
    [a.status, b.status].sort((left, right) => left - right),
    [200, 409],
  );
  const [member, memberKey, outsider] =
    a.status === 200 ? [first, firstKey, second] : [second, secondKey, first];
  const memberAccountId = member.session!.accountId;
  const adminCommunities = `${path}/admin/communities`;
  const adminMembers = `${adminCommunities}/${communityId}/members?q=member`;
  const operatorGrant = `${adminCommunities}/${communityId}/operators`;
  assert.ok(descriptor.server.features.includes('community.operator-grants'));
  assert.equal((await member.raw(adminMembers)).status, 401);
  const candidates = await site.raw(adminMembers, { headers: adminHeaders });
  assert.equal(candidates.status, 200);
  const { items } = await candidates.json();
  assert.deepEqual(
    items.map((item: { id: string }) => item.id),
    [memberAccountId],
  );
  const grant = await site.raw(operatorGrant, {
    method: 'PUT',
    headers: { ...adminHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ accountId: memberAccountId }),
  });
  assert.equal(grant.status, 200);
  assert.equal((await grant.json()).canManage, true);
  assert.equal((await member.me()).communities.items[0].canManage, false);
  await member.login(memberKey, 'operate', 'Verify community operations');
  assert.equal((await member.me()).communities.items[0].canManage, true);
  assert.equal(
    (await staff.good(`${path}/communities/${communityId}/invites`)).items.find(
      (item: { id: string }) => item.id === inviteId,
    ).remaining,
    0,
  );
  const channel = await staff.run({
    action: 'im.channel.create',
    packageId,
    communityId,
    title: 'Announcements',
    kind: 'channel',
    isPublic: true,
  });
  await member.run({ action: 'im.members.join', chatId: channel });
  const notice = {
    action: 'im.messages.announce',
    chatId: channel,
    text: 'Announcement from Synapse',
  };
  const noticeKey = randomUUID();
  const announcementId = await staff.run(notice, noticeKey);
  assert.equal(await staff.run(notice, noticeKey), announcementId);
  assert.equal(
    (await member.messages(channel)).items.filter(
      (item: { id: string }) => item.id === announcementId,
    ).length,
    1,
  );
  assert.equal((await member.messages(channel)).items[0].authorId, null);
  assert.equal((await outsider.request(`${path}/rooms/${channel}/messages`)).status, 404);
  const audit = await staff.good(`${path}/rooms/${channel}/audit`);
  assert.equal(
    audit.items.find((item: { action: string }) => item.action === notice.action).actorId,
    staffSession.accountId,
  );

  const office = new SiteClient(origin);
  const workSession = await office.login(memberKey, 'existing', 'Office');
  assert.equal(workSession.accountId, member.session!.accountId);
  assert.notEqual(workSession.sessionId, member.session!.sessionId);
  assert.equal((await office.messages(channel)).items[0].id, announcementId);
  await member.good(`${path}/auth/sessions/${workSession.sessionId}`, { method: 'DELETE' });
  assert.equal((await office.request(path + '/me')).status, 401);
  assert.equal((await member.messages(channel)).items[0].id, announcementId);

  const channelMediaId = await staff.upload(channel, png, 'image', 'notice.png');
  const channelMediaPath = `${path}/rooms/${channel}/media/${channelMediaId}`;
  await staff.run({ action: 'im.messages.announce', chatId: channel, mediaIds: [channelMediaId] });
  assert.deepEqual(Buffer.from(await (await member.raw(channelMediaPath)).arrayBuffer()), png);
  const group = await staff.run({
    action: 'im.channel.create',
    packageId,
    communityId,
    title: 'Gallery',
    kind: 'group',
    isPublic: true,
  });
  await member.run({ action: 'im.members.join', chatId: group });
  const mediaId = await staff.upload(group, png, 'image', '画片.png');
  const mediaPath = `${path}/rooms/${group}/media/${mediaId}`;
  assert.equal((await member.raw(mediaPath)).status, 404);
  const imageId = await staff.run({
    action: 'im.messages.send',
    chatId: group,
    mediaIds: [mediaId],
  });
  const full = await member.raw(mediaPath);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), png);
  const range = await member.raw(mediaPath + '?download=1', { headers: { Range: 'bytes=1-5' } });
  assert.equal(range.status, 206);
  assert.match(range.headers.get('content-disposition')!, /^attachment/);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), png.subarray(1, 6));
  assert.equal((await outsider.raw(mediaPath)).status, 404);
  assert.equal((await site.raw(mediaPath)).status, 401);
  const voice = await staff.upload(group, wav, 'audio', 'voice.wav');
  await staff.run({ action: 'im.messages.send', chatId: group, mediaIds: [voice] });
  const audio = await member.raw(`${path}/rooms/${group}/media/${voice}`);
  assert.equal(audio.headers.get('content-type'), 'audio/wav');
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()), wav);
  await staff.run({
    action: 'im.channel.slowmode',
    chatId: group,
    expectedVersion: (await staff.room(group)).version,
    seconds: 30,
  });
  const [sendA, sendB] = await Promise.all([
    member.command({ action: 'im.messages.send', chatId: group, text: 'First send' }),
    member.command({ action: 'im.messages.send', chatId: group, text: 'Second send' }),
  ]);
  assert.deepEqual(
    [sendA.status, sendB.status].sort((left, right) => left - right),
    [202, 429],
  );
  await member.waitOperation((sendA.body.operationId ?? sendB.body.operationId)!);
  console.log(
    'PASS PostgreSQL invite race and slow mode, Synapse channel and member identities, WebAuthn device revocation, private S3 media',
  );

  if (process.argv.includes('--restart')) {
    compose(
      'restart',
      'node',
      ...(env.DSH_COMMUNITY_MATRIX_URL ? [] : ['synapse']),
      ...(env.DSH_S3_BUCKET ? [] : ['rustfs']),
    );
    await eventually(() => site.good(path + '/ready'));
    assert.equal((await site.good('/.well-known/dsh-commons')).nodeId, descriptor.nodeId);
    const operators = await site.raw(adminMembers, { headers: adminHeaders });
    assert.equal(operators.status, 200);
    assert.equal((await operators.json()).items[0].canManage, true);
    assert.ok(
      (await member.messages(channel)).items.some(
        (item: { id: string }) => item.id === announcementId,
      ),
    );
    assert.equal(
      (await staff.messages(group)).items.some((item: { id: string }) => item.id === imageId),
      true,
    );
    assert.deepEqual(Buffer.from(await (await member.raw(mediaPath)).arrayBuffer()), png);
    assert.equal(
      (await staff.good(`${path}/rooms/${channel}/audit`)).items[0].actorId,
      staffSession.accountId,
    );
    console.log(
      'PASS node identity, sessions, community operator grant, Matrix mappings, audit and S3 media after container restart',
    );
  }
  if (process.argv.includes('--restore')) {
    await verifyRestore(envFile, env, async (base) => {
      const restored = new SiteClient(base, origin);
      await eventually(() => restored.good(path + '/ready'));
      assert.equal((await restored.good('/.well-known/dsh-commons')).nodeId, descriptor.nodeId);
      restored.access = member.access;
      assert.equal((await restored.me()).account.id, member.session!.accountId);
      assert.ok(
        (await restored.messages(channel)).items.some(
          (item: { id: string }) => item.id === announcementId,
        ),
      );
      assert.deepEqual(Buffer.from(await (await restored.raw(mediaPath)).arrayBuffer()), png);
      const operator = new SiteClient(base, origin);
      operator.access = staff.access;
      operator.operator = staff.operator;
      const restoredAudit = await operator.good(`${path}/rooms/${channel}/audit`);
      assert.ok(
        restoredAudit.items.some((item: { operationId: string }) => item.operationId === noticeKey),
      );
      const afterRestore = await operator.run({ ...notice, text: 'Sent after restore' });
      assert.equal((await restored.messages(channel)).items[0].id, afterRestore);
    });
  }
}

await main();
