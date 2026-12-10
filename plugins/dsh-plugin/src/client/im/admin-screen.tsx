import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { isInitialRequest, postJson, useRequest } from '../api.js';
import { ErrorBlock } from '../components/primitives.js';
import { SkeletonBlocks, SkeletonFeed } from '../components/skeleton.js';
import {
  findManagedNodeStatus,
  isNodeCredentialFailure,
  managedNodeFailure,
  nodeSettingsFailure,
  readManagedNodes,
  readManagedNodeStatuses,
  requestRootAdmin,
  sameManagedNodeTarget,
  validManagedNode,
  type ManagedNodeTarget,
} from '../managed-nodes.js';
import type { Failure, ManagedNode, Translate } from '../types.js';
import { useImApp } from './context.js';
import { communitySiteOrigin } from './discovery.js';
import type { ImRoute } from './nav.js';
import { NodeCommunityOperators } from './node-community-operators.js';
import { ManagedNodeRow } from './node-credential-actions.js';
import { NodeFeatureUpgrade } from './node-feature-upgrade.js';
import { NodeOperations } from './node-operations.js';
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Section,
  TextButton,
  TextField,
} from './primitives.js';
import { InfoNote, SettingsPageShell } from './settings/shared.js';

function NodeList({
  guideEndpoint,
  rejectedTarget,
  onVerified,
}: {
  guideEndpoint?: string;
  rejectedTarget?: ManagedNodeTarget;
  onVerified: (target: ManagedNodeTarget) => void;
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const localEndpoint = capability.status.data?.node?.endpoint;
  const [list, run] = useRequest<Awaited<ReturnType<typeof readManagedNodes>>>(true);
  const [statuses, runStatuses] = useRequest<Awaited<ReturnType<typeof readManagedNodeStatuses>>>();
  useEffect(() => {
    void run(readManagedNodes);
  }, [run]);
  const local = useMemo(() => (localEndpoint ? { localEndpoint } : undefined), [localEndpoint]);
  const reloadStatuses = useCallback(
    () =>
      runStatuses(() =>
        readManagedNodeStatuses([
          ...(local ? [local] : []),
          ...(list.data?.nodes.map(({ id, revision }) => ({ id, revision })) ?? []),
        ]),
      ),
    [list.data, local, runStatuses],
  );
  useEffect(() => {
    if (list.data || list.error) void reloadStatuses();
  }, [list.data, list.error, reloadStatuses]);

  return (
    <SettingsPageShell title={t('Manage node')}>
      <Section title={t('Select a node')}>
        {local && (
          <ManagedNodeRow
            key={local.localEndpoint}
            target={local}
            status={findManagedNodeStatus(statuses.data, local)}
            rejected={sameManagedNodeTarget(rejectedTarget, local)}
            onOpen={() => ui.push({ name: 'admin', selected: 'local', guideEndpoint })}
            onVerified={() => onVerified(local)}
            onReplaced={() => capability.refresh()}
          />
        )}
        {list.data?.nodes.map((node) => {
          const target = { id: node.id, revision: node.revision };
          return (
            <ManagedNodeRow
              key={node.revision}
              target={target}
              node={node}
              status={findManagedNodeStatus(statuses.data, target)}
              rejected={sameManagedNodeTarget(rejectedTarget, target)}
              onOpen={() =>
                ui.push({
                  name: 'admin',
                  selected: node,
                  writable: list.data?.writable,
                  guideEndpoint,
                })
              }
              onVerified={() => onVerified(target)}
              onReload={() => void run(readManagedNodes)}
              onReplaced={() => {
                onVerified(target);
                void run(readManagedNodes);
              }}
            />
          );
        })}
        {isInitialRequest(list) ? <SkeletonFeed t={t} count={2} /> : null}
        {list.error && (
          <ErrorBlock
            t={t}
            failure={managedNodeFailure(t, list.error)}
            onRetry={() => void run(readManagedNodes)}
          />
        )}
        {statuses.error && (
          <ErrorBlock
            t={t}
            failure={managedNodeFailure(t, statuses.error)}
            onRetry={() => void reloadStatuses()}
          />
        )}
        {list.data && !local && list.data.nodes.length === 0 && (
          <InfoNote>{t('No nodes have been added yet.')}</InfoNote>
        )}
      </Section>
      {list.data &&
        (list.data.writable ? (
          <Section>
            <ListRow
              title={t('Add node')}
              icon="add"
              chevron
              onClick={() => ui.push({ name: 'admin', edit: true, guideEndpoint })}
            />
          </Section>
        ) : (
          <InfoNote>
            {t(
              'This node list is read-only. Ask the DSH administrator to enable storage for node connections and credentials.',
            )}
          </InfoNote>
        ))}
    </SettingsPageShell>
  );
}

function NodeEditor({
  node,
  guideEndpoint,
  onCredentialRejected,
}: {
  node?: ManagedNode;
  guideEndpoint?: string;
  onCredentialRejected?: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [saving, save] = useRequest<ManagedNode>();
  const credentialRejected =
    onCredentialRejected && saving.error && isNodeCredentialFailure(saving.error);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving.phase === 'loading') return;
    const data = new FormData(event.currentTarget);
    const name = data.get('name');
    const endpoint = data.get('endpoint');
    const result = await save(async () => {
      const result = await postJson<ManagedNode | null>('admin/nodes', {
        ...(node && { id: node.id, revision: node.revision }),
        name: typeof name === 'string' ? name.trim() : '',
        endpoint: typeof endpoint === 'string' ? endpoint.trim() : '',
        ...(node && { auth: node.auth }),
      });
      if (!validManagedNode(result))
        throw new Error(
          'The host did not confirm the save. Return to the node list and check the connection before trying again.',
        );
      return result;
    });
    if (result) {
      ui.toast(t('Node saved.'));
      ui.replace({ name: 'admin', selected: result, writable: true, guideEndpoint });
    }
  };
  return (
    <SettingsPageShell title={t(node ? 'Edit node' : 'Add node')}>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset className="dshc-im-commons-fields" disabled={saving.phase === 'loading'}>
          <Section>
            <TextField
              label={t('Connection name')}
              name="name"
              maxLength={120}
              defaultValue={node?.name}
              required
            />
            <TextField
              label={t('Node address')}
              name="endpoint"
              type="url"
              maxLength={2048}
              placeholder="https://node.example.org"
              required
              defaultValue={node?.endpoint ?? guideEndpoint}
            />
          </Section>
          {saving.error && (
            <div className="dshc-im-pad" role="alert">
              <ErrorBlock
                t={t}
                failure={
                  credentialRejected
                    ? nodeSettingsFailure(t, saving.error)
                    : managedNodeFailure(t, saving.error, true)
                }
              />
            </div>
          )}
          <div className="dshc-im-settings-actions">
            {credentialRejected && (
              <TextButton label={t('Return to node list')} onClick={onCredentialRejected} />
            )}
            <PrimaryButton
              type="submit"
              label={t(saving.phase === 'loading' ? 'Saving…' : 'Save node')}
              disabled={saving.phase === 'loading'}
            />
          </div>
        </fieldset>
      </form>
    </SettingsPageShell>
  );
}

