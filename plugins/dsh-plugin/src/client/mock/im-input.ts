import { z } from 'zod';
import type { ImCommand, ImDiscoveryCommand } from '../im/commands.js';

const id = z.string().min(1).max(160);
const ids = z.array(id).min(1);
const text = z.string().trim().min(1);
const title = z.string().trim().min(1).max(80);
const description = z.string().trim().max(200);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const kind = z.enum(['group', 'channel']);
const roomDetails = { title, description, color, kind };
const gradient = z.tuple([color, color]);
const number = z.number().nonnegative();
const media = z.object({
  id,
  kind: z.enum(['photo', 'video']),
  gradient,
  emoji: z.string().optional(),
  label: z.string().optional(),
  width: number.optional(),
  height: number.optional(),
  durationSec: number.optional(),
});
const link = z.object({
  url: z.url({ protocol: /^https?$/ }),
  title: z.string(),
  site: z.string(),
  description: z.string().optional(),
  emoji: z.string().optional(),
});
const content = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().trim(), preview: link.optional() }),
  z.object({
    type: z.literal('photo'),
    media: z.array(media).min(1),
    caption: z.string().optional(),
  }),
  z.object({
    type: z.literal('video'),
    media,
    durationSec: number,
    caption: z.string().optional(),
  }),
  z.object({ type: z.literal('voice'), durationSec: number, waveform: z.array(number) }),
  z.object({
    type: z.literal('audio'),
    title,
    performer: z.string().optional(),
    durationSec: number,
  }),
  z.object({ type: z.literal('file'), name: z.string(), sizeBytes: number, ext: z.string() }),
  z.object({ type: z.enum(['sticker', 'gif']), emoji: z.string(), label: z.string().optional() }),
  z.object({ type: z.literal('poll'), pollId: id }),
  link.extend({ type: z.literal('link') }),
  z.object({ type: z.literal('location'), title: z.string(), address: z.string(), gradient }),
  z.object({ type: z.literal('contact'), userId: id }),
]);
const poll = z.object({
  id,
  question: text,
  options: z
    .array(z.object({ id, text, votes: z.literal(0) }))
    .min(2)
    .max(10),
  multiple: z.boolean(),
  anonymous: z.boolean(),
  quiz: z.boolean(),
  correctOptionId: id.optional(),
  myVotes: z.tuple([]),
});

const personal = z.discriminatedUnion('operation', [
  z.object({ operation: z.enum(['pin', 'mute', 'archive']), value: z.boolean() }),
  z.object({ operation: z.enum(['hide', 'clear', 'mark-read', 'mark-unread']) }),
  z.object({ operation: z.literal('read'), messageId: id }),
  z.object({ operation: z.literal('hide-messages'), messageIds: ids }),
]);
const room = z.object({ chatId: id });
const is = <T extends string>(action: T) => z.literal(action);
const address = z.string().trim().min(1).max(2_048);

const discoveryCommands = z.discriminatedUnion('action', [
  z.object({ action: is('im.discovery.browse-site'), address }),
  z.object({
    action: is('im.discovery.preview-community'),
    url: address,
    fromDirectory: z.boolean(),
  }),
  z.object({
    action: is('im.discovery.sign-in'),
    origin: address,
    mode: z.enum(['create', 'existing']),
  }),
  z.object({ action: is('im.discovery.join'), previewId: id }),
  z.object({
    action: z.enum([
      'im.discovery.preview-source',
      'im.discovery.subscribe',
      'im.discovery.refresh-source',
      'im.discovery.remove-source',
    ]),
    url: address,
  }),
]);

const commands = z.discriminatedUnion('action', [
  z.object({ action: is('im.community.create'), packageId: id, title, description, color }),
  z.object({ action: z.enum(['im.community.join', 'im.community.leave']), communityId: id }),
  z.object({
    action: is('im.channel.create'),
    packageId: id,
    communityId: id.optional(),
    isPublic: z.boolean(),
    ...roomDetails,
  }),
  room.extend({ action: is('im.channel.update'), ...roomDetails }),
  room.extend({ action: is('im.channel.move'), communityId: id.nullable() }),
  room.extend({ action: is('im.channel.archive'), archived: z.boolean() }),
  room.extend({ action: is('im.channel.delete') }),
  room.extend({ action: is('im.channel.slowmode'), seconds: z.number().int().nonnegative() }),
  room.extend({ action: z.enum(['im.members.join', 'im.members.leave']) }),
  room.extend({
    action: z.enum(['im.members.add', 'im.members.remove', 'im.members.ban']),
    userId: id,
  }),
  room.extend({ action: is('im.members.role'), userId: id, role: z.enum(['admin', 'member']) }),
  room.extend({
    action: is('im.messages.send'),
    content,
    replyToId: id.optional(),
    poll: poll.optional(),
  }),
  room.extend({ action: is('im.messages.edit'), messageId: id, text }),
  room.extend({
    action: is('im.messages.react'),
    messageId: id,
    emoji: z.string().min(1).max(24),
    selected: z.boolean(),
  }),
  room.extend({
    action: is('im.messages.vote'),
    messageId: id,
    choices: z.array(z.number().int().nonnegative()).max(10),
  }),
  room.extend({
    action: is('im.messages.poll'),
    poll: z.object({
      question: text,
      options: z.array(text).min(2).max(10),
      multiple: z.boolean(),
      anonymous: z.boolean(),
    }),
  }),
  room.extend({ action: is('im.messages.forward'), fromChatId: id, messageIds: ids }),
  room.extend({ action: is('im.messages.announce'), text }),
  room.extend({ action: is('im.messages.pin'), messageId: id.nullable() }),
  room.extend({ action: is('im.messages.delete'), messageIds: ids }),
  room.extend({ action: is('im.messages.clear') }),
]);

function parseDiscoveryCommand(input: unknown): ImDiscoveryCommand | null {
  const result = discoveryCommands.safeParse(input);
  return result.success ? result.data : null;
}

export function isDiscoveryCommand(command: ImCommand): command is ImDiscoveryCommand {
  return command.action.startsWith('im.discovery.');
}

export function parseImCommand(input: unknown): ImCommand | null {
  if (
    input !== null &&
    typeof input === 'object' &&
    'action' in input &&
    input.action === 'im.personal.update'
  ) {
    const target = room.safeParse(input);
    const change = personal.safeParse(input);
    return target.success && change.success
      ? { action: 'im.personal.update', ...target.data, ...change.data }
      : null;
  }
  const result = commands.safeParse(input);
  return result.success ? result.data : parseDiscoveryCommand(input);
}
