/**
 * Message history of the preview community.
 *
 * Part of `src/client/mock/` only: never reachable from `src/client/index.tsx`,
 * so none of this text ships in `client.js`. Every instant is derived from the
 * `now` handed to `buildMessages`, oldest first per conversation, so the mock
 * keeps the copy on the chat list ("now", "5m", "3h", "Yesterday", dates)
 * believable no matter when the preview is opened.
 *
 * Message ids are positional (`m-<chatId>-<n>`); replies point at earlier
 * positions through `replyIndex`, which the builder resolves, so a reply can
 * never dangle. Channel posts carry no sender id (the domain model treats the
 * channel itself as the author) and only channels carry a view counter.
 * @module
 */
import type { ImContent, ImDelivery, ImMessage, ImReaction } from '../im/types.js';

/** Poll ids, shared with the poll records in `community.ts`. */
export const POLL_IDS = {
  nextFeature: 'poll-next-feature',
  posterSize: 'poll-poster-size',
} as const;

/** One authored message before timestamps and ids are resolved. */
export interface MessageSeed {
  /** Sender user id; empty for channel posts and service rows. */
  sender: string;
  /** Minutes before `now` the message was created. */
  minsAgo: number;
  content: ImContent;
  editedMinsAgo?: number;
  /** Zero-based position of the replied-to message in the same conversation. */
  replyIndex?: number;
  forwardedFrom?: string;
  reactions?: ImReaction[];
  views?: number;
  delivery?: ImDelivery;
  pinned?: boolean;
  replies?: number;
}

/** Photo shorthand: a gradient + emoji stand in for a binary asset. */
function photo(
  id: string,
  gradient: [string, string],
  emoji: string,
  label: string,
): {
  id: string;
  kind: 'photo';
  gradient: [string, string];
  emoji: string;
  label: string;
  width: number;
  height: number;
} {
  return { id, kind: 'photo', gradient, emoji, label, width: 1280, height: 960 };
}

/** Content gradients (content colours, never theme colours). */
const SUNSET: [string, string] = ['#f6d365', '#fda085'];
const SKY: [string, string] = ['#a1c4fd', '#c2e9fb'];
const MINT: [string, string] = ['#84fab0', '#8fd3f4'];
const PINK: [string, string] = ['#fbc2eb', '#a6c1ee'];
const PURPLE: [string, string] = ['#667eea', '#764ba2'];
const CANDY: [string, string] = ['#f093fb', '#f5576c'];
const OCEAN: [string, string] = ['#4facfe', '#00f2fe'];
const LAVENDER: [string, string] = ['#fdcbf1', '#e6dee9'];

/** Voice waveform samples, 8–92 percent; the UI draws them as bar heights. */
const WAVE_QUESTION = [
  12, 28, 44, 62, 38, 74, 90, 56, 34, 48, 66, 82, 58, 30, 16, 42, 68, 86, 54, 26, 14, 36, 60, 40,
];
const WAVE_STORY = [18, 42, 66, 88, 70, 46, 24, 38, 58, 80, 92, 64, 36, 20, 44, 72, 84, 50, 28, 12];

/** Resolve one relative minute offset into an ISO instant. */
export function minutesAgoIso(now: number, minutes: number): string {
  return new Date(now - minutes * 60_000).toISOString();
}