const claimedHelp =
  'Open this node in the DSH profile that claimed access, or ask the person who runs the node to help you regain access.';
const unavailableHelp =
  'Ask the person who runs this node to check whether it supports claiming root access and whether setup is enabled.';

function rootAdminMessage(t: Translate, failure: Failure, claiming = false): string {
  if (failure.code === 'PEER_OUTBOUND_DENIED')
    return t(
      'Root access requires a secure connection. Update the node address to HTTPS, or use a loopback address if the node runs on this computer.',
    );
  if (failure.code === 'NODE_ROOT_ALREADY_CLAIMED') return t(claimedHelp);
  if (failure.code === 'NODE_ROOT_CLAIM_UNAVAILABLE') return t(unavailableHelp);
  if (failure.code === 'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE')
    return t(
      'DSH could not read or save root access. Ask the DSH administrator to check credential storage, then try again.',
    );
  if (failure.code === 'AUDIENCE_MISMATCH')
    return t(
      'This address now points to a different node. Ask the person who runs it to confirm the correct address, then reopen the node from the list.',
    );
  if (claiming && (failure.status === 401 || failure.code === 'BAD_REQUEST'))
    return t(
      'That setup code was rejected. Copy the current code from this node’s Docker logs and paste it again.',
    );
  return managedNodeFailure(t, failure).message;
}

