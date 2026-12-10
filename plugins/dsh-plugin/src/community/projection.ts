import { DshError, sha256Hex } from '@dsh-commons/protocol';
import type {
  ImAuditEntry,
  ImBootstrap,
  ImChat,
  ImFavorite,
  ImFavoriteKind,
  ImMessage,
  ImOfflineCommunity,
  ImPoll,
  ImResourcePage,
  ImUser,
} from '../client/im/types.js';
import type { ImCommunityAccount } from '../client/im/discovery.js';
import type { CommunitySites, VerifiedSession } from './sites.js';
import type { HostData } from './storage.js';
import * as wire from './wire.js';

const COLOR = 'var(--dsw-alias-button-primary-fill)';
export const SAVED = 'saved';
export const MEDIA_PATH = '/api/dsh-commons/im/media';
const AVATAR_PATH = '/api/dsh-commons/im/avatar';
const GOVERNANCE_PATH = '/api/dsh-commons/im/governance';
type Kind = 'package' | 'space' | 'room' | 'message' | 'account' | 'media';
const favoriteKinds = {
  community: 'space',
  channel: 'room',
  group: 'room',
  user: 'account',
} as const satisfies Record<ImFavoriteKind, Kind>;
type FavoriteDetails = Pick<ImFavorite, 'kind' | 'title'>;
type SiteHeadings = {
  nodeId: string;
  accountId: string;
  sessionId: string;
  headings: ImOfflineCommunity[];
};
type Resource = {
  kind: Kind;
  id: string;
  origin: string;
  nodeId: string;
  accountId: string;
  favorite?: FavoriteDetails;
};

export class CommunityProjection {
  private readonly resources = new Map<string, Resource>();
  private siteHeadings = new Map<string, SiteHeadings>();
  joined = new Map<string, string>();
  private me = 'me';

  get principal() {
    return this.me;
  }

  constructor(private readonly sites: CommunitySites) {}

  newRef(auth: VerifiedSession, kind: Kind, id: string, favorite?: FavoriteDetails) {
    const { origin, nodeId } = auth.site;
    const { accountId } = auth.session;
    const ref = sha256Hex(JSON.stringify([nodeId, origin, accountId, kind, id]));
    if (this.resources.size >= 24_000 && !this.resources.has(ref)) {
      const oldest = this.resources.keys().next().value;
      if (oldest) this.resources.delete(oldest);
    }
    this.resources.set(ref, {
      kind,
      id,
      origin,
      nodeId,
      accountId,
      favorite: favorite ?? this.resources.get(ref)?.favorite,
    });
    return ref;
  }

  ref(reference: string, kind: Kind): Resource {
    const entry = this.resources.get(reference);
    if (!entry || entry.kind !== kind)
      throw new DshError('IM_NOT_FOUND', 'Community resource is no longer available');
    return entry;
  }

  favoriteRef(reference: string, kind: ImFavoriteKind): Resource {
    const entry = this.resources.get(reference);
    if (!entry || entry.kind !== favoriteKinds[kind]) {
      throw new DshError(
        'IM_NOT_FOUND',
        'This item is unavailable. Refresh the community and open it again.',
      );
    }
    return entry;
  }

  async auth(data: HostData, entry: Resource) {
    const auth = await this.sites.signedIn(data, entry.origin);
    if (auth.site.nodeId !== entry.nodeId || auth.session.accountId !== entry.accountId) {
      throw new DshError('IM_NOT_FOUND', 'Community resource belongs to a different account');
    }
    return auth;
  }

  unwrap(auth: VerifiedSession, value: string, kind: Kind) {
    const entry = this.ref(value, kind);
    if (
      entry.origin !== auth.site.origin ||
      entry.nodeId !== auth.site.nodeId ||
      entry.accountId !== auth.session.accountId
    ) {
      throw new DshError(
        'IM_INVALID_INPUT',
        'Community resources must belong to the same site and account',
      );
    }
    return entry.id;
  }

  private userId(auth: VerifiedSession, id: string, name?: string) {
    return id === auth.session.accountId
      ? this.me
      : this.newRef(
          auth,
          'account',
          id,
          name === undefined ? undefined : { kind: 'user', title: name },
        );
  }

  private avatar(auth: VerifiedSession, id: string) {
    return `${AVATAR_PATH}?user=${this.newRef(auth, 'account', id)}`;
  }

