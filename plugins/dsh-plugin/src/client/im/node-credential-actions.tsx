import { useState, type FormEvent, type ReactNode } from 'react';
import { useRequest } from '../api.js';
import { ErrorBlock } from '../components/primitives.js';
import {
  findManagedNodeStatus,
  managedNodeFailure,
  readManagedNodeStatuses,
  replaceManagedNodeCredential,
  type ManagedNodeStatus,
  type ManagedNodeTarget,
} from '../managed-nodes.js';
import type { ManagedNode } from '../types.js';
import { useImApp } from './context.js';
import { ListRow, NativeSelectField, PrimaryButton, TextButton, TextField } from './primitives.js';
import { InfoNote } from './settings/shared.js';

function CredentialForm({
  target,
  auth,
  onSaved,
  onCancel,
  onReload,
}: {
  target: ManagedNodeTarget;
  auth?: ManagedNode['auth'];
  onSaved: () => void;
  onCancel: () => void;
  onReload?: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [saving, save] = useRequest<ManagedNodeTarget>();
  const busy = saving.phase === 'loading';
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const token = fields.get('token');
    const method = fields.get('auth');
    if (typeof token !== 'string' || !token.trim()) return;
    if (method !== null && method !== 'token' && method !== 'iam') return;
    const input = form.elements.namedItem('token');
    if (input instanceof HTMLInputElement) input.value = '';
    const result = await save(() =>
      replaceManagedNodeCredential(target, token.trim(), method ?? undefined),
    );
    if (result) onSaved();
  };
  const localDisabled = saving.error?.code === 'COMMONS_PLUGIN_ADMIN_DISABLED';
  const connectionChanged =
    saving.error?.code === 'COMMONS_PLUGIN_SETTINGS_CONFLICT' ||
    saving.error?.code === 'COMMONS_PLUGIN_UNKNOWN_NODE';
  return (
    <form onSubmit={(event) => void submit(event)}>
      <fieldset className="dshc-im-commons-fields" disabled={busy}>
        {auth !== undefined && (
          <NativeSelectField label={t('Admin authentication')} name="auth" defaultValue={auth}>
            <option value="token">{t('Admin token')}</option>
            <option value="iam">{t('IAM access token')}</option>
          </NativeSelectField>
        )}
        <TextField
          label={t('New management credential')}
          name="token"
          type="password"
          autoComplete="off"
          maxLength={4096}
          hint={t('Enter a credential issued for this node and authentication method.')}
          required
        />
        {saving.error && (
          <div className="dshc-im-pad" role="alert">
            <ErrorBlock t={t} failure={managedNodeFailure(t, saving.error)} />
          </div>
        )}
        <div className="dshc-im-settings-actions">
          <TextButton label={t('Cancel')} onClick={onCancel} />
          {localDisabled && (
            <TextButton
              label={t('Plugin settings')}
              onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
            />
          )}
          {connectionChanged && onReload && (
            <TextButton label={t('Reload node list')} onClick={onReload} />
          )}
          <PrimaryButton type="submit" label={t(busy ? 'Saving…' : 'Verify and save credential')} />
        </div>
      </fieldset>
    </form>
  );
}

export function ManagedNodeRow({
  target,
  node,
  status,
  rejected,
  onOpen,
  onVerified,
  onReplaced,
  onReload,
}: {
  target: ManagedNodeTarget;
  node?: ManagedNode;
  status?: ManagedNodeStatus;
  rejected: boolean;
  onOpen: () => void;
  onVerified: () => void;
  onReplaced: () => void;
  onReload?: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [checking, check] = useRequest<ManagedNodeStatus>(true);
  const [replacing, setReplacing] = useState(false);
  const active = checking.data ?? status;
  const administrator = active?.administrator;
  const failed = active?.credentialRejected === true || (rejected && !checking.data?.administrator);
  const role = failed
    ? t('Credential verification failed')
    : administrator === undefined
      ? undefined
      : t(administrator ? 'Administrator' : 'Guest');
  const name = node?.name ?? t('Local node');
  const endpoint = 'localEndpoint' in target ? target.localEndpoint : node?.endpoint;
  const verify = async (announce = true) => {
    const result = await check(async () => {
      const observed = findManagedNodeStatus(await readManagedNodeStatuses([target]), target);
      if (observed?.administrator === undefined) {
        throw new Error(
          'Could not verify this node’s credential. Check its connection, then retry verification.',
        );
      }
      return observed;
    });
    if (result?.administrator) {
      onVerified();
      if (announce) ui.toast(t('Administrator access verified.'));
    }
  };
  return (
    <>
      <ListRow
        title={active?.name ?? name}
        subtitle={
          active?.name && (!node || active.name !== name) ? `${name} · ${endpoint}` : endpoint
        }
        icon={node ? 'shield' : 'devices'}
        tone={failed ? 'error' : 'accent'}
        right={
          role && (
            <span
              className={
                administrator && !failed ? 'dshc-im-badge dshc-im-badge--accent' : 'dshc-im-badge'
              }
            >
              {role}
            </span>
          )
        }
        ariaDescription={role}
        chevron
        onClick={onOpen}
      />
      {failed && (
        <div
          className="dshc-im-node-credential-actions"
          role="group"
          aria-label={t('Credential recovery for {node}', { node: active?.name ?? name })}
        >
          <InfoNote role="status">
            {t(
              'The node refused this profile’s credential. Retry verification or ask the node administrator for a replacement.',
            )}
          </InfoNote>
          {checking.error && (
            <div className="dshc-im-pad" role="alert">
              <ErrorBlock t={t} failure={managedNodeFailure(t, checking.error)} />
            </div>
          )}
          {replacing ? (
            <CredentialForm
              target={target}
              auth={node?.auth}
              onSaved={() => {
                setReplacing(false);
                onReplaced();
                ui.toast(t('Management credential saved.'));
                if (!node) void verify(false);
              }}
              onCancel={() => setReplacing(false)}
              onReload={onReload}
            />
          ) : (
            <div className="dshc-im-settings-actions">
              <TextButton
                label={t('Retry verification')}
                disabled={checking.phase === 'loading'}
                onClick={() => void verify()}
              />
              <TextButton
                label={t('Replace credential')}
                disabled={checking.phase === 'loading'}
                onClick={() => setReplacing(true)}
              />
            </div>
          )}
        </div>
      )}
    </>
  );
}
