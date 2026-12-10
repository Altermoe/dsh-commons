import { useCallback, useEffect, useMemo, type FormEvent, type ReactNode } from 'react';
import { isInitialRequest, postJson, useRequest } from '../api.js';
import { ErrorBlock } from '../components/primitives.js';
import { SkeletonBlocks, SkeletonFeed } from '../components/skeleton.js';
import {
  managedNodeFailure,
  readManagedNodes,
  requestRootAdmin,
  validManagedNode,
  type ManagedNodeTarget,
} from '../managed-nodes.js';
import type { Failure, ManagedNode, Translate } from '../types.js';
import { useImApp } from './context.js';
import { communitySiteOrigin } from './discovery.js';
import type { ImRoute } from './nav.js';
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Section,
  TextButton,
  TextField,
} from './primitives.js';
import { InfoNote, SettingsPageShell } from './settings/shared.js';

function NodeList({ guideEndpoint }: { guideEndpoint?: string }): ReactNode {
  const { t, ui, capability } = useImApp();
  const local = capability.status.data?.node;
  const [list, run] = useRequest<Awaited<ReturnType<typeof readManagedNodes>>>(true);
  useEffect(() => {
    void run(readManagedNodes);
  }, [run]);
  return (
    <SettingsPageShell title={t('Manage node')}>
      <Section title={t('Select a node')}>
        {local && (
          <ListRow
            title={t('Local node')}
            subtitle={local.endpoint}
            icon="devices"
            chevron
            onClick={() => ui.push({ name: 'admin', selected: 'local', guideEndpoint })}
          />
        )}
        {list.data?.nodes.map((node) => (
          <ListRow
            key={node.id}
            title={node.name}
            subtitle={node.endpoint}
            icon="shield"
            chevron
            onClick={() =>
              ui.push({
                name: 'admin',
                selected: node,
                writable: list.data?.writable,
                guideEndpoint,
              })
            }
          />
        ))}
        {isInitialRequest(list) ? <SkeletonFeed t={t} count={2} /> : null}
        {list.error && (
          <ErrorBlock
            t={t}
            failure={managedNodeFailure(t, list.error)}
            onRetry={() => void run(readManagedNodes)}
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
}: {
  node?: ManagedNode;
  guideEndpoint?: string;
}): ReactNode {
  const { t, ui } = useImApp();
  const [saving, save] = useRequest<ManagedNode>();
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
              label={t('Node name')}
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
            <div className="dshc-im-pad">
              <ErrorBlock t={t} failure={managedNodeFailure(t, saving.error, true)} />
            </div>
          )}
          <div className="dshc-im-pad">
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
  finishGuide,
}: {
  target: ManagedNodeTarget;
  finishGuide: boolean;
}): ReactNode {
  const { t, ui } = useImApp();
  const [status, loadStatus] = useRequest<Awaited<ReturnType<typeof requestRootAdmin>>>(true);
  const [claim, runClaim] = useRequest<Awaited<ReturnType<typeof requestRootAdmin>>>();
  const reload = useCallback(
    () => loadStatus(() => requestRootAdmin(target)),
    [loadStatus, target],
  );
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
    await runClaim(() => requestRootAdmin(target, value.trim()));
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
  if (claim.data?.administrator || status.data?.administrator) {
    return (
      <EmptyState
        icon="check"
        title={t('You are the root administrator')}
        text={t('This DSH profile has full administrator access to this node.')}
        action={
          finishGuide ? (
            <PrimaryButton label={t('Finish')} onClick={() => ui.exitGuide()} />
          ) : undefined
        }
      />
    );
  }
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

export function AdminScreen({ route }: { route: Extract<ImRoute, { name: 'admin' }> }): ReactNode {
  const { t, ui, capability } = useImApp();
  const { selected, guideEndpoint } = route;
  const remote = selected === 'local' ? undefined : selected;
  const local = capability.status.data?.node;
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
  if (route.edit)
    return <NodeEditor key={remote?.id ?? 'new'} node={remote} guideEndpoint={guideEndpoint} />;
  if (selected === undefined) return <NodeList guideEndpoint={guideEndpoint} />;
  const edit =
    selected === 'local'
      ? () => ui.push({ name: 'settings', page: 'plugin' })
      : route.writable
        ? () => ui.replace({ ...route, edit: true })
        : undefined;
  return (
    <SettingsPageShell
      title={remote?.name ?? t('Local node')}
      subtitle={endpoint}
      actions={
        edit && (
          <TextButton
            label={t(selected === 'local' ? 'Plugin settings' : 'Edit node')}
            onClick={edit}
          />
        )
      }
    >
      {!endpoint || !target ? (
        <EmptyState
          icon="devices"
          title={t('No local node is configured')}
          text={t('Open plugin settings and enter the local node address.')}
        />
      ) : (
        <RootAdmin
          key={JSON.stringify(remote ? [remote.id, remote.revision] : [endpoint, local?.nodeId])}
          target={target}
          finishGuide={
            guideEndpoint !== undefined && communitySiteOrigin(endpoint) === guideEndpoint
          }
        />
      )}
    </SettingsPageShell>
  );
}
