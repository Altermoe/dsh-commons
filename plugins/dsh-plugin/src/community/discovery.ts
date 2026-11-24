import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DshError, sha256Hex } from '@dsh-commons/protocol';
import {
  communityCardSchema,
  communitySecretSchema,
  communitySlugSchema,
  verifyCommunityCard,
  type CommunityCard,
} from '@dsh-commons/protocol/community';
import type {
  ImCommunityPreview,
  ImCommunitySite,
  ImDiscovery,
  ImDiscoveryErrorCode,
} from '../client/im/discovery.js';
import { address, responseJson, siteOrigin } from './network.js';
import { CommunitySites, type Site, type VerifiedSession } from './sites.js';
import { MAX_SOURCES, type HostData, type StoredSource } from './storage.js';
import * as wire from './wire.js';

const CACHE = 24 * 60 * 60 * 1_000;
const LINK = /^\/(c|invite)\/([^/]+)$/;
const sourceErrors = [
  'IM_SOURCE_UNREACHABLE',
  'IM_SOURCE_INVALID',
  'IM_SOURCE_VERSION_UNSUPPORTED',
] as const;
const previewErrors: Record<string, ImDiscoveryErrorCode> = {
  IM_COMMUNITY_UNVERIFIED: 'IM_COMMUNITY_UNVERIFIED',
  IM_COMMUNITY_OFFLINE: 'IM_COMMUNITY_OFFLINE',
  IM_COMMUNITY_NOT_LISTED: 'IM_COMMUNITY_NOT_LISTED',
  IM_INVITE_REQUIRED: 'IM_INVITE_REQUIRED',
  IM_INVITE_INVALID: 'IM_INVITE_REQUIRED',
  IM_INVITE_EXPIRED: 'IM_INVITE_EXPIRED',
  IM_INVITE_REVOKED: 'IM_INVITE_REVOKED',
  IM_INVITE_EXHAUSTED: 'IM_INVITE_EXHAUSTED',
};

type CardPreview = {
  id: string;
  origin: string;
  expiresAt: number;
  fromDirectory: boolean;
  card?: CommunityCard;
  inviteDigest?: string;
  issue?: ImDiscoveryErrorCode;
};
type SignedIn = { signedIn: boolean; operator: boolean; issue?: string };

export class CommunityDiscovery {
  private site?: Omit<ImCommunitySite, 'signedIn'>;
  private preview?: CardPreview;
  private sourcePreview?: StoredSource;
  private readonly verified = new Map<
    string,
    { url: string; listed: boolean; expiresAt: number }
  >();

  constructor(
    private readonly sites: CommunitySites,
    private readonly recommendations: readonly string[],
  ) {}

  async browse(data: HostData, input: string) {
    const origin = siteOrigin(input);
    const site = await this.sites.verify(origin);
    this.sites.assertPin(
      site,
      data.sites.find((entry) => entry.origin === origin),
    );
    const communities: ImCommunitySite['communities'] = [];
    const cursors = new Set<string>();
    let next: string | undefined;
    do {
      const page = responseJson(
        await this.sites.network.request(address(site.directory + (next ? `?after=${next}` : ''))),
        wire.directory,
        'IM_COMMUNITY_UNVERIFIED',
      );
      for (const proof of page.entries) {
        const card = await verifyCommunityCard(proof, site);
        if (card?.listed) communities.push({ url: cardUrl(card), title: card.title });
      }
      next = page.next;
      if (!next || cursors.has(next)) break;
      cursors.add(next);
    } while (cursors.size < 4);
    this.site = { origin, communities };
    return origin;
  }

