import type {
  NodeRootAdminStatus,
  NodeSettingsPayload,
  NodeSettingsResponse,
} from '@dsh-commons/protocol';
import type {
  CommunityAdminMember,
  CommunityAdminMembers,
  CommunityAdminSearch,
  CommunityAdminSpaces,
} from '@dsh-commons/protocol/community';
import type { NodeServerFeature } from '@dsh-commons/protocol/node-features';
import { getJson, postJson } from './api.js';
import type { Failure, ManagedNode, Translate } from './types.js';

export function validManagedNode(node: ManagedNode | null | undefined): node is ManagedNode {
  return (
    !!node &&
    typeof node.id === 'string' &&
    typeof node.revision === 'string' &&
    typeof node.name === 'string' &&
    typeof node.endpoint === 'string' &&
    (node.auth === 'token' || node.auth === 'iam')
  );
}

export async function readManagedNodes() {
  const result = await getJson<{ nodes: ManagedNode[]; writable: boolean } | null>('admin/nodes');
  if (
    !Array.isArray(result?.nodes) ||
    !result.nodes.every(validManagedNode) ||
    typeof result.writable !== 'boolean'
  ) {
    throw new Error('The host returned an incomplete node list. Reload the list.');
  }
  return result;
}

export type ManagedNodeTarget = Pick<ManagedNode, 'id' | 'revision'> | { localEndpoint: string };

type NodeFeatureSupport = 'supported' | 'unsupported' | 'unknown';

export interface ManagedNodeStatus {
  target: ManagedNodeTarget;
  administrator?: boolean;
  credentialRejected?: boolean;
  name?: string;
  serverVersion?: string;
  features?: Partial<Record<NodeServerFeature, NodeFeatureSupport>>;
}

export function sameManagedNodeTarget(
  candidate: ManagedNodeTarget | undefined,
  target: ManagedNodeTarget,
): boolean {
  if (!candidate || typeof candidate !== 'object') return false;
  return 'id' in target
    ? 'id' in candidate && candidate.id === target.id && candidate.revision === target.revision
    : 'localEndpoint' in candidate && candidate.localEndpoint === target.localEndpoint;
}

export function findManagedNodeStatus(
  statuses: ManagedNodeStatus[] | null,
  target: ManagedNodeTarget,
): ManagedNodeStatus | undefined {
  return statuses?.find((status) => sameManagedNodeTarget(status?.target, target));
}

export async function readManagedNodeStatuses(targets: ManagedNodeTarget[], checkFeatures = false) {
  const nodes: ManagedNodeStatus[] = [];
  for (let index = 0; index < targets.length; index += 32) {
    const result = await postJson<{ nodes: ManagedNodeStatus[] } | null>('admin/nodes/status', {
      targets: targets.slice(index, index + 32),
      ...(checkFeatures ? { checkFeatures } : {}),
    });
    if (
      !Array.isArray(result?.nodes) ||
      !result.nodes.every(
        (status) =>
          status?.target &&
          (status.administrator === undefined || typeof status.administrator === 'boolean') &&
          (status.credentialRejected === undefined ||
            typeof status.credentialRejected === 'boolean') &&
          (status.name === undefined || typeof status.name === 'string') &&
          (status.serverVersion === undefined || typeof status.serverVersion === 'string') &&
          (status.features === undefined ||
            (status.features !== null &&
              typeof status.features === 'object' &&
              !Array.isArray(status.features) &&
              Object.values(status.features).every(
                (support) =>
                  support === 'supported' || support === 'unsupported' || support === 'unknown',
              ))),
      )
    ) {
      throw new Error('The host returned incomplete node status. Reload the node details.');
    }
    nodes.push(...result.nodes);
  }
  return nodes;
}

