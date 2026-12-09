import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { failureOf, getJson, isInitialRequest, postJson, useRequest } from '../api.js';
import { ListRow, PrimaryButton, StatLine, TextButton, TextField } from '../im/primitives.js';
import { InfoNote, SettingsDisclosure } from '../im/settings/shared.js';
import type { SecretsPayload, Translate } from '../types.js';
import { ErrorBlock } from './primitives.js';
import { SkeletonFeed } from './skeleton.js';

/** Admin token status and one-way value write; the value itself never returns. */
export function SecretsSection({
  t,
  onChanged,
}: {
  t: Translate;
  onChanged?: () => void;
}): ReactNode {
  const [state, run] = useRequest<SecretsPayload>(true);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => run(() => getJson('secrets')), [run]);
  useEffect(() => {
    void load();
  }, [load]);
  const write = async (clearing: boolean): Promise<void> => {
    if (busy || state.data?.writable !== true || (!clearing && value.trim() === '')) return;
    setBusy(true);
    setNotice(null);
    try {
      await postJson('secrets', {
        key: state.data.key,
        ...(clearing ? { clear: true } : { value }),
      });
      setValue('');
      setConfirming(false);
      await load();
      onChanged?.();
      setNotice(t(clearing ? 'Token cleared.' : 'Token saved.'));
    } catch (error) {
      setNotice(t('Request failed: {message}', { message: failureOf(error).message }));
    } finally {
      setBusy(false);
    }
  };
  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void write(false);
  };
  const data = state.data;
  if (isInitialRequest(state)) return <SkeletonFeed t={t} count={1} />;
  return (
    <>
      {state.error && (
        <div className="dshc-im-pad">
          <ErrorBlock t={t} failure={state.error} onRetry={load} />
        </div>
      )}
      {data && (
        <>
          <ListRow
            icon="key"
            title={t(data.configured === true ? 'Token configured' : 'Token missing')}
          />
          {data.writable === true ? (
            <form onSubmit={save}>
              <TextField
                label={t('New admin token')}
                type="password"
                autoComplete="off"
                value={value}
                onChange={setValue}
                hint={t(
                  'Ask the node administrator for a token, then save it in this DSH profile.',
                )}
              />
              <div className="dshc-im-settings-actions">
                <PrimaryButton
                  type="submit"
                  label={t('Save token')}
                  disabled={busy || value.trim() === ''}
                />
                {data.configured === true && data.source !== 'environment' && !confirming && (
                  <TextButton
                    label={t('Remove token')}
                    tone="danger"
                    onClick={() => setConfirming(true)}
                    disabled={busy}
                  />
                )}
              </div>
            </form>
          ) : (
            <InfoNote>
              {t(
                'This profile can only read token status. Set the token in the DSH host environment.',
              )}
            </InfoNote>
          )}
          {confirming && (
            <>
              <InfoNote>{t('Remove the saved admin token?')}</InfoNote>
              <div className="dshc-im-settings-actions">
                <TextButton
                  label={t('Cancel')}
                  onClick={() => setConfirming(false)}
                  disabled={busy}
                />
                <PrimaryButton
                  label={t('Remove token')}
                  tone="danger"
                  onClick={() => void write(true)}
                  disabled={busy}
                />
              </div>
            </>
          )}
          {notice === null ? null : <InfoNote role="status">{notice}</InfoNote>}
          <SettingsDisclosure title={t('Token storage details')}>
            <StatLine label={t('Configuration key')} value={data.key ?? t('Not set')} />
            <StatLine label={t('Source')} value={data.source ? t(data.source) : t('Not set')} />
          </SettingsDisclosure>
        </>
      )}
    </>
  );
}
