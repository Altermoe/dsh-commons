import type { NodeRootAdminStatus } from '@dsh-commons/protocol';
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
