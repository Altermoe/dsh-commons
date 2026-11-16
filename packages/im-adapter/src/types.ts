export interface ImChannelRef {
  id: string;
  alias?: string;
}

export type ImMessageFormat = 'text' | 'html';

export interface ImMessageInput {
  body: string;
  format?: ImMessageFormat;
  /** Structured payload for adapters that support custom message content. */
  metadata?: Record<string, unknown>;
}

export interface ImMessage {
  id: string;
  channelId: string;
  senderId: string;
  body: string;
  format: ImMessageFormat;
  metadata?: Record<string, unknown>;
  postedAt: string;
}

export interface ImEvent {
  type: 'message' | 'membership';
  channelId: string;
  senderId: string;
  body?: string;
  raw?: unknown;
}

/**
 * The capability plane talks to IM systems only through this port. No IM SDK
 * type is allowed to leak into catalog, grants or invocation code.
 */
export interface ImAdapter {
  readonly kind: string;
  ensureChannel(channelId: string): Promise<ImChannelRef>;
  joinChannel(channelId: string, userId: string): Promise<void>;
  postMessage(channelId: string, message: ImMessageInput): Promise<ImMessage>;
  listMessages(channelId: string, limit?: number): Promise<ImMessage[]>;
  listMembers(channelId: string): Promise<string[]>;
  mapEvent(raw: unknown): ImEvent | null;
}