  private user(auth: VerifiedSession, id: string, name: string, hasAvatar?: boolean): ImUser {
    return {
      id: this.userId(auth, id, name),
      name,
      color: COLOR,
      online: false,
      site: auth.site.origin,
      ...(hasAvatar ? { avatarUrl: this.avatar(auth, id) } : {}),
    };
  }

  async snapshot(data: HostData) {
    const previousHeadings = this.siteHeadings;
    this.siteHeadings = new Map();
    const accounts = new Map<string, ImCommunityAccount>();
    const active: { auth: VerifiedSession; snapshot: wire.SiteSnapshot }[] = [];
    for (let offset = 0; offset < data.sites.length; offset += 4) {
      await Promise.all(
        data.sites.slice(offset, offset + 4).map(async (stored) => {
          let view: ImCommunityAccount = {
            origin: stored.origin,
            signedIn: false,
            operator: false,
          };
          // An imported address stays dormant until the owner chooses to connect.
          if (stored.nodeId) {
            try {
              const site = await this.sites.verify(stored.origin);
              this.sites.assertPin(site, stored);
              await this.sites.advance(site, stored);
              const auth = await this.sites.bound(site, stored);
              if (auth) {
                const snapshot = await this.sites.readSnapshot(auth);
                view = {
                  ...view,
                  signedIn: true,
                  name: snapshot.account.displayName,
                  accountId: snapshot.account.id,
                  directoryRef: snapshot.features.memberDirectory
                    ? this.newRef(auth, 'account', snapshot.account.id)
                    : undefined,
                  operator: snapshot.operatorValid,
                  avatarUrl: snapshot.account.hasAvatar
                    ? this.avatar(auth, snapshot.account.id)
                    : undefined,
                };
                active.push({ auth, snapshot });
              }
            } catch (error) {
              if (error instanceof DshError && error.code === 'IM_COMMUNITY_SIGN_IN_REQUIRED') {
                await this.sites.forget(stored.origin);
                view.issue = error.code;
              } else {
                view.issue = error instanceof DshError ? error.code : 'IM_BACKEND_UNAVAILABLE';
              }
            }
          }
          const notice = this.sites.notice(stored.origin);
          accounts.set(stored.origin, {
            ...view,
            verification: notice.verification,
            issue: view.issue ?? notice.error,
          });
        }),
      );
    }
    const ordered = active.sort((left, right) =>
      left.auth.site.origin.localeCompare(right.auth.site.origin),
    );
    this.me = sha256Hex(
      JSON.stringify([
        this.sites.storage.namespace,
        ordered.map(({ auth }) => [auth.site.origin, auth.site.nodeId, auth.session.accountId]),
      ]),
    );
    this.joined = new Map();
    const view = this.empty(ordered[0]?.snapshot.account.displayName ?? 'You');
    view.me.avatarUrl = ordered[0]
      ? accounts.get(ordered[0].auth.site.origin)?.avatarUrl
      : undefined;
    view.local = data.preferences.find((entry) => entry.principal === view.me.id)?.value;
    for (const { auth, snapshot } of ordered) {
      try {
        const headings = await this.projectSite(view, auth, snapshot);
        if (headings.length) {
          this.siteHeadings.set(auth.site.origin, {
            nodeId: auth.site.nodeId,
            accountId: auth.session.accountId,
            sessionId: auth.session.sessionId,
            headings,
          });
        }
      } catch (error) {
        const account = accounts.get(auth.site.origin);
        if (account)
          account.issue = error instanceof DshError ? error.code : 'IM_BACKEND_UNAVAILABLE';
      }
    }
    for (const { origin, nodeId } of data.sites) {
      const account = accounts.get(origin);
      const cached = previousHeadings.get(origin);
      if (!cached || cached.nodeId !== nodeId || account?.issue !== 'IM_COMMUNITY_OFFLINE')
        continue;
      // A successful /me supersedes old membership even when a later resource page fails.
      if (account.signedIn) continue;
      const session = await this.sites.storage.session(origin).catch(() => undefined);
      if (
        session?.accountId === cached.accountId &&
        session.sessionId === cached.sessionId &&
        Date.parse(session.expiresAt) > Date.now()
      ) {
        (view.offlineCommunities ??= []).push(...cached.headings);
        this.siteHeadings.set(origin, cached);
      }
    }
    if (this.sites.storage.canSignIn)
      this.projectCollections(
        data,
        view,
        ordered.map(({ auth }) => auth),
      );
    return { view, accounts };
  }

