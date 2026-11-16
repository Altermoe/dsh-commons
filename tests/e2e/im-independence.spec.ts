import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminJson,
  clientFor,
  createGrant,
  manifestFor,
  publishCapability,
  registerPeer,
  startNode,
  type TestNode,
} from './helpers.ts';

interface CapturedRequest {
  method: string;
  url: string;
  body: string;
}

interface MatrixStub {
  url: string;
  requests: CapturedRequest[];
  close(): Promise<void>;
}

async function startMatrixStub(): Promise<MatrixStub> {
  const requests: CapturedRequest[] = [];
  const server = createServer(async (request, response: ServerResponse) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method ?? 'GET', url: request.url ?? '', body });

    const url = request.url ?? '';
    if (request.method === 'POST' && url.includes('/join/')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ room_id: '!commons:example.org' }));
      return;
    }
    if (request.method === 'PUT' && url.includes('/send/m.room.message/')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ event_id: `$event-${requests.length}` }));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ errcode: 'M_NOT_FOUND', error: 'not found' }));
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

const roomId = '!commons:example.org';

let stub: MatrixStub;
let nodeA: TestNode;
let nodeB: TestNode;

beforeAll(async () => {
  stub = await startMatrixStub();
  nodeA = await startNode({ DSH_NODE_NAME: 'node-a' });
  nodeB = await startNode({
    DSH_NODE_NAME: 'node-b',
    DSH_IM_DRIVER: 'matrix',
    DSH_MATRIX_HOMESERVER: stub.url,
    DSH_MATRIX_ACCESS_TOKEN: 'matrix-access-token',
  });

  await publishCapability(nodeA, manifestFor('echo.a-capability', 'echo', ['echo.read']));
  await publishCapability(nodeB, manifestFor('echo.b-capability', 'echo', ['echo.read']));

  await registerPeer(nodeB, nodeA.identity, { endpoint: nodeA.baseUrl, name: 'node-a' });
  await registerPeer(nodeA, nodeB.identity, { endpoint: nodeB.baseUrl, name: 'node-b' });
  await createGrant(nodeB, {
    subject: `node:${nodeA.nodeId}`,
    capabilityId: 'echo.b-capability',
    scopes: ['echo.read'],
  });
});

afterAll(async () => {
  await Promise.all([nodeA.close(), nodeB.close()]);
});

describe('P0-C channel discovery', () => {
  it('publishes a peer capability catalog into a Matrix room', async () => {
    const result = await adminJson<{
      posted: { id: string; channelId: string };
      entries: { id: string; title: string }[];
      dropped: unknown[];
    }>(nodeB, `/v1/im/channels/${encodeURIComponent(roomId)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ peerNodeId: nodeA.nodeId }),
    });

    expect(result.entries.map((entry) => entry.id)).toEqual(['echo.a-capability']);
    expect(result.dropped).toEqual([]);
    expect(result.posted.channelId).toBe(roomId);

    const join = stub.requests.find((request) => request.method === 'POST');
    expect(join?.url).toContain('/_matrix/client/v3/join/');

    const send = stub.requests.find((request) => request.method === 'PUT');
    expect(send?.url).toContain('/send/m.room.message/');
    const content = JSON.parse(send?.body ?? '{}') as {
      body: string;
      'org.dsh.commons.metadata'?: {
        'dsh.commons.catalog'?: { peerNodeId: string; entries: { id: string }[] };
      };
    };
    expect(content.body).toContain('echo.a-capability');
    expect(content['org.dsh.commons.metadata']?.['dsh.commons.catalog']?.peerNodeId).toBe(
      nodeA.nodeId,
    );
    expect(content['org.dsh.commons.metadata']?.['dsh.commons.catalog']?.entries).toHaveLength(1);
  });

  it('requires an admin token to publish into a channel', async () => {
    const response = await fetch(
      `${nodeB.baseUrl}/v1/im/channels/${encodeURIComponent(roomId)}/publish`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ peerNodeId: nodeA.nodeId }),
      },
    );
    expect(response.status).toBe(401);
  });

  it('keeps invocation working after the IM server disappears', async () => {
    await stub.close();

    const result = await clientFor(nodeA.identity, nodeB).invoke({
      capability: { id: 'echo.b-capability', version: '1.0.0' },
      subject: `node:${nodeA.nodeId}`,
      scopes: ['echo.read'],
      input: { independent: true },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.output).toMatchObject({ echo: { independent: true } });
      expect(result.response.providerId).toBe('echo');
    }
  });
});
