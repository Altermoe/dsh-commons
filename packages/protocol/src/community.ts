import { z } from 'zod';
import {
  nodeIdFromPublicKey,
  nodeIdSchema,
  verifyCanonical,
  type Ed25519PublicJwk,
} from './signing.js';

export const COMMUNITY_VERSION = 'dsh.community/1';
export const communityIdSchema = z.uuid().toLowerCase();
export const communitySlugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const communitySecretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const communityDigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const isCommunityText = (value: string) =>
  !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value);
export const communityNameSchema = z.string().trim().min(1).max(120).refine(isCommunityText);
export const communityPackageBootstrapPath = '/v1/community/admin/packages/bootstrap';
export const communityPackageBootstrapSchema = z.strictObject({
  key: z.string().min(1).max(120).refine(isCommunityText),
  title: communityNameSchema,
  ownerAccountId: communityIdSchema,
});
export const communityPackageBootstrapResultSchema = z.object({ packageId: communityIdSchema });
export const communityAdminSpacesPath = '/v1/community/admin/communities';
export const communityAdminSearchSchema = z.strictObject({
  q: z.string().trim().max(120).refine(isCommunityText).optional(),
  cursor: communityIdSchema.optional(),
});
export const communityAdminGrantSchema = z.strictObject({ accountId: communityIdSchema });
export const communityAdminSpacesSchema = z.object({
  items: z.array(z.object({ id: communityIdSchema, title: communityNameSchema })),
  next: communityIdSchema.optional(),
});
export const communityAdminMemberSchema = z.object({
  id: communityIdSchema,
  displayName: communityNameSchema,
  role: z.enum(['owner', 'admin', 'member']),
  canManage: z.boolean(),
});
export const communityAdminMembersSchema = z.object({
  items: z.array(communityAdminMemberSchema),
  next: communityIdSchema.optional(),
});

export type CommunityAdminSearch = z.infer<typeof communityAdminSearchSchema>;
export type CommunityAdminSpaces = z.infer<typeof communityAdminSpacesSchema>;
export type CommunityAdminMember = z.infer<typeof communityAdminMemberSchema>;
export type CommunityAdminMembers = z.infer<typeof communityAdminMembersSchema>;
export const communityKindSchema = z.enum(['group', 'channel']);
export const communityAttachmentKindSchema = z.enum(['image', 'audio', 'video', 'file']);

export function isCommunityOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      value === url.origin &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

const spacePolicy = {
  listed: z.boolean(),
  joinPolicy: z.enum(['open', 'invite']),
};

export const communityCardSchema = z.strictObject({
  version: z.literal(COMMUNITY_VERSION),
  nodeId: nodeIdSchema,
  communityId: communityIdSchema,
  origin: z.string().refine(isCommunityOrigin),
  slug: communitySlugSchema,
  title: communityNameSchema,
  description: z.string().max(2_000).refine(isCommunityText),
  ...spacePolicy,
  expiresAt: z.iso.datetime(),
});

export type CommunityCard = z.infer<typeof communityCardSchema>;

export async function verifyCommunityCard(
  input: { card: unknown; signature: string },
  expected: { origin: string; nodeId: string; publicKey: Ed25519PublicJwk; now?: number },
): Promise<CommunityCard | null> {
  const parsed = communityCardSchema.safeParse(input.card);
  if (!parsed.success) return null;
  const card = parsed.data;
  if (
    card.origin !== expected.origin ||
    card.nodeId !== expected.nodeId ||
    nodeIdFromPublicKey(expected.publicKey) !== expected.nodeId ||
    Date.parse(card.expiresAt) <= (expected.now ?? Date.now())
  ) {
    return null;
  }
  const proof = await verifyCanonical(input.card, input.signature, expected.publicKey);
  return proof.ok ? card : null;
}

const id = communityIdSchema;
const room = { chatId: id };
const space = { communityId: id };
const version = { expectedVersion: z.number().int().positive() };
const roomVersion = { ...room, ...version };
const spaceVersion = { ...space, ...version };
const named = {
  title: communityNameSchema,
  description: z.string().max(2_000).refine(isCommunityText).default(''),
  color: z
    .string()
    .regex(/^#[A-Fa-f0-9]{6}$/)
    .default('#5865f2'),
};
const roomDetails = { ...named, kind: communityKindSchema };
const text = z.string().trim().min(1).max(8_000).refine(isCommunityText);
const messageIds = z
  .array(id)
  .min(1)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length);
const mediaIds = z
  .array(id)
  .max(4)
  .refine((ids) => new Set(ids).size === ids.length);
const when = z.iso.datetime();

