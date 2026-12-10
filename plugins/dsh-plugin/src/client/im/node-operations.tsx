import type { NodeSettingsResponse } from '@dsh-commons/protocol';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { isInitialRequest, useRequest } from '../api.js';
import { ErrorBlock } from '../components/primitives.js';
import { SkeletonBlocks } from '../components/skeleton.js';
import {
  isNodeCredentialFailure,
  nodeSettingsFailure,
  requestNodeSettings,
  type ManagedNodeTarget,
} from '../managed-nodes.js';
import { useImApp } from './context.js';
import { PrimaryButton, Section, TextButton, TextField } from './primitives.js';

export function NodeOperations({
  target,
  onNameChange,
  onCredentialRejected,
}: {
  target: ManagedNodeTarget;
  onNameChange: (name: string) => void;
  onCredentialRejected: () => void;
}): ReactNode {
  const { t, ui } = useImApp();
  const [current, setCurrent] = useState<NodeSettingsResponse>();
  const scope = current && JSON.stringify([current.nodeId, current.revision]);
  const [loading, load] = useRequest<NodeSettingsResponse>(true);
  const [saving, save] = useRequest<NodeSettingsResponse>(false, scope);
  const failure = loading.error ?? saving.error;
  const credentialRejected = failure !== null && isNodeCredentialFailure(failure);
  const conflicted = saving.error?.code === 'NODE_SETTINGS_CONFLICT';
  const busy = saving.phase === 'loading' || loading.phase === 'loading';
  const reload = useCallback(async () => {
    const result = await load(() => requestNodeSettings(target));
    if (result) {
      setCurrent(result);
      onNameChange(result.settings.nodeName);
    }
  }, [load, onNameChange, target]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!current || busy || conflicted || credentialRejected) return;
    const values = new FormData(event.currentTarget);
    const name = values.get('displayName');
    if (typeof name !== 'string') return;
    const result = await save(() =>
      requestNodeSettings(target, {
        nodeId: current.nodeId,
        revision: current.revision,
        settings: {
          nodeName: name.trim(),
          logMaxSizeMb: Number(values.get('logMaxSizeMb')),
          logRetentionDays: Number(values.get('logRetentionDays')),
          uploadMaxSizeMb: Number(values.get('uploadMaxSizeMb')),
          chatRetentionDays: Number(values.get('chatRetentionDays')),
        },
      }),
    );
    if (result) {
      setCurrent(result);
      onNameChange(result.settings.nodeName);
      ui.toast(t('Node settings saved.'));
    }
  };

  if (isInitialRequest(loading)) return <SkeletonBlocks t={t} count={3} />;
  if (loading.error && !current)
    return (
      <div className="dshc-im-pad" role="alert">
        <ErrorBlock
          t={t}
          failure={nodeSettingsFailure(t, loading.error)}
          onRetry={credentialRejected ? undefined : () => void reload()}
        />
        {credentialRejected && (
          <TextButton label={t('Return to node list')} onClick={onCredentialRejected} />
        )}
      </div>
    );
  if (!current) return null;

  const { settings, uploadLimitBytes } = current;
  const uploadLimit =
    uploadLimitBytes === undefined
      ? undefined
      : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(
          uploadLimitBytes / (1024 * 1024),
        );
  const uploadHint = t(
    'Use 0 for the deployment limit. Choose a lower value to tighten the limit.',
  );
  return (
    <form onSubmit={(event) => void submit(event)}>
      <fieldset className="dshc-im-commons-fields" disabled={busy} key={scope}>
        <Section title={t('Basic information')}>
          <TextField
            label={t('Node name')}
            name="displayName"
            defaultValue={settings.nodeName}
            maxLength={120}
            pattern={'.*\\S.*'}
            required
          />
        </Section>
        <Section title={t('Capability audit logs')}>
          <TextField
            label={t('Log size limit (MiB)')}
            name="logMaxSizeMb"
            type="number"
            min={0}
            max={102400}
            defaultValue={settings.logMaxSizeMb}
            hint={t('Use 0 for no size limit. Maintenance removes the oldest entries first.')}
            required
          />
          <TextField
            label={t('Log retention (days)')}
            name="logRetentionDays"
            type="number"
            min={0}
            max={3650}
            defaultValue={settings.logRetentionDays}
            hint={t('Use 0 for no expiry.')}
            required
          />
        </Section>
        <Section title={t('Community')}>
          <TextField
            label={t('File upload limit (MiB)')}
            name="uploadMaxSizeMb"
            type="number"
            min={0}
            max={64}
            defaultValue={settings.uploadMaxSizeMb}
            hint={
              uploadLimit === undefined
                ? uploadHint
                : t('{hint} Current effective limit: {limit} MiB.', {
                    hint: uploadHint,
                    limit: uploadLimit,
                  })
            }
            required
          />
          <TextField
            label={t('Chat history retention (days)')}
            name="chatRetentionDays"
            type="number"
            min={0}
            max={3650}
            defaultValue={settings.chatRetentionDays}
            hint={t(
              'Use 0 to keep messages indefinitely. Maintenance deletes older messages from all community rooms on this node.',
            )}
            required
          />
        </Section>
        {failure && (
          <div className="dshc-im-pad" role="alert">
            <ErrorBlock t={t} failure={nodeSettingsFailure(t, failure)} />
          </div>
        )}
        <div className="dshc-im-settings-actions">
          {credentialRejected && (
            <TextButton label={t('Return to node list')} onClick={onCredentialRejected} />
          )}
          {conflicted && <TextButton label={t('Reload settings')} onClick={() => void reload()} />}
          <PrimaryButton
            type="submit"
            label={t(saving.phase === 'loading' ? 'Saving…' : 'Save settings')}
            disabled={conflicted || credentialRejected}
          />
        </div>
      </fieldset>
    </form>
  );
}
