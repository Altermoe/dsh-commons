export interface ImCommunityAddress {
  url: string;
  title?: string;
}

export interface ImCommunityIndexEntry extends ImCommunityAddress {
  note?: string;
  tags?: string[];
}

export interface ImDiscoverySourcePreview {
  url: string;
  title: string;
  entryCount: number;
}

export interface ImDiscoverySource {
  url: string;
  title: string;
  entries: ImCommunityIndexEntry[];
  lastSuccessAt: string;
  error?: ImSourceError;
  cacheExpiresAt?: string;
  cacheExpired?: boolean;
}

export interface ImCommunitySite {
  origin: string;
  signedIn: boolean;
  communities: ImCommunityAddress[];
}

export interface ImCommunityPreview {
  id: string;
  origin: string;
  signedIn: boolean;
  /** A links-only card is disclosed only to a member or a valid invite holder. */
  card?: {
    title: string;
    description: string;
    listed: boolean;
    joinMode: 'open' | 'invite';
  };
  joinedCommunityId?: string;
  issue?: ImDiscoveryErrorCode;
}

export interface ImDiscovery {
  sources: ImDiscoverySource[];
  recommendedSources: ImCommunityAddress[];
  /** Bindings established by the service after opening a candidate. */
  verified: Record<string, { url: string; listed: boolean }>;
  site?: ImCommunitySite;
  communityPreview?: ImCommunityPreview;
  sourcePreview?: ImDiscoverySourcePreview;
  accounts?: ImCommunityAccount[];
  canSignIn?: boolean;
}

export interface ImCommunityAccount {
  origin: string;
  signedIn: boolean;
  operator: boolean;
  name?: string;
  accountId?: string;
  avatarUrl?: string;
  directoryRef?: string;
  issue?: string;
  verification?: {
    uri: string;
    code: string;
    expiresAt: string;
    mode: 'create' | 'existing' | 'operate' | 'add-passkey' | 'recover';
  };
}

export const DISCOVERY_ERRORS = {
  IM_COMMUNITY_UNVERIFIED: [
    422,
    'The address could not be verified. Check the site address with the organizer.',
  ],
  IM_COMMUNITY_OFFLINE: [503, 'The community site is offline. Try again later.'],
  IM_COMMUNITY_NOT_LISTED: [404, 'This community is no longer publicly listed.'],
  IM_COMMUNITY_SIGN_IN_REQUIRED: [401, 'Sign in to the community site first.'],
  IM_COMMUNITY_ACCOUNT_EXISTS: [409, 'You already have a site account. Sign in to it instead.'],
  IM_COMMUNITY_ACCOUNT_NOT_FOUND: [404, 'This site account does not exist yet. Create one first.'],
  IM_INVITE_REQUIRED: [403, 'An invitation is required to join this community.'],
  IM_INVITE_EXPIRED: [410, 'This invitation has expired. Ask the inviter for a new link.'],
  IM_INVITE_REVOKED: [410, 'This invitation was revoked. Ask the inviter for a new link.'],
  IM_INVITE_EXHAUSTED: [409, 'This invitation is full. Ask the inviter for a new link.'],
  IM_SOURCE_UNREACHABLE: [504, 'The community index could not be reached.'],
  IM_SOURCE_INVALID: [422, 'The community index is invalid.'],
  IM_SOURCE_VERSION_UNSUPPORTED: [422, 'This community index version is unsupported.'],
} as const;

export type ImDiscoveryErrorCode = keyof typeof DISCOVERY_ERRORS;
export type ImSourceError = Extract<ImDiscoveryErrorCode, `IM_SOURCE_${string}`>;

/** URL preserves path case, percent encoding and query parameters. Loopback HTTP is for local services. */
export function httpsAddress(input: string): URL | null {
  const trimmed = input.trim();
  if (!/^https?:\/\/[^/\\]/i.test(trimmed)) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      return null;
    if (url.username !== '' || url.password !== '') return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export function communitySiteOrigin(input: string): string | null {
  const trimmed = input.trim();
  const url = httpsAddress(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  return url?.pathname === '/' && url.search === '' ? url.origin : null;
}

export function addressHost(address: string): string {
  return httpsAddress(address)?.host ?? address;
}

export interface ImDiscoveryCard {
  url: string;
  recommendations: (ImCommunityIndexEntry & { sourceUrl: string; sourceTitle: string })[];
}

export function discoveryCards(
  discovery: ImDiscovery,
  sourceUrl = '',
  query = '',
): ImDiscoveryCard[] {
  const cards = new Map<string, ImDiscoveryCard>();
  for (const source of discovery.sources) {
    if (sourceUrl !== '' && source.url !== sourceUrl) continue;
    for (const entry of source.entries) {
      const address = httpsAddress(entry.url)?.href;
      if (address === undefined) continue;
      const binding = discovery.verified[address];
      if (binding?.listed === false) continue;
      const url = binding?.url ?? address;
      const card = cards.get(url) ?? { url, recommendations: [] };
      card.recommendations.push({ ...entry, sourceUrl: source.url, sourceTitle: source.title });
      cards.set(url, card);
    }
  }
  const needle = query.trim().toLowerCase();
  return [...cards.values()].filter((card) =>
    card.recommendations.some(({ title, tags }) =>
      [title, ...(tags ?? []), addressHost(card.url)].some(
        (value) => value?.toLowerCase().includes(needle) === true,
      ),
    ),
  );
}
