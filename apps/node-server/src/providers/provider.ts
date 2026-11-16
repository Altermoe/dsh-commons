import type { JsonValue } from '@dsh-commons/protocol';

export interface ProviderInvocation {
  capabilityId: string;
  capabilityVersion: string;
  subject: string;
  scopes: readonly string[];
  input: JsonValue;
  requestId: string;
  idempotencyKey?: string;
  signal: AbortSignal;
}

export interface ProviderResult {
  output: JsonValue;
  /** Audit-safe, payload-free summary. */
  summary?: JsonValue;
}

export interface CapabilityProvider {
  readonly id: string;
  invoke(request: ProviderInvocation): Promise<ProviderResult>;
}