  async open(data: HostData, input: string, fromDirectory: boolean) {
    const url = address(input);
    const match = LINK.exec(url.pathname);
    const invite = match?.[1] === 'invite';
    const value = (invite ? communitySecretSchema : communitySlugSchema).safeParse(match?.[2]);
    if (!value.success || (invite && fromDirectory) || url.search) {
      throw new DshError('IM_INVALID_INPUT', 'Invalid community or invitation link');
    }
    const preview: CardPreview = {
      id: randomUUID(),
      origin: url.origin,
      expiresAt: Date.now() + 5 * 60_000,
      fromDirectory,
    };
    try {
      const stored = data.sites.find((entry) => entry.origin === url.origin);
      const site = await this.sites.verify(url.origin, !invite && !stored?.nodeId);
      const auth = await this.sites.bound(site, stored);
      const proof = await this.proof(url, auth);
      const candidate = communityCardSchema.safeParse(proof.card).data;
      if (!candidate) throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Invalid community card');
      const card = await this.checkCard(site, candidate, proof, url, invite);
      if (fromDirectory && !card.listed) {
        this.bind(url.href, card);
        throw new DshError('IM_COMMUNITY_NOT_LISTED', 'The community is not publicly listed');
      }
      if (fromDirectory) this.bind(url.href, card);
      preview.origin = card.origin;
      preview.card = card;
      if (invite) preview.inviteDigest = sha256Hex(value.data);
    } catch (error) {
      if (!(error instanceof DshError)) throw error;
      if (fromDirectory && error.code === 'IM_NOT_FOUND') {
        this.verified.set(url.href, { url: url.href, listed: false, expiresAt: preview.expiresAt });
      }
      const missing = fromDirectory ? 'IM_COMMUNITY_NOT_LISTED' : 'IM_INVITE_REQUIRED';
      preview.issue =
        error.code === 'IM_NOT_FOUND'
          ? missing
          : (previewErrors[error.code] ?? 'IM_COMMUNITY_OFFLINE');
    }
    this.preview = preview;
    return preview.id;
  }

  private async proof(url: URL, auth?: VerifiedSession) {
    const options = auth
      ? { headers: { authorization: `Bearer ${auth.session.accessToken}` } }
      : {};
    try {
      return responseJson(
        await this.sites.network.request(url, options),
        wire.signedCard,
        'IM_COMMUNITY_UNVERIFIED',
      );
    } catch (error) {
      if (!auth || !(error instanceof DshError) || error.code !== 'IM_COMMUNITY_SIGN_IN_REQUIRED')
        throw error;
      await this.sites.forget(auth.site.origin);
      return responseJson(
        await this.sites.network.request(url),
        wire.signedCard,
        'IM_COMMUNITY_UNVERIFIED',
      );
    }
  }

  private async checkCard(
    site: Site,
    candidate: CommunityCard,
    proof: z.infer<typeof wire.signedCard>,
    url: URL,
    invite: boolean,
  ) {
    if (candidate.origin === site.origin) {
      const card = await verifyCommunityCard(proof, site);
      if (card && (invite || cardUrl(card) === url.href)) return card;
    } else if (!invite && candidate.nodeId === site.nodeId) {
      const established = await this.sites.card(candidate.origin, proof);
      const canonical = await verifyCommunityCard(
        await this.proof(address(cardUrl(candidate))),
        established.site,
      );
      if (canonical?.slug === candidate.slug && canonical.communityId === candidate.communityId)
        return canonical;
    }
    throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Community card does not match its address');
  }

  private bind(url: string, card: CommunityCard) {
    if (this.verified.size >= 3_200) this.verified.clear();
    this.verified.set(url, {
      url: cardUrl(card),
      listed: card.listed,
      expiresAt: Date.parse(card.expiresAt),
    });
  }

  join(id: string) {
    const preview = this.preview;
    const card = preview?.card;
    if (
      preview?.id !== id ||
      !card ||
      preview.expiresAt <= Date.now() ||
      Date.parse(card.expiresAt) <= Date.now()
    ) {
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Reopen the community card before joining');
    }
    return { card, inviteDigest: preview.inviteDigest, fromDirectory: preview.fromDirectory };
  }

