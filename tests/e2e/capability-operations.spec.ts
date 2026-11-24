import { expect, it } from 'vitest';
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

it('counts concurrent invocations by signed issuer and capability, and audits quota failures', async () => {
  const nodes: TestNode[] = [];
  try {
    for (const config of [{ DSH_INVOCATION_LIMIT_PER_MINUTE: '1' }, {}, {}])
      nodes.push(await startNode(config));
    const [target, first, second] = nodes as [TestNode, TestNode, TestNode];
    for (const id of ['echo.one', 'echo.two']) {
      await publishCapability(target, manifestFor(id, 'echo', ['echo.read']));
      await createGrant(target, {
        subject: 'user:operator',
        capabilityId: id,
        scopes: ['echo.read'],
      });
    }
    for (const caller of [first, second])
      await registerPeer(target, caller.identity, { endpoint: caller.baseUrl });
    const invoke = (issuer: TestNode, capabilityId: string) =>
      clientFor(issuer.identity, target).invoke({
        capability: { id: capabilityId, version: '1.0.0' },
        subject: 'user:operator',
        scopes: ['echo.read'],
        input: { source: issuer.nodeId },
      });
    const competing = await Promise.all([invoke(first, 'echo.one'), invoke(first, 'echo.one')]);
    expect(competing.filter((item) => item.ok)).toHaveLength(1);
    expect(competing.find((item) => !item.ok)).toMatchObject({
      ok: false,
      status: 429,
      error: { code: 'INVOCATION_RATE_LIMITED', details: { retryAfterSeconds: 60 } },
    });
    expect((await invoke(first, 'echo.two')).ok).toBe(true);
    expect((await invoke(second, 'echo.one')).ok).toBe(true);
    const audit = await fetch(target.baseUrl + '/v1/audit/invocations/export?limit=10', {
      headers: { 'x-dsh-admin-token': 'test-admin-token' },
    });
    const downloaded = (await audit.json()) as { items: unknown[] };
    expect(downloaded.items).toHaveLength(4);
    expect(downloaded.items).toContainEqual(
      expect.objectContaining({
        issuer: first.nodeId,
        decision: 'denied',
        outcome: 'rejected',
        httpStatus: 429,
        errorCode: 'INVOCATION_RATE_LIMITED',
      }),
    );
  } finally {
    await Promise.all(nodes.map((node) => node.close()));
  }
});

it('pages the signed capability catalog and enforces the configured directory egress policy', async () => {
  const [target, local] = await Promise.all([
    startNode(),
    startNode({ DSH_PEER_ALLOWED_ORIGINS: 'https://catalog.example.test' }),
  ]);
  try {
    for (const id of ['echo.one', 'echo.two'])
      await publishCapability(target, manifestFor(id, 'echo', ['echo.read']));
    const path = '/v1/catalog/capabilities?limit=1';
    const first = await fetch(target.baseUrl + path);
    const page = (await first.json()) as { entries: { manifest: { id: string } }[]; next?: string };
    expect(page.entries.map((item) => item.manifest.id)).toEqual(['echo.one']);
    expect(page.next).toBeTypeOf('string');
    const next = await fetch(target.baseUrl + path + '&cursor=' + page.next);
    expect(await next.json()).toMatchObject({ entries: [{ manifest: { id: 'echo.two' } }] });
    expect((await fetch(target.baseUrl + path + '&cursor=bad')).status).toBe(400);
    await registerPeer(local, target.identity, { endpoint: target.baseUrl });
    await expect(adminJson(local, '/v1/catalog/remote/' + target.nodeId)).rejects.toThrow(
      /PEER_OUTBOUND_DENIED/,
    );
  } finally {
    await Promise.all([target.close(), local.close()]);
  }
});
