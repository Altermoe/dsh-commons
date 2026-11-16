import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { MatrixImAdapter } from './matrix.adapter.ts';
import type { ImMessage } from './types.ts';

interface StubRequest {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

interface Stub {
  url: string;
  requests: StubRequest[];
  close(): Promise<void>;
}

async function startStub(
  handler: (request: StubRequest, response: ServerResponse) => void,
): Promise<Stub> {
  const requests: StubRequest[] = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const entry: StubRequest = {
      method: request.method ?? 'GET',
      url: request.url ?? '',
      body,
      headers: request.headers,
    };
    requests.push(entry);
    handler(entry, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

const roomId = '!commons:example.org';
const encodedRoom = encodeURIComponent(roomId);

describe('MatrixImAdapter', () => {
  it('joins a room with the bearer token', async () => {
    const stub = await startStub((_request, response) => json(response, 200, { room_id: roomId }));
    try {
      const adapter = new MatrixImAdapter({
        homeserver: stub.url,
        accessToken: 'secret-token',
      });
      const channel = await adapter.ensureChannel(roomId);
      expect(channel).toEqual({ id: roomId });
      expect(stub.requests[0]?.method).toBe('POST');
      expect(stub.requests[0]?.url).toBe(`/_matrix/client/v3/join/${encodedRoom}`);
      expect(stub.requests[0]?.headers.authorization).toBe('Bearer secret-token');
    } finally {
      await stub.close();
    }
  });

  it('posts a text message through the client-server API', async () => {
    const stub = await startStub((request, response) => {
      if (request.method === 'PUT') {
        json(response, 200, { event_id: '$event-1' });
        return;
      }
      json(response, 404, { errcode: 'M_NOT_FOUND' });
    });
    try {
      let txn = 0;
      const adapter = new MatrixImAdapter({
        homeserver: stub.url,
        accessToken: 'token',
        botUserId: '@dsh-bot:example.org',
        txnIdFactory: () => `txn-${(txn += 1)}`,
      });
      const posted = await adapter.postMessage(roomId, {
        body: 'catalog: echo.echo',
        metadata: { 'dsh.commons.catalog': { entries: 1 } },
      });

      const request = stub.requests[0];
      expect(request?.method).toBe('PUT');
      expect(request?.url).toBe(
        `/_matrix/client/v3/rooms/${encodedRoom}/send/m.room.message/txn-1`,
      );
      const payload = JSON.parse(request?.body ?? '{}') as Record<string, unknown>;
      expect(payload['msgtype']).toBe('m.text');
      expect(payload['body']).toBe('catalog: echo.echo');
      expect(payload['org.dsh.commons.metadata']).toEqual({
        'dsh.commons.catalog': { entries: 1 },
      });
      expect(posted.id).toBe('$event-1');
      expect(posted.senderId).toBe('@dsh-bot:example.org');
    } finally {
      await stub.close();
    }
  });

  it('sends html messages with formatted_body', async () => {
    const stub = await startStub((_request, response) => json(response, 200, { event_id: '$e' }));
    try {
      const adapter = new MatrixImAdapter({ homeserver: stub.url, accessToken: 't' });
      await adapter.postMessage(roomId, { body: '<b>hi</b>', format: 'html' });
      const payload = JSON.parse(stub.requests[0]?.body ?? '{}') as Record<string, unknown>;
      expect(payload['format']).toBe('org.matrix.custom.html');
      expect(payload['formatted_body']).toBe('<b>hi</b>');
    } finally {
      await stub.close();
    }
  });

  it('maps the messages endpoint into chronological messages', async () => {
    const chunk = [
      {
        event_id: '$newer',
        room_id: roomId,
        sender: '@bot:example.org',
        type: 'm.room.message',
        origin_server_ts: 2000,
        content: { msgtype: 'm.text', body: 'newer' },
      },
      {
        event_id: '$older',
        room_id: roomId,
        sender: '@bot:example.org',
        type: 'm.room.message',
        origin_server_ts: 1000,
        content: { msgtype: 'm.text', body: 'older', format: 'org.matrix.custom.html' },
      },
    ];
    const stub = await startStub((_request, response) => json(response, 200, { chunk }));
    try {
      const adapter = new MatrixImAdapter({ homeserver: stub.url, accessToken: 't' });
      const messages: ImMessage[] = await adapter.listMessages(roomId, 10);
      expect(messages.map((message) => message.body)).toEqual(['older', 'newer']);
      expect(messages[0]?.format).toBe('html');
      expect(messages[0]?.postedAt).toBe(new Date(1000).toISOString());
      expect(stub.requests[0]?.url).toContain('dir=b&limit=10');
    } finally {
      await stub.close();
    }
  });

  it('lists joined members', async () => {
    const stub = await startStub((_request, response) =>
      json(response, 200, {
        joined: { '@bot:example.org': {}, '@alice:example.org': {} },
      }),
    );
    try {
      const adapter = new MatrixImAdapter({ homeserver: stub.url, accessToken: 't' });
      expect(await adapter.listMembers(roomId)).toEqual(['@alice:example.org', '@bot:example.org']);
    } finally {
      await stub.close();
    }
  });

  it('maps Matrix errors onto ImError', async () => {
    const stub = await startStub((_request, response) =>
      json(response, 403, { errcode: 'M_FORBIDDEN', error: 'not in room' }),
    );
    try {
      const adapter = new MatrixImAdapter({ homeserver: stub.url, accessToken: 't' });
      await expect(adapter.ensureChannel(roomId)).rejects.toMatchObject({
        name: 'ImError',
        code: 'forbidden',
        status: 403,
        remoteCode: 'M_FORBIDDEN',
        message: 'not in room',
      });
    } finally {
      await stub.close();
    }
  });

  it('reports an unreachable homeserver', async () => {
    const stub = await startStub((_request, response) => json(response, 200, {}));
    const adapter = new MatrixImAdapter({ homeserver: stub.url, accessToken: 't' });
    await stub.close();
    await expect(adapter.ensureChannel(roomId)).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('maps membership and message events, ignoring others', () => {
    const adapter = new MatrixImAdapter({ homeserver: 'http://127.0.0.1:1', accessToken: 't' });
    expect(
      adapter.mapEvent({
        type: 'm.room.message',
        room_id: roomId,
        sender: '@a:b',
        content: { body: 'hello' },
      }),
    ).toMatchObject({ type: 'message', body: 'hello' });
    expect(
      adapter.mapEvent({ type: 'm.room.member', room_id: roomId, sender: '@a:b' }),
    ).toMatchObject({ type: 'membership' });
    expect(adapter.mapEvent({ type: 'm.receipt' })).toBeNull();
    expect(adapter.mapEvent(undefined)).toBeNull();
  });
});