function RootAdmin({
  target,
  onGranted,
}: {
  target: ManagedNodeTarget;
  onGranted: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [status, loadStatus] = useRequest<Awaited<ReturnType<typeof requestRootAdmin>>>(true);
  const [claim, runClaim] = useRequest<Awaited<ReturnType<typeof requestRootAdmin>>>();
  const reload = useCallback(async () => {
    const result = await loadStatus(() => requestRootAdmin(target));
    if (result?.administrator) onGranted();
  }, [loadStatus, onGranted, target]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (claim.phase === 'loading') return;
    const form = event.currentTarget;
    const value = new FormData(form).get('setupCode');
    if (typeof value !== 'string') return;
    form.reset();
    const result = await runClaim(() => requestRootAdmin(target, value.trim()));
    if (result?.administrator) {
      ui.toast(t('You are the root administrator'));
      onGranted();
    }
  };

  if (isInitialRequest(status)) return <SkeletonBlocks t={t} count={1} />;
  if (status.error) {
    return (
      <EmptyState
        icon="shield"
        title={t('Could not check administrator access')}
        text={rootAdminMessage(t, status.error)}
        action={<PrimaryButton label={t('Retry')} onClick={() => void reload()} />}
      />
    );
  }
  if (claim.data?.administrator || status.data?.administrator) return null;
  if (status.data?.state === 'claimed') {
    return (
      <EmptyState
        icon="shield"
        title={t('Root access has already been claimed')}
        text={t(claimedHelp)}
      />
    );
  }
  if (status.data?.state !== 'available') {
    return (
      <EmptyState icon="shield" title={t('Root access is unavailable')} text={t(unavailableHelp)} />
    );
  }
  return (
    <Section title={t('Root administrator')}>
      <InfoNote>
        {t(
          'If you run this node, open its Docker container logs. Copy the root setup code and paste it below.',
        )}
      </InfoNote>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset className="dshc-im-commons-fields" disabled={claim.phase === 'loading'}>
          <TextField
            label={t('Setup code')}
            name="setupCode"
            type="password"
            autoComplete="off"
            maxLength={4096}
            hint={t('Paste the full line beginning with dsh-setup-.')}
            required
          />
          {claim.error ? (
            <InfoNote role="alert">{rootAdminMessage(t, claim.error, true)}</InfoNote>
          ) : null}
          <div className="dshc-im-settings-actions">
            <PrimaryButton
              type="submit"
              label={t(claim.phase === 'loading' ? 'Claiming…' : 'Claim root administrator')}
            />
          </div>
        </fieldset>
      </form>
    </Section>
  );
}

function NodeDetails({
  target,
  endpoint,
  name,
  edit,
  finishGuide,
  onCredentialRejected,
}: {
  target: ManagedNodeTarget;
  endpoint: string;
  name: string;
  edit?: () => void;
  finishGuide: boolean;
  onCredentialRejected: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [status, load] = useRequest<Awaited<ReturnType<typeof readManagedNodeStatuses>>>(true);
  const [confirmedAdmin, setConfirmedAdmin] = useState(false);
  const [savedName, setSavedName] = useState<string>();
  const reload = useCallback(
    () => load(() => readManagedNodeStatuses([target], true)),
    [load, target],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const active = findManagedNodeStatus(status.data, target);
  const administrator = active?.administrator ?? confirmedAdmin;
  const feature = administrator ? 'node.settings' : 'node.root-admin';
  const support = active?.features?.[feature];
  const checking = status.phase === 'loading';
  const waitingForAccess =
    isInitialRequest(status) ||
    (checking && (!active || (confirmedAdmin && active.administrator !== true)));
  const onGranted = useCallback(() => {
    setConfirmedAdmin(true);
    void reload();
  }, [reload]);
  return (
    <SettingsPageShell
      title={savedName ?? active?.name ?? name}
      subtitle={
        active?.serverVersion
          ? t('Server {version} · {endpoint}', { version: active.serverVersion, endpoint })
          : endpoint
      }
      actions={edit && <TextButton label={t('Edit node')} onClick={edit} />}
    >
      {active?.credentialRejected && !administrator && (
        <>
          <InfoNote role="alert">
            {t(
              'The node denied administrator access. Return to the node list to check your access, or ask the node administrator to check your credential before retrying.',
            )}
          </InfoNote>
          <div className="dshc-im-settings-actions">
            <TextButton label={t('Return to node list')} onClick={onCredentialRejected} />
          </div>
        </>
      )}
      {waitingForAccess ? (
        <SkeletonBlocks t={t} count={1} />
      ) : status.error ? (
        <div className="dshc-im-pad">
          <ErrorBlock
            t={t}
            failure={managedNodeFailure(t, status.error)}
            onRetry={() => void reload()}
          />
        </div>
      ) : support === undefined ||
        support === 'unknown' ||
        (active?.administrator === undefined && !confirmedAdmin) ? (
        <EmptyState
          icon="shield"
          title={t('Could not check node features')}
          text={t(
            'Check the node address and connection, then retry. If the problem persists, ask the node administrator to verify the service and your credential.',
          )}
          action={<PrimaryButton label={t('Retry')} onClick={() => void reload()} />}
        />
      ) : support === 'unsupported' ? (
        <NodeFeatureUpgrade
          feature={feature}
          serverVersion={active?.serverVersion}
          title={t(administrator ? 'Node settings' : 'Root administrator')}
          action={t(administrator ? 'Save settings' : 'Claim root administrator')}
          checking={checking}
          onCheck={() => void reload()}
        />
      ) : administrator ? (
        <NodeOperations
          target={target}
          onNameChange={setSavedName}
          onCredentialRejected={onCredentialRejected}
        />
      ) : (
        <RootAdmin target={target} onGranted={onGranted} />
      )}
      {administrator &&
        !waitingForAccess &&
        !status.error &&
        active?.features?.['community.operator-grants'] === 'supported' && (
          <NodeCommunityOperators target={target} onCredentialRejected={onCredentialRejected} />
        )}
      {administrator && finishGuide && !waitingForAccess && !status.error && (
        <div className="dshc-im-settings-actions">
          <PrimaryButton label={t('Finish')} onClick={() => ui.exitGuide()} />
        </div>
      )}
    </SettingsPageShell>
  );
}

export function AdminScreen({ route }: { route: Extract<ImRoute, { name: 'admin' }> }): ReactNode {
  const { t, ui, capability } = useImApp();
  const [rejectedTarget, setRejectedTarget] = useState<ManagedNodeTarget>();
  const { selected, guideEndpoint } = route;
  const remote = selected === 'local' ? undefined : selected;
  const local = capability.status.data?.node;
  const [localIdentity, setLocalIdentity] = useState<{ nodeId: string; key?: string }>();
  // The initial health probe resolves the node ID after the connection is already usable.
  if (local?.nodeId && localIdentity?.nodeId !== local.nodeId) {
    setLocalIdentity({ nodeId: local.nodeId, key: localIdentity && local.nodeId });
  }
  const endpoint = remote?.endpoint ?? local?.endpoint;
  const target = useMemo(
    () =>
      remote
        ? { id: remote.id, revision: remote.revision }
        : endpoint
          ? { localEndpoint: endpoint }
          : undefined,
    [endpoint, remote],
  );
  const returnFromCredentialRejection = () => {
    setRejectedTarget(target);
    ui.back();
  };
  if (route.edit)
    return (
      <NodeEditor
        key={remote?.id ?? 'new'}
        node={remote}
        guideEndpoint={guideEndpoint}
        onCredentialRejected={remote ? returnFromCredentialRejection : undefined}
      />
    );
  if (selected === undefined)
    return (
      <NodeList
        guideEndpoint={guideEndpoint}
        rejectedTarget={rejectedTarget}
        onVerified={(verified) =>
          setRejectedTarget((current) =>
            sameManagedNodeTarget(current, verified) ? undefined : current,
          )
        }
      />
    );
  if (!endpoint || !target)
    return (
      <SettingsPageShell title={t('Local node')}>
        <EmptyState
          icon="devices"
          title={t('No local node is configured')}
          text={t('Open plugin settings and enter the local node address.')}
        />
      </SettingsPageShell>
    );
  const edit = remote && route.writable ? () => ui.replace({ ...route, edit: true }) : undefined;
  return (
    <NodeDetails
      key={JSON.stringify(remote ? [remote.id, remote.revision] : [endpoint, localIdentity?.key])}
      target={target}
      endpoint={endpoint}
      name={remote?.name ?? t('Local node')}
      edit={edit}
      onCredentialRejected={returnFromCredentialRejection}
      finishGuide={guideEndpoint !== undefined && communitySiteOrigin(endpoint) === guideEndpoint}
    />
  );
}
