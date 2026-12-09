import { describe, expect, it } from 'vitest';
import type { StatusPayload } from '../types.js';
import { hasJoinedCommunity, hostNotices } from './host-notices.js';
import { createImState } from './reducer.js';

const ready = { phase: 'ready', data: null, error: null } as const;
const failed = {
  phase: 'error',
  data: null,
  error: { code: 'PEER_UNREACHABLE', message: 'offline' },
} as const;
const healthy = createImState();
const bridge = (
  data: StatusPayload | null = { community: healthy },
): Parameters<typeof hostNotices>[0] => ({
  status: { ...ready, data },
  nodes: [],
  catalog: ready,
  dropped: [],
  tools: ready,
  actionError: null,
});

describe('Host notifications', () => {
  it('distinguishes an unanswered request, a failed read, and a Host without community support', () => {
    const pending = { ...ready, phase: 'loading' as const };
    expect(hostNotices({ ...bridge(null), status: pending })).toEqual([]);
    expect(hostNotices({ ...bridge(null), status: failed }).map(({ kind }) => kind)).toEqual([
      'status',
    ]);
    expect(hostNotices(bridge({ configured: true })).map(({ kind }) => kind)).toEqual([
      'unsupported',
    ]);
    expect(
      hostNotices(
        bridge({
          communityError: { code: 'IM_BACKEND_UNAVAILABLE', message: 'incomplete' },
          error: {
            code: 'COMMONS_PLUGIN_CONFIG_INVALID',
            message: 'invalid endpoint',
            details: { issues: ['endpoint'] },
          },
        }),
      ),
    ).toMatchObject([
      { kind: 'configuration', details: { issues: ['endpoint'] } },
      { kind: 'community', message: 'incomplete' },
    ]);
  });

  it('reports each failing community site while keeping rooms from other sites available', () => {
    const community = {
      ...healthy,
      chats: [
        { id: 'room', kind: 'group', color: '', site: 'https://one.test', myRole: 'member' },
      ] satisfies typeof healthy.chats,
      discovery: {
        sources: [],
        recommendedSources: [],
        verified: {},
        accounts: [
          {
            origin: 'https://two.test',
            signedIn: false,
            operator: false,
            issue: 'IM_COMMUNITY_OFFLINE',
          },
          { origin: 'https://one.test', signedIn: true, operator: false },
        ],
      },
    };
    expect(hostNotices(bridge({ community }))).toMatchObject([
      { kind: 'site', source: 'https://two.test', code: 'IM_COMMUNITY_OFFLINE' },
    ]);
    expect(hasJoinedCommunity(community)).toBe(true);
    expect(
      hasJoinedCommunity({
        communities: [],
        chats: [{ id: 'saved', kind: 'saved', color: '', myRole: 'owner' }],
      }),
    ).toBe(false);
    expect(
      hasJoinedCommunity({
        communities: [],
        chats: [{ id: 'channel', kind: 'channel', color: '', archived: true, myRole: 'member' }],
      }),
    ).toBe(true);
    expect(hasJoinedCommunity(healthy)).toBe(false);
  });

  it('keeps one stable notification for the same node failure as the catalog refreshes', () => {
    const input = {
      ...bridge(),
      catalogAlias: 'selected',
      catalog: failed,
      nodes: [
        { alias: 'pending' },
        { alias: 'healthy', online: true },
        { alias: 'selected', online: false, error: 'PEER_UNREACHABLE: offline' },
        { alias: 'other', online: false, error: 'connection refused' },
      ],
    };
    const notices = hostNotices(input);
    expect(notices).toMatchObject([
      { kind: 'node', source: 'other', message: 'connection refused' },
      { kind: 'catalog', source: 'selected', code: 'PEER_UNREACHABLE' },
    ]);
    const refreshing = hostNotices({ ...input, catalog: { ...ready, phase: 'loading' } });
    expect(refreshing.find((notice) => notice.source === 'selected')?.id).toBe(notices[1]?.id);
    expect(
      hostNotices({ ...input, catalog: ready, nodes: [{ alias: 'selected', online: true }] }),
    ).toEqual([]);
  });

  it('keeps verification and actual session failures actionable without inventing a missing-session error', () => {
    const session = { code: 'COMMONS_PLUGIN_SESSION_NOT_LIVE', message: 'open the session' };
    expect(hostNotices(bridge())).toEqual([]);
    expect(hostNotices({ ...bridge(), tools: { ...failed, error: session } })).toEqual([]);
    expect(
      hostNotices({
        ...bridge(),
        catalogAlias: 'local',
        sessionId: 'active-session',
        dropped: [{ id: 'unverified' }],
        actionError: session,
        tools: { ...failed, error: session },
      }),
    ).toMatchObject([
      { kind: 'verification', source: 'local', count: 1 },
      { kind: 'session', code: session.code, message: session.message },
    ]);
  });
});
