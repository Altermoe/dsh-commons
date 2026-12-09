import { openAsBlob } from 'node:fs';
import {
  generateNodeKeyPair,
  type CapabilityManifest,
  type Ed25519PublicJwk,
  type EnvelopePayload,
  type InvocationEnvelope,
  type JsonValue,
  type NodeKeyPair,
} from '@dsh-commons/protocol';
import { DshClient } from '@dsh-commons/sdk';
import { inject } from 'vitest';
import {
  createNodeApp,
  testConfig,
  type NodeInstance,
} from '../../apps/node-server/src/testing/node-harness.ts';

export const ADMIN_TOKEN = 'test-admin-token';
export const ADMIN_HEADERS = {
  'content-type': 'application/json',
  'x-dsh-admin-token': ADMIN_TOKEN,
};

export interface TestNode extends NodeInstance {
  identity: NodeKeyPair;
}

export async function startNode(overrides: Record<string, string> = {}): Promise<TestNode> {
  const identity = await generateNodeKeyPair();
  const node = await createNodeApp(
    testConfig({
      DSH_PRIVATE_KEY_JWK: JSON.stringify(identity),
      ...overrides,
    }),
    { pgliteTemplate: await openAsBlob(inject('pgliteTemplatePath')) },
  );
  return { ...node, identity };
}

export async function adminJson<T>(
  node: TestNode,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-dsh-admin-token', ADMIN_TOKEN);
  if (!headers.has('content-type')) headers.set('content-type', 'application/json');

  const response = await fetch(`${node.baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
  }
  return (text.length === 0 ? undefined : JSON.parse(text)) as T;
}

export function manifestFor(
  id: string,
  providerId: string,
  requiredScopes: string[],
  overrides: Partial<CapabilityManifest> = {},
): CapabilityManifest {
  return {
    schemaVersion: 'dsh.manifest/1',
    id,
    version: '1.0.0',
    title: `Capability ${id}`,
    description: `Test capability ${id}`,
    provider: { id: providerId, kind: 'local' },
    requiredScopes,
    input: { mediaType: 'application/json' },
    output: { mediaType: 'application/json' },
    tags: ['test'],
    publishedAt: '2026-11-16T00:00:00.000Z',
    ...overrides,
  };
}

export async function publishCapability(
  node: TestNode,
  manifest: CapabilityManifest,
): Promise<void> {
  await adminJson(node, '/v1/catalog/capabilities', {
    method: 'POST',
    body: JSON.stringify(manifest),
  });
}

export async function retireCapability(
  node: TestNode,
  id: string,
  version = '1.0.0',
): Promise<void> {
  await adminJson(node, `/v1/catalog/capabilities/${id}/${version}`, { method: 'DELETE' });
}

export async function registerPeer(
  node: TestNode,
  peer: { nodeId: string; publicKeyJwk: Ed25519PublicJwk },
  options: { endpoint: string; trustLevel?: 'catalog' | 'invoke'; name?: string } = {
    endpoint: 'http://127.0.0.1:1',
  },
): Promise<void> {
  await adminJson(node, '/v1/peers', {
    method: 'POST',
    body: JSON.stringify({
      nodeId: peer.nodeId,
      name: options.name ?? 'peer',
      endpoint: options.endpoint,
      publicKeyJwk: peer.publicKeyJwk,
      trustLevel: options.trustLevel ?? 'invoke',
    }),
  });
}

export async function createGrant(
  node: TestNode,
  input: { subject: string; capabilityId: string; scopes: string[]; expiresAt?: string },
): Promise<string> {
  const response = await adminJson<{ grant: { grantId: string } }>(node, '/v1/grants', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return response.grant.grantId;
}

export async function revokeGrant(node: TestNode, grantId: string): Promise<void> {
  await adminJson(node, `/v1/grants/${grantId}`, { method: 'DELETE' });
}

export function clientFor(
  identity: NodeKeyPair,
  node: TestNode,
  overrides: Partial<ConstructorParameters<typeof DshClient>[0]> = {},
): DshClient {
  return new DshClient({
    nodeId: identity.nodeId,
    privateKeyJwk: identity.privateKeyJwk,
    audience: { nodeId: node.nodeId, endpoint: node.baseUrl },
    timeoutMs: 10_000,
    ...overrides,
  });
}

export function postEnvelope(node: TestNode, envelope: InvocationEnvelope): Promise<Response> {
  return fetch(`${node.baseUrl}/v1/invocations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(envelope),
  });
}

export function postRaw(node: TestNode, body: unknown): Promise<Response> {
  return fetch(`${node.baseUrl}/v1/invocations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function errorCodeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code ?? 'NO_ERROR_CODE';
}

export async function auditFor(
  node: TestNode,
  requestId: string,
): Promise<
  {
    decision: string;
    outcome: string;
    errorCode: string | null;
    httpStatus: number;
    requestHash: string;
    resultSummary: JsonValue | null;
  }[]
> {
  const response = await adminJson<{
    invocations: {
      decision: string;
      outcome: string;
      errorCode: string | null;
      httpStatus: number;
      requestHash: string;
      resultSummary: JsonValue | null;
    }[];
  }>(node, `/v1/audit/invocations?requestId=${encodeURIComponent(requestId)}`);
  return response.invocations;
}

export function payloadOf(envelope: InvocationEnvelope): EnvelopePayload {
  return envelope.payload;
}