  private empty(name: string): ImBootstrap {
    return {
      features: { version: 1 },
      me: { id: this.me, name, username: '', bio: '', color: COLOR },
      users: [],
      chats: [],
      memberships: [],
      messages: {},
      polls: {},
      folders: [],
      communities: [],
      stickerPacks: [],
      gifs: [],
      recentSearches: [],
      permissions: { credentialValid: false, createPackages: [] },
      personal: {},
      servicePackages: [],
    };
  }

  private async projectSite(view: ImBootstrap, auth: VerifiedSession, snapshot: wire.SiteSnapshot) {
    const { site } = auth;
    // Drain a bounded number of resource pages. History and member lists load on demand.
    const [packages, communities, rooms] = await Promise.all([
      this.more(auth, 'packages', snapshot.packages, wire.pack),
      this.more(auth, 'communities', snapshot.communities, wire.space),
      this.more(auth, 'rooms', snapshot.rooms, wire.room),
    ]);
    view.permissions!.credentialValid ||= snapshot.operatorValid;
    for (const pack of packages) {
      const id = this.newRef(auth, 'package', pack.id);
      view.servicePackages?.push({
        id,
        title: pack.title,
        site: site.origin,
        ...(pack.owner ? { packageId: pack.id } : {}),
        owner: pack.owner,
        operator: snapshot.operatorValid,
        state: pack.state,
        version: pack.version,
      });
      if (pack.canCreate && snapshot.operatorValid) {
        view.permissions!.createPackages.push({ id, title: pack.title, site: site.origin });
      }
    }
    const spaces = new Map<string, ImBootstrap['communities'][number]>();
    for (const space of communities) {
      const id = this.newRef(auth, 'space', space.id, { kind: 'community', title: space.title });
      this.joined.set(JSON.stringify([site.origin, site.nodeId, space.id]), id);
      const canManage = snapshot.operatorValid && space.canManage === true;
      const canManageRooms = snapshot.operatorValid && (space.canManageRooms ?? canManage);
      const item = {
        id,
        site: site.origin,
        packageId: this.newRef(auth, 'package', space.packageId),
        title: space.title,
        description: space.description,
        color: space.color,
        memberCount: space.memberCount ?? 0,
        ownerId: space.role === 'owner' ? this.me : '',
        chatIds: [],
        isMember: true,
        canAddChats: canManageRooms && space.packageState === 'active',
        canManage,
        ...(space.canManageRooms === undefined ? {} : { canManageRooms }),
        listed: space.listed,
        joinPolicy: space.joinPolicy,
        version: space.version,
        publicUrl: `${site.origin}/c/${space.slug}`,
      };
      spaces.set(space.id, item);
      view.communities.push(item);
    }
    for (const room of rooms) {
      if (room.communityId && !spaces.has(room.communityId)) continue;
      const id = this.newRef(auth, 'room', room.id, { kind: room.kind, title: room.title });
      const chat: ImChat = {
        id,
        kind: room.kind,
        title: room.title,
        color: COLOR,
        site: site.origin,
        canJoin: room.canJoin,
      };
      if (room.joined) {
        Object.assign(chat, {
          packageId: this.newRef(auth, 'package', room.packageId),
          description: room.description,
          color: room.color,
          version: room.version,
          allowedActions: room.allowedActions,
          sharedArchived: room.state === 'archived',
          slowmodeSeconds: room.slowSeconds,
          unreadCount: room.unreadCount,
          memberCount: room.memberCount,
          manuallyUnread: room.personal.manuallyUnread,
          mediaEnabled: snapshot.features.media,
          interactions: snapshot.features.interactions,
          anchoredHistory: snapshot.features.anchoredHistory,
          governance: room.kind === 'channel' && snapshot.features.governance,
          avatarVersion: room.avatarVersion,
          avatarUrl: room.hasAvatar
            ? `${GOVERNANCE_PATH}?chat=${id}&view=avatar&version=${room.avatarVersion ?? 0}`
            : undefined,
          pinnedMessageId: room.pinnedMessageId
            ? this.newRef(auth, 'message', room.pinnedMessageId)
            : undefined,
        });
        view.memberships.push({ chatId: id, userId: this.me, role: room.role });
        view.personal![id] = room.personal;
        if (room.latestMessage && !room.personal.hidden) {
          const { items, users, polls } = this.messages(
            auth,
            id,
            [room.latestMessage],
            room.pinnedMessageId,
          );
          view.messages[id] = items;
          view.users.push(...users);
          Object.assign(view.polls, polls);
        }
      }
      view.chats.push(chat);
      if (room.communityId) spaces.get(room.communityId)?.chatIds.push(id);
    }
    view.users = [...new Map(view.users.map((user) => [user.id, user])).values()];
    return Array.from(spaces.values(), ({ id, title, color }) => ({ id, title, color }));
  }

