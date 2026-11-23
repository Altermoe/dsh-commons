import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const matrixAs = 'test-community-outbound-token';
export const matrixHs = 'test-community-inbound-token';
export const s3Access = 'test-s3-access';
export const s3Secret = 'test-s3-secret';
const bot = '@dsh_bot:homeserver.local';
type Event = Record<string, unknown>;
type MatrixRoom = {
  id: string;
  members: Map<string, string>;
  state: Map<string, Event>;
  events: Map<string, Event>;
};

async function bytes(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

function json(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

export async function communityBackends() {
  const aliases = new Map<string, string>();
  const rooms = new Map<string, MatrixRoom>();
  const objects = new Map<string, Buffer>();
  const controls = {
    offline: false,
    storageOffline: false,
    dropCreate: false,
    dropSend: false,
    sends: 0,
    redactions: 0,
  };

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url!, 'http://localhost');
      const path = url.pathname.split('/').slice(1).map(decodeURIComponent);
      if (path[0] === 'media-fixture') {
        assert.match(
          req.headers.authorization ?? '',
          /^AWS4-HMAC-SHA256 Credential=test-s3-access\//,
        );
        if (controls.storageOffline) return res.writeHead(503).end();
        const key = path.slice(1).join('/');
        if (req.method === 'HEAD') return res.writeHead(200).end();
        if (req.method === 'PUT') {
          objects.set(key, await bytes(req));
          return res.writeHead(200, { ETag: '"test"' }).end();
        }
        if (req.method === 'DELETE') {
          objects.delete(key);
          return res.writeHead(204).end();
        }
        const value = objects.get(key);
        if (!value) return res.writeHead(404).end();
        const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
        if (range) {
          const [start, end] = [Number(range[1]), Number(range[2])];
          return res
            .writeHead(206, {
              'content-length': end - start + 1,
              'content-range': `bytes ${start}-${end}/${value.length}`,
            })
            .end(value.subarray(start, end + 1));
        }
        return res.writeHead(200, { 'content-length': value.length }).end(value);
      }
      const noRoom = () => json(res, { errcode: 'M_NOT_FOUND' }, 404);
      assert.equal(req.headers.authorization, `Bearer ${matrixAs}`);
      if (controls.offline) return json(res, { errcode: 'M_UNAVAILABLE' }, 503);
      const [version, api, ...extra] = path.slice(2);
      const content = await bytes(req);
      const body = content.length ? JSON.parse(content.toString()) : {};
      if (api === 'account') return json(res, { user_id: bot });
      if (version === 'v1' && api === 'appservice') return json(res, { duration_ms: 3 });
      if (api === 'register') {
        assert.equal(body.type, 'm.login.application_service');
        return json(res, { user_id: `@${body.username}:homeserver.local` });
      }
      if (api === 'directory') {
        const roomId = aliases.get(extra[1]!);
        return roomId ? json(res, { room_id: roomId }) : noRoom();
      }
      if (api === 'createRoom') {
        const alias = `#${body.room_alias_name}:homeserver.local`;
        if (aliases.has(alias)) return json(res, { errcode: 'M_ROOM_IN_USE' }, 400);
        assert.equal(body.visibility, 'private');
        assert.equal(body.creation_content['m.federate'], false);
        assert.equal(
          body.initial_state.find((event: Event) => event.type === 'm.room.history_visibility')
            .content.history_visibility,
          'joined',
        );
        const roomId = `!matrix-${rooms.size + 1}:homeserver.local`;
        const init: Event[] = [
          { type: 'm.room.create', state_key: '', content: { creator: bot } },
          { type: 'm.room.name', state_key: '', content: { name: body.name } },
          {
            type: 'm.room.power_levels',
            state_key: '',
            content: body.power_level_content_override,
          },
          ...body.initial_state,
        ];
        rooms.set(roomId, {
          id: roomId,
          members: new Map([[bot, 'join']]),
          events: new Map(),
          state: new Map(init.map((item) => [String(item.type), { ...item, sender: bot }])),
        });
        aliases.set(alias, roomId);
        if (controls.dropCreate) {
          controls.dropCreate = false;
          return res.destroy();
        }
        return json(res, { room_id: roomId });
      }
      const room = rooms.get(extra[0]!);
      if (!room) return noRoom();
      if (api === 'join') {
        const user = url.searchParams.get('user_id')!;
        assert.equal(room.members.get(user), 'invite');
        room.members.set(user, 'join');
        return json(res, { room_id: room.id });
      }
      const action = extra[1];
      if (action === 'state') {
        const type = extra[2];
        if (!type) return json(res, [...room.state.values()]);
        if (type === 'm.room.member') {
          const membership = room.members.get(extra[3]!);
          return membership ? json(res, { membership }) : noRoom();
        }
        if (req.method === 'PUT') {
          room.state.set(type, { type, state_key: '', sender: bot, content: body });
          return json(res, { event_id: '$state' });
        }
        return room.state.has(type) ? json(res, room.state.get(type)!.content) : noRoom();
      }
      if (action === 'invite' || action === 'kick') {
        room.members.set(body.user_id, action === 'invite' ? 'invite' : 'leave');
        return json(res, {});
      }
      if (action === 'send') {
        const user = url.searchParams.get('user_id')!;
        assert.equal(room.members.get(user), 'join');
        const power = room.state.get('m.room.power_levels')!.content as {
          users: Record<string, number>;
          events_default: number;
        };
        assert.ok((power.users[user] ?? 0) >= power.events_default);
        const key = extra[3]!;
        let event = room.events.get(key);
        if (!event) {
          controls.sends++;
          event = { event_id: `$message-${controls.sends}`, sender: user, content: body };
          room.events.set(key, event);
        }
        if (controls.dropSend) {
          controls.dropSend = false;
          return res.destroy();
        }
        return json(res, { event_id: event.event_id });
      }
      if (action === 'redact') {
        controls.redactions++;
        return json(res, { event_id: `$redaction-${controls.redactions}` });
      }
      return noRoom();
    })().catch((error) => {
      if (!res.headersSent) json(res, { error: String(error) }, 500);
      else res.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    rooms,
    controls,
    objects,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