export async function replaceManagedNodeCredential(
  target: ManagedNodeTarget,
  token: string,
  auth?: ManagedNode['auth'],
): Promise<ManagedNodeTarget> {
  const result = await postJson<{ target?: ManagedNodeTarget } | null>('admin/nodes/credential', {
    target,
    token,
    ...(auth === undefined ? {} : { auth }),
  });
  const confirmed = result?.target;
  const matches =
    confirmed &&
    typeof confirmed === 'object' &&
    ('id' in target
      ? 'id' in confirmed &&
        confirmed.id === target.id &&
        typeof confirmed.revision === 'string' &&
        confirmed.revision !== target.revision
      : sameManagedNodeTarget(confirmed, target));
  if (!matches) {
    throw new Error(
      'DSH could not confirm the credential replacement. Retry verification before submitting it again.',
    );
  }
  return confirmed;
}

export async function requestNodeSettings(target: ManagedNodeTarget, update?: NodeSettingsPayload) {
  const result = await postJson<NodeSettingsResponse | null>(
    'admin/settings',
    update === undefined ? { action: 'read', target } : { action: 'write', target, ...update },
  );
  if (
    typeof result?.nodeId !== 'string' ||
    (update !== undefined && result.nodeId !== update.nodeId) ||
    !Number.isSafeInteger(result.revision) ||
    result.revision < 0 ||
    typeof result.settings?.nodeName !== 'string' ||
    !Number.isSafeInteger(result.settings.logMaxSizeMb) ||
    !Number.isSafeInteger(result.settings.logRetentionDays) ||
    !Number.isSafeInteger(result.settings.uploadMaxSizeMb) ||
    !Number.isSafeInteger(result.settings.chatRetentionDays) ||
    (result.uploadLimitBytes !== undefined && !Number.isSafeInteger(result.uploadLimitBytes))
  ) {
    throw new Error(
      'DSH could not confirm the node settings. Reopen the node and check its settings.',
    );
  }
  return result;
}

export async function requestRootAdmin(target: ManagedNodeTarget, setupCode?: string) {
  const result = await postJson<NodeRootAdminStatus | null>('admin/root', {
    target,
    ...(setupCode === undefined ? { action: 'status' } : { action: 'claim', setupCode }),
  });
  if (
    typeof result?.nodeId !== 'string' ||
    !['available', 'claimed', 'unavailable'].includes(result.state) ||
    typeof result.administrator !== 'boolean' ||
    (setupCode !== undefined && result.administrator !== true)
  ) {
    throw new Error(
      'DSH could not confirm administrator access. Check the node status and try again.',
    );
  }
  return result;
}

const NODE_COMMUNITY_OPERATOR_UNCONFIRMED =
  'The node could not confirm the community operator request. Reopen the community and try again.';

async function requestNodeCommunityOperators<T>(input: object): Promise<T> {
  const result = await postJson<T | null>('admin/community-operators', input);
  if (result === null) throw new Error(NODE_COMMUNITY_OPERATOR_UNCONFIRMED);
  return result;
}

export function readNodeCommunitySpaces(
  target: ManagedNodeTarget,
  search: CommunityAdminSearch = {},
) {
  return requestNodeCommunityOperators<CommunityAdminSpaces>({
    action: 'spaces',
    target,
    ...search,
  });
}

export function readNodeCommunityMembers(
  target: ManagedNodeTarget,
  communityId: string,
  search: CommunityAdminSearch = {},
) {
  return requestNodeCommunityOperators<CommunityAdminMembers>({
    action: 'members',
    target,
    communityId,
    ...search,
  });
}

export function grantNodeCommunityOperator(
  target: ManagedNodeTarget,
  communityId: string,
  accountId: string,
) {
  return requestNodeCommunityOperators<CommunityAdminMember>({
    action: 'grant',
    target,
    communityId,
    accountId,
  });
}