  private projectCollections(data: HostData, view: ImBootstrap, active: VerifiedSession[]) {
    const accounts = new Map(
      active.map((auth) => [
        JSON.stringify([auth.site.origin, auth.site.nodeId, auth.session.accountId]),
        auth,
      ]),
    );
    view.chats.push({ id: SAVED, kind: 'saved', color: COLOR });
    view.memberships.push({ chatId: SAVED, userId: this.me, role: 'owner' });
    view.messages[SAVED] = data.saved.flatMap((item) => {
      const auth = accounts.get(JSON.stringify([item.origin, item.nodeId, item.accountId]));
      if (item.origin && !auth) return [];
      const attachments =
        auth && item.roomId && item.attachments?.length
          ? this.attachments(auth, this.newRef(auth, 'room', item.roomId), item.attachments)
          : undefined;
      return [
        {
          id: item.id,
          chatId: SAVED,
          senderId: this.me,
          createdAt: item.createdAt,
          content: { type: 'text', text: item.text },
          attachments,
        },
      ];
    });
    view.favorites = data.favorites.toReversed().flatMap((item) => {
      const auth = accounts.get(JSON.stringify([item.origin, item.nodeId, item.accountId]));
      if (!auth) return [];
      return [
        {
          id: this.newRef(auth, favoriteKinds[item.kind], item.id),
          kind: item.kind,
          title: item.title,
          site: item.origin,
        },
      ];
    });
  }

  private attachments(auth: VerifiedSession, chatId: string, items: wire.Message['attachments']) {
    return items.map((item) => {
      const id = this.newRef(auth, 'media', item.id);
      return {
        id,
        name: item.name,
        kind: item.kind,
        size: item.size,
        url: `${MEDIA_PATH}?chat=${chatId}&media=${id}`,
      };
    });
  }

  async more<T extends import('zod').ZodType>(
    auth: VerifiedSession,
    resource: string,
    first: { items: import('zod').output<T>[]; next?: string },
    schema: T,
    signal?: AbortSignal,
  ) {
    const items = [...first.items];
    let next = first.next;
    for (let page = 0; next && page < 4; page++) {
      signal?.throwIfAborted();
      const after = await this.sites.call(
        auth.site,
        `/${resource}?cursor=${encodeURIComponent(next)}`,
        wire.page(schema),
        { auth, rootOperator: resource === 'communities' },
      );
      items.push(...after.items);
      if (after.next === next) break;
      next = after.next;
    }
    return items;
  }

  messages(auth: VerifiedSession, chatId: string, rows: wire.Message[], pin?: string | null) {
    const users = new Map<string, ImUser>();
    const polls: Record<string, ImPoll> = {};
    const items = rows.toReversed().map((row): ImMessage => {
      if (row.authorId && row.authorName && row.authorId !== auth.session.accountId) {
        const user = this.user(auth, row.authorId, row.authorName);
        users.set(user.id, user);
      }
      const id = this.newRef(auth, 'message', row.id);
      if (row.poll) polls[id] = { ...row.poll, id, quiz: false };
      return {
        id,
        chatId,
        senderId: row.authorId ? this.userId(auth, row.authorId) : '',
        createdAt: row.createdAt,
        editedAt: row.editedAt ?? undefined,
        replyToId: row.replyToId ? this.newRef(auth, 'message', row.replyToId) : undefined,
        pinned: pin === row.id,
        forwardedFrom: row.forwarded ? '' : undefined,
        content: row.poll ? { type: 'poll', pollId: id } : { type: 'text', text: row.text ?? '' },
        reactions: row.reactions,
        attachments: this.attachments(auth, chatId, row.attachments),
      };
    });
    return { items, users: [...users.values()], polls };
  }

