import { communityNameSchema } from '@dsh-commons/protocol/community';
import { DEFAULT_SETTINGS } from '../../community/preferences.js';
import { advanceGuide, initialGuideProgress, type GuideUpdate } from '../../onboarding.js';
import { communitySiteOrigin } from '../im/discovery.js';
import type { ImCommunityAccount } from '../im/discovery.js';
import { excerptOf } from '../im/model.js';
import type {
  ImBootstrap,
  ImFavorite,
  ImLocalPreferences,
  ImResourcePage,
  ImUser,
} from '../im/types.js';
import { DISCOVERY_USER } from './discovery-fixtures.js';
import { MockImError } from './im-error.js';
import { createImPreviewMedia } from './im-media.js';

const SEED_SITE = 'https://commons.example.test';
const DIRECTORY_PREFIX = 'preview-directory:';
const MESSAGE_PAGE_SIZE = 24;
const ATTACHMENT_CHAT = 'chat-general';
const ATTACHMENT_TEXT = 'Commons preview file for the group conversation.\n';
const ATTACHMENT = {
  id: 'preview-notes',
  name: 'preview-notes.txt',
  kind: 'file',
  size: ATTACHMENT_TEXT.length,
  url: `data:text/plain;charset=utf-8,${encodeURIComponent(ATTACHMENT_TEXT)}`,
} as const;

