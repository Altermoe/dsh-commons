/**
 * Starts two independent Commons nodes in one process, wires their trust and a
 * cross-node grant, and keeps both listening until Ctrl+C.
 *
 * Requires a prior `pnpm build`: it imports the compiled app so NestJS
 * decorator metadata is present (tsx/esbuild cannot emit it).
 *
 *   pnpm build && pnpm seed:two-nodes
 */
import { generateNodeKeyPair } from '@dsh-commons/protocol';
import { DshClient } from '@dsh-commons/sdk';
import { createNodeApp, testConfig } from '../apps/node-server/dist/testing/node-harness.js';

const ADMIN_TOKEN = 'seed-admin-token';
const NODE_A_PORT = 18081;
const NODE_B_PORT = 18082;

function adminHeaders() {
  return { 'content-type': 'application/json', 'x-dsh-admin-token': ADMIN_TOKEN };
}

async function startNode(name, port) {
  const identity = await generateNodeKeyPair();
  const node = await createNodeApp(
    testConfig({
      DSH_NODE_NAME: name,
      DSH_ADMIN_TOKEN: ADMIN_TOKEN,
      DSH_PRIVATE_KEY_JWK: JSON.stringify(identity),
      DSH_PUBLIC_BASE_URL: `http://127.0.0.1:${port}`,
    }),
    { port },
  );
  return { ...node, identity };
}

async function adminPost(node, path, body) {
  const response = await fetch(`${node.baseUrl}${path}`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`POST ${path} -> ${response.status}: ${await response.text()}`);
  }
}

const manifest = {
  schemaVersion: 'dsh.manifest/1',
  id: 'echo.echo',
  version: '1.0.0',
  title: 'Echo',
  description: 'Returns its input; reference capability for local wiring checks.',
  provider: { id: 'echo', kind: 'local' },
  requiredScopes: ['echo.read'],
  input: { mediaType: 'application/json' },
  output: { mediaType: 'application/json' },
  tags: ['reference'],
  publishedAt: new Date().toISOString(),
};

async function main() {
  const nodeA = await startNode('node-a', NODE_A_PORT);
  const nodeB = await startNode('node-b', NODE_B_PORT);

  await adminPost(nodeB, '/v1/catalog/capabilities', manifest);

  for (const [target, peer] of [
    [nodeB, nodeA],
    [nodeA, nodeB],
  ]) {
    await adminPost(target, '/v1/peers', {
      nodeId: peer.nodeId,
      name: peer.config.nodeName,
      endpoint: peer.baseUrl,
      publicKeyJwk: peer.identity.publicKeyJwk,
      trustLevel: 'invoke',
    });
  }

  await adminPost(nodeB, '/v1/grants', {
    subject: `node:${nodeA.nodeId}`,
    capabilityId: manifest.id,
    scopes: manifest.requiredScopes,
  });

  const client = new DshClient({
    nodeId: nodeA.nodeId,
    privateKeyJwk: nodeA.identity.privateKeyJwk,
    audience: { nodeId: nodeB.nodeId, endpoint: nodeB.baseUrl },
  });
  const probe = await client.invoke({
    capability: { id: manifest.id, version: manifest.version },
    subject: `node:${nodeA.nodeId}`,
    scopes: manifest.requiredScopes,
    input: { source: 'seed-two-nodes' },
  });

  console.log('');
  console.log('DSH Commons two-node environment');
  console.log('--------------------------------');
  console.log(`node-a  ${nodeA.baseUrl}  ${nodeA.nodeId}`);
  console.log(`node-b  ${nodeB.baseUrl}  ${nodeB.nodeId}`);
  console.log(`admin   x-dsh-admin-token: ${ADMIN_TOKEN}`);
  console.log(`grant   node:${nodeA.nodeId} -> ${manifest.id}@${manifest.version}`);
  console.log(
    `probe   ${probe.ok ? 'A -> B invocation succeeded' : `failed: ${probe.status} ${probe.error.code}`}`,
  );
  console.log('');
  console.log('Both nodes use in-memory PGlite: state is lost when the process exits.');
  console.log('Press Ctrl+C to stop.');

  const shutdown = async () => {
    await Promise.all([nodeA.close(), nodeB.close()]);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await new Promise(() => undefined);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
