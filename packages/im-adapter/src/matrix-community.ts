import type { CommunityRooms, RoomKind, RoomSend } from './community-rooms.js';
import { ImError } from './errors.js';

export interface MatrixCommunityOptions {
  homeserver: string;
  serverName: string;
  namespace: string;
  asToken: string;
  nodeId: string;
}

type MatrixObject = Record<string, unknown>;
const MARKER = 'org.dsh.commons.room';
const ATTACHMENTS = 'org.dsh.commons.attachments';
const enc = encodeURIComponent;
const object = (value: unknown): MatrixObject =>
  typeof value === 'object' && value !== null ? (value as MatrixObject) : {};

export class MatrixCommunityRooms implements CommunityRooms {
  private readonly bot: string;
  private readonly root: string;

  constructor(private readonly config: MatrixCommunityOptions) {
    this.bot = this.mxid('bot');
    this.root = config.homeserver.replace(/\/+$/, '');
  }

  private mxid(suffix: string) {
    return `@${this.config.namespace}_${suffix}:${this.config.serverName}`;
  }

  accountId(accountId: string) {
    return this.mxid(`u_${accountId.replaceAll('-', '')}`);
  }

  announcerId(roomId: string) {
    return this.mxid(`c_${roomId.replaceAll('-', '')}`);
  }

  async probe() {
    const result = await this.request('GET', '/v3/account/whoami');
    if (result['user_id'] !== this.bot) throw new ImError('unexpected AS identity', 'unauthorized');
    await this.request(
      'POST',
      `/v1/appservice/${enc(`${this.config.namespace}-commons`)}/ping`,
      {},
    );
  }

  private power(roomId: string, kind: RoomKind) {
    return {
      users: { [this.bot]: 100, [this.announcerId(roomId)]: 50 },
      users_default: 0,
      events_default: kind === 'channel' ? 50 : 0,
      state_default: 100,
      invite: 100,
      kick: 100,
      ban: 100,
      redact: 100,
    };
  }

  async create(input: { roomId: string; title: string; kind: RoomKind; operationId: string }) {
    const local = `${this.config.namespace}_r_${input.roomId.replaceAll('-', '')}`;
    const alias = `#${local}:${this.config.serverName}`;
    const marker = { node: this.config.nodeId, room: input.roomId, operation: input.operationId };
    let response = await this.optional('GET', `/v3/directory/room/${enc(alias)}`);
    if (!response) {
      try {
        response = await this.request('POST', '/v3/createRoom', {
          room_alias_name: local,
          name: input.title,
          room_version: '11',
          visibility: 'private',
          preset: 'private_chat',
          creation_content: { 'm.federate': false },
          power_level_content_override: this.power(input.roomId, input.kind),
          initial_state: [
            { type: MARKER, state_key: '', content: marker },
            {
              type: 'm.room.history_visibility',
              state_key: '',
              content: { history_visibility: 'joined' },
            },
            { type: 'm.room.guest_access', state_key: '', content: { guest_access: 'forbidden' } },
          ],
        });
      } catch (error) {
        if (!(error instanceof ImError && error.remoteCode === 'M_ROOM_IN_USE')) throw error;
        response = await this.request('GET', `/v3/directory/room/${enc(alias)}`);
      }
    }
    const room = this.field(response, 'room_id');
    const state = await this.json('GET', `/v3/rooms/${enc(room)}/state`);
    if (!Array.isArray(state)) throw new ImError('invalid Matrix room state', 'invalid_response');
    const events = state.map(object);
    const creation = events.find(
      (event) => event['type'] === 'm.room.create' && event['state_key'] === '',
    );
    const tag = events.find((event) => event['type'] === MARKER && event['state_key'] === '');
    const tagContent = object(tag?.['content']);
    if (
      creation?.['sender'] !== this.bot ||
      tag?.['sender'] !== this.bot ||
      tagContent['node'] !== marker.node ||
      tagContent['room'] !== marker.room ||
      tagContent['operation'] !== marker.operation ||
      events.some((event) => event['type'] === 'm.room.encryption')
    ) {
      throw new ImError(
        'room ownership, creation marker or encryption did not match',
        'unsupported',
      );
    }
    if (input.kind === 'channel') await this.joinUser(room, this.announcerId(input.roomId));
    return room;
  }

  async join(matrixId: string, accountId: string) {
    await this.joinUser(matrixId, this.accountId(accountId));
  }

