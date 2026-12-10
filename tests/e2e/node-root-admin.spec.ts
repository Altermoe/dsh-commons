import { randomBytes } from 'node:crypto';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  generateNodeKeyPair,
  nodeRootAdminPath,
  nodeRootSetupCodeSchema,
  sha256Hex,
  type NodeRootAdminClaim,
} from '@dsh-commons/protocol';
import { expect, it } from 'vitest';
import { DbService } from '../../apps/node-server/src/db/db.service.ts';
import { nodeRootAdmins } from '../../apps/node-server/src/db/schema.ts';
import {
  createNodeApp,
  testConfig,
  type NodeInstance,
} from '../../apps/node-server/src/testing/node-harness.ts';
import { ADMIN_TOKEN, errorCodeOf, startNode } from './helpers.ts';

const credential = () => `dsh-root-${randomBytes(32).toString('base64url')}`;

function status(node: NodeInstance, credential?: string) {
  return fetch(node.baseUrl + nodeRootAdminPath, {
    headers: credential ? { 'x-dsh-admin-token': credential } : {},
  });
}

function claim(node: NodeInstance, body: NodeRootAdminClaim) {
  return fetch(node.baseUrl + nodeRootAdminPath, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function grants(node: NodeInstance, credential: string) {
  return fetch(node.baseUrl + '/v1/grants', {
    headers: { 'x-dsh-admin-token': credential },
  });
}

it('logs setup instructions, claims one administrator atomically, and keeps it across restart', async () => {
  await using directory = await mkdtempDisposable(join(tmpdir(), 'dsh-root-admin-'));
  const config = testConfig({
    DSH_KEY_FILE: join(directory.path, 'node-key.json'),
    DSH_PGLITE_DIR: join(directory.path, 'database'),
    DSH_PUBLIC_BASE_URL: 'https://operator:example-password@node.example.test/?auth=example-token',
    DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
  });
  const logs: string[] = [];
  async function withNode<T>(run: (node: NodeInstance) => Promise<T>): Promise<T> {
    logs.length = 0;
    const node = await createNodeApp(config, {
      logger: {
        log: (message: unknown) => logs.push(String(message)),
        error: () => {},
        warn: () => {},
      },
    });
    try {
      return await run(node);
    } finally {
      await node.close();
    }
  }

  const setupCode = await withNode(async (node) => {
    const setupLog = logs.find((message) => message.includes('领取凭证'));
    expect(setupLog).toContain(node.nodeId);
    expect(setupLog).toContain('https://node.example.test');
    expect(setupLog).not.toMatch(/example-password|example-token/);
    expect(setupLog).toContain('我的 → 节点管理');
    const setupCode = nodeRootSetupCodeSchema.parse(setupLog?.split('\n').at(-1));
    const response = await status(node);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      nodeId: node.nodeId,
      state: 'available',
      administrator: false,
    });
    expect((await grants(node, setupCode)).status).toBe(401);
    return setupCode;
  });

  const winner = await withNode(async (node) => {
    expect(logs.some((message) => message.endsWith(setupCode))).toBe(true);
    const entry = { nodeId: node.nodeId, setupCode, credential: credential() };
    const wrongNode = await claim(node, { ...entry, nodeId: (await generateNodeKeyPair()).nodeId });
    expect(wrongNode.status).toBe(401);
    expect(await errorCodeOf(wrongNode)).toBe('AUDIENCE_MISMATCH');
    const wrongCode = await claim(node, {
      ...entry,
      setupCode: `dsh-setup-${randomBytes(32).toString('base64url')}`,
    });
    expect(wrongCode.status).toBe(401);
    expect(await errorCodeOf(wrongCode)).toBe('UNAUTHENTICATED');
    expect((await claim(node, { ...entry, setupCode: '' })).status).toBe(400);

    const entries = [entry, { ...entry, credential: credential() }];
    const results = await Promise.all(entries.map((attempt) => claim(node, attempt)));
    expect(results.map((result) => result.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const won = results.findIndex((result) => result.ok);
    const winner = entries[won]!;
    const rejected = entries[1 - won]!;
    expect(await errorCodeOf(results[1 - won]!)).toBe('NODE_ROOT_ALREADY_CLAIMED');
    const confirmed = { nodeId: node.nodeId, state: 'claimed', administrator: true };
    expect(await results[won]!.json()).toEqual(confirmed);
    expect(await (await claim(node, winner)).json()).toEqual(confirmed);
    expect(await (await status(node, rejected.credential)).json()).toEqual({
      ...confirmed,
      administrator: false,
    });
    expect((await grants(node, rejected.credential)).status).toBe(401);
    expect((await grants(node, winner.credential)).status).toBe(200);
    expect((await grants(node, ADMIN_TOKEN)).status).toBe(200);

    const rows = await node.app.get(DbService).db.select().from(nodeRootAdmins);
    expect(rows).toEqual([
      {
        nodeId: node.nodeId,
        credentialDigest: sha256Hex(winner.credential),
        claimedAt: expect.any(Date),
      },
    ]);
    return winner;
  });

  await withNode(async (node) => {
    expect(logs.some((message) => message.includes('dsh-setup-'))).toBe(false);
    expect(await (await status(node, winner.credential)).json()).toEqual({
      nodeId: winner.nodeId,
      state: 'claimed',
      administrator: true,
    });
    expect((await grants(node, winner.credential)).status).toBe(200);
    expect((await grants(node, setupCode)).status).toBe(401);
  });
});

it.each([false, true])(
  'keeps root setup unavailable when disabled or managed by IAM (%s)',
  async (iam) => {
    const identity = await generateNodeKeyPair();
    const node = await startNode(
      iam
        ? {
            DSH_ROOT_ADMIN_CLAIM_ENABLED: 'true',
            DSH_IAM_ISSUER: 'https://iam.example.test',
            DSH_IAM_AUDIENCE: 'commons:operations',
            DSH_IAM_JWKS: JSON.stringify({ keys: [identity.publicKeyJwk] }),
          }
        : {},
    );
    try {
      expect(await (await status(node)).json()).toEqual({
        nodeId: node.nodeId,
        state: 'unavailable',
        administrator: false,
      });
      const response = await claim(node, {
        nodeId: node.nodeId,
        setupCode: `dsh-setup-${randomBytes(32).toString('base64url')}`,
        credential: credential(),
      });
      expect(response.status).toBe(409);
      expect(await errorCodeOf(response)).toBe('NODE_ROOT_CLAIM_UNAVAILABLE');
      expect((await grants(node, ADMIN_TOKEN)).status).toBe(iam ? 401 : 200);
    } finally {
      await node.close();
    }
  },
);
