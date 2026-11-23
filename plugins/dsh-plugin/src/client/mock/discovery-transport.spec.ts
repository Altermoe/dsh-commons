import { describe, expect, it } from 'vitest';
import { listRows } from '../im/chats/rows.js';
import type { ImCommand, ImCommandReceipt, ImErrorCode } from '../im/commands.js';
import { discoveryCards } from '../im/discovery.js';
import { createImState } from '../im/reducer.js';
import type { ImBootstrap } from '../im/types.js';
import type { StatusPayload, Transport } from '../types.js';
import {
  ALUMNI_SOURCE,
  ASSOCIATION_SOURCE,
  ASTRO_COMMUNITY_ID,
  ASTRO_SITE,
  DISCOVERY_USER,
  EXPIRED_INVITE,
  FIRST_INVITE,
  OFFLINE_SITE,
  PRIVATE_CHAT,
  PRIVATE_COMMUNITY,
  PRIVATE_INVITE,
  REVOKED_INVITE,
  SECOND_STARGAZERS,
  STARGAZERS,
  STARGAZERS_ALIAS,
  UNVERIFIED_CARD,
  WELCOME_CHAT,
} from './discovery-fixtures.js';
import { createMockTransport, initialState } from './fixtures.js';

const NOW = Date.parse('2026-11-23T06:00:00.000Z');

