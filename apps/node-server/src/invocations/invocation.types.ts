import type { Ed25519PublicJwk, EnvelopePayload, JsonValue } from '@dsh-commons/protocol';
import type { Request } from 'express';

export interface TrustedPeer {
  nodeId: string;
  name: string;
  endpoint: string;
  trustLevel: string;
  publicKeyJwk: Ed25519PublicJwk;
}

export interface InvocationContext {
  payload: EnvelopePayload;
  peer: TrustedPeer;
  requestHash: string;
  startedAt: number;
}

export interface DshRequest extends Request {
  dsh?: InvocationContext;
}

export interface InvocationResponse {
  requestId: string;
  capability: { id: string; version: string };
  providerId: string;
  status: 'succeeded';
  output: JsonValue;
  durationMs: number;
}
