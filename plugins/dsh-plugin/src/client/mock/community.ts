/**
 * Preview community bootstrap: one internally consistent IM dataset.
 *
 * This module is preview-only. It is imported exclusively by
 * `src/client/mock/fixtures.ts`, which is not reachable from
 * `src/client/index.tsx`, so neither it nor its data ever enters `client.js`.
 * The panel consumes the result through `StatusPayload.community`; a real Host
 * omits that field and the UI falls back to the capability-plane surfaces.
 *
 * Every instant is relative to the `now` argument of {@link buildCommunity}, so
 * chat-list labels ("now", "5m", "3h", "Yesterday", dates) stay believable
 * whenever the preview is opened. Media is described by gradients and emoji, not
 * binary assets, so the preview remains one self-contained script.
 *
 * Ids are stable strings; the UI never parses them. Referential integrity
 * (message senders, chat members, community chat ids, poll ids, story/call
 * users) is exercised by the preview's own smoke check.
 * @module
 */
import type {
  ImBootstrap,
  ImCall,
  ImChat,
  ImCommunity,
  ImFolder,
  ImGif,
  ImMe,
  ImPoll,
  ImStickerPack,
  ImStory,
  ImUser,
} from '../im/types.js';
import { POLL_IDS, buildMessages, minutesAgoIso } from './community-messages.js';

/** Days expressed in minutes, for the relative clock. */
const DAY_MINUTES = 1_440;

/** The signed-in account. */
const ME: ImMe = {
  id: 'me',
  name: '林晚',
  username: 'linwan',
  phone: '+86 138 0013 8000',
  bio: '独立开发者。白天做产品，晚上写点东西。',
  color: '#e17076',
};

/** One gradient pair used by story slides and GIF tiles. */
type Gradient = [string, string];

const SUNSET: Gradient = ['#f6d365', '#fda085'];
const SKY: Gradient = ['#a1c4fd', '#c2e9fb'];
const MINT: Gradient = ['#84fab0', '#8fd3f4'];
const PINK: Gradient = ['#fbc2eb', '#a6c1ee'];
const PURPLE: Gradient = ['#667eea', '#764ba2'];
const CANDY: Gradient = ['#f093fb', '#f5576c'];
const OCEAN: Gradient = ['#4facfe', '#00f2fe'];
const LAVENDER: Gradient = ['#fdcbf1', '#e6dee9'];

