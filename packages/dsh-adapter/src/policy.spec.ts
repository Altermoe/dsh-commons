import { describe, expect, it } from 'vitest';
import type { CapabilityManifest } from '@dsh-commons/protocol';
import { EnablementStore, scopesFor, subjectFor, type EnabledToolRef } from './policy.js';
import type { NodeIdentity } from './config.js';

const refFor = (overrides: Partial<EnabledToolRef> = {}): EnabledToolRef => ({
  sessionId: 'session-1',
  nodeAlias: 'peer',
  nodeId: 'dsh:peer',
  capabilityId: 'echo.echo',
  version: '1.0.0',
  toolName: 'commons__peer__echo_echo_0123456789ab',
  title: 'Echo',
  ...overrides,
});

describe('EnablementStore', () => {
  it('enables one capability per session and ignores duplicates', () => {
    const store = new EnablementStore();
    const ref = refFor();
    expect(store.enable(ref)).toBe(true);
    expect(store.enable(ref)).toBe(false);
    expect(store.list('session-1')).toEqual([ref]);
    expect(store.sessions()).toEqual(['session-1']);
  });

  it('keeps registration order and isolates sessions', () => {
    const store = new EnablementStore();
    const first = refFor({ toolName: 'tool-a' });
    const second = refFor({ toolName: 'tool-b', capabilityId: 'other.capability' });
    const otherSession = refFor({ sessionId: 'session-2', toolName: 'tool-c' });
    store.enable(first);
    store.enable(second);
    store.enable(otherSession);

    expect(store.list('session-1')).toEqual([first, second]);
    expect(store.list('session-2')).toEqual([otherSession]);
    expect(store.sessions()).toEqual(['session-1', 'session-2']);
  });

  it('finds and removes tools by session and name', () => {
    const store = new EnablementStore();
    const ref = refFor();
    store.enable(ref);
    expect(store.get('session-1', ref.toolName)).toEqual(ref);
    expect(store.get('session-1', 'missing')).toBeUndefined();
    expect(store.disable('session-1', ref.toolName)).toEqual(ref);
    expect(store.disable('session-1', ref.toolName)).toBeUndefined();
    expect(store.disable('missing', ref.toolName)).toBeUndefined();
    expect(store.list('session-1')).toEqual([]);
    expect(store.sessions()).toEqual([]);
  });

  it('drops every record of a disposed session', () => {
    const store = new EnablementStore();
    store.enable(refFor());
    store.enable(refFor({ toolName: 'tool-b' }));
    store.enable(refFor({ sessionId: 'session-2' }));
    store.dropSession('session-1');
    expect(store.list('session-1')).toEqual([]);
    expect(store.sessions()).toEqual(['session-2']);
  });

  it('returns copies, not mutable internal state', () => {
    const store = new EnablementStore();
    store.enable(refFor());
    const listed = store.list('session-1');
    listed.pop();
    expect(store.list('session-1')).toHaveLength(1);
    expect(store.sessions()).not.toBe(store.sessions());
  });
});

describe('subjectFor', () => {
  const identity: Pick<NodeIdentity, 'nodeId'> = { nodeId: 'dsh:abc' };

  it('defaults to the node subject', () => {
    expect(subjectFor({}, identity)).toBe('node:dsh:abc');
  });

  it('honours an explicit subject', () => {
    expect(subjectFor({ subject: 'user:alice' }, identity)).toBe('user:alice');
  });
});

describe('scopesFor', () => {
  it('requests exactly the manifest required scopes', () => {
    const manifest = { requiredScopes: ['echo.read', 'echo.write'] } as Pick<
      CapabilityManifest,
      'requiredScopes'
    >;
    const scopes = scopesFor(manifest);
    expect(scopes).toEqual(['echo.read', 'echo.write']);
    scopes.push('extra.write');
    expect(manifest.requiredScopes).toEqual(['echo.read', 'echo.write']);
  });

  it('returns an empty list when no scopes are required', () => {
    expect(scopesFor({ requiredScopes: [] })).toEqual([]);
  });
});