  private async membership(matrixId: string, user: string) {
    const state = await this.optional(
      'GET',
      `/v3/rooms/${enc(matrixId)}/state/m.room.member/${enc(user)}`,
    );
    return state?.['membership'];
  }

  private async joinUser(matrixId: string, user: string) {
    const state = await this.membership(matrixId, user);
    if (state === 'join') return;
    if (state !== 'invite') {
      try {
        await this.request('POST', '/v3/register', {
          type: 'm.login.application_service',
          username: user.slice(1, user.indexOf(':')),
          inhibit_login: true,
        });
      } catch (error) {
        if (!(error instanceof ImError && error.remoteCode === 'M_USER_IN_USE')) throw error;
      }
      await this.request('POST', `/v3/rooms/${enc(matrixId)}/invite`, { user_id: user });
    }
    await this.request('POST', `/v3/join/${enc(matrixId)}`, {}, user);
  }

  async remove(matrixId: string, accountId: string) {
    const user = this.accountId(accountId);
    const state = await this.membership(matrixId, user);
    if (state !== 'join' && state !== 'invite') return;
    await this.request('POST', `/v3/rooms/${enc(matrixId)}/kick`, { user_id: user });
  }

  async update(matrixId: string, roomId: string, title: string, kind: RoomKind) {
    const base = `/v3/rooms/${enc(matrixId)}/state`;
    if (kind === 'channel') await this.joinUser(matrixId, this.announcerId(roomId));
    const existing = await this.request('GET', `${base}/m.room.power_levels`);
    const expected = this.power(roomId, kind);
    const users = object(existing['users']);
    if (
      existing['events_default'] !== expected.events_default ||
      users[this.announcerId(roomId)] !== 50
    ) {
      await this.request('PUT', `${base}/m.room.power_levels`, expected);
    }
    const name = await this.optional('GET', `${base}/m.room.name`);
    if (name?.['name'] !== title) await this.request('PUT', `${base}/m.room.name`, { name: title });
  }

  async send(input: RoomSend) {
    const user = input.announcement
      ? this.announcerId(input.roomId)
      : this.accountId(input.accountId);
    const content: MatrixObject = {
      msgtype: 'm.text',
      body: input.text,
      'org.dsh.commons.transaction': input.transactionId,
    };
    if (input.mediaIds?.length) content[ATTACHMENTS] = input.mediaIds;
    if (input.replyEventId)
      content['m.relates_to'] = { 'm.in_reply_to': { event_id: input.replyEventId } };
    if (input.editEventId) {
      content['m.new_content'] = { ...content };
      content['m.relates_to'] = { rel_type: 'm.replace', event_id: input.editEventId };
    }
    const response = await this.request(
      'PUT',
      `/v3/rooms/${enc(input.matrixId)}/send/m.room.message/${enc(input.transactionId)}`,
      content,
      user,
    );
    return this.field(response, 'event_id');
  }

  async redact(matrixId: string, eventId: string, transactionId: string) {
    await this.request(
      'PUT',
      `/v3/rooms/${enc(matrixId)}/redact/${enc(eventId)}/${enc(transactionId)}`,
      {},
    );
  }

  private field(response: MatrixObject, key: string): string {
    const value = response[key];
    if (typeof value !== 'string' || !value)
      throw new ImError('missing Matrix identifier', 'invalid_response');
    return value;
  }

  private async optional(method: string, url: string) {
    try {
      return await this.request(method, url);
    } catch (error) {
      if (error instanceof ImError && error.code === 'not_found') return undefined;
      throw error;
    }
  }

  private async request(method: string, path: string, body?: unknown, user?: string) {
    return object(await this.json(method, path, body, user));
  }

  private async json(
    method: string,
    path: string,
    body?: unknown,
    user?: string,
  ): Promise<unknown> {
    try {
      const url = `${this.root}/_matrix/client${path}${user ? `?user_id=${enc(user)}` : ''}`;
      const response = await fetch(url, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(4_000),
        headers: {
          authorization: `Bearer ${this.config.asToken}`,
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const remoteCode = object(data)['errcode'];
        throw new ImError(
          `Matrix response ${response.status}`,
          response.status === 404 ? 'not_found' : 'unavailable',
          response.status,
          typeof remoteCode === 'string' ? remoteCode : undefined,
        );
      }
      return data;
    } catch (error) {
      if (error instanceof ImError) throw error;
      throw new ImError('Matrix request could not be confirmed', 'unavailable');
    }
  }
}