/** Members, contacts and bots the community surfaces reference. */
function buildUsers(now: number): ImUser[] {
  const seen = (minutes: number): string => minutesAgoIso(now, minutes);
  return [
    {
      id: 'u-shenyi',
      name: '沈亦',
      username: 'shenyi',
      phone: '+86 139 0000 1201',
      bio: '独立开发者社区主理人 · 白天写代码，晚上写周报。',
      color: '#65aadd',
      online: true,
      verified: true,
      role: 'owner',
      isContact: true,
    },
    {
      id: 'u-jianghe',
      name: '江禾',
      username: 'jianghe',
      phone: '+86 139 0000 1202',
      bio: '后端工程师，写分布式系统，也负责社区部署。',
      color: '#7bc862',
      online: true,
      role: 'admin',
      isContact: true,
    },
    {
      id: 'u-qiaomu',
      name: '乔木',
      username: 'qiaomu',
      bio: '产品设计师 · 每周四主持设计评审。',
      color: '#a695e7',
      online: false,
      lastSeen: seen(20),
      role: 'admin',
      isContact: true,
    },
    {
      id: 'u-tangguo',
      name: '唐果',
      username: 'tangguo',
      phone: '+86 139 0000 1203',
      bio: '前端工程师，正在学 Rust。',
      color: '#ee7aae',
      online: true,
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-aye',
      name: '阿野',
      username: 'aye',
      bio: '独立开发者，在做一个记账 App。',
      color: '#e5ca77',
      online: true,
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-linxi',
      name: '林曦',
      username: 'linxi',
      bio: '产品经理 / 跑步爱好者。',
      color: '#6ec9cb',
      online: false,
      lastSeen: seen(120),
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-baiyu',
      name: '白羽',
      username: 'baiyu',
      bio: '运维工程师，家里有两只猫。',
      color: '#faa774',
      online: false,
      lastSeen: seen(DAY_MINUTES + 120),
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-xiaoman',
      name: '小满',
      username: 'xiaoman',
      bio: '自由插画师，给社区画了很多物料。',
      color: '#e17076',
      online: false,
      lastSeen: seen(25),
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-moqi',
      name: '莫奇',
      username: 'moqi',
      bio: '计算机专业学生，社区里最爱提问的人。',
      color: '#65aadd',
      online: false,
      lastSeen: seen(3 * DAY_MINUTES),
      role: 'member',
    },
    {
      id: 'u-ada',
      name: 'Ada Chen',
      username: 'adachen',
      bio: 'Full-stack developer, building in public.',
      color: '#a695e7',
      online: true,
      verified: true,
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-kai',
      name: 'Kai Zhou',
      username: 'kaizhou',
      bio: 'iOS 独立开发者，正在做读书笔记 App。',
      color: '#7bc862',
      online: false,
      lastSeen: seen(40),
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-hanna',
      name: 'Hanna Li',
      username: 'hannali',
      bio: 'Technical writer · 写文档也写 Newsletter。',
      color: '#ee7aae',
      online: false,
      lastSeen: seen(5 * DAY_MINUTES),
      role: 'member',
    },
    {
      id: 'u-muyan',
      name: '穆言',
      username: 'muyan',
      bio: '音乐人，偶尔直播写歌。',
      color: '#faa774',
      online: true,
      role: 'member',
    },
    {
      id: 'u-shuke',
      name: '舒克',
      username: 'shuke',
      bio: '社区志愿者，负责每周答疑整理。',
      color: '#6ec9cb',
      online: false,
      lastSeen: seen(90),
      role: 'member',
      isContact: true,
    },
    {
      id: 'u-commons',
      name: 'Commons 助手',
      username: 'commons_helper',
      bio: '能力目录、授权与调用助手。发送 /help 查看命令。',
      color: '#65aadd',
      online: true,
      verified: true,
      role: 'bot',
      isContact: true,
    },
    {
      id: 'u-echo',
      name: '回声',
      username: 'echo_bot',
      bio: '把语音消息转成文字。',
      color: '#a695e7',
      online: true,
      role: 'bot',
    },
  ];
}