const governanceText = z.string().trim().min(1).max(1_000).refine(isCommunityText);
const governanceImage = z.string().min(1).max(98_304);
const avatarVersion = z.number().int().nonnegative();
const governanceVote = z.enum(['yes', 'no']).nullable();

export const communityGovernanceRuleSchema = z.object({
  version: z.number().int().positive(),
  text: governanceText,
});
const governanceAgent = z.object({ name: communityNameSchema });
export const communityGovernanceAgentGrantSchema = z.object({
  agent: governanceAgent.optional(),
  token: communitySecretSchema.optional(),
});
export const communityGovernanceProposalSchema = z.object({
  id,
  text: governanceText,
  authorId: id,
  status: z.enum([
    'voting',
    'rejected',
    'pending',
    'approved',
    'denied',
    'applied',
    'restored',
    'superseded',
    'expired',
    'invalidated',
  ]),
  yes: z.number().int().nonnegative(),
  no: z.number().int().nonnegative(),
  eligible: z.number().int().positive(),
  canVote: z.boolean(),
  myVote: governanceVote,
  closesAt: when,
  restoreAt: when,
  ruleVersion: z.number().int().positive(),
  reason: governanceText.optional(),
  receipt: governanceText.optional(),
});
export const communityGovernanceSchema = z.object({
  rule: communityGovernanceRuleSchema.optional(),
  agent: governanceAgent.optional(),
  writeBlockedBy: z.enum(['archived', 'inactive-package']).optional(),
  proposals: z.array(communityGovernanceProposalSchema),
});
export const communityGovernanceDetailSchema = z.object({
  proposal: communityGovernanceProposalSchema,
  candidateImage: governanceImage,
  originalImage: governanceImage.nullable(),
});
export const communityRoomAvatarSchema = z.object({
  version: avatarVersion,
  image: governanceImage.nullable(),
});
export const communityGovernanceRuleWriteSchema = z.strictObject({
  text: governanceText.nullable(),
});
export const communityGovernanceAgentWriteSchema = z.strictObject({
  name: communityNameSchema.nullable(),
});
export const communityRoomAvatarWriteSchema = z.strictObject({
  expectedVersion: avatarVersion,
  image: governanceImage.nullable(),
});
export const communityGovernanceProposalWriteSchema = z.strictObject({
  id,
  text: governanceText,
  image: governanceImage,
  closesAt: when,
  restoreAt: when,
});
export const communityGovernanceVoteWriteSchema = z.strictObject({ vote: governanceVote });
export const communityGovernanceDecisionWriteSchema = z.strictObject({
  decision: z.enum(['approve', 'deny']),
  reason: governanceText,
});
export const communityGovernanceTaskSchema = z.object({
  proposalId: id,
  roomId: id,
  status: z.enum(['pending', 'approved']),
  text: governanceText,
  rule: communityGovernanceRuleSchema,
  candidateImage: governanceImage,
  closesAt: when,
  restoreAt: when,
});

export type CommunityGovernance = z.infer<typeof communityGovernanceSchema>;
export type CommunityGovernanceProposal = z.infer<typeof communityGovernanceProposalSchema>;
export type CommunityGovernanceDetail = z.infer<typeof communityGovernanceDetailSchema>;
export type CommunityRoomAvatar = z.infer<typeof communityRoomAvatarSchema>;
export type CommunityGovernanceAgentGrant = z.infer<typeof communityGovernanceAgentGrantSchema>;
export type CommunityGovernanceProposalWrite = z.infer<
  typeof communityGovernanceProposalWriteSchema
>;
export type CommunityGovernanceDecisionWrite = z.infer<
  typeof communityGovernanceDecisionWriteSchema
>;
export type CommunityGovernanceTask = z.infer<typeof communityGovernanceTaskSchema>;

export const communityReactions = ['👍', '❤️', '😂', '🔥', '😮', '🥴'] as const;
export const communityPollSchema = z.strictObject({
  question: z.string().trim().min(1).max(240).refine(isCommunityText),
  options: z
    .array(z.string().trim().min(1).max(120).refine(isCommunityText))
    .min(2)
    .max(8)
    .refine((options) => new Set(options).size === options.length),
  multiple: z.boolean(),
  anonymous: z.boolean(),
});
export type CommunityPoll = z.infer<typeof communityPollSchema>;