/** Project the rich preview store onto the same bounded reads used by the Host. */
export function createImPreview() {
  const preferences = new Map<string, ImLocalPreferences>();
  const favorites = new Map<string, ImFavorite[]>();
  const guides = new Map<string, typeof initialGuideProgress>();
  const imported = new Map<string, Set<string>>();
  const displayNames = new Map<string, string>();

  function full(seed: ImBootstrap, client: string): ImBootstrap {
    const { me } = seed;
    const firstRun = me.id === DISCOVERY_USER;
    const communities = seed.communities
      .filter(({ site, isMember }) => !firstRun || (site !== undefined && isMember))
      .map((entry) => ({
        ...entry,
        site: entry.site ?? SEED_SITE,
        version: entry.version ?? 1,
      }));
    const chats = seed.chats
      .filter(
        (chat) =>
          !firstRun ||
          chat.kind === 'saved' ||
          communities.some(({ chatIds }) => chatIds.includes(chat.id)),
      )
      .map((chat) => {
        if (chat.kind === 'saved') return chat;
        const site =
          communities.find(({ chatIds }) => chatIds.includes(chat.id))?.site ?? SEED_SITE;
        const role = seed.memberships.find(
          ({ chatId, userId }) => chatId === chat.id && userId === me.id,
        )?.role;
        if (!role) return { ...chat, site };
        const manage = seed.permissions?.credentialValid === true && role !== 'member';
        const active = chat.sharedArchived !== true;
        return {
          ...chat,
          site,
          version: chat.version ?? 1,
          allowedActions: {
            send: active && chat.kind === 'group',
            manage,
            announce: active && manage && chat.kind === 'channel',
            role: manage && role === 'owner',
            leave: role !== 'owner',
          },
          interactions: true,
          anchoredHistory: true,
          mediaEnabled: true,
          pinnedMessageId: seed.messages[chat.id]?.find(({ pinned }) => pinned)?.id,
        };
      });
    const accounts = new Map<string, ImCommunityAccount>();
    const known = imported.get(client) ?? [];
    for (const origin of known) accounts.set(origin, { origin, signedIn: false, operator: false });
    for (const account of seed.discovery?.accounts ?? []) accounts.set(account.origin, account);
    const site = seed.discovery?.site;
    const card = seed.discovery?.communityPreview;
    for (const candidate of [site, card]) {
      if (candidate)
        accounts.set(candidate.origin, {
          ...accounts.get(candidate.origin),
          origin: candidate.origin,
          signedIn: candidate.signedIn,
          operator: false,
        });
    }
    const joinedSites = new Set(
      communities.filter(({ isMember }) => isMember).map(({ site }) => site),
    );
    if (!firstRun) joinedSites.add(SEED_SITE);
    for (const [origin, account] of accounts) {
      if (account.signedIn) joinedSites.add(origin);
    }
    for (const origin of joinedSites) {
      accounts.set(origin, {
        origin,
        signedIn: true,
        operator: origin === SEED_SITE && seed.permissions?.credentialValid === true,
        name: displayNames.get(`${me.id}:${origin}`) ?? me.name,
        accountId: me.id,
        directoryRef: DIRECTORY_PREFIX + origin,
      });
    }
    const primary = [...joinedSites].sort((a, b) => a.localeCompare(b))[0];
    return {
      ...seed,
      me: { ...me, name: (primary && accounts.get(primary)?.name) || me.name },
      chats,
      communities,
      messages: {
        ...seed.messages,
        ...(seed.messages[ATTACHMENT_CHAT] && {
          [ATTACHMENT_CHAT]: seed.messages[ATTACHMENT_CHAT].map((message) =>
            message.content.type === 'file' && message.content.name === 'indie-demo-day-11-notes.md'
              ? { ...message, content: { type: 'text', text: '' }, attachments: [ATTACHMENT] }
              : message,
          ),
        }),
      },
      features: { version: 1 },
      favorites: favorites.get(`${client}:${me.id}`) ?? [],
      local: preferences.get(`${client}:${me.id}`) ?? {
        drafts: {},
        folders: seed.folders.filter(({ builtin }) => !builtin),
        recentSearches: seed.recentSearches,
        settings: DEFAULT_SETTINGS,
        blockedUsers: [],
      },
      discovery: seed.discovery && {
        ...seed.discovery,
        accounts: [...accounts.values()],
        canSignIn: true,
      },
    };
  }

  return {
    ...createImPreviewMedia(),
    status(seed: ImBootstrap, client: string): ImBootstrap {
      const snapshot = full(seed, client);
      return {
        ...snapshot,
        memberships: snapshot.memberships.filter(({ userId }) => userId === seed.me.id),
        messages: Object.fromEntries(
          Object.entries(snapshot.messages).map(([id, rows]) => [
            id,
            snapshot.chats.find((chat) => chat.id === id)?.kind === 'saved' ? rows : rows.slice(-1),
          ]),
        ),
      };
    },
    page(seed: ImBootstrap, client: string, query: URLSearchParams): ImResourcePage {
      const snapshot = full(seed, client);
      const view = query.get('view');
      const ref = query.get('ref') ?? '';
      const q = query.get('q')?.trim().toLowerCase() ?? '';
      const room = snapshot.chats.find(({ id }) => id === ref);
      const community = snapshot.communities.find(({ id }) => id === ref);
      const me = { ...snapshot.me, online: false };
      const users = new Map([...snapshot.users, me].map((user) => [user.id, user]));
      const memberRows = (rooms: readonly string[]) =>
        [
          ...new Set(
            snapshot.memberships
              .filter(({ chatId }) => rooms.includes(chatId))
              .map(({ userId }) => userId),
          ),
        ].flatMap((id) => {
          const user = users.get(id);
          return user ? [user] : [];
        });

      if (view === 'messages' && room?.allowedActions && !snapshot.personal?.[ref]?.hidden) {
        let rows = snapshot.messages[ref] ?? [];
        if (q)
          rows = rows.filter(({ content }) =>
            excerptOf(content, (key) => key)
              .toLowerCase()
              .includes(q),
          );
        const anchor = query.get('anchor');
        const cursor = query.get('cursor');
        const index = rows.findIndex(({ id }) => id === (cursor ?? anchor));
        const end = index < 0 ? rows.length : cursor ? index : index + 1;
        const start = Math.max(0, end - MESSAGE_PAGE_SIZE);
        const items = rows.slice(start, end);
        return {
          view,
          ref,
          items,
          users: snapshot.users,
          polls: snapshot.polls,
          next: start > 0 ? items[0]?.id : undefined,
        };
      }
      if (view === 'members' && (room?.allowedActions || community?.isMember)) {
        const rooms = community?.chatIds ?? [ref];
        const items = memberRows(rooms).map((user) => ({
          ...user,
          role:
            snapshot.memberships.find(({ chatId, userId }) => chatId === ref && userId === user.id)
              ?.role ?? (user.id === community?.ownerId ? 'owner' : 'member'),
        }));
        return { view, ref, items };
      }
      if (view === 'directory') {
        const account = snapshot.discovery?.accounts?.find(
          ({ directoryRef }) => directoryRef === ref,
        );
        if (account?.signedIn) {
          const rooms = snapshot.chats
            .filter(({ site }) => site === account.origin)
            .map(({ id }) => id);
          const items = memberRows(rooms).filter(
            ({ id, name }) => id !== me.id && name.toLowerCase().includes(q),
          );
          return { view, ref, items };
        }
      }
      if (view === 'member') {
        const user: ImUser | undefined = users.get(ref);
        if (user) {
          const items = snapshot.memberships
            .filter(({ userId }) => userId === ref)
            .map(({ chatId }) => chatId);
          return { view, ref, user, items };
        }
      }
      if (
        view === 'audit' &&
        (room?.allowedActions?.manage ||
          snapshot.permissions?.createPackages.some(({ id }) => id === ref))
      ) {
        return {
          view,
          ref,
          items: (snapshot.audit ?? []).filter(
            ({ chatId, packageId }) => chatId === ref || packageId === ref,
          ),
        };
      }
      throw new MockImError('IM_NOT_FOUND');
    },
    command(seed: ImBootstrap, client: string, body: Record<string, unknown>) {
      switch (body.action) {
        case 'im.account.profile': {
          const origin = typeof body.origin === 'string' && communitySiteOrigin(body.origin);
          const displayName = communityNameSchema.safeParse(body.displayName);
          if (!origin || !displayName.success) throw new MockImError('IM_INVALID_INPUT');
          const account = full(seed, client).discovery?.accounts?.find(
            (item) => item.origin === origin,
          );
          if (!account?.signedIn) throw new MockImError('IM_COMMUNITY_SIGN_IN_REQUIRED');
          displayNames.set(`${seed.me.id}:${origin}`, displayName.data);
          return { ok: true };
        }
        case 'im.favorites.update': {
          const { kind, targetId, selected } = body;
          if (
            (kind !== 'community' && kind !== 'channel' && kind !== 'group' && kind !== 'user') ||
            typeof targetId !== 'string' ||
            typeof selected !== 'boolean'
          )
            throw new MockImError('IM_INVALID_INPUT');
          const key = `${client}:${seed.me.id}`;
          const existing = favorites.get(key) ?? [];
          const matches = (item: ImFavorite) => item.kind === kind && item.id === targetId;
          if (!selected) {
            favorites.set(
              key,
              existing.filter((item) => !matches(item)),
            );
            return { ok: true };
          }
          if (existing.some(matches)) return { ok: true };
          const snapshot = full(seed, client);
          const community = snapshot.communities.find(({ id }) => id === targetId);
          const chat = snapshot.chats.find(
            ({ id, kind: roomKind }) => id === targetId && roomKind === kind,
          );
          const user = snapshot.users.find(({ id }) => id === targetId && id !== seed.me.id);
          const entry = kind === 'community' ? community : kind === 'user' ? user : chat;
          if (!entry) throw new MockImError('IM_NOT_FOUND');
          const title = 'name' in entry ? entry.name : (entry.title ?? targetId);
          favorites.set(key, [
            { kind, id: targetId, title, site: entry.site ?? SEED_SITE },
            ...existing,
          ]);
          return { ok: true };
        }
        case 'im.preferences.update':
          if (body.principal !== seed.me.id || !body.preferences)
            throw new MockImError('IM_INVALID_INPUT');
          preferences.set(`${client}:${seed.me.id}`, body.preferences as ImLocalPreferences);
          return { ok: true };
        case 'im.discovery.export-sites':
          return {
            ok: true,
            data: {
              sites: full(seed, client).discovery?.accounts?.map(({ origin }) => origin) ?? [],
            },
          };
        case 'im.discovery.import-sites': {
          if (!Array.isArray(body.sites)) throw new MockImError('IM_INVALID_INPUT');
          const sites = new Set(imported.get(client));
          for (const address of body.sites) {
            const origin = typeof address === 'string' && communitySiteOrigin(address);
            if (!origin) throw new MockImError('IM_INVALID_INPUT');
            sites.add(origin);
          }
          imported.set(client, sites);
          return { ok: true };
        }
        default:
          return undefined;
      }
    },
    guide(client: string, snapshot: ImBootstrap | undefined) {
      const eligible =
        snapshot?.me.id === DISCOVERY_USER &&
        !snapshot.discovery?.accounts?.length &&
        !snapshot.discovery?.sources.length &&
        !preferences.has(`${client}:${snapshot.me.id}`);
      return { progress: guides.get(client) ?? initialGuideProgress, eligible, persistent: true };
    },
    updateGuide(client: string, event: GuideUpdate) {
      const progress = advanceGuide(guides.get(client) ?? initialGuideProgress, event);
      guides.set(client, progress);
      return { progress, persistent: true };
    },
  };
}
