import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { isInitialRequest, postJson, useRequest } from '../api.js';
import { AdminSection } from '../components/admin.js';
import { Button, ErrorBlock, Field } from '../components/primitives.js';
import { SkeletonBlocks, SkeletonFeed } from '../components/skeleton.js';
import type { ManagedNode } from '../types.js';
import { managedNodeFailure, readManagedNodes, validManagedNode } from '../managed-nodes.js';
import { useImApp } from './context.js';
import type { ImRoute } from './nav.js';
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
} from './primitives.js';
import { InfoNote } from './settings/shared.js';

function NodeList(): ReactNode {
  const { t, ui, capability } = useImApp();
  const local = capability.status.data?.node;
  const [list, run] = useRequest<Awaited<ReturnType<typeof readManagedNodes>>>(true);
  useEffect(() => {
    void run(readManagedNodes);
  }, [run]);
  return (
    <Screen header={<ScreenHeader title={t('Manage node')} onBack={ui.back} />}>
      <div className="dshc-im-pane">
        <Section title={t('Select a node')}>
          {local && (
            <ListRow
              title={t('Local node')}
              subtitle={local.endpoint}
              icon="devices"
              chevron
              onClick={() => ui.push({ name: 'admin', selected: 'local' })}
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
                ui.push({ name: 'admin', selected: node, writable: list.data?.writable })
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
                onClick={() => ui.push({ name: 'admin', edit: true })}
              />
            </Section>
          ) : (
            <InfoNote>
              {t(
                'This node list is read-only. Ask the DSH administrator to enable storage for node connections and credentials.',
              )}
            </InfoNote>
          ))}
      </div>
    </Screen>
  );
}

function NodeEditor({ node }: { node?: ManagedNode }): ReactNode {
  const { t, ui } = useImApp();
  const [endpoint, setEndpoint] = useState(node?.endpoint ?? '');
  const [auth, setAuth] = useState<ManagedNode['auth']>(node?.auth ?? 'token');
  const [saving, save] = useRequest<ManagedNode>();
  const tokenRequired = !node || node.endpoint !== endpoint.trim() || node.auth !== auth;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving.phase === 'loading') return;
    const data = new FormData(event.currentTarget);
    const token = data.get('token');
    const name = data.get('name');
    const result = await save(async () => {
      const result = await postJson<ManagedNode | null>('admin/nodes', {
        ...(node && { id: node.id, revision: node.revision }),
        name: typeof name === 'string' ? name.trim() : '',
        endpoint: endpoint.trim(),
        auth,
        ...(typeof token === 'string' && token ? { token } : {}),
      });
      if (!validManagedNode(result))
        throw new Error(
          'The host did not confirm the save. Return to the node list and check the connection before trying again.',
        );
      return result;
    });
    if (result) {
      ui.toast(t('Node saved.'));
      ui.back();
    }
  };
  return (
    <Screen header={<ScreenHeader title={t(node ? 'Edit node' : 'Add node')} onBack={ui.back} />}>
      <div className="dshc-im-pane dshc-im-pad--legacy">
        <form onSubmit={(event) => void submit(event)}>
          <fieldset className="dshc-u-form" disabled={saving.phase === 'loading'}>
            <Field label={t('Node name')}>
              <input
                className="dshc-u-input"
                name="name"
                maxLength={120}
                defaultValue={node?.name}
                required
              />
            </Field>
            <Field label={t('Node address')}>
              <input
                className="dshc-u-input"
                name="endpoint"
                type="url"
                maxLength={2048}
                placeholder="https://node.example.org"
                spellCheck={false}
                required
                value={endpoint}
                onChange={(event) => setEndpoint(event.currentTarget.value)}
              />
            </Field>
            <Field label={t('Authentication method')}>
              <select
                className="dshc-u-select"
                value={auth}
                onChange={(event) => setAuth(event.currentTarget.value === 'iam' ? 'iam' : 'token')}
              >
                <option value="token">{t('Admin token')}</option>
                <option value="iam">{t('IAM access token')}</option>
              </select>
            </Field>
            <Field label={t('Admin token')}>
              <input
                key={JSON.stringify([endpoint, auth])}
                className="dshc-u-input"
                type="password"
                name="token"
                maxLength={4096}
                autoComplete="off"
                spellCheck={false}
                required={tokenRequired}
              />
            </Field>
            <p className="dshc-u-muted">
              {t(
                !tokenRequired
                  ? 'Leave the token blank to keep the saved credential.'
                  : auth === 'iam'
                    ? 'Enter an IAM access token with dsh.admin permission for this node.'
                    : 'Enter the token issued by the administrator of this node.',
              )}
            </p>
            {saving.error && (
              <ErrorBlock t={t} failure={managedNodeFailure(t, saving.error, true)} />
            )}
            <Button
              primary
              type="submit"
              label={t(saving.phase === 'loading' ? 'Saving…' : 'Save node')}
              disabled={saving.phase === 'loading'}
            />
          </fieldset>
        </form>
      </div>
    </Screen>
  );
}

