import { z } from 'zod';
import type { ImDiscoveryCommand, ImDiscoverySourceCommand } from '../im/commands.js';
import { communitySiteOrigin, httpsAddress } from '../im/discovery.js';
import type {
  ImCommunityPreview,
  ImDiscovery,
  ImDiscoverySource,
  ImSourceError,
} from '../im/discovery.js';
import { localId } from '../im/model.js';
import {
  DISCOVERY_CLAIMS,
  DISCOVERY_SITES,
  DISCOVERY_TARGETS,
  EXPIRED_INVITE,
  FIRST_INVITE,
  PRIVATE_COMMUNITY,
  PRIVATE_INVITE,
  RECOMMENDED_SOURCES,
  REVOKED_INVITE,
  STARGAZERS,
  mockIndex,
} from './discovery-fixtures.js';
import type { MockSourceResponse } from './discovery-fixtures.js';
import { MockImError } from './im-error.js';

const CACHE_TTL = 24 * 60 * 60_000;
const INDEX_VERSION = 'dsh.community-index/1';
const indexSchema = z.object({
  schemaVersion: z.string(),
  title: z.string().trim().min(1).max(160),
  communities: z.array(z.unknown()).max(200),
});
const entrySchema = z.object({
  url: z.string().max(2_048),
  title: z.string().trim().min(1).max(160).optional(),
  note: z.string().trim().max(600).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
});

interface Invite {
  targetUrl: string;
  expiresAt: number;
  remaining: number;
  revoked?: boolean;
}

type Target = (typeof DISCOVERY_TARGETS)[number];

interface CommunityLookup {
  id: string;
  targetUrl: string;
  fromDirectory: boolean;
  inviteUrl?: string;
}

interface ClientDiscovery {
  signedIn: Set<string>;
  site?: string;
  community?: CommunityLookup;
  source?: ImDiscoverySource;
}

interface AccountDiscovery {
  /** Sites where the preview identity already controls an account. */
  accounts: Set<string>;
  clients: Map<string, ClientDiscovery>;
  verified: Map<string, string>;
  sources: Map<string, ImDiscoverySource>;
}

export interface MockDiscoveryState {
  people: Map<string, AccountDiscovery>;
  invites: Map<string, Invite>;
}

export function initialDiscovery(now: number): MockDiscoveryState {
  return {
    people: new Map(),
    invites: new Map([
      [FIRST_INVITE, { targetUrl: STARGAZERS, expiresAt: now + CACHE_TTL, remaining: 1 }],
      [EXPIRED_INVITE, { targetUrl: STARGAZERS, expiresAt: now, remaining: 1 }],
      [
        REVOKED_INVITE,
        { targetUrl: STARGAZERS, expiresAt: now + CACHE_TTL, remaining: 1, revoked: true },
      ],
      [PRIVATE_INVITE, { targetUrl: PRIVATE_COMMUNITY, expiresAt: now + CACHE_TTL, remaining: 5 }],
    ]),
  };
}

function lookupTarget(url: string): Target {
  const target = DISCOVERY_TARGETS.find((entry) => entry.url === url);
  if (target === undefined) throw new MockImError('IM_NOT_FOUND');
  return target;
}

function describeSite(origin: string) {
  const site = DISCOVERY_SITES.get(origin);
  if (site === undefined) throw new MockImError('IM_COMMUNITY_UNVERIFIED');
  if (site.offline === true) throw new MockImError('IM_COMMUNITY_OFFLINE');
  return site;
}

/** The fixtures model both sides of an identity check without contacting the network. */
function verifiedTarget(address: URL, invite?: Invite): Target {
  const site = describeSite(address.origin);
  const claim = DISCOVERY_CLAIMS.get(invite?.targetUrl ?? address.href);
  if (claim === undefined) throw new MockImError('IM_NOT_FOUND');
  const target = lookupTarget(claim.url);
  const canonicalSite = describeSite(new URL(target.url).origin);
  if (
    site.nodeId !== claim.nodeId ||
    canonicalSite.nodeId !== claim.nodeId ||
    target.nodeId !== claim.nodeId ||
    target.communityId !== claim.communityId
  ) {
    throw new MockImError('IM_COMMUNITY_UNVERIFIED');
  }
  return target;
}

function inviteIssue(invite: Invite | undefined, now: number) {
  if (invite === undefined) return 'IM_INVITE_REQUIRED' as const;
  if (invite.revoked === true) return 'IM_INVITE_REVOKED' as const;
  if (invite.expiresAt <= now) return 'IM_INVITE_EXPIRED' as const;
  if (invite.remaining === 0) return 'IM_INVITE_EXHAUSTED' as const;
  return undefined;
}