  async page(
    data: HostData,
    request: {
      view: ImResourcePage['view'];
      ref: string;
      cursor?: string;
      q?: string;
      anchor?: string;
    },
  ): Promise<ImResourcePage> {
    const { view, ref, cursor, q, anchor } = request;
    if (view === 'directory' || view === 'member') {
      const entry = this.ref(ref, 'account');
      const auth = await this.auth(data, entry);
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      if (view === 'directory') {
        if (entry.id !== auth.session.accountId)
          throw new DshError('IM_NOT_FOUND', 'Community directory is unavailable');
        if (q) params.set('q', q);
        const result = await this.sites.call(
          auth.site,
          `/me/members?${params.toString()}`,
          wire.page(wire.account),
          { auth },
        );
        return {
          view,
          ref,
          next: result.next,
          items: result.items.map(({ id, displayName, hasAvatar }) =>
            this.user(auth, id, displayName, hasAvatar),
          ),
        };
      }
      const result = await this.sites.call(
        auth.site,
        `/me/members/${entry.id}?${params.toString()}`,
        wire.memberProfile,
        { auth },
      );
      const { id, displayName, hasAvatar } = result.member;
      if (id !== entry.id)
        throw new DshError(
          'IM_COMMUNITY_UNVERIFIED',
          'Community profile does not match the requested member',
        );
      return {
        view,
        ref,
        user: this.user(auth, id, displayName, hasAvatar),
        items: result.items.map((id) => this.newRef(auth, 'room', id)),
        next: result.next,
      };
    }
    const entry = this.resources.get(ref);
    const relatedKind = view === 'members' ? 'space' : view === 'audit' ? 'package' : 'room';
    if (!entry || (entry.kind !== 'room' && entry.kind !== relatedKind)) {
      throw new DshError('IM_NOT_FOUND', 'Community resource is no longer available');
    }
    const auth = await this.auth(data, entry);
    const base =
      entry.kind === 'room' ? '/rooms/' : entry.kind === 'space' ? '/communities/' : '/packages/';
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    if (q && view === 'messages') params.set('q', q);
    if (anchor && view === 'messages') params.set('anchor', this.unwrap(auth, anchor, 'message'));
    const path = `${base}${entry.id}/${view}?${params.toString()}`;
    if (view === 'messages' && entry.kind === 'room') {
      const current = await this.sites.call(auth.site, `/rooms/${entry.id}`, wire.room, { auth });
      if (!current.joined) throw new DshError('IM_NOT_FOUND', 'Room history is unavailable');
      const page = await this.sites.call(auth.site, path, wire.page(wire.message), { auth });
      return {
        view,
        ref,
        ...this.messages(auth, ref, page.items, current.pinnedMessageId),
        next: page.next,
      };
    }
    if (view === 'members') {
      const page = await this.sites.call(auth.site, path, wire.page(wire.member), { auth });
      return {
        view,
        ref,
        next: page.next,
        items: page.items.map((item) => ({
          ...this.user(auth, item.id, item.displayName, item.hasAvatar),
          role: item.role,
        })),
      };
    }
    if (view !== 'audit' || entry.kind === 'space')
      throw new DshError('IM_NOT_FOUND', 'Unknown community view');
    const page = await this.sites.call(auth.site, path, wire.page(wire.audit), { auth });
    return {
      view,
      ref,
      next: page.next,
      items: page.items.map((entry) => this.auditEntry(auth, entry)),
    };
  }

  private auditEntry(auth: VerifiedSession, item: wire.Audit): ImAuditEntry {
    return {
      id: item.operationId ?? sha256Hex(JSON.stringify(item)),
      actorId: this.userId(auth, item.actorId),
      actorName: item.actorName ?? item.actorId,
      at: item.createdAt,
      packageId: this.newRef(auth, 'package', item.packageId),
      communityId: item.communityId ? this.newRef(auth, 'space', item.communityId) : undefined,
      chatId: item.roomId ? this.newRef(auth, 'room', item.roomId) : '',
      chatTitle: item.title,
      action: item.action,
    };
  }
}
