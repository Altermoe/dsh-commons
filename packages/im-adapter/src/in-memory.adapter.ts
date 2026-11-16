import { ImError } from './errors.js';
import type { ImAdapter, ImChannelRef, ImEvent, ImMessage, ImMessageInput } from './types.js';

interface MemoryChannel {
  members: Set<string>;
  messages: ImMessage[];
}

/** Reference adapter: no network, deterministic ids, used by tests and local dev. */
export class InMemoryImAdapter implements ImAdapter {
  readonly kind = 'memory';
  private readonly channels = new Map<string, MemoryChannel>();
  private sequence = 0;

  constructor(readonly botUserId = '@dsh-bot:local') {}

  async ensureChannel(channelId: string): Promise<ImChannelRef> {
    const channel = this.getOrCreate(channelId);
    channel.members.add(this.botUserId);
    return { id: channelId };
  }

  async joinChannel(channelId: string, userId: string): Promise<void> {
    this.getOrCreate(channelId).members.add(userId);
  }

  async postMessage(channelId: string, message: ImMessageInput): Promise<ImMessage> {
    const channel = this.channels.get(channelId);
    if (!channel) throw new ImError(`channel ${channelId} does not exist`, 'not_found');
    if (!channel.members.has(this.botUserId)) {
      throw new ImError('the bot is not a member of this channel', 'forbidden');
    }
    this.sequence += 1;
    const posted: ImMessage = {
      id: `$memory-${this.sequence}`,
      channelId,
      senderId: this.botUserId,
      body: message.body,
      format: message.format ?? 'text',
      ...(message.metadata === undefined ? {} : { metadata: message.metadata }),
      postedAt: new Date().toISOString(),
    };
    channel.messages.push(posted);
    return posted;
  }

  async listMessages(channelId: string, limit = 50): Promise<ImMessage[]> {
    const channel = this.channels.get(channelId);
    if (!channel) throw new ImError(`channel ${channelId} does not exist`, 'not_found');
    return channel.messages.slice(-limit);
  }

  async listMembers(channelId: string): Promise<string[]> {
    const channel = this.channels.get(channelId);
    if (!channel) throw new ImError(`channel ${channelId} does not exist`, 'not_found');
    return [...channel.members].sort();
  }

  mapEvent(raw: unknown): ImEvent | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const event = raw as Record<string, unknown>;
    if (event['type'] !== 'm.room.message') return null;
    const channelId = event['room_id'];
    const senderId = event['sender'];
    const content = event['content'];
    if (typeof channelId !== 'string' || typeof senderId !== 'string') return null;
    if (typeof content !== 'object' || content === null) return null;
    const body = (content as Record<string, unknown>)['body'];
    return {
      type: 'message',
      channelId,
      senderId,
      ...(typeof body === 'string' ? { body } : {}),
      raw,
    };
  }

  /** Test helper: drops all state. */
  reset(): void {
    this.channels.clear();
    this.sequence = 0;
  }

  private getOrCreate(channelId: string): MemoryChannel {
    let channel = this.channels.get(channelId);
    if (!channel) {
      channel = { members: new Set<string>(), messages: [] };
      this.channels.set(channelId, channel);
    }
    return channel;
  }
}