function communityPreview(
  lookup: CommunityLookup,
  client: ClientDiscovery,
  state: MockDiscoveryState,
  isMember: (id: string) => boolean,
  now: number,
): ImCommunityPreview {
  const { id, url, title, description, listed, joinMode } = lookupTarget(lookup.targetUrl);
  const origin = new URL(url).origin;
  const signedIn = client.signedIn.has(origin);
  const joined = signedIn && isMember(id);
  const invitation =
    lookup.inviteUrl === undefined ? undefined : state.invites.get(lookup.inviteUrl);
  const issue =
    lookup.fromDirectory && !listed
      ? 'IM_COMMUNITY_NOT_LISTED'
      : joinMode === 'invite' && !joined
        ? inviteIssue(invitation, now)
        : undefined;
  const canSeeCard = issue === undefined || listed || (joined && !lookup.fromDirectory);
  return {
    id: lookup.id,
    origin,
    signedIn,
    ...(canSeeCard ? { card: { title, description, listed, joinMode } } : {}),
    ...(joined ? { joinedCommunityId: id } : {}),
    ...(issue === undefined ? {} : { issue }),
  };
}

function readSource(url: string, feed: MockSourceResponse, now: number): ImDiscoverySource {
  const raw = mockIndex(url, feed);
  if (raw === undefined) throw new MockImError('IM_SOURCE_UNREACHABLE');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new MockImError('IM_SOURCE_INVALID');
  }
  const result = indexSchema.safeParse(json);
  if (!result.success) throw new MockImError('IM_SOURCE_INVALID');
  const { schemaVersion, title, communities } = result.data;
  if (schemaVersion !== INDEX_VERSION) throw new MockImError('IM_SOURCE_VERSION_UNSUPPORTED');
  const entries = communities.flatMap((entry) => {
    const row = entrySchema.safeParse(entry);
    if (!row.success) return [];
    const address = httpsAddress(row.data.url);
    return address === null || address.pathname.startsWith('/invite/')
      ? []
      : [{ ...row.data, url: address.href }];
  });
  if (communities.length > 0 && entries.length === 0) throw new MockImError('IM_SOURCE_INVALID');
  return { url, title, entries, lastSuccessAt: new Date(now).toISOString() };
}

function visibleSource(source: ImDiscoverySource, now: number): ImDiscoverySource {
  if (source.error === undefined) return source;
  const expires = Date.parse(source.lastSuccessAt) + CACHE_TTL;
  const cacheExpired = expires <= now;
  return {
    ...source,
    entries: cacheExpired ? [] : source.entries,
    cacheExpiresAt: new Date(expires).toISOString(),
    cacheExpired,
  };
}

export function discoverySnapshot(
  state: MockDiscoveryState,
  actorId: string,
  clientId: string,
  isMember: (id: string) => boolean,
  now: number,
): ImDiscovery {
  const account = state.people.get(actorId);
  const client = account?.clients.get(clientId);
  const origin = client?.site;
  return {
    accounts: [...(client?.signedIn ?? [])].map((origin) => ({
      origin,
      signedIn: true,
      operator: false,
    })),
    sources: [...(account?.sources.values() ?? [])].map((source) => visibleSource(source, now)),
    recommendedSources: RECOMMENDED_SOURCES.filter(({ url }) => account?.sources.has(url) !== true),
    verified: Object.fromEntries(
      [...(account?.verified ?? [])].map(([address, url]) => {
        const { listed } = lookupTarget(url);
        return [address, { url: listed ? url : address, listed }];
      }),
    ),
    site:
      origin === undefined
        ? undefined
        : {
            origin,
            signedIn: client?.signedIn.has(origin) === true,
            communities: DISCOVERY_TARGETS.filter(
              (target) => target.listed && new URL(target.url).origin === origin,
            ).map(({ url, title }) => ({ url, title })),
          },
    communityPreview:
      client?.community === undefined
        ? undefined
        : communityPreview(client.community, client, state, isMember, now),
    sourcePreview:
      client?.source === undefined
        ? undefined
        : {
            url: client.source.url,
            title: client.source.title,
            entryCount: client.source.entries.length,
          },
  };
}

export function hasSiteSession(
  state: MockDiscoveryState,
  actorId: string,
  clientId: string,
  origin: string,
): boolean {
  return state.people.get(actorId)?.clients.get(clientId)?.signedIn.has(origin) === true;
}