function setup() {
  let now = NOW;
  const shared = initialState(() => now);
  const bind = (clientId: string, identityId = DISCOVERY_USER) =>
    createMockTransport(shared, { scenario: 'discovery', delayMs: 0, clientId, identityId });
  return {
    shared,
    bind,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

async function read(bound: Transport): Promise<ImBootstrap> {
  const response = await bound('status', { method: 'GET' });
  expect(response.ok).toBe(true);
  const { community } = (await response.json()) as StatusPayload;
  if (community === undefined) throw new Error('Expected community data');
  return community;
}

function post(bound: Transport, command: ImCommand) {
  return bound('im/command', { method: 'POST', body: JSON.stringify(command) });
}

async function write(bound: Transport, command: ImCommand): Promise<ImCommandReceipt> {
  const response = await post(bound, command);
  const body = await response.json();
  expect(response.ok, JSON.stringify(body)).toBe(true);
  return body as ImCommandReceipt;
}

async function expectError(
  bound: Transport,
  command: ImCommand,
  status: number,
  code: ImErrorCode,
) {
  const response = await post(bound, command);
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

function open(url: string, fromDirectory = false): ImCommand {
  return { action: 'im.discovery.preview-community', url, fromDirectory };
}

function browse(address = ASTRO_SITE): ImCommand {
  return { action: 'im.discovery.browse-site', address };
}

function signIn(mode: 'create' | 'existing', origin = ASTRO_SITE): ImCommand {
  return { action: 'im.discovery.sign-in', origin, mode };
}

function join(previewId: string): ImCommand {
  return { action: 'im.discovery.join', previewId };
}

async function preview(bound: Transport, url: string, fromDirectory = false): Promise<string> {
  const { id } = await write(bound, open(url, fromDirectory));
  if (id === undefined) throw new Error('Missing preview ID');
  return id;
}

function joined(bootstrap: ImBootstrap): string[] {
  return listRows(createImState(bootstrap), 'all').flatMap((row) =>
    row.kind === 'community' ? [row.community.id] : [],
  );
}

describe('preview community discovery and admission', () => {
  it('opens a verified invite without sources and reads the same account membership from a second DSH', async () => {
    const { bind } = setup();
    const home = bind('home');
    const work = bind('work');
    const start = await read(home);
    expect(start.permissions?.createPackages).toEqual([]);
    expect(start.discovery?.sources).toEqual([]);
    expect(joined(start)).toEqual([]);

    await write(home, browse('ASTRO.example.test:443'));
    expect((await read(home)).discovery?.site).toMatchObject({
      origin: ASTRO_SITE,
      signedIn: false,
      communities: [{ url: STARGAZERS }, { url: `${ASTRO_SITE}/c/eclipse` }],
    });
    const previewId = await preview(home, FIRST_INVITE);
    const before = await read(home);
    expect(before.discovery?.communityPreview).toEqual({
      id: previewId,
      origin: ASTRO_SITE,
      signedIn: false,
      card: {
        title: '观星小组',
        description: expect.any(String),
        listed: true,
        joinMode: 'invite',
      },
    });
    expect(JSON.stringify(before)).not.toContain(FIRST_INVITE);
    expect(before.chats.map(({ id }) => id)).not.toContain(WELCOME_CHAT);
    await expectError(work, join(previewId), 404, 'IM_NOT_FOUND');
    await expectError(home, join(previewId), 401, 'IM_COMMUNITY_SIGN_IN_REQUIRED');
    await expectError(home, signIn('existing'), 404, 'IM_COMMUNITY_ACCOUNT_NOT_FOUND');
    await expectError(
      home,
      { action: 'im.community.join', communityId: ASTRO_COMMUNITY_ID },
      403,
      'IM_FORBIDDEN',
    );
    await write(home, signIn('create'));
    expect(joined(await read(home))).toEqual([]);

    const receipt = await write(home, join(previewId));
    expect(receipt).toEqual({ ok: true, id: ASTRO_COMMUNITY_ID });
    expect(await write(home, join(previewId))).toEqual(receipt);
    const after = await read(home);
    expect(joined(after)).toEqual([ASTRO_COMMUNITY_ID]);
    expect(after.communities.find(({ id }) => id === ASTRO_COMMUNITY_ID)).toMatchObject({
      memberCount: 2,
      chatIds: [WELCOME_CHAT],
      isMember: true,
    });
    expect(after.chats.map(({ id }) => id)).not.toContain(PRIVATE_CHAT);
    expect(after.messages[WELCOME_CHAT]).toBeUndefined();

    expect(joined(await read(work))).toEqual([]);
    await write(work, browse());
    await expectError(work, signIn('create'), 409, 'IM_COMMUNITY_ACCOUNT_EXISTS');
    await write(work, signIn('existing'));
    expect(joined(await read(work))).toEqual([ASTRO_COMMUNITY_ID]);
    await preview(work, FIRST_INVITE);
    expect((await read(work)).discovery?.communityPreview).toMatchObject({
      joinedCommunityId: ASTRO_COMMUNITY_ID,
    });
    await write(home, { action: 'im.members.join', chatId: WELCOME_CHAT });
    await write(work, {
      action: 'im.messages.send',
      chatId: WELCOME_CHAT,
      content: { type: 'text', text: 'Hello' },
    });
    expect((await read(home)).messages[WELCOME_CHAT]?.at(-1)).toMatchObject({
      senderId: DISCOVERY_USER,
    });
    expect((await read(work)).memberships).toContainEqual({
      chatId: WELCOME_CHAT,
      userId: DISCOVERY_USER,
      role: 'member',
    });
    await expectError(
      bind('unsigned'),
      {
        action: 'im.messages.send',
        chatId: WELCOME_CHAT,
        content: { type: 'text', text: 'Denied' },
      },
      403,
      'IM_FORBIDDEN',
    );
  });

  it('allows exactly one user to redeem the last place after both have previewed it', async () => {
    const { bind } = setup();
    const one = bind('home');
    const two = bind('home', 'u-hanna');
    const onePreview = await preview(one, FIRST_INVITE);
    const twoPreview = await preview(two, FIRST_INVITE);
    await write(one, signIn('create'));
    await write(two, signIn('create'));
    const results = await Promise.all([post(one, join(onePreview)), post(two, join(twoPreview))]);
    expect(results[0].status).toBe(200);
    expect(results[1].status).toBe(409);
    expect(await results[1].json()).toMatchObject({ error: { code: 'IM_INVITE_EXHAUSTED' } });
    expect(joined(await read(one))).toEqual([ASTRO_COMMUNITY_ID]);
    expect(joined(await read(two))).toEqual([]);
    expect((await read(two)).discovery?.communityPreview?.issue).toBe('IM_INVITE_EXHAUSTED');
  });

  it('gates private cards and rejects unavailable invitations and offline or unverified sites', async () => {
    const { bind } = setup();
    const home = bind('home');
    const privateId = await preview(home, PRIVATE_COMMUNITY);
    expect((await read(home)).discovery?.communityPreview).toEqual({
      id: privateId,
      origin: ASTRO_SITE,
      signedIn: false,
      issue: 'IM_INVITE_REQUIRED',
    });
    await write(home, signIn('create'));
    await expectError(home, join(privateId), 403, 'IM_INVITE_REQUIRED');
    const notListed = await preview(home, PRIVATE_COMMUNITY, true);
    expect((await read(home)).discovery?.communityPreview?.issue).toBe('IM_COMMUNITY_NOT_LISTED');
    expect((await read(home)).discovery?.verified[PRIVATE_COMMUNITY]?.listed).toBe(false);
    await expectError(home, join(notListed), 404, 'IM_COMMUNITY_NOT_LISTED');
    for (const [url, code] of [
      [EXPIRED_INVITE, 'IM_INVITE_EXPIRED'],
      [REVOKED_INVITE, 'IM_INVITE_REVOKED'],
    ] as const) {
      const id = await preview(home, url);
      expect((await read(home)).discovery?.communityPreview?.issue).toBe(code);
      await expectError(home, join(id), 410, code);
    }
    await expectError(home, browse(OFFLINE_SITE), 503, 'IM_COMMUNITY_OFFLINE');
    await expectError(home, open(UNVERIFIED_CARD), 422, 'IM_COMMUNITY_UNVERIFIED');
    await expectError(
      home,
      open('https://user@astro.example.test/c/stargazers'),
      400,
      'IM_INVALID_INPUT',
    );
    expect(joined(await read(home))).toEqual([]);
    await preview(home, PRIVATE_INVITE);
    expect((await read(home)).discovery?.communityPreview?.card).toMatchObject({
      title: '观测站协作组',
      listed: false,
    });
  });
});

async function subscribe(bound: Transport, url: string) {
  await write(bound, { action: 'im.discovery.preview-source', url });
  await write(bound, { action: 'im.discovery.subscribe', url });
}

describe('preview community sources', () => {
  it('requires confirmation and merges normalized URLs and verified aliases with source attribution', async () => {
    const { bind } = setup();
    const home = bind('home');
    const work = bind('work');
    const other = bind('home', 'u-hanna');
    await expectError(
      home,
      { action: 'im.discovery.subscribe', url: ALUMNI_SOURCE },
      404,
      'IM_NOT_FOUND',
    );
    await write(home, { action: 'im.discovery.preview-source', url: ALUMNI_SOURCE });
    expect((await read(home)).discovery).toMatchObject({
      sources: [],
      sourcePreview: { url: ALUMNI_SOURCE, title: '校友会', entryCount: 3 },
    });
    expect((await read(work)).discovery?.sourcePreview).toBeUndefined();
    await write(home, { action: 'im.discovery.subscribe', url: ALUMNI_SOURCE });
    await subscribe(home, ASSOCIATION_SOURCE);
    const discovery = (await read(work)).discovery!;
    expect(discoveryCards(discovery).map(({ url }) => url)).toEqual([
      STARGAZERS,
      STARGAZERS_ALIAS,
      UNVERIFIED_CARD,
      SECOND_STARGAZERS,
    ]);
    expect(
      discoveryCards(discovery, '', '校友')[0]?.recommendations.map(({ sourceTitle, note }) => [
        sourceTitle,
        note,
      ]),
    ).toEqual([
      ['校友会', '校友会每月在这里组织联合观测。'],
      ['天文协会', '每月安排一次新手观测。'],
    ]);
    expect(discoveryCards(discovery, ASSOCIATION_SOURCE).map(({ url }) => url)).toEqual([
      STARGAZERS,
      SECOND_STARGAZERS,
    ]);
    await expectError(home, open(UNVERIFIED_CARD, true), 422, 'IM_COMMUNITY_UNVERIFIED');
    await preview(home, STARGAZERS_ALIAS, true);
    const verified = (await read(home)).discovery!;
    expect(verified.communityPreview?.origin).toBe(ASTRO_SITE);
    expect(verified.verified[UNVERIFIED_CARD]).toBeUndefined();
    expect(discoveryCards(verified).map(({ url }) => url)).toEqual([
      STARGAZERS,
      UNVERIFIED_CARD,
      SECOND_STARGAZERS,
    ]);
    expect((await read(other)).discovery?.sources).toEqual([]);
  });

  it('scopes refresh failures, expires cached entries and replaces them on success or withdrawal', async () => {
    const { shared, bind, advance } = setup();
    const home = bind('home');
    const other = bind('home', 'u-hanna');
    await subscribe(home, ALUMNI_SOURCE);
    await subscribe(home, ASSOCIATION_SOURCE);
    await subscribe(other, ASSOCIATION_SOURCE);
    const refresh = { action: 'im.discovery.refresh-source', url: ALUMNI_SOURCE } as const;

    for (const [feed, code] of [
      ['timeout', 'IM_SOURCE_UNREACHABLE'],
      ['invalid', 'IM_SOURCE_INVALID'],
      ['unsupported', 'IM_SOURCE_VERSION_UNSUPPORTED'],
    ] as const) {
      shared.sourceResponse = feed;
      await expectError(
        other,
        { action: 'im.discovery.preview-source', url: ALUMNI_SOURCE },
        feed === 'timeout' ? 504 : 422,
        code,
      );
      await write(home, refresh);
      const discovery = (await read(home)).discovery!;
      expect(discovery.sources[0]).toMatchObject({
        error: code,
        lastSuccessAt: new Date(NOW).toISOString(),
        cacheExpired: false,
      });
      expect(discoveryCards(discovery)).toHaveLength(4);
      expect((await read(other)).discovery?.sources.map(({ error }) => error)).toEqual([undefined]);
    }
    advance(24 * 60 * 60_000);
    const expired = (await read(home)).discovery!;
    expect(expired.sources[0]).toMatchObject({ cacheExpired: true, entries: [] });
    expect(discoveryCards(expired).map(({ url }) => url)).toEqual([STARGAZERS, SECOND_STARGAZERS]);
    shared.sourceResponse = 'ready';
    await write(home, refresh);
    expect((await read(home)).discovery?.sources[0]?.error).toBeUndefined();
    expect(discoveryCards((await read(home)).discovery!)).toHaveLength(4);
    const id = await preview(home, `${ASTRO_SITE}/c/eclipse`, true);
    await write(home, signIn('create'));
    const joinedId = (await write(home, join(id))).id;
    shared.sourceResponse = 'withdrawn';
    await write(home, refresh);
    expect((await read(home)).discovery?.sources[0]?.entries).toEqual([]);
    expect(discoveryCards((await read(home)).discovery!)).toHaveLength(2);
    await write(home, { action: 'im.discovery.remove-source', url: ALUMNI_SOURCE });
    await write(home, { action: 'im.discovery.remove-source', url: ASSOCIATION_SOURCE });
    const final = await read(home);
    expect(final.discovery?.sources).toEqual([]);
    expect(joined(final)).toEqual([joinedId]);
  });
});
