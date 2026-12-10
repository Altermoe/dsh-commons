import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { CommunityPluginConfig, CredentialStoreLike } from '@dsh-commons/dsh-adapter';
import { canonicalJson, DshError, isErrorCode, sha256Hex } from '@dsh-commons/protocol';
import {
  communityCommandSchema,
  communityIdSchema as id,
  type CommunityReceipt,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';
import type { CommunitySeed } from '../control-community.js';
import { CommunityDiscovery } from './discovery.js';
import { governanceRequest } from './governance.js';
import { address, CommunityNetwork, responseJson, siteOrigin } from './network.js';
import { DEFAULT_SETTINGS } from './preferences.js';
import { CommunityProjection, SAVED } from './projection.js';
import { CommunitySites, type RootCredentialLookup, type VerifiedSession } from './sites.js';
import {
  CommunityStorage,
  MAX_FAVORITES,
  MAX_SITES,
  favoriteKindSchema,
  preferenceSchema,
  type HostData,
  type HostOperation,
} from './storage.js';
import * as wire from './wire.js';

const ref = z.string().min(1).max(128);
const link = z.string().min(1).max(2048);
const uiCommand = z
  .object({
    action: z.string().min(1).max(80),
    chatId: ref.optional(),
    communityId: ref.nullish(),
    packageId: ref.optional(),
    messageId: ref.nullish(),
    replyToId: ref.optional(),
    fromChatId: ref.optional(),
    messageIds: z.array(ref).min(1).max(20).optional(),
    userId: ref.optional(),
  })
  .passthrough();
type UiCommand = z.infer<typeof uiCommand>;
const readPage = z.strictObject({
  imVersion: z.literal('1'),
  view: z.enum(['messages', 'members', 'directory', 'member', 'audit']),
  ref,
  cursor: z.string().max(90).optional(),
  q: z.string().trim().max(120).optional(),
  anchor: ref.optional(),
});
const authMode = z.enum(['create', 'existing', 'operate', 'add-passkey', 'recover']);
const favoriteChange = z.object({
  kind: favoriteKindSchema,
  targetId: ref,
  selected: z.boolean(),
});
const success = (id?: string) => ({ ok: true as const, id });
const uploadLimit = 512 * 1024;
const communityOperatorActions = new Set([
  'im.community.policy',
  'im.community.invite',
  'im.community.revoke-invite',
  'im.community.ban',
  'im.community.remove',
]);

function seedOperationId(id: string, stage: string) {
  const hash = sha256Hex(JSON.stringify(['community.seed', id, stage]));
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function handoff(verification: NonNullable<ReturnType<CommunitySites['notice']>['verification']>) {
  return {
    state: 'verification-required' as const,
    verificationUri: verification.uri,
    userCode: verification.code,
    expiresAt: verification.expiresAt,
  };
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new DshError('IM_INVALID_INPUT', 'Invalid Host community request');
  return parsed.data;
}

export class CommunityBridge {
  private readonly storage: CommunityStorage;
  private readonly sites: CommunitySites;
  private readonly discovery: CommunityDiscovery;
  private readonly projection: CommunityProjection;
  private tail: Promise<unknown> = Promise.resolve();
  private queued = 0;

  constructor(
    config: CommunityPluginConfig,
    profile: unknown,
    credentials: () => CredentialStoreLike | undefined,
    rootCredential?: RootCredentialLookup,
  ) {
    this.storage = new CommunityStorage(profile, credentials);
    this.sites = new CommunitySites(
      new CommunityNetwork(config.allowPrivateOrigins),
      this.storage,
      rootCredential,
    );
    this.discovery = new CommunityDiscovery(this.sites, config.recommendedSources);
    this.projection = new CommunityProjection(this.sites);
  }

  private async run<T>(action: (data: HostData) => Promise<T>): Promise<T> {
    if (this.queued >= 32) throw new DshError('IM_RATE_LIMITED', 'Too many community requests');
    this.queued++;
    const result = this.tail.then(async () => action(await this.storage.load()));
    this.tail = result.catch(() => undefined);
    try {
      return await result;
    } finally {
      this.queued--;
    }
  }

  snapshot(query: URLSearchParams) {
    if (query.get('imVersion') !== '1') return Promise.resolve(undefined);
    return this.run(async (data) => {
      const { view, accounts } = await this.projection.snapshot(data);
      const joined = this.projection.joined;
      view.discovery = {
        ...this.discovery.snapshot(data, accounts, (card) =>
          joined.get(JSON.stringify([card.origin, card.nodeId, card.communityId])),
        ),
        accounts: [...accounts.values()],
        canSignIn: this.storage.canSignIn,
      };
      return {
        community: view,
        used:
          data.sites.length > 0 ||
          data.sources.length > 0 ||
          data.operations.length > 0 ||
          data.saved.length > 0 ||
          data.favorites.length > 0 ||
          data.preferences.some(
            ({ value }) =>
              Object.keys(value.drafts).length > 0 ||
              value.folders.length > 0 ||
              value.recentSearches.length > 0 ||
              value.blockedUsers.length > 0 ||
              !isDeepStrictEqual(value.settings, DEFAULT_SETTINGS),
          ),
      };
    });
  }

  page(query: URLSearchParams) {
    return this.run((data) =>
      this.projection.page(data, parse(readPage, Object.fromEntries(query))),
    );
  }

  controlStatus(origin: string | undefined, signal?: AbortSignal) {
    return this.run(async (data) => {
      signal?.throwIfAborted();
      const { view, accounts } = await this.projection.snapshot(data);
      signal?.throwIfAborted();
      const match = (item: { site?: string }) => origin === undefined || item.site === origin;
      const communities = view.communities.filter(match);
      return {
        sites: [...accounts.values()]
          .filter((account) => origin === undefined || account.origin === origin)
          .map(({ origin, signedIn, name, operator, issue }) => ({
            origin,
            signedIn,
            name,
            operator,
            issue,
            joinedCommunities: communities.filter((entry) => entry.site === origin).length,
          })),
        packages:
          view.servicePackages
            ?.filter(match)
            .map(({ id, title, site, state, owner }) => ({ id, title, site, state, owner })) ?? [],
        communities: communities.map(({ id, title, site }) => ({ id, title, site })),
        rooms: view.chats
          .filter((room) => room.site && match(room))
          .map(({ id, title, kind, site }) => ({ id, title, kind, site })),
      };
    });
  }

  controlForget(origin: string, signal?: AbortSignal) {
    return this.run(async (data) => {
      signal?.throwIfAborted();
      if (data.sites.some((site) => site.origin === origin)) {
        await this.account(data, { action: 'im.account.forget', origin });
      }
      return { origin, forgotten: true };
    });
  }

  private async advanceControlAccount(data: HostData, origin: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const stored = data.sites.find((entry) => entry.origin === origin);
    if (!stored?.nodeId) return undefined;
    const site = await this.sites.verify(origin);
    this.sites.assertPin(site, stored);
    signal?.throwIfAborted();
    await this.sites.advance(site, stored);
    return this.sites.bound(site, stored);
  }

  controlSignIn(origin: string, mode: 'create' | 'existing' | undefined, signal?: AbortSignal) {
    return this.run(async (data) => {
      const auth = await this.advanceControlAccount(data, origin, signal);
      signal?.throwIfAborted();
      if (auth) {
        const { account } = await this.sites.readSnapshot(auth);
        return {
          state: 'signed-in' as const,
          origin,
          account: {
            id: this.projection.newRef(auth, 'account', account.id),
            name: account.displayName,
          },
        };
      }
      const { verification, error } = this.sites.notice(origin);
      if (verification) {
        if (verification.mode !== 'create' && verification.mode !== 'existing') {
          throw new DshError(
            'IM_CONFLICT',
            'Finish the current verification at the community site first.',
          );
        }
        if (mode && mode !== verification.mode) {
          throw new DshError(
            'IM_CONFLICT',
            'Finish the pending sign-in or wait for its short code to expire.',
          );
        }
        return handoff(verification);
      }
      if (mode) {
        await this.sites.start(data, origin, mode);
        const pending = this.sites.notice(origin).verification;
        if (pending) return handoff(pending);
      }
      throw new DshError(
        isErrorCode(error) ? error : 'IM_COMMUNITY_SIGN_IN_REQUIRED',
        'Start community sign-in again and complete verification on the site before continuing.',
      );
    });
  }

  controlOperator(origin: string, mode: 'ui' | 'headless', signal?: AbortSignal) {
    return this.run(async (data) => {
      const auth = await this.advanceControlAccount(data, origin, signal);
      if (!auth) {
        throw new DshError(
          'IM_COMMUNITY_SIGN_IN_REQUIRED',
          'Sign in to this community site before requesting operator access.',
        );
      }
      signal?.throwIfAborted();
      const { operatorValid, packages } = await this.sites.readSnapshot(auth);
      if (operatorValid) {
        return {
          state: 'authorized' as const,
          origin,
          expiresAt: this.sites.operatorExpiry(auth),
          packages: packages.items.map(({ id, scopes }) => ({
            id: this.projection.newRef(auth, 'package', id),
            scopes,
          })),
        };
      }
      if (mode === 'headless') return { state: 'interaction-required' as const, origin };
      let { verification } = this.sites.notice(origin);
      if (verification && verification.mode !== 'operate') {
        throw new DshError(
          'IM_CONFLICT',
          'Finish the pending site verification before verifying operator access.',
        );
      }
      if (!verification) {
        signal?.throwIfAborted();
        await this.sites.start(data, origin, 'operate');
        verification = this.sites.notice(origin).verification;
      }
      if (verification) return handoff(verification);
      throw new DshError(
        'IM_BACKEND_UNAVAILABLE',
        'The site did not return a verification code. Try again from Accounts.',
      );
    });
  }

  controlBootstrap(
    origin: string,
    request: (account: {
      origin: string;
      nodeId: string;
      ownerAccountId: string;
    }) => Promise<{ packageId: string }>,
    signal?: AbortSignal,
    expectedOwner?: string,
  ) {
    return this.run(async (data) => {
      signal?.throwIfAborted();
      const auth = await this.sites.signedIn(data, siteOrigin(origin));
      if (
        expectedOwner &&
        expectedOwner !== this.projection.newRef(auth, 'account', auth.session.accountId)
      ) {
        throw new DshError(
          'IM_CONFLICT',
          'The signed-in account changed. Prepare a new package request.',
        );
      }
      await this.sites.readSnapshot(auth);
      signal?.throwIfAborted();
      const { packageId } = await request({
        origin: auth.site.origin,
        nodeId: auth.site.nodeId,
        ownerAccountId: auth.session.accountId,
      });
      signal?.throwIfAborted();
      const { packages } = await this.sites.readSnapshot(auth);
      const visible = await this.projection.more(auth, 'packages', packages, wire.pack, signal);
      const existing = visible.find((pack) => pack.id === packageId && pack.owner);
      if (!existing) {
        throw new DshError(
          'IM_NOT_FOUND',
          'The new package is not visible for this account. Check your site sign-in and retry with the same operation ID.',
        );
      }
      return {
        origin: auth.site.origin,
        packageId: this.projection.newRef(auth, 'package', existing.id),
        title: existing.title,
      };
    });
  }

  controlBootstrapTarget(origin: string, signal?: AbortSignal) {
    return this.run(async (data) => {
      signal?.throwIfAborted();
      const auth = await this.sites.signedIn(data, siteOrigin(origin));
      const { account } = await this.sites.readSnapshot(auth);
      return { id: this.projection.newRef(auth, 'account', account.id), name: account.displayName };
    });
  }

  controlSeed(input: CommunitySeed, operationId: string, signal?: AbortSignal) {
    return this.run(async (data) => {
      signal?.throwIfAborted();
      let target: ReturnType<CommunityProjection['ref']>;
      try {
        target = this.projection.ref(input.packageId, 'package');
      } catch (error) {
        if (!(error instanceof DshError) || error.code !== 'IM_NOT_FOUND') throw error;
        await this.projection.snapshot(data);
        target = this.projection.ref(input.packageId, 'package');
      }
      const auth = await this.projection.auth(data, target);
      const { operatorValid } = await this.sites.readSnapshot(auth);
      if (!operatorValid) {
        throw new DshError(
          'IM_OPERATOR_REQUIRED',
          'Verify operator access in Commons Accounts, then retry with the same operation ID.',
        );
      }
      const { packageId, communityTitle, roomTitle, message } = input;
      const { origin, nodeId } = auth.site;
      const operation: HostOperation = {
        id: operationId,
        action: 'community.seed',
        origin,
        nodeId,
        accountId: auth.session.accountId,
        hash: sha256Hex(canonicalJson({ ...input })),
        created: Date.now(),
      };
      signal?.throwIfAborted();
      await this.rememberOperation(data, operation);
      const pending = (stage: 'community' | 'room' | 'message') => ({
        state: 'pending' as const,
        stage,
        operationId,
      });
      const requireRef = (result: { id?: string }) => {
        if (!result.id) {
          throw new DshError(
            'IM_BACKEND_UNAVAILABLE',
            'The site did not identify a created resource. Retry with the same operation ID.',
          );
        }
        return result.id;
      };
      const community = await this.write(
        data,
        {
          action: 'im.community.create',
          packageId,
          title: communityTitle,
        },
        seedOperationId(operationId, 'community'),
      );
      if ('state' in community) return pending('community');
      const communityId = requireRef(community);
      signal?.throwIfAborted();
      const room = await this.write(
        data,
        {
          action: 'im.channel.create',
          packageId,
          communityId,
          title: roomTitle,
          kind: 'group',
          isPublic: false,
        },
        seedOperationId(operationId, 'room'),
      );
      if ('state' in room) return pending('room');
      const roomId = requireRef(room);
      signal?.throwIfAborted();
      const rawRoomId = this.projection.unwrap(auth, roomId, 'room');
      const path = `/rooms/${rawRoomId}`;
      const visible = await this.sites.call(auth.site, path, wire.room, { auth });
      if (
        !visible.joined ||
        visible.communityId !== this.projection.unwrap(auth, communityId, 'space')
      ) {
        throw new DshError(
          'IM_NOT_FOUND',
          'The group is not visible in the sample community. Confirm site access before retrying.',
        );
      }
      let messageId: string | undefined;
      if (message) {
        signal?.throwIfAborted();
        const sent = await this.write(
          data,
          { action: 'im.messages.send', chatId: roomId, text: message },
          seedOperationId(operationId, 'message'),
          true,
        );
        if ('state' in sent) return pending('message');
        messageId = requireRef(sent);
        const rawId = this.projection.unwrap(auth, messageId, 'message');
        signal?.throwIfAborted();
        const confirmed = await this.sites.call(
          auth.site,
          `${path}/messages/selection`,
          z.array(wire.message.pick({ id: true, text: true })).max(1),
          {
            method: 'POST',
            auth,
            data: { ids: [rawId] },
          },
        );
        if (!confirmed.some(({ id, text }) => id === rawId && text === message)) {
          throw new DshError(
            'IM_NOT_FOUND',
            'The sent message could not be read back. Check the group history before retrying.',
          );
        }
      }
      return { state: 'completed' as const, origin, packageId, communityId, roomId, messageId };
    });
  }

  command(raw: unknown, key: string | null) {
    return this.run(async (data) => {
      const request = parse(uiCommand, raw);
      const local = await this.local(data, request);
      if (local) return local;
      const operationId = parse(id, key);
      const hostSaved = request.chatId === SAVED;
      if (hostSaved) return this.saveMessage(data, request, operationId);
      return this.write(data, request, operationId);
    });
  }

  private async local(data: HostData, request: UiCommand) {
    const { action } = request;
    if (action === 'im.favorites.update') return this.updateFavorite(data, request);
    if (action === 'im.preferences.update') {
      const principal = parse(z.string().length(64), request['principal']);
      if (principal !== this.projection.principal)
        throw new DshError('IM_FORBIDDEN', 'Community account changed');
      const value = parse(preferenceSchema, request['preferences']);
      data.preferences = [
        ...data.preferences.filter((item) => item.principal !== principal).slice(-7),
        { principal, value },
      ];
      await this.storage.save(data);
      return success();
    }
    if (action === 'im.discovery.browse-site') {
      return success(await this.discovery.browse(data, parse(link, request['address'])));
    }
    if (action === 'im.discovery.preview-community') {
      return success(
        await this.discovery.open(
          data,
          parse(link, request['url']),
          parse(z.boolean(), request['fromDirectory']),
        ),
      );
    }
    if (
      [
        'im.discovery.preview-source',
        'im.discovery.subscribe',
        'im.discovery.refresh-source',
        'im.discovery.remove-source',
      ].includes(action)
    ) {
      await this.discovery.source(data, action, parse(link, request['url']));
      return success();
    }
    if (action === 'im.discovery.sign-in') {
      await this.sites.start(
        data,
        siteOrigin(parse(link, request['origin'])),
        parse(authMode, request['mode']),
      );
      return success();
    }
    if (action === 'im.discovery.export-sites') {
      return { ...success(), data: { sites: data.sites.map((entry) => entry.origin) } };
    }
    if (action === 'im.discovery.import-sites') {
      const origins = parse(z.array(link).max(MAX_SITES), request['sites']).map(siteOrigin);
      const byOrigin = new Map(data.sites.map((entry) => [entry.origin, entry]));
      for (const origin of origins) if (!byOrigin.has(origin)) byOrigin.set(origin, { origin });
      if (byOrigin.size > MAX_SITES)
        throw new DshError('IM_RATE_LIMITED', 'Too many saved community sites');
      data.sites = [...byOrigin.values()];
      await this.storage.save(data);
      return success();
    }
    if (action.startsWith('im.account.')) return this.account(data, request);
    if (action === 'im.community.list-invites') {
      const entry = this.projection.ref(parse(ref, request.communityId), 'space');
      const auth = await this.projection.auth(data, entry);
      const after = parse(id.optional(), request['after']);
      const invites = await this.sites.call(
        auth.site,
        `/communities/${entry.id}/invites${after ? `?after=${after}` : ''}`,
        wire.invites,
        { auth, rootOperator: true },
      );
      return { ...success(), data: invites };
    }
    return undefined;
  }

  private async updateFavorite(data: HostData, request: UiCommand) {
    const { kind, targetId, selected } = parse(favoriteChange, request);
    const entry = this.projection.favoriteRef(targetId, kind);
    await this.projection.auth(data, entry);
    const { id, origin, nodeId, accountId, favorite } = entry;
    const index = data.favorites.findIndex(
      (item) =>
        item.kind === kind &&
        item.id === id &&
        item.origin === origin &&
        item.nodeId === nodeId &&
        item.accountId === accountId,
    );
    if (selected === (index !== -1)) return success();
    if (selected) {
      if (favorite?.kind !== kind) {
        throw new DshError(
          'IM_NOT_FOUND',
          'This item is unavailable. Refresh the community and open it again.',
        );
      }
      if (data.favorites.length >= MAX_FAVORITES) {
        throw new DshError(
          'IM_RATE_LIMITED',
          'Favorites are full. Remove a favorite and try again.',
        );
      }
      data.favorites.push({ kind, id, origin, nodeId, accountId, title: favorite.title });
    } else {
      data.favorites.splice(index, 1);
    }
    await this.storage.save(data);
    return success();
  }

  private async account(data: HostData, request: UiCommand) {
    const origin = siteOrigin(parse(link, request['origin']));
    if (request.action === 'im.account.forget') {
      await this.sites.forget(origin);
      data.sites = data.sites.filter((entry) => entry.origin !== origin);
      data.operations = data.operations.filter((entry) => entry.origin !== origin);
      data.saved = data.saved.filter((entry) => entry.origin !== origin);
      data.favorites = data.favorites.filter((entry) => entry.origin !== origin);
      await this.storage.save(data);
      return success();
    }
    const auth = await this.sites.signedIn(data, origin);
    const method = 'DELETE';
    switch (request.action) {
      case 'im.account.sessions':
        return {
          ...success(),
          data: await this.sites.call(auth.site, '/auth/sessions', wire.deviceList, { auth }),
        };
      case 'im.account.credentials':
        return {
          ...success(),
          data: await this.sites.call(auth.site, '/auth/credentials', wire.credentials, { auth }),
        };
      case 'im.account.revoke': {
        const target = parse(id, request['sessionId']);
        await this.sites.call(auth.site, `/auth/sessions/${target}`, wire.ok, { auth, method });
        if (target === auth.session.sessionId) await this.sites.forget(origin);
        return success();
      }
      case 'im.account.remove-passkey': {
        const target = parse(z.string().regex(/^[a-zA-Z0-9_-]{1,2048}$/), request['credentialId']);
        return this.sites.call(auth.site, `/auth/credentials/${target}`, wire.ok, { auth, method });
      }
      case 'im.account.recovery-codes':
        return {
          ...success(),
          data: await this.sites.call(
            auth.site,
            '/auth/recovery-codes',
            z.object({ codes: z.array(z.string().max(128)).max(16) }),
            { auth, method: 'POST' },
          ),
        };
      case 'im.account.profile':
        await this.sites.call(auth.site, '/me/profile', wire.account, {
          auth,
          method: 'PATCH',
          data: { displayName: parse(z.string().trim().min(1).max(120), request['displayName']) },
        });
        return success();
      case 'im.account.avatar':
        return this.sites.call(auth.site, '/me/profile/avatar', wire.ok, {
          auth,
          method: 'PUT',
          data: { image: parse(z.string().max(98_304).nullable(), request['image']) },
        });
      default:
        throw new DshError('IM_FEATURE_UNAVAILABLE', 'Unknown community account action');
    }
  }

  avatar(reference: string | null): Promise<Response> {
    return this.run(async (data) => {
      const entry = this.projection.ref(parse(ref, reference), 'account');
      const auth = await this.projection.auth(data, entry);
      const url = address(`${auth.site.origin}/v1/community/profiles/${entry.id}/avatar`);
      const result = await this.sites.network.request(url, { limit: 72 * 1024 });
      if (result.status !== 200 || result.headers['content-type'] !== 'image/png') {
        throw new DshError('IM_NOT_FOUND', 'Profile photo is unavailable');
      }
      return new Response(new Uint8Array(result.body), {
        headers: {
          'content-type': 'image/png',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      });
    });
  }

  private async write(data: HostData, request: UiCommand, operationId: string, messageRef = false) {
    const { action, chatId, communityId, packageId } = request;
    let auth: VerifiedSession;
    let translated: Record<string, unknown>;
    if (action === 'im.discovery.join') {
      const preview = this.discovery.join(parse(id, request['previewId']));
      auth = await this.sites.signedIn(data, preview.card.origin);
      if (auth.site.nodeId !== preview.card.nodeId) {
        throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Community node identity changed');
      }
      if (preview.fromDirectory) await this.discovery.recheckListing(preview.card, auth);
      translated = {
        action,
        communityId: preview.card.communityId,
        ...(preview.inviteDigest ? { inviteDigest: preview.inviteDigest } : {}),
      };
    } else {
      const resource = chatId
        ? this.projection.ref(chatId, 'room')
        : packageId
          ? this.projection.ref(packageId, 'package')
          : this.projection.ref(parse(ref, communityId), 'space');
      auth = await this.projection.auth(data, resource);
      translated = this.map(auth, request);
    }
    const operation: HostOperation = {
      id: operationId,
      action,
      origin: auth.site.origin,
      nodeId: auth.site.nodeId,
      accountId: auth.session.accountId,
      hash: '',
      created: Date.now(),
    };
    if (action === 'im.community.create') {
      const title = parse(z.string().max(120), translated['title']);
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 60)
        .replace(/^-|-$/g, '');
      translated['slug'] ??= `${slug || 'community'}-${operationId.slice(0, 12)}`.replaceAll(
        '--',
        '-',
      );
    }
    if (action === 'im.community.invite') {
      translated['digest'] = sha256Hex(await this.storage.inviteToken(operation));
    }
    const command = parse(communityCommandSchema, translated);
    operation.hash = sha256Hex(canonicalJson(command));
    await this.rememberOperation(data, operation);
    const receipt = await this.sites.call(auth.site, '/commands', wire.receiptSchema, {
      method: 'POST',
      auth,
      data: command,
      key: operationId,
      rootOperator: communityOperatorActions.has(command.action),
    });
    return this.result(auth, operation, receipt, messageRef);
  }

  private async rememberOperation(data: HostData, operation: HostOperation) {
    const known = data.operations.find((entry) => entry.id === operation.id);
    if (
      known &&
      (known.action !== operation.action ||
        known.hash !== operation.hash ||
        known.origin !== operation.origin ||
        known.nodeId !== operation.nodeId ||
        known.accountId !== operation.accountId)
    ) {
      throw new DshError('IM_CONFLICT', 'The operation key belongs to another intent');
    }
    if (!known) {
      data.operations = [...data.operations.slice(-999), operation];
      await this.storage.save(data);
    }
  }

  private map(auth: VerifiedSession, request: UiCommand) {
    const {
      chatId,
      communityId,
      packageId,
      messageId,
      messageIds,
      fromChatId,
      replyToId,
      userId,
      ...fields
    } = request;
    const read = (value: string, kind: Parameters<CommunityProjection['ref']>[1]) =>
      this.projection.unwrap(auth, value, kind);
    const translated: Record<string, unknown> = {
      ...fields,
      ...(chatId ? { chatId: read(chatId, 'room') } : {}),
      ...(communityId === null
        ? { communityId }
        : communityId
          ? { communityId: read(communityId, 'space') }
          : {}),
      ...(packageId ? { packageId: read(packageId, 'package') } : {}),
      ...(messageId === null
        ? { messageId }
        : messageId
          ? { messageId: read(messageId, 'message') }
          : {}),
      ...(messageIds ? { messageIds: messageIds.map((id) => read(id, 'message')) } : {}),
      ...(replyToId ? { replyToId: read(replyToId, 'message') } : {}),
      ...(fromChatId ? { fromChatId: read(fromChatId, 'room') } : {}),
      ...(userId ? { userId: read(userId, 'account') } : {}),
    };
    if (request.action === 'im.messages.send' && 'content' in translated) {
      const { text } = parse(
        z.strictObject({ type: z.literal('text'), text: z.string().max(8_000) }),
        translated['content'],
      );
      if (text.trim() !== '' || !Array.isArray(translated['mediaIds'])) translated['text'] = text;
      delete translated['content'];
    }
    if (request.action === 'im.personal.update') {
      const { operation, value, messageIds, messageId, action, chatId } = translated;
      return {
        action,
        chatId,
        change: {
          operation,
          ...(value !== undefined ? { value } : {}),
          ...(messageIds !== undefined ? { messageIds } : {}),
          ...(messageId !== undefined ? { messageId } : {}),
        },
      };
    }
    if (
      (request.action.startsWith('im.package.') || request.action === 'im.members.add') &&
      'accountId' in translated
    ) {
      translated['userId'] = parse(id, translated['accountId']);
      delete translated['accountId'];
    }
    return translated;
  }

  private async result(
    auth: VerifiedSession,
    operation: HostOperation,
    receipt: CommunityReceipt,
    messageRef = false,
  ) {
    if ('state' in receipt) return { state: 'pending' as const, operationId: operation.id };
    if (!receipt.id) return success();
    switch (operation.action) {
      case 'im.discovery.join':
      case 'im.community.join':
      case 'im.community.create':
        return success(this.projection.newRef(auth, 'space', receipt.id));
      case 'im.channel.create':
      case 'im.members.join':
        return success(this.projection.newRef(auth, 'room', receipt.id));
      case 'im.messages.send':
        return messageRef
          ? success(this.projection.newRef(auth, 'message', receipt.id))
          : success();
      case 'im.community.invite':
        return {
          ...success(receipt.id),
          data: { url: `${auth.site.origin}/invite/${await this.storage.inviteToken(operation)}` },
        };
      default:
        return success();
    }
  }

  operation(raw: unknown) {
    return this.run(async (data) => {
      const { operationId } = parse(z.strictObject({ operationId: id }), raw);
      const operation = data.operations.find((entry) => entry.id === operationId);
      if (!operation) throw new DshError('IM_NOT_FOUND', 'Community operation is unavailable');
      const auth = await this.sites.signedIn(data, operation.origin);
      if (auth.site.nodeId !== operation.nodeId || auth.session.accountId !== operation.accountId) {
        throw new DshError('IM_NOT_FOUND', 'Community operation is unavailable');
      }
      const result = await this.sites.call(
        auth.site,
        `/operations/${operationId}`,
        wire.receiptSchema,
        { auth, rootOperator: communityOperatorActions.has(operation.action) },
      );
      return this.result(auth, operation, result);
    });
  }

  private async saveMessage(data: HostData, request: UiCommand, operationId: string) {
    if (data.saved.some((item) => item.id === operationId)) return success(operationId);
    const now = new Date().toISOString();
    if (request.action === 'im.messages.send') {
      const content = parse(
        z.object({ type: z.literal('text'), text: z.string().trim().min(1).max(8_000) }),
        request['content'],
      );
      data.saved.push({ id: operationId, createdAt: now, text: content.text });
    } else if (request.action === 'im.messages.forward') {
      const from = this.projection.ref(parse(ref, request.fromChatId), 'room');
      const auth = await this.projection.auth(data, from);
      const ids = parse(z.array(ref).min(1).max(20), request.messageIds).map((value) =>
        this.projection.unwrap(auth, value, 'message'),
      );
      const rows = await this.sites.call(
        auth.site,
        `/rooms/${from.id}/messages/selection`,
        z
          .array(
            z.object({
              id,
              text: z.string().max(8_000),
              attachments: z.array(wire.attachment).max(4).optional(),
            }),
          )
          .max(20),
        { method: 'POST', auth, data: { ids } },
      );
      data.saved.push(
        ...rows.map((row, index) => ({
          id: index === 0 ? operationId : randomUUID(),
          createdAt: now,
          text: row.text,
          origin: auth.site.origin,
          nodeId: auth.site.nodeId,
          accountId: auth.session.accountId,
          roomId: from.id,
          attachments: row.attachments,
        })),
      );
    } else if (
      request.action === 'im.personal.update' &&
      request['operation'] === 'hide-messages'
    ) {
      const removed = new Set(parse(z.array(id).min(1).max(20), request.messageIds));
      data.saved = data.saved.filter((item) => !removed.has(item.id));
    } else if (request.action === 'im.personal.update' && request['operation'] === 'clear') {
      data.saved = [];
    } else {
      throw new DshError('IM_FEATURE_UNAVAILABLE', 'Unsupported Saved Messages action');
    }
    data.saved = data.saved.slice(-500);
    await this.storage.save(data);
    return success(operationId);
  }

  governance(request: Request): Promise<Response> {
    return this.run(async (data) => {
      const query = new URL(request.url).searchParams;
      const room = this.projection.ref(parse(ref, query.get('chat')), 'room');
      const auth = await this.projection.auth(data, room);
      return governanceRequest(this.sites, auth, room.id, request, query, (accountId) =>
        this.projection.newRef(auth, 'account', accountId),
      );
    });
  }

  media(request: Request, url: URL): Promise<Response> {
    return this.run(async (data) => {
      const entry = this.projection.ref(parse(ref, url.searchParams.get('chat')), 'room');
      const auth = await this.projection.auth(data, entry);
      const base = `/rooms/${entry.id}/media`;
      if (request.method === 'GET') {
        const mediaRef = parse(ref, url.searchParams.get('media'));
        const mediaId = this.projection.unwrap(auth, mediaRef, 'media');
        const range = request.headers.get('range');
        const fetchUrl = address(
          `${auth.site.origin}/v1/community${base}/${mediaId}${url.searchParams.get('download') === '1' ? '?download=1' : ''}`,
        );
        const result = await this.sites.network.request(fetchUrl, {
          headers: { ...this.sites.headers(auth), ...(range ? { range } : {}) },
          limit: 64 * 1024 * 1024,
        });
        if (result.status !== 200 && result.status !== 206) responseJson(result, wire.ok);
        const headers = new Headers({
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        });
        for (const name of ['accept-ranges', 'content-range', 'content-disposition'] as const) {
          const value = result.headers[name];
          if (typeof value === 'string') headers.set(name, value);
        }
        const mime = result.headers['content-type'];
        headers.set(
          'content-type',
          typeof mime === 'string' &&
            /^(?:image\/(?:png|gif|jpeg|webp|avif)|(?:audio|video)\/[a-z0-9.+-]+)$/i.test(mime)
            ? mime
            : 'application/octet-stream',
        );
        return new Response(new Uint8Array(result.body), { status: result.status, headers });
      }
      const upload = url.searchParams.get('upload');
      if (request.method === 'PUT') {
        const uploadId = parse(id, upload);
        const part = parse(
          z.coerce.number().int().min(0).max(65535),
          url.searchParams.get('part') ?? '-1',
        );
        if (request.headers.get('content-type') !== 'application/octet-stream') {
          throw new DshError('IM_MEDIA_TYPE_UNSUPPORTED', 'Use binary media parts');
        }
        const bytes = Buffer.from(await request.arrayBuffer());
        if (bytes.length > uploadLimit)
          throw new DshError('IM_MEDIA_TOO_LARGE', 'Media part is too large');
        const result = await this.sites.network.request(
          address(`${auth.site.origin}/v1/community${base}/${uploadId}/parts/${part}`),
          {
            method: 'PUT',
            headers: { ...this.sites.headers(auth), 'content-type': 'application/octet-stream' },
            body: bytes,
          },
        );
        if (result.status < 200 || result.status >= 300) responseJson(result, wire.ok);
        return Response.json({ ok: true });
      }
      if (upload) {
        const result = await this.sites.call(
          auth.site,
          `${base}/${parse(id, upload)}/finish`,
          wire.media,
          { method: 'POST', auth },
        );
        return Response.json(result);
      }
      const input = parse(
        z.strictObject({
          uploadId: id,
          name: z.string().trim().min(1).max(200),
          size: z
            .number()
            .int()
            .min(1)
            .max(64 * 1024 * 1024),
          kind: z.enum(['image', 'audio', 'video', 'file']),
        }),
        await request.json().catch(() => undefined),
      );
      const result = await this.sites.call(auth.site, base, wire.upload, {
        method: 'POST',
        auth,
        data: input,
      });
      return Response.json(result);
    });
  }
}
