import type { ImCommunityAddress, ImCommunityIndexEntry } from '../im/discovery.js';
import type { ImBootstrap } from '../im/types.js';

export const ASTRO_SITE = 'https://astro.example.test';
export const STARGAZERS = `${ASTRO_SITE}/c/stargazers`;
export const PRIVATE_COMMUNITY = `${ASTRO_SITE}/c/observatory-crew`;
export const SECOND_STARGAZERS = 'https://orbit.example.test/c/stargazers';
export const STARGAZERS_ALIAS = 'https://sky.example.test/c/stargazers';
export const UNVERIFIED_CARD = 'https://lookalike.example.test/c/stargazers';
export const OFFLINE_SITE = 'https://offline.example.test';
export const FIRST_INVITE = `${ASTRO_SITE}/invite/first-observation`;
export const EXPIRED_INVITE = `${ASTRO_SITE}/invite/expired`;
export const REVOKED_INVITE = `${ASTRO_SITE}/invite/revoked`;
export const PRIVATE_INVITE = `${ASTRO_SITE}/invite/crew`;
export const ALUMNI_SOURCE = 'https://alumni.example.test/communities.json';
export const ASSOCIATION_SOURCE = 'https://astronomy.example.test/communities.json';
export const ASTRO_COMMUNITY_ID = 'comm-astro-stargazers';
export const WELCOME_CHAT = 'chat-astro-welcome';
export const PRIVATE_CHAT = 'chat-astro-planning';
export const DISCOVERY_USER = 'u-discovery-newcomer';

export const RECOMMENDED_SOURCES: ImCommunityAddress[] = [
  { url: ALUMNI_SOURCE, title: '校友会' },
  { url: ASSOCIATION_SOURCE, title: '天文协会' },
];

export type MockSourceResponse = 'ready' | 'timeout' | 'invalid' | 'unsupported' | 'withdrawn';

export function mockIndex(url: string, alumniResponse: MockSourceResponse): string | undefined {
  if (url === ASSOCIATION_SOURCE) {
    return JSON.stringify({
      schemaVersion: 'dsh.community-index/1',
      title: '天文协会',
      communities: [
        {
          url: STARGAZERS,
          title: '观星小组',
          note: '每月安排一次新手观测。',
          tags: ['天文', '入门'],
        },
        {
          url: SECOND_STARGAZERS,
          title: '观星小组',
          note: '分享观测日志与设备经验。',
          tags: ['天文'],
        },
      ] satisfies ImCommunityIndexEntry[],
    });
  }
  if (url !== ALUMNI_SOURCE || alumniResponse === 'timeout') return undefined;
  if (alumniResponse === 'invalid') return '{ malformed JSON';
  return JSON.stringify({
    schemaVersion:
      alumniResponse === 'unsupported' ? 'dsh.community-index/2' : 'dsh.community-index/1',
    title: '校友会',
    communities:
      alumniResponse === 'withdrawn'
        ? []
        : ([
            {
              url: 'https://ASTRO.example.test:443/c/stargazers',
              title: '观星小组',
              note: '校友会每月在这里组织联合观测。',
              tags: ['天文', '校友'],
            },
            { url: STARGAZERS_ALIAS, title: '观星小组 · 镜像', tags: ['天文'] },
            { url: UNVERIFIED_CARD, title: '观星小组 · 备用地址' },
          ] satisfies ImCommunityIndexEntry[]),
  });
}

interface MockSite {
  nodeId: string;
  offline?: boolean;
}

const ASTRO_NODE = 'dsh:preview-astro';
const ORBIT_NODE = 'dsh:preview-orbit';
export const DISCOVERY_SITES = new Map<string, MockSite>([
  [ASTRO_SITE, { nodeId: ASTRO_NODE }],
  ['https://orbit.example.test', { nodeId: ORBIT_NODE }],
  ['https://sky.example.test', { nodeId: ASTRO_NODE }],
  ['https://lookalike.example.test', { nodeId: 'dsh:preview-lookalike' }],
  [OFFLINE_SITE, { nodeId: 'dsh:preview-offline', offline: true }],
]);

interface MockCommunityClaim {
  url: string;
  nodeId: string;
  communityId: string;
}

type MockCommunityTarget = MockCommunityClaim & {
  id: string;
  title: string;
  description: string;
  listed: boolean;
  joinMode: 'open' | 'invite';
};

export const DISCOVERY_TARGETS: MockCommunityTarget[] = [
  {
    id: ASTRO_COMMUNITY_ID,
    nodeId: ASTRO_NODE,
    communityId: 'stargazers',
    url: STARGAZERS,
    title: '观星小组',
    description: '面向新手的观星社区。每月发布观测地点与活动安排。',
    listed: true,
    joinMode: 'invite',
  },
  {
    id: 'comm-astro-eclipse',
    nodeId: ASTRO_NODE,
    communityId: 'eclipse',
    url: `${ASTRO_SITE}/c/eclipse`,
    title: '日食观测',
    description: '共同整理日食观测记录。',
    listed: true,
    joinMode: 'open',
  },
  {
    id: 'comm-astro-crew',
    nodeId: ASTRO_NODE,
    communityId: 'observatory-crew',
    url: PRIVATE_COMMUNITY,
    title: '观测站协作组',
    description: '用于协调观测站志愿者的值班。',
    listed: false,
    joinMode: 'invite',
  },
  {
    id: 'comm-orbit-stargazers',
    nodeId: ORBIT_NODE,
    communityId: 'stargazers',
    url: SECOND_STARGAZERS,
    title: '观星小组',
    description: '记录深空天体观测和设备使用体验。',
    listed: true,
    joinMode: 'open',
  },
];

const STARGAZERS_CLAIM: MockCommunityClaim = {
  url: STARGAZERS,
  nodeId: ASTRO_NODE,
  communityId: 'stargazers',
};

export const DISCOVERY_CLAIMS = new Map<string, MockCommunityClaim>([
  ...DISCOVERY_TARGETS.map((target) => [target.url, target] as const),
  [STARGAZERS_ALIAS, STARGAZERS_CLAIM],
  [UNVERIFIED_CARD, STARGAZERS_CLAIM],
]);

export function seedDiscoveryRooms(seed: ImBootstrap): void {
  const ownerId = 'u-shenyi';
  const color = '#65aadd';
  const packageId = 'pkg-discovery';
  seed.users.push({ id: DISCOVERY_USER, name: '林晨', username: 'linchen', color, online: true });
  for (const { id, title, description, url } of DISCOVERY_TARGETS) {
    seed.communities.push({
      id,
      title,
      description,
      site: new URL(url).origin,
      color,
      packageId,
      ownerId,
      memberCount: 1,
      chatIds: id === ASTRO_COMMUNITY_ID ? [WELCOME_CHAT, PRIVATE_CHAT] : [],
      isMember: false,
      canAddChats: false,
    });
  }
  seed.chats.push(
    { id: WELCOME_CHAT, packageId, kind: 'group', title: '欢迎频道', color, isPublic: true },
    { id: PRIVATE_CHAT, packageId, kind: 'group', title: '观测计划', color, isPublic: false },
  );
  for (const chatId of [WELCOME_CHAT, PRIVATE_CHAT]) {
    seed.memberships.push({ chatId, userId: ownerId, role: 'owner' });
  }
}