  async recheckListing(card: CommunityCard, auth: VerifiedSession) {
    const url = address(cardUrl(card));
    const proof = await this.proof(url, auth).catch((error: unknown) => {
      if (error instanceof DshError && error.code === 'IM_NOT_FOUND') {
        throw new DshError('IM_COMMUNITY_NOT_LISTED', 'The community is no longer publicly listed');
      }
      throw error;
    });
    const current = await verifyCommunityCard(proof, auth.site);
    if (current?.communityId !== card.communityId)
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'The community card changed identity');
    this.bind(url.href, current);
    if (!current.listed)
      throw new DshError('IM_COMMUNITY_NOT_LISTED', 'The community is no longer publicly listed');
  }

  async source(data: HostData, action: string, value: string) {
    const url = address(value);
    if (url.pathname.startsWith('/invite/'))
      throw new DshError('IM_SOURCE_INVALID', 'Invitation links cannot be indexed');
    const i = data.sources.findIndex((entry) => entry.url === url.href);
    if (action === 'im.discovery.remove-source') {
      if (i !== -1) {
        data.sources.splice(i, 1);
        await this.sites.storage.save(data);
      }
      return;
    }
    if (action === 'im.discovery.subscribe') {
      if (i !== -1) return;
      if (data.sources.length >= MAX_SOURCES)
        throw new DshError('IM_RATE_LIMITED', 'Too many community sources');
      const preview = this.sourcePreview;
      if (
        preview?.url !== url.href ||
        Date.parse(preview.lastSuccessAt) + 5 * 60_000 <= Date.now()
      ) {
        throw new DshError('IM_SOURCE_INVALID', 'Preview this community source before subscribing');
      }
      data.sources.push(preview);
      await this.sites.storage.save(data);
      return;
    }
    if (action === 'im.discovery.preview-source') {
      this.sourcePreview = await this.loadSource(url);
      return;
    }
    const old = data.sources[i];
    if (!old) throw new DshError('IM_NOT_FOUND', 'Community source was not subscribed');
    try {
      data.sources[i] = await this.loadSource(url);
    } catch (error) {
      const code = error instanceof DshError ? error.code : undefined;
      data.sources[i] = {
        ...old,
        error: sourceErrors.find((item) => item === code) ?? 'IM_SOURCE_UNREACHABLE',
      };
    }
    await this.sites.storage.save(data);
  }

  private async loadSource(url: URL): Promise<StoredSource> {
    let response;
    try {
      response = await this.sites.network.request(url, {
        anonymousRedirects: true,
        failureCode: 'IM_SOURCE_UNREACHABLE',
      });
    } catch (error) {
      if (error instanceof DshError && error.code === 'IM_COMMUNITY_UNVERIFIED') {
        throw new DshError(
          'IM_SOURCE_UNREACHABLE',
          'Community index is outside the outbound policy',
        );
      }
      throw error;
    }
    if (response.status !== 200)
      throw new DshError('IM_SOURCE_UNREACHABLE', 'Community index could not be reached');
    const version = responseJson(
      response,
      z.object({ schemaVersion: z.string() }),
      'IM_SOURCE_INVALID',
    );
    if (version.schemaVersion !== 'dsh.community-index/1') {
      throw new DshError('IM_SOURCE_VERSION_UNSUPPORTED', 'Community index version is unsupported');
    }
    const index = responseJson(response, wire.index, 'IM_SOURCE_INVALID');
    const entries = new Map<string, StoredSource['entries'][number]>();
    for (const entry of index.communities) {
      try {
        const candidate = address(entry.url);
        const parsed = LINK.exec(candidate.pathname);
        if (
          candidate.search ||
          parsed?.[1] !== 'c' ||
          !communitySlugSchema.safeParse(parsed[2]).success
        )
          throw new Error();
        entries.set(candidate.href, { ...entry, url: candidate.href });
      } catch {
        throw new DshError('IM_SOURCE_INVALID', 'Community index contains an invalid public link');
      }
    }
    return {
      url: url.href,
      title: index.title,
      entries: [...entries.values()],
      lastSuccessAt: new Date().toISOString(),
    };
  }

  snapshot(
    data: HostData,
    accounts: Map<string, SignedIn>,
    joined: (card: CommunityCard) => string | undefined,
  ): ImDiscovery {
    const preview = this.preview;
    let communityPreview: ImCommunityPreview | undefined;
    if (preview) {
      const card = preview.card;
      communityPreview = {
        id: preview.id,
        origin: preview.origin,
        signedIn: accounts.get(preview.origin)?.signedIn === true,
        issue: preview.issue,
        ...(card
          ? {
              card: {
                title: card.title,
                description: card.description,
                listed: card.listed,
                joinMode: card.joinPolicy,
              },
              joinedCommunityId: joined(card),
            }
          : {}),
      };
    }
    const source = this.sourcePreview;
    return {
      sources: data.sources.map((entry) => {
        const expires = Date.parse(entry.lastSuccessAt) + CACHE;
        const expired = Date.now() >= expires;
        return {
          ...entry,
          cacheExpiresAt: new Date(expires).toISOString(),
          cacheExpired: expired,
          entries: expired ? [] : entry.entries,
        };
      }),
      recommendedSources: this.recommendations.flatMap((url) => {
        try {
          return [{ url: address(url).href }];
        } catch {
          return [];
        }
      }),
      verified: Object.fromEntries(
        [...this.verified]
          .filter(([, value]) => value.expiresAt > Date.now())
          .map(([key, { url, listed }]) => [key, { url, listed }]),
      ),
      site: this.site
        ? { ...this.site, signedIn: accounts.get(this.site.origin)?.signedIn === true }
        : undefined,
      communityPreview,
      sourcePreview: source
        ? { url: source.url, title: source.title, entryCount: source.entries.length }
        : undefined,
    };
  }
}

function cardUrl(card: CommunityCard) {
  return `${card.origin}/c/${card.slug}`;
}