export function nodeCommunityOperatorFailure(t: Translate, failure: Failure): Failure {
  if (failure.code === 'AUDIENCE_MISMATCH' || isNodeCredentialFailure(failure))
    return nodeSettingsFailure(t, failure);
  const messages: Record<string, string> = {
    IM_NOT_FOUND: 'The community member list changed. Search again and select a current member.',
    IM_CONFLICT:
      'The node cannot grant operating permissions in this community. Ask the node administrator to check that its service package is active.',
    NOT_FOUND:
      'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.',
    IM_FEATURE_UNAVAILABLE:
      'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.',
    INTERNAL_ERROR: NODE_COMMUNITY_OPERATOR_UNCONFIRMED,
  };
  const message = messages[failure.code];
  return message ? { ...failure, message: t(message) } : managedNodeFailure(t, failure);
}

const NODE_ERRORS: Record<string, string> = {
  UNAUTHENTICATED:
    'The node rejected the credential. Ask its administrator to check the token and authentication method. IAM tokens need dsh.admin permission.',
  SCOPE_INSUFFICIENT:
    'This credential lacks node management permission. Ask the node administrator for an admin token or an IAM token with dsh.admin permission.',
  COMMONS_PLUGIN_SETTINGS_CONFLICT:
    'This node connection changed. Return to the node list and select it again.',
  COMMONS_PLUGIN_UNKNOWN_NODE:
    'This node connection is no longer available. Return to the node list and select another node.',
  COMMONS_PLUGIN_SETTINGS_UNAVAILABLE:
    'The node list is unavailable. Ask the DSH profile administrator to check the profile directory and its permissions.',
  COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE:
    'The node credential is unavailable. Ask the DSH profile administrator to check credential storage, then enter the credential again.',
  PEER_UNREACHABLE:
    'Could not reach this node. Check its address and ask the node administrator to verify connectivity from DSH.',
};

export function nodeSettingsFailure(t: Translate, failure: Failure): Failure {
  if (failure.code === 'NODE_SETTINGS_CONFLICT')
    return {
      ...failure,
      message: t(
        'The node settings changed since you opened this page. Reload the latest settings to discard your draft, then apply your changes again.',
      ),
    };
  if (failure.code === 'AUDIENCE_MISMATCH')
    return {
      ...failure,
      message: t(
        'This address now points to a different node. Ask the person who runs it to confirm the correct address, then reopen the node from the list.',
      ),
    };
  if (isNodeCredentialFailure(failure))
    return {
      ...failure,
      message: t(
        'The node denied administrator access. Return to the node list to check your access, or ask the node administrator to check your credential before retrying.',
      ),
    };
  if (failure.code === 'NOT_FOUND')
    return {
      ...failure,
      message: t(
        'This node does not support editing its settings. Ask the node administrator to upgrade Commons, then reopen the node.',
      ),
    };
  if (failure.code === 'BAD_REQUEST')
    return {
      ...failure,
      message: t(
        'The node rejected these settings. Check the node name and allowed limits, then try again.',
      ),
    };
  return managedNodeFailure(t, failure);
}

export function isNodeCredentialFailure(failure: Failure): boolean {
  return (
    failure.code === 'UNAUTHENTICATED' ||
    failure.code === 'FORBIDDEN' ||
    failure.code === 'SCOPE_INSUFFICIENT'
  );
}

export function managedNodeFailure(t: Translate, failure: Failure, editing = false): Failure {
  if (
    editing &&
    failure.code === 'BAD_REQUEST' &&
    typeof failure.details === 'object' &&
    failure.details !== null &&
    'issues' in failure.details &&
    Array.isArray(failure.details.issues)
  )
    return {
      ...failure,
      message: t(
        'Some node details are invalid. Check the name and HTTP or HTTPS address before saving again.',
      ),
    };
  const message =
    NODE_ERRORS[failure.code] ??
    (failure.status === 401
      ? NODE_ERRORS.UNAUTHENTICATED
      : failure.status === 403
        ? NODE_ERRORS.SCOPE_INSUFFICIENT
        : undefined) ??
    failure.message;
  return { ...failure, message: t(message) };
}