/** Seed data, keyed by chat id, oldest message first. */
const SEEDS: Record<string, MessageSeed[]> = {
  // A community entry row: opening it shows the hub, so it only carries the
  // handful of rows the shell needs for a summary.
  'chat-community': [
    {
      sender: '',
      minsAgo: 259_200,
      content: { type: 'service', text: '沈亦 创建了社区「独立开发者社区」', emoji: '🏡' },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 50,
      content: {
        type: 'text',
        text: '新一期社区通讯已发出，大家在综合讨论里聊聊这周在做的事吧。',
      },
    },
    {
      sender: '',
      minsAgo: 45,
      content: { type: 'service', text: '乔木 发布了新的社区公告', emoji: '📣' },
    },
  ],

  // Second community hub: opening it shows that community's page.
  'chat-ai-hub': [
    {
      sender: '',
      minsAgo: 10_080,
      content: { type: 'service', text: 'Ada Chen 创建了社区「AI 工具实验室」', emoji: '🏡' },
    },
    {
      sender: 'u-ada',
      minsAgo: 10_070,
      content: {
        type: 'text',
        text: '欢迎，这里只聊实测和踩坑，产品发布稿就免了。',
      },
    },
    {
      sender: '',
      minsAgo: 1_440,
      content: { type: 'service', text: 'Ada Chen 更新了社区规则', emoji: '📋' },
    },
  ],

  // The busy conversation: 28 rows, many people, several overlapping topics.
  // The newest 18 arrivals are unread, so the chat badge matches the tail.
  'chat-general': [
    {
      sender: '',
      minsAgo: 8_640,
      content: { type: 'service', text: '沈亦 创建了群组「综合讨论」', emoji: '👥' },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 8_560,
      pinned: true,
      content: {
        type: 'text',
        text: '上周 Demo Day 的录像我传到网盘了，没到场的可以补看。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 8_480,
      replyIndex: 1,
      content: {
        type: 'text',
        text: '看完了，第 3 个做记账 App 的分享很有启发。`现金流` 那块能再展开讲讲吗？',
      },
    },
    {
      sender: 'u-aye',
      minsAgo: 8_400,
      content: {
        type: 'text',
        text: '我补一个：**这周重写了订阅页**，年付套餐转化率从 2.1% 涨到 3.4%，关键是把价格锚点放最上面。',
      },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 7_500,
      reactions: [
        { emoji: '🔥', count: 7, mine: true },
        { emoji: '👍', count: 4 },
      ],
      content: { type: 'text', text: '漂亮！@aye 周会上细讲一下。' },
    },
    {
      sender: '',
      minsAgo: 7_000,
      content: { type: 'service', text: '沈亦 置顶了一条消息', emoji: '📌' },
    },
    {
      sender: 'u-linxi',
      minsAgo: 6_900,
      content: {
        type: 'photo',
        media: [
          photo('m-g7-1', SUNSET, '☕', '咖啡局 1/4'),
          photo('m-g7-2', SKY, '🥐', '咖啡局 2/4'),
          photo('m-g7-3', MINT, '🧑‍💻', '咖啡局 3/4'),
          photo('m-g7-4', PINK, '📷', '咖啡局 4/4'),
        ],
        caption: '上周末的线下咖啡局，来了 9 个人。',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 6_100,
      content: {
        type: 'photo',
        media: [
          photo('m-g8-1', PURPLE, '🎨', '群头像草稿 A'),
          photo('m-g8-2', CANDY, '🖌️', '群头像草稿 B'),
        ],
        caption: '给群里画的新头像草稿，二选一。',
      },
    },
    {
      sender: 'u-baiyu',
      minsAgo: 5_000,
      content: { type: 'voice', durationSec: 23, waveform: WAVE_QUESTION },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 4_320,
      reactions: [{ emoji: '💯', count: 12 }],
      content: {
        type: 'text',
        text: '**社区资源索引（持续更新）**\nDemo Day 录像：drive.example.com/indie-demo-day\n__新增__：设计规范 `indie.dev/design-kit`，||内部资料，别外传||\n活动日历：https://indie.dev/calendar',
      },
    },
    {
      sender: 'u-moqi',
      minsAgo: 3_000,
      replies: 4,
      content: {
        type: 'text',
        text: '请问有人用 Bun 部署过 Hono 吗？`bun run build` 之后静态资源一直 404。',
      },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 2_900,
      replyIndex: 10,
      content: {
        type: 'text',
        text: '__静态资源路径__ 要显式 serve 一下：`app.use("/static/*", serveStatic({ root: "./" }))` 试试？',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 2_880,
      content: { type: 'sticker', emoji: '😹', label: '笑不活了' },
    },
    {
      sender: 'u-aye',
      minsAgo: 2_400,
      content: { type: 'gif', emoji: '🚀', label: '发射成功' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 1_500,
      content: { type: 'poll', pollId: POLL_IDS.nextFeature },
    },
    {
      sender: 'u-ada',
      minsAgo: 1_400,
      reactions: [
        { emoji: '🎉', count: 9, mine: true },
        { emoji: '❤️', count: 5 },
      ],
      content: {
        type: 'text',
        text: 'I just shipped my first paying customer for the analytics dashboard 🎉 谢谢群里帮我看落地页的各位。',
      },
    },
    {
      sender: 'u-muyan',
      minsAgo: 600,
      content: {
        type: 'audio',
        title: '凌晨写的 demo',
        performer: '穆言',
        durationSec: 184,
      },
    },
    {
      sender: 'me',
      minsAgo: 590,
      delivery: 'read',
      content: { type: 'text', text: '我也投了一票。下周的场地定了吗？' },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 480,
      reactions: [{ emoji: '👍', count: 11 }],
      content: {
        type: 'text',
        text: '明晚 8 点语音房，主题「定价与退款策略」，@all 记得来。',
      },
    },
    {
      sender: 'u-linxi',
      minsAgo: 360,
      content: {
        type: 'link',
        url: 'https://indie.dev/posts/pricing-playbook',
        title: '独立产品定价手册',
        site: 'indie.dev',
        description: '从锚定到退款策略，一篇讲透。',
        emoji: '📈',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 300,
      content: {
        type: 'photo',
        media: [photo('m-g21-1', LAVENDER, '🖥️', '新桌面')],
        caption: '新桌面，终于把支架装好了。',
      },
    },
    {
      sender: 'u-baiyu',
      minsAgo: 240,
      content: {
        type: 'file',
        name: 'indie-demo-day-11-notes.md',
        sizeBytes: 18_432,
        ext: 'md',
      },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 180,
      content: {
        type: 'text',
        text: '补充：**报名表今晚 12 点截止**，还没填的速度。',
      },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 120,
      editedMinsAgo: 40,
      content: {
        type: 'text',
        text: '服务器已经升级到 8C16G，部署脚本我改完了，明天可以灰度。',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 95,
      content: {
        type: 'photo',
        media: [
          photo('m-g25-1', OCEAN, '📣', '公告配图 1/3'),
          photo('m-g25-2', SUNSET, '🗓️', '公告配图 2/3'),
          photo('m-g25-3', MINT, '🎟️', '公告配图 3/3'),
        ],
        caption: '给公告频道做的三张配图。',
      },
    },
    {
      sender: 'u-moqi',
      minsAgo: 40,
      content: {
        type: 'text',
        text: '第一次投稿，帮我看看这个登录页的配色 😅 ||其实主要是抄的||',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 12,
      replyIndex: 25,
      content: {
        type: 'text',
        text: '好看！`--accent` 换成暖色系会更像你的品牌。',
      },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 0.4,
      content: {
        type: 'text',
        text: '灰度名单我发出来了，大家帮忙盯一下错误率。',
      },
    },
  ],

  // Help desk: muted because the traffic is high; the last six rows are unread.
  'chat-help': [
    {
      sender: '',
      minsAgo: 4_320,
      content: { type: 'service', text: '江禾 邀请 莫奇 加入了群组', emoji: '🎉' },
    },
    {
      sender: 'u-moqi',
      minsAgo: 4_300,
      content: { type: 'text', text: '请问社区有 Discord 镜像吗？国内访问不太稳定。' },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 4_200,
      replyIndex: 1,
      content: {
        type: 'text',
        text: '暂时没有，公告频道里有镜像订阅的 RSS 地址。',
      },
    },
    {
      sender: 'u-baiyu',
      minsAgo: 2_880,
      content: {
        type: 'text',
        text: '`pnpm install` 卡在 postinstall 的，先确认 Node 版本，我们统一用 26.x。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 2_800,
      content: {
        type: 'text',
        text: 'Node 26 + pnpm 10，我这边刚装好，先 `corepack enable` 再装。',
      },
    },
    {
      sender: 'u-moqi',
      minsAgo: 2_700,
      content: { type: 'text', text: '已经好了，感谢！' },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 1_560,
      reactions: [{ emoji: '👀', count: 3 }],
      content: {
        type: 'photo',
        media: [photo('m-h7-1', PINK, '🧩', '图标小尺寸测试')],
        caption: '顺便问下，这个图标 16px 下会不会太糊？',
      },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 1_500,
      replyIndex: 6,
      content: {
        type: 'text',
        text: '__16px 以下__ 别放细节，直接简化成几何形。',
      },
    },
    {
      sender: 'u-shuke',
      minsAgo: 1_440,
      content: {
        type: 'text',
        text: '本周答疑整理：**构建失败** / **权限报错** / **部署超时**，都收进置顶了。',
      },
    },
    {
      sender: 'u-linxi',
      minsAgo: 480,
      content: {
        type: 'text',
        text: '有人问发票：开票走社区邮箱，三个工作日寄出。',
      },
    },
    {
      sender: 'u-moqi',
      minsAgo: 180,
      content: { type: 'text', text: '再问一个：本地测试能连公共测试网吗？' },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 150,
      content: {
        type: 'text',
        text: '可以，地址在 `docs/testing` 里，注意别打生产节点。',
      },
    },
    {
      sender: 'u-shuke',
      minsAgo: 45,
      content: {
        type: 'text',
        text: '这周的问答已经同步到归档仓库，编号 #142–#156。',
      },
    },
    {
      sender: 'u-baiyu',
      minsAgo: 18,
      content: {
        type: 'text',
        text: '补充：明早 10:00 数据库维护，预计 15 分钟。',
      },
    },
  ],

  // Design review: marked unread by hand, so the badge is one even though the
  // server counter is zero.
  'chat-design': [
    {
      sender: '',
      minsAgo: 7_200,
      content: { type: 'service', text: '乔木 把设计评审固定在每周四 20:00', emoji: '🗓️' },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 7_100,
      content: {
        type: 'text',
        text: '本周主题：**新手引导流程**。把稿子贴上来，注明想被吐槽的点。',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 5_760,
      content: {
        type: 'photo',
        media: [
          photo('m-d3-1', CANDY, '🧭', '引导页 1/3'),
          photo('m-d3-2', OCEAN, '🧭', '引导页 2/3'),
          photo('m-d3-3', PINK, '🧭', '引导页 3/3'),
        ],
        caption: '引导页三屏草稿，主要纠结第二屏的信息密度。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 5_700,
      replyIndex: 2,
      content: {
        type: 'text',
        text: '第二屏砍掉一个卖点，焦点只留一个 CTA。',
      },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 5_600,
      reactions: [{ emoji: '✅', count: 5, mine: true }],
      content: {
        type: 'text',
        text: '__同意__，动效别超过 300ms，否则会有卡顿感。',
      },
    },
    {
      sender: 'u-ada',
      minsAgo: 4_320,
      forwardedFrom: '独立产品日报',
      content: {
        type: 'text',
        text: '《Onboarding 行业数据》：中小产品的首屏转化中位数是 61%。',
      },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 2_880,
      content: {
        type: 'video',
        media: {
          id: 'm-d7-video',
          kind: 'video',
          gradient: PURPLE,
          emoji: '🎬',
          label: '走查录屏',
          width: 1280,
          height: 720,
        },
        durationSec: 42,
        caption: '录了段 42 秒走查，重点看 0:18 的转场。',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 2_800,
      content: {
        type: 'text',
        text: '收到，视频里进度条的对比度确实不够 @qiaomu',
      },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 1_560,
      editedMinsAgo: 120,
      content: {
        type: 'text',
        text: '把字号从 13 调到 14，行高 1.7 后再看一遍。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 360,
      content: { type: 'sticker', emoji: '🎨', label: '配色灵感' },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 240,
      content: {
        type: 'photo',
        media: [
          photo('m-d11-1', SKY, '✅', '定稿 A'),
          photo('m-d11-2', MINT, '✅', '定稿 B（高对比）'),
        ],
        caption: '改完的两版放这，右边是加过对比度的。',
      },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 180,
      content: { type: 'text', text: '右边这版可以，周四评审用这版定稿。' },
    },
  ],

  // A frozen archive: read-only, muted, and old enough to exercise date labels.
  'chat-archive': [
    {
      sender: '',
      minsAgo: 20_160,
      content: { type: 'service', text: '沈亦 将群组设为只读归档', emoji: '📦' },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 20_150,
      content: {
        type: 'text',
        text: '2025 秋季活动全部结束，群转为只读，资料保留。',
      },
    },
    {
      sender: 'u-jianghe',
      minsAgo: 19_000,
      content: {
        type: 'file',
        name: '2025-autumn-recap.pdf',
        sizeBytes: 2_310_144,
        ext: 'pdf',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 18_000,
      content: {
        type: 'audio',
        title: '收官夜录音',
        performer: '社区电台',
        durationSec: 312,
      },
    },
    {
      sender: 'u-linxi',
      minsAgo: 17_400,
      reactions: [{ emoji: '❤️', count: 14, mine: true }],
      content: {
        type: 'photo',
        media: [photo('m-a5-1', SUNSET, '🌇', '秋季收官大合影')],
        caption: '大合影，明年见。',
      },
    },
    {
      sender: 'u-qiaomu',
      minsAgo: 17_300,
      content: { type: 'text', text: '谢谢大家，明年春天见 🌱' },
    },
    {
      sender: 'u-baiyu',
      minsAgo: 17_200,
      content: { type: 'sticker', emoji: '🫡', label: '致敬' },
    },
    {
      sender: 'u-shenyi',
      minsAgo: 17_100,
      content: { type: 'text', text: '（归档）有新活动会在这里通知。' },
    },
  ],

  // Announcement channel: one-way posts, no sender ids, view counters. The two
  // newest posts are unread.
  'chat-announce': [
    {
      sender: '',
      minsAgo: 86_400,
      views: 5_980,
      content: {
        type: 'text',
        text: '欢迎来到**独立开发者社区**。先读群规，再在综合讨论里做个自我介绍。',
      },
    },
    {
      sender: '',
      minsAgo: 64_800,
      views: 5_210,
      content: {
        type: 'link',
        url: 'https://indie.dev/rules',
        title: '社区规则 v2',
        site: 'indie.dev',
        description: '发言、广告、转载与隐私的基本约定。',
        emoji: '📜',
      },
    },
    {
      sender: '',
      minsAgo: 43_200,
      views: 4_890,
      content: {
        type: 'photo',
        media: [photo('m-an3-1', OCEAN, '📊', '本月社区数据')],
        caption: '本月社区数据：新增成员 312 人，Demo Day 报名 86 人。',
      },
    },
    {
      sender: '',
      minsAgo: 30_240,
      views: 4_102,
      content: {
        type: 'text',
        text: '📣 本周六 20:00 线上分享：**从 0 到 1000 个付费用户**，嘉宾 @ada。',
      },
    },
    {
      sender: '',
      minsAgo: 20_160,
      views: 5_630,
      pinned: true,
      reactions: [{ emoji: '🔖', count: 22 }],
      content: {
        type: 'text',
        text: '置顶 · 社区资源导航：入门指南 / 工具清单 / 活动日历，都在 https://indie.dev/start',
      },
    },
    {
      sender: '',
      minsAgo: 10_080,
      views: 3_278,
      content: {
        type: 'text',
        text: '新成员自我介绍模板：一句话介绍 + 你在做什么 + 你能提供的帮助。',
      },
    },
    {
      sender: '',
      minsAgo: 2_880,
      views: 2_960,
      content: { type: 'text', text: '提醒：本周 Demo Day 报名今晚截止。' },
    },
    {
      sender: '',
      minsAgo: 1_560,
      views: 2_410,
      content: {
        type: 'text',
        text: '本月社区通讯已发出，没收到的检查一下垃圾邮件。',
      },
    },
    {
      sender: '',
      minsAgo: 480,
      views: 1_830,
      content: {
        type: 'text',
        text: '设计评审时间调整到周四 20:00，详见设计评审群。',
      },
    },
    {
      sender: '',
      minsAgo: 180,
      views: 1_620,
      content: {
        type: 'text',
        text: '维护通知：本周四 10:00–10:15 服务维护，社区站点可能短暂不可用。',
      },
    },
  ],

  // Release notes channel: also one-way, with an edited post and a pinned index.
  'chat-releases': [
    {
      sender: '',
      minsAgo: 43_200,
      views: 4_120,
      content: {
        type: 'text',
        text: 'v0.9.0 发布：新的目录搜索与更快的启动速度。',
      },
    },
    {
      sender: '',
      minsAgo: 34_560,
      views: 3_984,
      content: {
        type: 'text',
        text: 'v0.9.1 修复了签名校验在部分 Node 版本下的问题。',
      },
    },
    {
      sender: '',
      minsAgo: 25_920,
      editedMinsAgo: 25_000,
      views: 4_410,
      content: {
        type: 'text',
        text: 'v0.10.0 发布：支持多节点目录聚合。',
      },
    },
    {
      sender: '',
      minsAgo: 20_160,
      views: 3_870,
      content: {
        type: 'link',
        url: 'https://github.com/indie-dev/commons/releases/tag/v0.10.1',
        title: 'v0.10.1 Release Notes',
        site: 'GitHub',
        description: '修复与文档更新。',
        emoji: '🐙',
      },
    },
    {
      sender: '',
      minsAgo: 12_960,
      views: 4_022,
      reactions: [{ emoji: '🚀', count: 18, mine: true }],
      content: {
        type: 'text',
        text: 'v0.11.0 发布：面板支持社区频道与收藏夹。',
      },
    },
    {
      sender: '',
      minsAgo: 7_200,
      views: 3_650,
      content: {
        type: 'photo',
        media: [photo('m-r6-1', MINT, '🖼️', '新版能力目录')],
        caption: '本周更新截图：新的能力目录页。',
      },
    },
    {
      sender: '',
      minsAgo: 4_320,
      views: 2_760,
      content: { type: 'text', text: 'v0.11.1 修复：长消息中的链接预览。' },
    },
    {
      sender: '',
      minsAgo: 2_880,
      views: 3_150,
      pinned: true,
      content: {
        type: 'text',
        text: 'v0.11.2 已发布：面板性能优化与若干修复。更新日志：https://indie.dev/changelog',
      },
    },
  ],

  // Direct chat with an online peer: voice, photos, a reply and a quiz. The
  // newest two rows are unread.
  'chat-dm-tang': [
    {
      sender: 'u-tangguo',
      minsAgo: 7_200,
      content: {
        type: 'text',
        text: '在吗？Demo Day 的物料你那边准备得怎么样了？',
      },
    },
    {
      sender: 'me',
      minsAgo: 7_100,
      delivery: 'read',
      content: {
        type: 'text',
        text: '在，海报搞定了，就差一段 30 秒的介绍。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 7_050,
      content: { type: 'text', text: '介绍我帮你剪，先把录屏发我。' },
    },
    {
      sender: 'me',
      minsAgo: 5_760,
      delivery: 'read',
      content: {
        type: 'file',
        name: 'demo-day-teaser.mov',
        sizeBytes: 18_874_368,
        ext: 'mov',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 5_700,
      content: { type: 'voice', durationSec: 12, waveform: WAVE_STORY },
    },
    {
      sender: 'me',
      minsAgo: 5_600,
      replyIndex: 4,
      delivery: 'read',
      content: {
        type: 'text',
        text: '你这条语音比我的录屏有感染力。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 4_320,
      content: {
        type: 'photo',
        media: [
          photo('m-t7-1', CANDY, '🖨️', '打印物料 A'),
          photo('m-t7-2', SUNSET, '🖨️', '打印物料 B'),
        ],
        caption: '物料打印好了，颜色有点偏。',
      },
    },
    {
      sender: 'me',
      minsAgo: 4_200,
      delivery: 'read',
      content: {
        type: 'text',
        text: '能接受，现场灯光下反而更稳。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 4_100,
      content: { type: 'sticker', emoji: '🥳', label: '搞定' },
    },
    {
      sender: 'me',
      minsAgo: 2_880,
      replyIndex: 6,
      delivery: 'read',
      content: {
        type: 'text',
        text: '打印店你找的哪家？我下次也去。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 2_800,
      content: { type: 'text', text: '楼下那家，报社区名字打八折。' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 2_700,
      content: { type: 'poll', pollId: POLL_IDS.posterSize },
    },
    {
      sender: 'me',
      minsAgo: 2_600,
      delivery: 'read',
      content: { type: 'text', text: '选 B，上次踩过 A 的坑。' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 1_560,
      content: {
        type: 'text',
        text: '对了，明天下午三点彩排，你能到吗？',
      },
    },
    {
      sender: 'me',
      minsAgo: 1_500,
      delivery: 'read',
      content: { type: 'text', text: '能，我两点半到。' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 1_440,
      content: { type: 'text', text: '彩排很顺利，就等明天了。' },
    },
    {
      sender: 'me',
      minsAgo: 1_200,
      delivery: 'read',
      content: {
        type: 'text',
        text: '刚把灯光方案发群里了，你看一眼。',
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 480,
      content: { type: 'text', text: '看到了，挺好的。' },
    },
    {
      sender: 'me',
      minsAgo: 300,
      delivery: 'read',
      content: { type: 'text', text: '明天见 🎉' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 40,
      content: {
        type: 'audio',
        title: '现场伴奏 demo',
        performer: '唐果',
        durationSec: 38,
      },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 2,
      content: { type: 'text', text: '对了，明天记得带转接头。' },
    },
    {
      sender: 'u-tangguo',
      minsAgo: 0.2,
      content: { type: 'text', text: '睡啦，明天聊。' },
    },
  ],

  // Direct chat with a peer who is offline but recently seen.
  'chat-dm-kai': [
    {
      sender: 'u-kai',
      minsAgo: 4_320,
      content: {
        type: 'text',
        text: '上次说的读书笔记 App，我把 demo 做出来了。',
      },
    },
    {
      sender: 'me',
      minsAgo: 4_200,
      delivery: 'read',
      content: { type: 'text', text: '这么快！发我个 TestFlight。' },
    },
    {
      sender: 'u-kai',
      minsAgo: 4_100,
      content: { type: 'text', text: '邀请发邮箱了，注意查收。' },
    },
    {
      sender: 'me',
      minsAgo: 2_880,
      delivery: 'read',
      content: {
        type: 'text',
        text: '试了一下，划线同步很顺。`iCloud` 冲突处理怎么做的？',
      },
    },
    {
      sender: 'u-kai',
      minsAgo: 2_800,
      content: { type: 'text', text: '用 CRDT，冲突基本不用管。' },
    },
    {
      sender: 'u-kai',
      minsAgo: 1_500,
      content: { type: 'text', text: '小建议：底部 tab 可以再收一个。' },
    },
    {
      sender: 'me',
      minsAgo: 1_440,
      delivery: 'read',
      content: { type: 'text', text: '收到，我改完发你。' },
    },
    {
      sender: 'u-kai',
      minsAgo: 120,
      content: {
        type: 'photo',
        media: [photo('m-k8-1', SKY, '📱', '新版截图')],
        caption: '新版截图，好看多了。',
      },
    },
    {
      sender: 'me',
      minsAgo: 40,
      delivery: 'delivered',
      content: { type: 'text', text: '牛，我今晚下下来看。' },
    },
  ],

  // Direct chat with an illustrator: sticker, contact card and a location.
  'chat-dm-xiaoman': [
    {
      sender: 'u-xiaoman',
      minsAgo: 8_640,
      content: {
        type: 'text',
        text: '群公告的插画我画完了，发你看看。',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 8_600,
      content: {
        type: 'photo',
        media: [photo('m-x2-1', PINK, '🖌️', '公告插画草稿')],
        caption: '草稿，还没勾线。',
      },
    },
    {
      sender: 'me',
      minsAgo: 8_500,
      delivery: 'read',
      content: { type: 'text', text: '可爱！颜色和面板很搭。' },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 7_200,
      content: {
        type: 'text',
        text: '下一步想画一套表情包，有什么建议吗？',
      },
    },
    {
      sender: 'me',
      minsAgo: 7_100,
      delivery: 'read',
      content: { type: 'text', text: '先做 8 个高频情绪，别贪多。' },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 5_760,
      content: { type: 'sticker', emoji: '🐣', label: '冲' },
    },
    {
      sender: 'me',
      minsAgo: 4_320,
      delivery: 'read',
      content: {
        type: 'contact',
        userId: 'u-shenyi',
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 4_200,
      content: {
        type: 'location',
        title: '梧桐市集',
        address: '上海市徐汇区永嘉路 118 号',
        gradient: MINT,
      },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 2_880,
      content: { type: 'text', text: '表情包第一版上架了！' },
    },
    {
      sender: 'me',
      minsAgo: 2_800,
      delivery: 'read',
      content: { type: 'text', text: '恭喜！回头群里帮你发一下。' },
    },
    {
      sender: 'u-xiaoman',
      minsAgo: 480,
      content: {
        type: 'text',
        text: '对了，下周的海报想换个插画风格。',
      },
    },
    {
      sender: 'me',
      minsAgo: 360,
      delivery: 'sent',
      content: { type: 'text', text: '可以，你把参考发我。' },
    },
  ],

  // Bot chat used as a command palette: user commands, bot answers, one file.
  'chat-bot': [
    {
      sender: 'me',
      minsAgo: 43_200,
      delivery: 'read',
      content: { type: 'text', text: '/start' },
    },
    {
      sender: 'u-commons',
      minsAgo: 43_190,
      content: {
        type: 'text',
        text: '你好，我是 **Commons 助手**。可以帮你查询能力目录、管理授权、发起调用。发送 /help 看命令。',
      },
    },
    {
      sender: 'me',
      minsAgo: 36_000,
      delivery: 'read',
      content: { type: 'text', text: '/help' },
    },
    {
      sender: 'u-commons',
      minsAgo: 35_990,
      content: {
        type: 'text',
        text: '可用命令：\n/catalog — 查看节点能力\n/status — 本机状态\n/invoke — 调用能力\n/grants — 授权列表\n/settings — 通知设置',
      },
    },
    {
      sender: 'me',
      minsAgo: 10_080,
      delivery: 'read',
      content: { type: 'text', text: '/status' },
    },
    {
      sender: 'u-commons',
      minsAgo: 10_070,
      content: {
        type: 'text',
        text: '本机在线 · subject `node:local-a` · 已启用工具 3 个 · 最近一次调用 42ms。',
      },
    },
    {
      sender: 'me',
      minsAgo: 2_880,
      delivery: 'read',
      content: { type: 'text', text: '/catalog echo.echo' },
    },
    {
      sender: 'u-commons',
      minsAgo: 2_870,
      content: {
        type: 'text',
        text: '找到能力 **echo.echo**（peer-b）：回显消息并返回调用者身份。是否启用？',
      },
    },
    {
      sender: 'me',
      minsAgo: 1_500,
      delivery: 'read',
      content: { type: 'text', text: '/invoke echo.echo {"message":"ping"}' },
    },
    {
      sender: 'u-commons',
      minsAgo: 1_490,
      content: {
        type: 'text',
        text: '调用成功 · 42ms · requestId `req-7f3a` · 输出：`{"echo":{"message":"ping"}}`',
      },
    },
    {
      sender: 'u-commons',
      minsAgo: 120,
      content: {
        type: 'file',
        name: 'commons-report.json',
        sizeBytes: 2_048,
        ext: 'json',
      },
    },
    {
      sender: 'u-commons',
      minsAgo: 60,
      content: {
        type: 'text',
        text: '本周使用小结已生成：调用 12 次，成功率 100%。发送 /report 可导出原文件。',
      },
    },
  ],

  // Saved messages: the signed-in account is both sides; no peer, no unread.
  'chat-saved': [
    {
      sender: 'me',
      minsAgo: 28_800,
      content: {
        type: 'text',
        text: '**灵感**：把常用能力 pin 到聊天列表顶部。',
      },
    },
    {
      sender: 'me',
      minsAgo: 25_920,
      content: {
        type: 'link',
        url: 'https://indie.dev/posts/building-in-public',
        title: 'Building in Public 的 5 个误区',
        site: 'indie.dev',
        description: '写给刚开始公开构建的人。',
        emoji: '📝',
      },
    },
    {
      sender: 'me',
      minsAgo: 17_280,
      content: {
        type: 'photo',
        media: [
          photo('m-s3-1', SUNSET, '🎨', '配色参考 1/4'),
          photo('m-s3-2', MINT, '🎨', '配色参考 2/4'),
          photo('m-s3-3', OCEAN, '🎨', '配色参考 3/4'),
          photo('m-s3-4', LAVENDER, '🎨', '配色参考 4/4'),
        ],
        caption: '配色参考，之后做落地页可以用。',
      },
    },
    {
      sender: 'me',
      minsAgo: 12_960,
      content: {
        type: 'file',
        name: 'pricing-model.xlsx',
        sizeBytes: 45_056,
        ext: 'xlsx',
      },
    },
    {
      sender: 'me',
      minsAgo: 5_760,
      content: {
        type: 'audio',
        title: '播客：独立开发的第一年',
        performer: '社区电台',
        durationSec: 1_320,
      },
    },
    {
      sender: 'me',
      minsAgo: 1_440,
      content: {
        type: 'text',
        text: '下周要做的：① 更新落地页 ② 重写定价页 ③ 发一封 Newsletter',
      },
    },
  ],

  // The second community's single chat, so multi-community layouts have data.
  'chat-ai': [
    {
      sender: '',
      minsAgo: 10_080,
      content: { type: 'service', text: 'Ada Chen 创建了群组「AI 工具观察」', emoji: '🤖' },
    },
    {
      sender: 'u-ada',
      minsAgo: 10_070,
      content: {
        type: 'text',
        text: '这个群只做一件事：记录 AI 工具的真实体验和踩坑。',
      },
    },
    {
      sender: 'u-hanna',
      minsAgo: 4_320,
      content: {
        type: 'text',
        text: '写了篇对比：`Claude` / `GPT` / `Gemini` 在长文档摘要上的差异，晚点发博客。',
      },
    },
    {
      sender: 'u-muyan',
      minsAgo: 2_880,
      content: { type: 'text', text: '试了下语音转写，中文标点还是不稳。' },
    },
    {
      sender: 'u-kai',
      minsAgo: 2_800,
      replyIndex: 3,
      content: {
        type: 'text',
        text: '__先分段再转__ 会好一点，别超过 2 分钟一段。',
      },
    },
    {
      sender: 'u-ada',
      minsAgo: 1_440,
      content: {
        type: 'text',
        text: '本周五线上分享：AI 辅助写代码的真实体验。',
      },
    },
  ],
};

/** Resolve the seeds into domain messages, oldest first. */
export function buildMessages(now: number): Record<string, ImMessage[]> {
  const messages: Record<string, ImMessage[]> = {};
  for (const [chatId, seeds] of Object.entries(SEEDS)) {
    messages[chatId] = seeds.map((seed, index) => ({
      id: `m-${chatId}-${index + 1}`,
      chatId,
      senderId: seed.sender,
      createdAt: minutesAgoIso(now, seed.minsAgo),
      content: seed.content,
      ...(seed.editedMinsAgo === undefined
        ? {}
        : { editedAt: minutesAgoIso(now, seed.editedMinsAgo) }),
      ...(seed.replyIndex === undefined ? {} : { replyToId: `m-${chatId}-${seed.replyIndex + 1}` }),
      ...(seed.forwardedFrom === undefined ? {} : { forwardedFrom: seed.forwardedFrom }),
      ...(seed.reactions === undefined ? {} : { reactions: seed.reactions }),
      ...(seed.views === undefined ? {} : { views: seed.views }),
      ...(seed.delivery === undefined ? {} : { delivery: seed.delivery }),
      ...(seed.pinned === true ? { pinned: true } : {}),
      ...(seed.replies === undefined ? {} : { replies: seed.replies }),
    }));
  }
  return messages;
}
