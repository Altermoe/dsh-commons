import type { Failure } from '../types.js';
import type { CapabilityBridge } from './nav.js';
import type { ImBootstrap } from './types.js';

/** Active diagnostics from the Host, the selected catalog, and saved community sites. */
export interface HostNotice {
  id: string;
  kind:
    | 'status'
    | 'configuration'
    | 'community'
    | 'unsupported'
    | 'site'
    | 'node'
    | 'catalog'
    | 'verification'
    | 'session';
  source?: string;
  code?: string;
  message?: string;
  details?: unknown;
  count?: number;
}

type NoticeInputs = Pick<
  CapabilityBridge,
  | 'status'
  | 'catalog'
  | 'catalogAlias'
  | 'dropped'
  | 'nodes'
  | 'actionError'
  | 'tools'
  | 'sessionId'
>;

/** A member can belong to a community with no chats or join a standalone room. */
export function hasJoinedCommunity({
  communities,
  offlineCommunities,
  chats,
}: Pick<ImBootstrap, 'communities' | 'offlineCommunities' | 'chats'>): boolean {
  return (
    communities.some(({ isMember }) => isMember) ||
    !!offlineCommunities?.length ||
    chats.some(({ kind, myRole }) => kind !== 'saved' && myRole !== undefined)
  );
}

export function hostNotices(capability: NoticeInputs): HostNotice[] {
  const notices: HostNotice[] = [];
  const add = (notice: Omit<HostNotice, 'id'>) => {
    // A health probe and a catalog request can independently report the same node failure.
    const scope = notice.kind === 'catalog' ? 'node' : notice.kind;
    notices.push({ ...notice, id: JSON.stringify([scope, notice.source, notice.code]) });
  };
  const addFailure = (
    kind: HostNotice['kind'],
    { code, message, details }: Partial<Failure>,
    source?: string,
  ) => {
    add({ kind, source, code, message, details });
  };
  const { status, catalog, dropped, nodes, actionError, tools } = capability;
  const data = status.data;
  if (status.error) addFailure('status', status.error);
  if (data?.error) addFailure('configuration', data.error);
  if (data?.communityError) {
    addFailure('community', data.communityError);
  } else if (data && !data.community) {
    add({ kind: 'unsupported' });
  }

  const accounts = data?.community?.discovery?.accounts ?? [];
  for (const account of accounts.toSorted((left, right) =>
    left.origin.localeCompare(right.origin),
  )) {
    if (account.issue) add({ kind: 'site', source: account.origin, code: account.issue });
  }
  const source = capability.catalogAlias;
  for (const node of nodes) {
    if (node.online !== false) continue;
    // Gateway health reports "CODE: message"; older Hosts may send only the message.
    const diagnostic = node.error?.match(/^([A-Z][A-Z_0-9]+): (.+)$/s);
    const code = diagnostic?.[1];
    if (node.alias === source && code && code === catalog.error?.code) continue;
    add({ kind: 'node', source: node.alias, code, message: diagnostic?.[2] ?? node.error });
  }
  if (catalog.error) addFailure('catalog', catalog.error, source);
  if (dropped.length) add({ kind: 'verification', source, count: dropped.length });
  const sessionError = [actionError, tools.error].find(
    (error) => error?.code === 'COMMONS_PLUGIN_SESSION_NOT_LIVE',
  );
  if (sessionError && capability.sessionId) addFailure('session', sessionError);
  return notices;
}