/** Conversations: community hub, groups, channels, DMs, bot and saved messages. */
function buildChats(now: number): ImChat[] {
  const created = (days: number): string => minutesAgoIso(now, days * DAY_MINUTES);
  return [
    {
      id: 'chat-community',
      kind: 'community',
      title: '独立开发者社区',
      color: '#65aadd',
      memberIds: ['u-shenyi', 'u-jianghe', 'u-qiaomu'],
      description: '一个属于独立开发者的社区：分享进展、互帮互助，把产品真正做出来。',
      inviteLink: 'https://t.me/+indie-community',
      communityId: 'comm-indie',
      createdAt: created(210),
    },
    {
      id: 'chat-ai-hub',
      kind: 'community',
      title: 'AI 工具实验室',
      color: '#7bc862',
      memberIds: ['u-ada', 'u-hanna'],
      description: '只记录 AI 工具的真实体验与踩坑，少一点发布会，多一点实测。',
      inviteLink: 'https://t.me/+ai-tools-lab',
      communityId: 'comm-ai-lab',
      createdAt: created(96),
    },
    {
      id: 'chat-general',
      kind: 'group',
      title: '综合讨论',
      color: '#65aadd',
      memberIds: [
        'u-shenyi',
        'u-jianghe',
        'u-qiaomu',
        'u-tangguo',
        'u-aye',
        'u-linxi',
        'u-baiyu',
        'u-xiaoman',
        'u-moqi',
        'u-ada',
        'u-kai',
        'u-muyan',
        'u-shuke',
      ],
      memberCount: 1_284,
      description: '聊产品、聊技术、聊独立开发的一切。本周 Demo Day 报名中。',
      inviteLink: 'https://t.me/+indie-general',
      communityId: 'comm-indie',
      pinned: true,
      unreadCount: 18,
      folderIds: ['groups'],
      createdAt: created(208),
    },
    {
      id: 'chat-help',
      kind: 'group',
      title: '求助答疑',
      color: '#7bc862',
      memberIds: [
        'u-jianghe',
        'u-baiyu',
        'u-tangguo',
        'u-moqi',
        'u-shuke',
        'u-qiaomu',
        'u-linxi',
        'u-xiaoman',
        'u-shenyi',
      ],
      memberCount: 862,
      description: '遇到问题先搜索，再提问；每周答疑会整理进置顶。',
      inviteLink: 'https://t.me/+indie-help',
      communityId: 'comm-indie',
      muted: true,
      unreadCount: 6,
      folderIds: ['groups'],
      createdAt: created(190),
    },
    {
      id: 'chat-design',
      kind: 'group',
      title: '设计评审',
      color: '#a695e7',
      memberIds: ['u-qiaomu', 'u-xiaoman', 'u-tangguo', 'u-shenyi', 'u-linxi', 'u-ada'],
      memberCount: 431,
      description: '每周四晚的设计评审：贴稿子、互相吐槽、一起定稿。',
      inviteLink: 'https://t.me/+indie-design',
      communityId: 'comm-indie',
      manuallyUnread: true,
      folderIds: ['groups'],
      createdAt: created(150),
    },
    {
      id: 'chat-archive',
      kind: 'group',
      title: '2025 秋季归档',
      color: '#6ec9cb',
      memberIds: ['u-shenyi', 'u-jianghe', 'u-tangguo', 'u-linxi', 'u-qiaomu', 'u-baiyu'],
      memberCount: 96,
      description: '上一季的活动记录，只读归档；新活动会另开群。',
      archived: true,
      muted: true,
      unreadCount: 0,
      createdAt: created(400),
    },
    {
      id: 'chat-announce',
      kind: 'channel',
      title: '社区公告',
      color: '#65aadd',
      verified: true,
      memberIds: ['u-shenyi', 'u-jianghe'],
      subscriberCount: 6_102,
      description: '社区规则、活动预告与重要通知。',
      inviteLink: 'https://t.me/+indie-announce',
      communityId: 'comm-indie',
      unreadCount: 2,
      folderIds: ['channels'],
      createdAt: created(218),
    },
    {
      id: 'chat-releases',
      kind: 'channel',
      title: '版本发布',
      color: '#4facfe',
      verified: true,
      memberIds: ['u-jianghe'],
      subscriberCount: 4_830,
      description: '每周发布记录与更新说明。',
      inviteLink: 'https://t.me/+indie-releases',
      folderIds: ['channels'],
      createdAt: created(200),
    },
    {
      id: 'chat-dm-tang',
      kind: 'dm',
      userId: 'u-tangguo',
      color: '#ee7aae',
      unreadCount: 2,
      createdAt: created(120),
    },
    {
      id: 'chat-dm-kai',
      kind: 'dm',
      userId: 'u-kai',
      color: '#7bc862',
      createdAt: created(100),
    },
    {
      id: 'chat-dm-xiaoman',
      kind: 'dm',
      userId: 'u-xiaoman',
      color: '#e17076',
      createdAt: created(80),
    },
    {
      id: 'chat-bot',
      kind: 'bot',
      userId: 'u-commons',
      color: '#65aadd',
      verified: true,
      folderIds: ['bots'],
      createdAt: created(60),
    },
    {
      id: 'chat-saved',
      kind: 'saved',
      title: '收藏夹',
      color: '#6ec9cb',
      createdAt: created(300),
    },
    {
      id: 'chat-ai',
      kind: 'group',
      title: 'AI 工具观察',
      color: '#7bc862',
      memberIds: ['u-ada', 'u-hanna', 'u-kai', 'u-muyan'],
      memberCount: 126,
      description: '记录 AI 工具的真实使用体验与踩坑。',
      inviteLink: 'https://t.me/+ai-tools-lab',
      communityId: 'comm-ai-lab',
      folderIds: ['groups'],
      createdAt: created(90),
    },
  ];
}

