import {
  communityAttachmentKindSchema,
  communityIdSchema as id,
  communityKindSchema,
  communityNameSchema,
  communitySecretSchema,
  communitySlugSchema as slug,
  COMMUNITY_VERSION,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';

export const receiptSchema = z.union([
  z.object({ ok: z.literal(true), id: id.optional() }),
  z.object({ state: z.literal('pending'), operationId: id }),
]);
const time = z.iso.datetime();
const version = z.number().int().positive();
const count = z.number().int().nonnegative();
const label = z.string().max(200);
export const role = z.enum(['owner', 'admin', 'member']);
const packageState = z.enum(['active', 'paused', 'retired']);

export const signedCard = z.object({ card: z.unknown(), signature: z.string().max(16_384) });
export const directory = z.object({
  version: z.literal(COMMUNITY_VERSION),
  entries: z.array(signedCard).max(100),
  next: slug.optional(),
});
export const account = z.object({
  id,
  displayName: communityNameSchema,
  hasAvatar: z.boolean().optional(),
});
export const pack = z.object({
  id,
  title: label,
  state: packageState,
  version,
  scopes: z.array(z.enum(['create', 'rooms', 'communities'])).max(3),
  canCreate: z.boolean(),
  owner: z.boolean(),
});
export const space = z.object({
  id,
  packageId: id,
  title: communityNameSchema,
  slug,
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  description: z.string().max(2_000),
  role,
  version,
  listed: z.boolean(),
  joinPolicy: z.enum(['open', 'invite']),
  packageState,
  memberCount: count.optional(),
  canManage: z.boolean().optional(),
  canManageRooms: z.boolean().optional(),
});
export const attachment = z.object({
  id,
  name: label,
  kind: communityAttachmentKindSchema,
  contentType: z.string().max(128),
  size: count,
});
export const message = z.object({
  id,
  text: z.string().max(8_000).nullable(),
  authorId: id.nullable(),
  authorName: communityNameSchema.nullish(),
  announcement: z.boolean(),
  forwarded: z.boolean(),
  replyToId: id.nullable(),
  createdAt: time,
  editedAt: time.nullable(),
  attachments: z.array(attachment).max(4),
  reactions: z
    .array(z.object({ emoji: z.string().max(12), count, mine: z.boolean() }))
    .max(8)
    .optional(),
  poll: z
    .object({
      question: z.string().max(240),
      options: z
        .array(
          z.object({
            id: z.string().regex(/^[0-7]$/),
            text: z.string().max(120),
            votes: count,
          }),
        )
        .min(2)
        .max(8),
      multiple: z.boolean(),
      anonymous: z.boolean(),
      closed: z.boolean(),
      myVotes: z.array(z.string().regex(/^[0-7]$/)).max(8),
    })
    .optional(),
});
const roomBase = z.object({
  id,
  title: communityNameSchema,
  kind: communityKindSchema,
  communityId: id.nullable(),
  canJoin: z.boolean(),
});
export const room = z.discriminatedUnion('joined', [
  roomBase.extend({ joined: z.literal(false) }),
  roomBase.extend({
    joined: z.literal(true),
    packageId: id,
    role,
    state: z.enum(['active', 'archived']),
    description: z.string().max(2_000),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    version,
    hasAvatar: z.boolean().optional(),
    avatarVersion: count.optional(),
    slowSeconds: count,
    pinnedMessageId: id.nullable(),
    unreadCount: count,
    memberCount: count.optional(),
    latestMessage: message.optional(),
    personal: z.object({
      pinned: z.boolean(),
      muted: z.boolean(),
      archived: z.boolean(),
      hidden: z.boolean(),
      manuallyUnread: z.boolean().optional(),
    }),
    allowedActions: z.object({
      send: z.boolean(),
      announce: z.boolean(),
      manage: z.boolean(),
      role: z.boolean(),
      leave: z.boolean(),
    }),
  }),
]);
export function page<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item).max(100), next: z.string().max(90).optional() });
}
export const snapshot = z.object({
  version: z.literal(COMMUNITY_VERSION),
  account,
  sessionId: id,
  operatorValid: z.boolean(),
  features: z.object({
    media: z.boolean(),
    interactions: z.boolean().optional(),
    memberDirectory: z.boolean().optional(),
    anchoredHistory: z.boolean().optional(),
    governance: z.boolean().optional(),
  }),
  packages: page(pack),
  communities: page(space),
  rooms: page(room),
});
export const audit = z.object({
  actorId: id,
  actorName: communityNameSchema.optional(),
  operationId: id.nullable(),
  packageId: id,
  communityId: id.nullable(),
  roomId: id.nullable(),
  action: z.string().max(80),
  title: label,
  createdAt: time,
});
export const member = account.extend({ role });
export const memberProfile = page(id).extend({ member: account });
export const device = z.object({
  deviceCode: communitySecretSchema,
  userCode: z.string().regex(/^[2-9A-HJ-NP-Z]{8}$/),
  verificationUri: z.string().max(2_048),
  expiresIn: z.number().int().min(1).max(600),
  interval: z.number().int().min(1).max(60),
});
export const session = z.object({
  accessToken: communitySecretSchema,
  refreshToken: communitySecretSchema,
  accountId: id,
  sessionId: id,
  expiresAt: time,
});
export const operator = z.object({ operatorToken: communitySecretSchema, expiresAt: time });
export const deviceList = z
  .array(z.object({ id, label, createdAt: time, current: z.boolean() }))
  .max(100);
export const credentials = z
  .array(z.object({ id: z.string().min(1).max(2048), createdAt: time }))
  .max(100);
export const invites = page(
  z.object({ id, expiresAt: time, remaining: count, revokedAt: time.nullable() }),
);
export const upload = z.object({
  uploadId: id,
  partSize: z
    .number()
    .int()
    .min(1)
    .max(512 * 1024),
  partCount: count,
  expiresAt: time,
  ready: z.boolean(),
});
export const media = z.object({ mediaId: id });
export const ok = z.object({ ok: z.literal(true) });
export const indexEntry = z.object({
  url: z.string().max(2048),
  title: communityNameSchema.optional(),
  note: z.string().max(500).optional(),
  tags: z.array(z.string().trim().min(1).max(48)).max(12).optional(),
});
export const index = z.object({
  schemaVersion: z.literal('dsh.community-index/1'),
  title: communityNameSchema,
  communities: z.array(indexEntry).max(200),
});
export type DeviceMode = 'create' | 'existing' | 'operate' | 'add-passkey' | 'recover';
export type AccountSession = z.infer<typeof session>;
export type OperatorSession = z.infer<typeof operator>;
export type SiteSnapshot = z.infer<typeof snapshot>;
export type Room = z.infer<typeof room>;
export type Message = z.infer<typeof message>;
export type Member = z.infer<typeof member>;
export type Audit = z.infer<typeof audit>;
