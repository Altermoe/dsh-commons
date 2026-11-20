import { ImError } from './errors.js';
import type {
  ImAdapter,
  ImChannelRef,
  ImEvent,
  ImMessage,
  ImMessageFormat,
  ImMessageInput,
} from './types.js';

export interface MatrixAdapterOptions {
  /** e.g. https://matrix.example.org */
  homeserver: string;
  accessToken: string;
  botUserId?: string;
  fetchImpl?: typeof fetch;
  txnIdFactory?: () => string;
}

interface MatrixEvent {
  event_id?: string;
  room_id?: string;
  sender?: string;
  type?: string;
  origin_server_ts?: number;
  content?: Record<string, unknown>;
}

const METADATA_KEY = 'org.dsh.commons.metadata';

/**
 * Minimal Matrix client-server adapter for P0-C: join a room and post a
 * capability catalog message. No SDK dependency, so the adapter stays
 * replaceable and the capability plane never imports Matrix types.
 *
 * Known P0 limits (documented in docs/reference/compatibility.md): encrypted rooms are
 * not supported, and room administration beyond joining as the bot is out of
 * scope.
 */
export class MatrixImAdapter implements ImAdapter {
  readonly kind = 'matrix';
  private readonly homeserver: string;
  private readonly accessToken: string;
  private readonly botUserId: string;
  private readonly fetchImpl: typeof fetch;
  private readonly txnIdFactory: () => string;
  private sequence = 0;

  constructor(options: MatrixAdapterOptions) {
    this.homeserver = options.homeserver.replace(/\/+$/, '');
    this.accessToken = options.accessToken;
    this.botUserId = options.botUserId ?? '@dsh-bot:local';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.txnIdFactory = options.txnIdFactory ?? (() => `dsh-${Date.now()}-${(this.sequence += 1)}`);
  }

  async ensureChannel(channelId: string): Promise<ImChannelRef> {
    await this.request<{ room_id?: string }>('POST', `/join/${encodeURIComponent(channelId)}`, {});
    return { id: channelId };
  }

  async joinChannel(channelId: string, _userId: string): Promise<void> {
    // The bot can only act as itself; other members join through their client.
    await this.ensureChannel(channelId);
  }

  async postMessage(channelId: string, message: ImMessageInput): Promise<ImMessage> {
    const content: Record<string, unknown> = {
      msgtype: 'm.text',
      body: message.body,
    };
    if (message.format === 'html') {
      content['format'] = 'org.matrix.custom.html';
      content['formatted_body'] = message.body;
    }
    if (message.metadata !== undefined) {
      content[METADATA_KEY] = message.metadata;
    }

    const txnId = this.txnIdFactory();
    const response = await this.request<{ event_id?: string }>(
      'PUT',
      `/rooms/${encodeURIComponent(channelId)}/send/m.room.message/${encodeURIComponent(txnId)}`,
      content,
    );

    return {
      id: response.event_id ?? txnId,
      channelId,
      senderId: this.botUserId,
      body: message.body,
      format: message.format ?? 'text',
      ...(message.metadata === undefined ? {} : { metadata: message.metadata }),
      postedAt: new Date().toISOString(),
    };
  }

  async listMessages(channelId: string, limit = 50): Promise<ImMessage[]> {
    const response = await this.request<{ chunk?: MatrixEvent[] }>(
      'GET',
      `/rooms/${encodeURIComponent(channelId)}/messages?dir=b&limit=${encodeURIComponent(String(limit))}`,
    );
    const chunk = Array.isArray(response.chunk) ? response.chunk : [];
    const messages: ImMessage[] = [];
    for (const event of chunk) {
      const mapped = this.toMessage(event, channelId);
      if (mapped) messages.push(mapped);
    }
    return messages.reverse();
  }

  async listMembers(channelId: string): Promise<string[]> {
    const response = await this.request<{ joined?: Record<string, unknown> }>(
      'GET',
      `/rooms/${encodeURIComponent(channelId)}/joined_members`,
    );
    return Object.keys(response.joined ?? {}).sort();
  }

  mapEvent(raw: unknown): ImEvent | null {
    if (!isRecord(raw)) return null;
    const type = raw['type'];
    const roomId = raw['room_id'] ?? raw['roomId'];
    const sender = raw['sender'];
    if (typeof roomId !== 'string' || typeof sender !== 'string') return null;

    if (type === 'm.room.message') {
      const content = raw['content'];
      const body = isRecord(content) ? content['body'] : undefined;
      return {
        type: 'message',
        channelId: roomId,
        senderId: sender,
        ...(typeof body === 'string' ? { body } : {}),
        raw,
      };
    }

    if (type === 'm.room.member') {
      return { type: 'membership', channelId: roomId, senderId: sender, raw };
    }

    return null;
  }

  private toMessage(event: MatrixEvent, fallbackChannelId: string): ImMessage | null {
    if (event.type !== 'm.room.message' || !isRecord(event.content)) return null;
    const body = event.content['body'];
    if (typeof body !== 'string') return null;
    const format: ImMessageFormat =
      event.content['format'] === 'org.matrix.custom.html' ? 'html' : 'text';
    const metadata = event.content[METADATA_KEY];
    return {
      id: event.event_id ?? '',
      channelId: event.room_id ?? fallbackChannelId,
      senderId: event.sender ?? '',
      body,
      format,
      ...(isRecord(metadata) ? { metadata } : {}),
      postedAt: new Date(event.origin_server_ts ?? Date.now()).toISOString(),
    };
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = `${this.homeserver}/_matrix/client/v3${path}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          authorization: `Bearer ${this.accessToken}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ImError('the Matrix homeserver is unreachable', 'unavailable');
    }

    const text = await response.text();
    let payload: unknown = {};
    if (text.length > 0) {
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        if (response.ok) {
          throw new ImError(
            'the Matrix homeserver returned invalid JSON',
            'invalid_response',
            response.status,
          );
        }
      }
    }

    if (!response.ok) {
      const remoteCode =
        isRecord(payload) && typeof payload['errcode'] === 'string'
          ? payload['errcode']
          : undefined;
      const message =
        (isRecord(payload) && typeof payload['error'] === 'string' && payload['error']) ||
        `Matrix request failed with status ${response.status}`;
      throw new ImError(message, mapStatus(response.status), response.status, remoteCode);
    }

    return payload as T;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapStatus(status: number): ImError['code'] {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 429 || status >= 500) return 'unavailable';
  return 'invalid_response';
}