/** Joined communities; the second one exists to exercise multi-community layouts. */
const COMMUNITIES: ImCommunity[] = [
  {
    id: 'comm-indie',
    title: '独立开发者社区',
    description: '一个属于独立开发者的地方：分享进展、互帮互助，把产品真正做出来。',
    color: '#65aadd',
    memberCount: 16_840,
    ownerId: 'u-shenyi',
    chatIds: ['chat-announce', 'chat-general', 'chat-help', 'chat-design'],
    isMember: true,
    canAddChats: true,
  },
  {
    id: 'comm-ai-lab',
    title: 'AI 工具实验室',
    description: '只记录 AI 工具的真实体验与踩坑，少一点发布会，多一点实测。',
    color: '#7bc862',
    memberCount: 326,
    ownerId: 'u-ada',
    chatIds: ['chat-ai'],
    isMember: true,
    canAddChats: false,
  },
];

/** Polls referenced by poll messages: one multi-select, one quiz. */
const POLLS: Record<string, ImPoll> = {
  [POLL_IDS.nextFeature]: {
    id: POLL_IDS.nextFeature,
    question: '下个版本你最想先看到哪个功能？（多选）',
    options: [
      { id: 'opt-search', text: '全局搜索', votes: 86 },
      { id: 'opt-folders', text: '聊天文件夹', votes: 54 },
      { id: 'opt-stories', text: '故事与状态', votes: 31 },
      { id: 'opt-calls', text: '语音通话', votes: 42 },
    ],
    multiple: true,
    anonymous: false,
    quiz: false,
    myVotes: ['opt-folders', 'opt-stories'],
  },
  [POLL_IDS.posterSize]: {
    id: POLL_IDS.posterSize,
    question: '现场展架用哪个尺寸更稳？（小测验）',
    options: [
      { id: 'opt-60x160', text: '60 × 160 cm', votes: 3 },
      { id: 'opt-80x180', text: '80 × 180 cm', votes: 9 },
      { id: 'opt-a2', text: 'A2 海报', votes: 1 },
    ],
    multiple: false,
    anonymous: true,
    quiz: true,
    correctOptionId: 'opt-80x180',
    myVotes: ['opt-80x180'],
  },
};

/** Story strips: the signed-in account plus two members, mixed seen state. */
function buildStories(now: number): ImStory[] {
  const at = (minutes: number): string => minutesAgoIso(now, minutes);
  return [
    {
      id: 'story-me',
      userId: ME.id,
      items: [
        {
          id: 'story-me-1',
          gradient: SUNSET,
          emoji: '🌇',
          caption: '今天的天',
          createdAt: at(180),
          viewers: 12,
          seen: true,
        },
        {
          id: 'story-me-2',
          gradient: PURPLE,
          emoji: '💻',
          caption: '上线前的最后一晚',
          createdAt: at(DAY_MINUTES + 120),
          viewers: 8,
          seen: true,
        },
        {
          id: 'story-me-3',
          gradient: MINT,
          emoji: '🪴',
          caption: '桌面整理',
          createdAt: at(3 * DAY_MINUTES),
          viewers: 21,
          seen: true,
        },
      ],
    },
    {
      id: 'story-qiaomu',
      userId: 'u-qiaomu',
      items: [
        {
          id: 'story-qiaomu-1',
          gradient: PINK,
          emoji: '📐',
          caption: '评审现场',
          createdAt: at(300),
          viewers: 40,
          seen: false,
        },
        {
          id: 'story-qiaomu-2',
          gradient: SKY,
          emoji: '🖼️',
          caption: '新的方案',
          createdAt: at(240),
          viewers: 33,
          seen: false,
        },
      ],
    },
    {
      id: 'story-xiaoman',
      userId: 'u-xiaoman',
      items: [
        {
          id: 'story-xiaoman-1',
          gradient: CANDY,
          emoji: '🎨',
          caption: '新插画',
          createdAt: at(480),
          viewers: 128,
          seen: true,
        },
        {
          id: 'story-xiaoman-2',
          gradient: OCEAN,
          emoji: '🐬',
          caption: '表情包预告',
          createdAt: at(420),
          viewers: 96,
          seen: false,
        },
        {
          id: 'story-xiaoman-3',
          gradient: LAVENDER,
          emoji: '🖌️',
          caption: '下周的海报',
          createdAt: at(360),
          viewers: 64,
          seen: false,
        },
      ],
    },
  ];
}

