import { expect, it } from 'vitest';
import { communityBackends, matrixAs, matrixHs } from '../support/community-backends.ts';
import {
  clientFor,
  createGrant,
  manifestFor,
  publishCapability,
  registerPeer,
  startNode,
} from './helpers.ts';

it('retains authorized P0 invocation when the independent community homeserver is offline', async () => {
  const upstream = await communityBackends();
  upstream.controls.offline = true;
  const [a, b] = await Promise.all([
    startNode(),
    startNode({
      DSH_COMMUNITY_ENABLED: 'true',
      DSH_PUBLIC_BASE_URL: 'http://localhost:18090',
      DSH_COMMUNITY_MATRIX_URL: upstream.url,
      DSH_COMMUNITY_MATRIX_SERVER: 'homeserver.local',
      DSH_COMMUNITY_MATRIX_AS_TOKEN: matrixAs,
      DSH_COMMUNITY_MATRIX_HS_TOKEN: matrixHs,
    }),
  ]);
  try {
    const descriptor = await fetch(`${a.baseUrl}/.well-known/dsh-commons`).then((res) =>
      res.json(),
    );
    expect(descriptor.endpoints.community).toBeUndefined();
    expect((await fetch(`${a.baseUrl}/v1/community/ready`)).status).toBe(404);
    await publishCapability(b, manifestFor('echo.community-offline', 'echo', ['echo.read']));
    await registerPeer(b, a.identity, { endpoint: a.baseUrl });
    await createGrant(b, {
      subject: `node:${a.nodeId}`,
      capabilityId: 'echo.community-offline',
      scopes: ['echo.read'],
    });
    const ready = await fetch(`${b.baseUrl}/v1/community/ready`);
    expect(ready.status).toBe(503);
    expect(await ready.json()).toEqual({
      status: 'not_ready',
      database: 'ok',
      matrix: 'unavailable',
      media: 'disabled',
    });
    expect((await fetch(`${b.baseUrl}/ready`)).status).toBe(200);
    const result = await clientFor(a.identity, b).invoke({
      capability: { id: 'echo.community-offline', version: '1.0.0' },
      subject: `node:${a.nodeId}`,
      scopes: ['echo.read'],
      input: { community: 'offline' },
    });
    expect(result).toMatchObject({
      ok: true,
      response: { output: { echo: { community: 'offline' } } },
    });
  } finally {
    await Promise.all([a.close(), b.close(), upstream.close()]);
  }
});