export function performDiscovery(
  state: MockDiscoveryState,
  actorId: string,
  clientId: string,
  command: ImDiscoveryCommand,
  now: number,
  feed: MockSourceResponse,
  isMember: (id: string) => boolean,
  join: (id: string) => void,
): string | undefined {
  const account = state.people.get(actorId) ?? {
    accounts: new Set<string>(),
    clients: new Map<string, ClientDiscovery>(),
    verified: new Map<string, string>(),
    sources: new Map<string, ImDiscoverySource>(),
  };
  const client = account.clients.get(clientId) ?? { signedIn: new Set<string>() };
  state.people.set(actorId, account);
  account.clients.set(clientId, client);

  switch (command.action) {
    case 'im.discovery.browse-site': {
      const origin = communitySiteOrigin(command.address);
      if (origin === null) throw new MockImError('IM_INVALID_INPUT');
      describeSite(origin);
      client.site = origin;
      return origin;
    }
    case 'im.discovery.preview-community': {
      const address = httpsAddress(command.url);
      if (address === null) throw new MockImError('IM_INVALID_INPUT');
      const invite = state.invites.get(address.href);
      if (invite !== undefined && command.fromDirectory) throw new MockImError('IM_NOT_FOUND');
      const target = verifiedTarget(address, invite);
      if (invite === undefined) account.verified.set(address.href, target.url);
      const id = localId('preview');
      client.community = {
        id,
        targetUrl: target.url,
        fromDirectory: command.fromDirectory,
        ...(invite === undefined ? {} : { inviteUrl: address.href }),
      };
      return id;
    }
    case 'im.discovery.sign-in': {
      const origin = communitySiteOrigin(command.origin);
      if (origin === null) throw new MockImError('IM_INVALID_INPUT');
      const cardOrigin =
        client.community === undefined ? undefined : new URL(client.community.targetUrl).origin;
      if (client.site !== origin && cardOrigin !== origin) throw new MockImError('IM_FORBIDDEN');
      describeSite(origin);
      if (client.signedIn.has(origin)) return;
      const exists = account.accounts.has(origin);
      if (command.mode === 'existing' && !exists)
        throw new MockImError('IM_COMMUNITY_ACCOUNT_NOT_FOUND');
      if (command.mode === 'create' && exists) throw new MockImError('IM_COMMUNITY_ACCOUNT_EXISTS');
      account.accounts.add(origin);
      client.signedIn.add(origin);
      return;
    }
    case 'im.discovery.join': {
      const lookup = client.community;
      if (lookup?.id !== command.previewId) throw new MockImError('IM_NOT_FOUND');
      const target = lookupTarget(lookup.targetUrl);
      const origin = new URL(target.url).origin;
      describeSite(origin);
      if (!client.signedIn.has(origin)) throw new MockImError('IM_COMMUNITY_SIGN_IN_REQUIRED');
      if (isMember(target.id)) return target.id;
      if (lookup.fromDirectory && !target.listed) throw new MockImError('IM_COMMUNITY_NOT_LISTED');
      const invite =
        lookup.inviteUrl === undefined ? undefined : state.invites.get(lookup.inviteUrl);
      if (target.joinMode === 'invite') {
        const issue = inviteIssue(invite, now);
        if (issue !== undefined) throw new MockImError(issue);
      }
      join(target.id);
      if (target.joinMode === 'invite' && invite !== undefined) invite.remaining--;
      return target.id;
    }
    default:
      if (!('url' in command)) throw new MockImError('IM_INVALID_INPUT');
      return updateSource(account, client, command, now, feed);
  }
}

function updateSource(
  account: AccountDiscovery,
  client: ClientDiscovery,
  command: ImDiscoverySourceCommand,
  now: number,
  feed: MockSourceResponse,
): string | undefined {
  const url = httpsAddress(command.url)?.href;
  if (url === undefined) throw new MockImError('IM_INVALID_INPUT');
  switch (command.action) {
    case 'im.discovery.preview-source':
      client.source = readSource(url, feed, now);
      return url;
    case 'im.discovery.subscribe':
      if (account.sources.has(url)) return;
      if (client.source?.url !== url) throw new MockImError('IM_NOT_FOUND');
      account.sources.set(url, client.source);
      delete client.source;
      return;
    case 'im.discovery.remove-source':
      account.sources.delete(url);
      return;
    case 'im.discovery.refresh-source': {
      const cached = account.sources.get(url);
      if (cached === undefined) throw new MockImError('IM_NOT_FOUND');
      try {
        account.sources.set(url, readSource(url, feed, now));
      } catch (error) {
        if (!(error instanceof MockImError) || !error.code.startsWith('IM_SOURCE_')) throw error;
        account.sources.set(url, { ...cached, error: error.code as ImSourceError });
      }
      return;
    }
  }
}