export const communityCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('im.package.delegate'),
    packageId: id,
    userId: id,
    scopes: z
      .array(z.enum(['create', 'communities', 'rooms']))
      .min(1)
      .max(3),
    expiresAt: when,
  }),
  z.strictObject({ action: z.literal('im.package.revoke'), packageId: id, userId: id }),
  z.strictObject({
    action: z.literal('im.package.transfer'),
    packageId: id,
    userId: id,
    ...version,
  }),
  z.strictObject({
    action: z.literal('im.package.state'),
    packageId: id,
    ...version,
    state: z.enum(['active', 'paused', 'retired']),
  }),
  z.strictObject({
    action: z.literal('im.community.create'),
    packageId: id,
    slug: communitySlugSchema,
    ...named,
  }),
  z.strictObject({ action: z.literal('im.community.policy'), ...spaceVersion, ...spacePolicy }),
  z.strictObject({
    action: z.literal('im.community.invite'),
    ...space,
    digest: communityDigestSchema,
    expiresAt: when,
    maxUses: z.number().int().min(1).max(10_000),
  }),
  z.strictObject({ action: z.literal('im.community.revoke-invite'), ...space, inviteId: id }),
  z.strictObject({
    action: z.enum(['im.discovery.join', 'im.community.join']),
    ...space,
    inviteDigest: communityDigestSchema.optional(),
  }),
  z.strictObject({ action: z.literal('im.community.leave'), ...space }),
  z.strictObject({
    action: z.enum(['im.community.ban', 'im.community.remove']),
    ...space,
    userId: id,
  }),
  z.strictObject({
    action: z.literal('im.community.role'),
    ...space,
    userId: id,
    role: z.enum(['admin', 'member']),
  }),
  z.strictObject({
    action: z.literal('im.channel.create'),
    packageId: id,
    communityId: id.optional(),
    ...roomDetails,
    isPublic: z.boolean(),
  }),
  z.strictObject({ action: z.literal('im.channel.update'), ...roomVersion, ...roomDetails }),
  z.strictObject({
    action: z.literal('im.channel.move'),
    ...roomVersion,
    communityId: id.nullable(),
  }),
  z.strictObject({
    action: z.literal('im.channel.archive'),
    ...roomVersion,
    archived: z.boolean(),
  }),
  z.strictObject({ action: z.literal('im.channel.delete'), ...roomVersion }),
  z.strictObject({
    action: z.literal('im.channel.slowmode'),
    ...roomVersion,
    seconds: z.number().int().min(0).max(3_600),
  }),
  z.strictObject({ action: z.enum(['im.members.join', 'im.members.leave']), ...room }),
  z.strictObject({
    action: z.enum(['im.members.add', 'im.members.remove', 'im.members.ban']),
    ...room,
    userId: id,
  }),
  z.strictObject({
    action: z.literal('im.members.role'),
    ...room,
    userId: id,
    role: z.enum(['admin', 'member']),
  }),
  z.strictObject({
    action: z.literal('im.messages.send'),
    ...room,
    text: text.optional(),
    replyToId: id.optional(),
    mediaIds: mediaIds.default([]),
  }),
  z.strictObject({ action: z.literal('im.messages.edit'), ...room, messageId: id, text }),
  z.strictObject({ action: z.literal('im.messages.poll'), ...room, poll: communityPollSchema }),
  z.strictObject({
    action: z.literal('im.messages.react'),
    ...room,
    messageId: id,
    emoji: z.enum(communityReactions),
    selected: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('im.messages.vote'),
    ...room,
    messageId: id,
    choices: z
      .array(z.number().int().min(0).max(7))
      .max(8)
      .refine((choices) => new Set(choices).size === choices.length),
  }),
  z.strictObject({
    action: z.literal('im.messages.forward'),
    ...room,
    fromChatId: id,
    messageIds,
  }),
  z.strictObject({
    action: z.literal('im.messages.announce'),
    ...room,
    text: text.optional(),
    mediaIds: mediaIds.default([]),
  }),
  z.strictObject({
    action: z.literal('im.messages.pin'),
    ...roomVersion,
    messageId: id.nullable(),
  }),
  z.strictObject({ action: z.literal('im.messages.delete'), ...room, messageIds }),
  z.strictObject({ action: z.literal('im.messages.clear'), ...roomVersion }),
  z.strictObject({
    action: z.literal('im.personal.update'),
    ...room,
    change: z.discriminatedUnion('operation', [
      z.strictObject({ operation: z.enum(['pin', 'mute', 'archive']), value: z.boolean() }),
      z.strictObject({ operation: z.enum(['hide', 'clear', 'mark-unread', 'mark-read']) }),
      z.strictObject({ operation: z.literal('hide-messages'), messageIds }),
      z.strictObject({ operation: z.literal('read'), messageId: id }),
    ]),
  }),
]);

export type CommunityCommand = z.infer<typeof communityCommandSchema>;

export type CommunityReceipt =
  | { ok: true; id?: string }
  | { state: 'pending'; operationId: string };
