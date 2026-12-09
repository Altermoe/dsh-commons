import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { CommunityPluginConfig, CredentialStoreLike } from '@dsh-commons/dsh-adapter';
import { canonicalJson, DshError, sha256Hex } from '@dsh-commons/protocol';
import {
  communityCommandSchema,
  communityIdSchema as id,
  type CommunityReceipt,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { CommunityDiscovery } from './discovery.js';
import { address, CommunityNetwork, responseJson, siteOrigin } from './network.js';
import { DEFAULT_SETTINGS } from './preferences.js';
import { CommunityProjection, SAVED } from './projection.js';
import { CommunitySites, type VerifiedSession } from './sites.js';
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
  ) {
    this.storage = new CommunityStorage(profile, credentials);
    this.sites = new CommunitySites(new CommunityNetwork(config.allowPrivateOrigins), this.storage);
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
        { auth },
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

  private async write(data: HostData, request: UiCommand, operationId: string) {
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
    const known = data.operations.find((entry) => entry.id === operationId);
    if (
      known &&
      (known.hash !== operation.hash ||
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
    const receipt = await this.sites.call(auth.site, '/commands', wire.receiptSchema, {
      method: 'POST',
      auth,
      data: command,
      key: operationId,
    });
    return this.result(auth, operation, receipt);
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

  private async result(auth: VerifiedSession, operation: HostOperation, receipt: CommunityReceipt) {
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
        { auth },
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