/** Call log: both directions, video and voice, missed entries without duration. */
function buildCalls(now: number): ImCall[] {
  const at = (minutes: number): string => minutesAgoIso(now, minutes);
  return [
    {
      id: 'call-1',
      userId: 'u-tangguo',
      kind: 'voice',
      direction: 'outgoing',
      at: at(12),
      durationSec: 754,
    },
    {
      id: 'call-2',
      userId: 'u-jianghe',
      kind: 'video',
      direction: 'incoming',
      at: at(120),
      durationSec: 1_320,
    },
    {
      id: 'call-3',
      userId: 'u-kai',
      kind: 'voice',
      direction: 'missed',
      at: at(DAY_MINUTES + 120),
      missed: true,
    },
    {
      id: 'call-4',
      userId: 'u-shenyi',
      kind: 'video',
      direction: 'outgoing',
      at: at(3 * DAY_MINUTES),
      durationSec: 245,
    },
    {
      id: 'call-5',
      userId: 'u-xiaoman',
      kind: 'voice',
      direction: 'incoming',
      at: at(9 * DAY_MINUTES),
      durationSec: 96,
    },
    {
      id: 'call-6',
      userId: 'u-qiaomu',
      kind: 'video',
      direction: 'missed',
      at: at(20 * DAY_MINUTES),
      missed: true,
    },
  ];
}

/** Chat-list folders: only `all` and `unread` are built in. */
const FOLDERS: ImFolder[] = [
  { id: 'all', name: '全部聊天', builtin: true },
  { id: 'unread', name: '未读', builtin: true, unreadOnly: true },
  { id: 'groups', name: '群组', emoji: '👥', kinds: ['group', 'community'] },
  { id: 'channels', name: '频道', emoji: '📣', kinds: ['channel'] },
  { id: 'bots', name: '机器人', emoji: '🤖', kinds: ['bot'] },
];

/** Composer sticker packs; glyphs stand in for the artwork. */
const STICKER_PACKS: ImStickerPack[] = [
  {
    id: 'pack-community',
    name: '社区日常',
    emoji: ['👋', '🎉', '🚀', '💡', '☕', '🌱', '🎨', '🧩', '📦', '❤️'],
  },
  {
    id: 'pack-moyu',
    name: '摸鱼时刻',
    emoji: ['🐟', '🛌', '🍜', '🥲', '😴', '🫠', '🧋', '🐱', '🌙', '🥳', '🍀', '✨'],
  },
];

/** GIF picker tiles: emoji + label + content gradient. */
const GIFS: ImGif[] = [
  { id: 'gif-confetti', emoji: '🎉', label: '撒花', gradient: SUNSET },
  { id: 'gif-launch', emoji: '🚀', label: '发射', gradient: OCEAN },
  { id: 'gif-clap', emoji: '👏', label: '鼓掌', gradient: PINK },
  { id: 'gif-mindblown', emoji: '🤯', label: '震惊', gradient: CANDY },
  { id: 'gif-whale', emoji: '🐳', label: '摸鱼', gradient: MINT },
  { id: 'gif-coffee', emoji: '☕', label: '续命', gradient: PURPLE },
  { id: 'gif-luck', emoji: '🍀', label: '好运', gradient: SKY },
  { id: 'gif-rainbow', emoji: '🌈', label: '好耶', gradient: LAVENDER },
];

/** Recent global-search queries shown in the search screen. */
const RECENT_SEARCHES: string[] = ['设计评审', 'Commons 助手', '部署脚本', '定价', '归档'];

/**
 * Build the complete community bootstrap.
 *
 * @param now - Clock the relative timestamps are derived from; defaults to the
 *   preview's current time so opening the page always refreshes the recency
 *   labels.
 */
export function buildCommunity(now: number = Date.now()): ImBootstrap {
  return {
    me: ME,
    users: buildUsers(now),
    chats: buildChats(now),
    messages: buildMessages(now),
    polls: POLLS,
    stories: buildStories(now),
    calls: buildCalls(now),
    folders: FOLDERS,
    communities: COMMUNITIES,
    stickerPacks: STICKER_PACKS,
    gifs: GIFS,
    recentSearches: RECENT_SEARCHES,
  };
}
