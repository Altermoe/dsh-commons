import type { CapabilityManifest } from '@dsh-commons/protocol';
import type { NodeIdentity } from './config.js';

/** One capability the user enabled for a live session. */
export interface EnabledToolRef {
  readonly sessionId: string;
  readonly nodeAlias: string;
  readonly nodeId: string;
  readonly capabilityId: string;
  readonly version: string;
  readonly toolName: string;
  readonly title: string;
}

/**
 * Per-session enablement state. It is deliberately process-local: a restarted
 * DSH starts with no capability tools, which keeps the default context small.
 */
export class EnablementStore {
  private readonly bySession = new Map<string, Map<string, EnabledToolRef>>();

  /** Record one enabled capability; returns false when it was already enabled. */
  enable(ref: EnabledToolRef): boolean {
    const tools = this.bySession.get(ref.sessionId) ?? new Map<string, EnabledToolRef>();
    if (tools.has(ref.toolName)) return false;
    tools.set(ref.toolName, ref);
    this.bySession.set(ref.sessionId, tools);
    return true;
  }

  /** Remove one enabled tool; returns the removed record, if any. */
  disable(sessionId: string, toolName: string): EnabledToolRef | undefined {
    const tools = this.bySession.get(sessionId);
    if (tools === undefined) return undefined;
    const removed = tools.get(toolName);
    tools.delete(toolName);
    if (tools.size === 0) this.bySession.delete(sessionId);
    return removed;
  }

  /** All enabled tools of one session, in registration order. */
  list(sessionId: string): EnabledToolRef[] {
    return [...(this.bySession.get(sessionId)?.values() ?? [])];
  }

  /** Find one enabled tool by name. */
  get(sessionId: string, toolName: string): EnabledToolRef | undefined {
    return this.bySession.get(sessionId)?.get(toolName);
  }

  /** Drop every record of a disposed session. */
  dropSession(sessionId: string): void {
    this.bySession.delete(sessionId);
  }

  /** Session ids that currently hold at least one enabled tool. */
  sessions(): string[] {
    return [...this.bySession.keys()];
  }
}

/** Subject used in signed envelopes: explicit config, otherwise the node. */
export function subjectFor(
  config: { readonly subject?: string },
  identity: Pick<NodeIdentity, 'nodeId'>,
): string {
  return config.subject ?? `node:${identity.nodeId}`;
}

/** Scopes the caller asks for: exactly what the manifest declares as required. */
export function scopesFor(manifest: Pick<CapabilityManifest, 'requiredScopes'>): string[] {
  return [...manifest.requiredScopes];
}