export function AdminScreen({ route }: { route: Extract<ImRoute, { name: 'admin' }> }): ReactNode {
  const { t, ui, capability } = useImApp();
  const { admin } = capability;
  if (admin?.enabled !== true) {
    return (
      <Screen header={<ScreenHeader title={t('Manage node')} onBack={ui.back} />}>
        <EmptyState
          icon="shield"
          title={t('Node management is turned off')}
          text={t('Ask the node administrator to enable management for this DSH profile.')}
        />
      </Screen>
    );
  }
  const selected = route.selected ?? (route.tab === 'peers' ? 'local' : undefined);
  const remote = selected === 'local' ? undefined : selected;
  if (route.edit) return <NodeEditor key={remote?.id ?? 'new'} node={remote} />;
  if (selected === undefined) return <NodeList />;
  const local = capability.status.data?.node;
  const target = remote ?? (local?.endpoint ? { localEndpoint: local.endpoint } : undefined);
  const edit =
    selected === 'local'
      ? () => ui.push({ name: 'settings', page: 'plugin' })
      : route.writable
        ? () => ui.replace({ name: 'admin', edit: true, selected })
        : undefined;
  return (
    <Screen
      header={
        <ScreenHeader
          title={remote?.name ?? t('Local node')}
          subtitle={remote?.endpoint ?? local?.endpoint}
          onBack={ui.back}
          actions={
            edit && (
              <TextButton
                label={t(selected === 'local' ? 'Plugin settings' : 'Edit node')}
                onClick={edit}
              />
            )
          }
        />
      }
    >
      {!target ? (
        <EmptyState
          icon="devices"
          title={t('No local node is configured')}
          text={t('Open plugin settings and enter the local node address.')}
        />
      ) : selected === 'local' && admin.tokenConfigured !== true ? (
        capability.status.data?.healthPending ? (
          <SkeletonBlocks t={t} count={1} />
        ) : (
          <EmptyState
            icon="key"
            title={t('An admin token is required')}
            text={t('Ask the node administrator for the token.')}
            action={
              <PrimaryButton
                label={t('Set admin token')}
                onClick={() => ui.push({ name: 'secrets' })}
              />
            }
          />
        )
      ) : (
        <div className="dshc-im-pane dshc-im-pad--legacy">
          <AdminSection
            key={JSON.stringify(
              remote ? [remote.id, remote.revision] : [local?.endpoint, local?.nodeId],
            )}
            t={t}
            target={target}
            initialTab={route.tab}
            openToken={selected === 'local' ? () => ui.push({ name: 'secrets' }) : undefined}
            finishGuide={route.tab === 'peers' ? () => ui.exitGuide() : undefined}
          />
        </div>
      )}
    </Screen>
  );
}
