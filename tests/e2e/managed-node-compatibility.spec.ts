import { once } from 'node:events';
import { mkdtempDisposable } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '@dsh-commons/dsh-plugin';
import { nodeDescriptorSchema, nodeRootAdminPath, nodeSettingsPath } from '@dsh-commons/protocol';
import { expect, it } from 'vitest';
import type { ManagedNode } from '../../plugins/dsh-plugin/src/managed-nodes.ts';
import { FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';
import { ADMIN_TOKEN, startNode } from './helpers.ts';

const nodesPath = '/api/dsh-commons/admin/nodes';
const features = (root: string, settings: string) => ({
  'node.root-admin': root,
  'node.settings': settings,
});

it('checks advertised or legacy node features without probing the list or sending guest credentials', async () => {
  await using directory = await mkdtempDisposable(join(tmpdir(), 'dsh-node-compatibility-'));
  const host = new FakeDsh({ profileDir: directory.path });
  const node = await startNode({ DSH_ROOT_ADMIN_CLAIM_ENABLED: 'false' });
  try {
    const descriptor = nodeDescriptorSchema.parse(
      await (await fetch(node.baseUrl + '/.well-known/dsh-commons')).json(),
    );
    let mode: 'advertised' | 'legacy' | 'absent' | 'denied' | 'unreachable' = 'advertised';
    const probes: { path: string; authorized: boolean }[] = [];
    await using proxy = createServer(async (request, response) => {
      const path = request.url?.replace(/^\/guest\//u, '/') ?? '/';
      if (path === '/.well-known/dsh-commons') {
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            ...descriptor,
            server:
              mode === 'advertised'
                ? { version: '0.1.0', features: ['node.root-admin'] }
                : undefined,
          }),
        );
        return;
      }
      if (path === nodeRootAdminPath || path === nodeSettingsPath) {
        probes.push({ path, authorized: request.headers['x-dsh-admin-token'] === ADMIN_TOKEN });
        if (mode === 'absent') {
          response.writeHead(path === nodeRootAdminPath ? 404 : 405).end();
          return;
        }
        if (mode === 'denied') {
          response.writeHead(403).end();
          return;
        }
        if (mode === 'unreachable') {
          response.destroy();
          return;
        }
      }
      const headers = new Headers();
      const credential = request.headers['x-dsh-admin-token'];
      if (typeof credential === 'string') headers.set('x-dsh-admin-token', credential);
      const upstream = await fetch(node.baseUrl + path, { headers });
      response
        .writeHead(upstream.status, { 'content-type': 'application/json' })
        .end(await upstream.text());
    });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const endpoint = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    await apply(host.ctx, { community: { enabled: false } });

    const add = (body: object) => host.callJson<ManagedNode>(nodesPath, { method: 'POST', body });
    const admin = await add({ name: 'Administrator', endpoint, auth: 'token', token: ADMIN_TOKEN });
    const guest = await add({ name: 'Guest', endpoint: endpoint + '/guest' });
    expect([admin.status, guest.status]).toEqual([200, 200]);
    const status = (node: ManagedNode, checkFeatures?: boolean) =>
      host.callJson(`${nodesPath}/status`, {
        method: 'POST',
        body: { targets: [{ id: node.id, revision: node.revision }], checkFeatures },
      });

    expect(await status(admin.body, true)).toMatchObject({
      status: 200,
      body: {
        nodes: [
          {
            administrator: true,
            serverVersion: '0.1.0',
            features: features('supported', 'unsupported'),
          },
        ],
      },
    });
    expect(probes).toEqual([]);

    mode = 'legacy';
    expect(await status(admin.body)).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: true }] },
    });
    expect(probes).toEqual([]);
    expect(await status(guest.body, true)).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: false, features: features('supported', 'unknown') }] },
    });
    expect(probes.splice(0)).toEqual([{ path: nodeRootAdminPath, authorized: false }]);
    expect(await status(admin.body, true)).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: true, features: features('supported', 'supported') }] },
    });
    expect(probes.splice(0)).toEqual(
      expect.arrayContaining([
        { path: nodeRootAdminPath, authorized: false },
        { path: nodeSettingsPath, authorized: true },
      ]),
    );

    mode = 'absent';
    expect(await status(admin.body, true)).toMatchObject({
      status: 200,
      body: { nodes: [{ administrator: true, features: features('unsupported', 'unsupported') }] },
    });
    for (const unavailable of ['denied', 'unreachable'] as const) {
      mode = unavailable;
      expect(await status(admin.body, true)).toMatchObject({
        status: 200,
        body: { nodes: [{ administrator: true, features: features('unknown', 'unknown') }] },
      });
    }
  } finally {
    host.dispose();
    await node.close();
  }
});
