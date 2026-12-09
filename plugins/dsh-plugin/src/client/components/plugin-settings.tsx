import type { ParsedDshCommonsConfig as Config, PeerConfig } from '@dsh-commons/dsh-adapter';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { failureOf, postJson, request, useRequest } from '../api.js';
import { SETTINGS_CHANGED } from '../constants.js';
import type { Failure, Translate } from '../types.js';
import { SecretsSection } from './admin.js';
import { Button, ErrorBlock, Field } from './primitives.js';
import { SkeletonBlocks } from './skeleton.js';

interface SettingsSnapshot {
  revision: string;
  writable: boolean;
  invalid?: boolean;
  config: Config;
  error?: Failure;
  communityError?: Failure;
}

export async function readSettings(): Promise<SettingsSnapshot> {
  const result = await request<SettingsSnapshot | null>('settings', {
    signal: AbortSignal.timeout(15_000),
  });
  const config = result?.config;
  if (
    typeof result?.revision !== 'string' ||
    typeof result.writable !== 'boolean' ||
    !config?.identity ||
    !config.admin ||
    !config.limits ||
    !Array.isArray(config.peers) ||
    !Array.isArray(config.tools?.autoEnable) ||
    !Array.isArray(config.community?.recommendedSources) ||
    !Array.isArray(config.community.allowPrivateOrigins)
  )
    throw new Error('The DSH host returned incomplete Commons settings.');
  return result;
}

export async function saveSettings(revision: string, config: Config): Promise<void> {
  const result = await postJson<{ saved: boolean } | null>('settings', { revision, config });
  if (result?.saved !== true) throw new Error('The DSH host did not confirm the settings change.');
}

export function configFromFields(data: FormData): Config {
  const value = (key: string) => {
    const field = data.get(key);
    return typeof field === 'string' ? field.trim() : '';
  };
  const lines = (key: string) =>
    value(key)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  const endpoint = value('endpoint');
  const keyFile = value('keyFile');
  const subject = value('subject');
  const auth = value('auth');
  const peers = data
    .getAll('peer')
    .filter((row): row is string => typeof row === 'string')
    .map((row) => {
      const field = (name: string) => value(`peer.${row}.${name}`);
      const kid = field('kid');
      return {
        alias: field('alias'),
        endpoint: field('endpoint'),
        nodeId: field('nodeId'),
        publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x: field('x'), ...(kid ? { kid } : {}) },
      } satisfies PeerConfig;
    });
  return {
    community: {
      enabled: data.has('community'),
      recommendedSources: lines('sources'),
      allowPrivateOrigins: lines('origins'),
    },
    identity: keyFile ? { keyFile } : {},
    ...(endpoint ? { node: { endpoint, alias: value('alias') || 'local' } } : {}),
    peers,
    ...(subject ? { subject } : {}),
    admin: {
      enabled: data.has('admin'),
      tokenKey: value('tokenKey'),
      ...(auth === 'iam' || auth === 'token' ? { auth } : {}),
    },
    tools: { autoEnable: lines('autoEnable') },
    limits: {
      timeoutMs: Number(value('timeoutMs')),
      envelopeTtlSeconds: Number(value('envelopeTtlSeconds')),
      maxOutputChars: Number(value('maxOutputChars')),
    },
  };
}

function Input({
  label,
  name,
  value,
  type = 'text',
  required,
}: {
  label: string;
  name: string;
  value?: string | number;
  type?: 'text' | 'url' | 'number';
  required?: boolean;
}): ReactNode {
  return (
    <Field label={label}>
      <input
        className="dshc-u-input"
        name={name}
        type={type}
        defaultValue={value}
        required={required}
        spellCheck={false}
      />
    </Field>
  );
}

function Lines({
  label,
  name,
  values,
}: {
  label: string;
  name: string;
  values: string[];
}): ReactNode {
  return (
    <Field label={label}>
      <textarea
        className="dshc-u-textarea"
        name={name}
        defaultValue={values.join('\n')}
        spellCheck={false}
      />
    </Field>
  );
}

function Peers({ peers, t }: { peers: PeerConfig[]; t: Translate }): ReactNode {
  const nextId = useRef(peers.length);
  const [rows, setRows] = useState<{ id: number; peer?: PeerConfig }[]>(() =>
    peers.map((peer, id) => ({ id, peer })),
  );
  return (
    <details className="dshc-im-commons-details">
      <summary>
        {t('Capability peers')} ({rows.length})
      </summary>
      <div className="dshc-u-section">
        {rows.map(({ id, peer }) => (
          <fieldset className="dshc-u-form" key={id}>
            <legend>{peer?.alias ?? t('New peer')}</legend>
            <input type="hidden" name="peer" value={id} />
            <Input label={t('Node alias')} name={`peer.${id}.alias`} value={peer?.alias} required />
            <Input
              label={t('Node address')}
              name={`peer.${id}.endpoint`}
              type="url"
              value={peer?.endpoint}
              required
            />
            <Input label={t('Node ID')} name={`peer.${id}.nodeId`} value={peer?.nodeId} required />
            <Input
              label={t('Ed25519 public key (x)')}
              name={`peer.${id}.x`}
              value={peer?.publicKeyJwk?.x}
              required
            />
            <Input
              label={t('Key ID (optional)')}
              name={`peer.${id}.kid`}
              value={peer?.publicKeyJwk?.kid}
            />
            <Button
              label={t('Remove peer')}
              onClick={() => setRows(rows.filter((row) => row.id !== id))}
            />
          </fieldset>
        ))}
        <Button
          label={t('Add peer')}
          disabled={rows.length >= 32}
          onClick={() => setRows([...rows, { id: nextId.current++, peer: undefined }])}
        />
      </div>
    </details>
  );
}

function SettingsEditor({
  snapshot,
  t,
  save,
  busy,
}: {
  snapshot: SettingsSnapshot;
  t: Translate;
  save: (config: Config) => void;
  busy: boolean;
}): ReactNode {
  const { config } = snapshot;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy && snapshot.writable) save(configFromFields(new FormData(event.currentTarget)));
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="dshc-u-form" disabled={busy || !snapshot.writable}>
        <label>
          <input type="checkbox" name="community" defaultChecked={config.community.enabled} />{' '}
          {t('Enable community discovery and chats')}
        </label>
        <Input label={t('Node signing key file')} name="keyFile" value={config.identity.keyFile} />
        <p className="dshc-u-muted">
          {t(
            'Enter the path on the DSH host to enable capability tools. Community chats work without a key.',
          )}
        </p>
        <Input
          label={t('Local node address')}
          type="url"
          name="endpoint"
          value={config.node?.endpoint}
        />
        <Peers t={t} peers={config.peers} />
        <details className="dshc-im-commons-details">
          <summary>{t('Advanced settings')}</summary>
          <div className="dshc-u-section">
            <Lines
              label={t('Recommended indexes (one URL per line)')}
              name="sources"
              values={config.community.recommendedSources}
            />
            <Lines
              label={t('Allowed private community origins (one per line)')}
              name="origins"
              values={config.community.allowPrivateOrigins}
            />
            <Input
              label={t('Local node alias')}
              name="alias"
              value={config.node?.alias ?? 'local'}
            />
            <Input label={t('Signing subject')} name="subject" value={config.subject} />
            <label>
              <input type="checkbox" name="admin" defaultChecked={config.admin.enabled} />{' '}
              {t('Enable node administration')}
            </label>
            <Field label={t('Admin authentication')}>
              <select className="dshc-u-select" name="auth" defaultValue={config.admin.auth ?? ''}>
                <option value="">{t('Default')}</option>
                <option value="token">{t('Admin token')}</option>
                <option value="iam">IAM</option>
              </select>
            </Field>
            <Input
              label={t('Admin credential name')}
              name="tokenKey"
              value={config.admin.tokenKey}
              required
            />
            <Lines
              label={t('Auto-enable tools (one alias/id@version per line)')}
              name="autoEnable"
              values={config.tools.autoEnable}
            />
            <Input
              label={t('Request timeout (ms)')}
              type="number"
              name="timeoutMs"
              value={config.limits.timeoutMs}
              required
            />
            <Input
              label={t('Envelope lifetime (seconds)')}
              type="number"
              name="envelopeTtlSeconds"
              value={config.limits.envelopeTtlSeconds}
              required
            />
            <Input
              label={t('Tool output limit (characters)')}
              type="number"
              name="maxOutputChars"
              value={config.limits.maxOutputChars}
              required
            />
          </div>
        </details>
        <div className="dshc-u-actions">
          <Button type="submit" primary label={t('Save settings')} />
        </div>
      </fieldset>
    </form>
  );
}

/** Shared by the bundle's native DSH settings slot and the Commons profile tab. */
export function PluginSettingsForm({ t }: { t: Translate }): ReactNode {
  const [state, run] = useRequest<SettingsSnapshot>(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saved, setSaved] = useState(false);
  const load = useCallback(() => run(readSettings), [run]);
  useEffect(() => {
    void load();
  }, [load]);
  const snapshot = state.data;
  const refresh = () => {
    setFailure(null);
    setSaved(false);
    void load();
  };
  const save = async (config: Config) => {
    if (!snapshot || busy) return;
    setBusy(true);
    setFailure(null);
    setSaved(false);
    try {
      await saveSettings(snapshot.revision, config);
      setSaved(true);
      window.dispatchEvent(new Event(SETTINGS_CHANGED));
      await load();
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dshc-u-section">
      {state.error && <ErrorBlock t={t} failure={state.error} onRetry={refresh} />}
      {!snapshot && !state.error && <SkeletonBlocks t={t} />}
      {snapshot && (
        <>
          {!snapshot.writable && (
            <p className="dshc-u-muted">
              {t('This DSH profile exposes read-only plugin settings.')}
            </p>
          )}
          {snapshot.invalid && (
            <p role="alert">
              {t('Review the fields before saving. Invalid settings will be replaced.')}
            </p>
          )}
          {snapshot.error && <ErrorBlock t={t} failure={snapshot.error} />}
          {snapshot.communityError && <ErrorBlock t={t} failure={snapshot.communityError} />}
          <SettingsEditor
            key={snapshot.revision}
            snapshot={snapshot}
            t={t}
            busy={busy}
            save={(config) => void save(config)}
          />
          {saved && <p role="status">{t('Settings saved.')}</p>}
          {failure && <ErrorBlock t={t} failure={failure} />}
          {failure?.code === 'COMMONS_PLUGIN_SETTINGS_CONFLICT' && (
            <Button label={t('Reload settings')} onClick={refresh} />
          )}
          <details className="dshc-im-commons-details">
            <summary>{t('Admin token')}</summary>
            <SecretsSection
              key={snapshot.config.admin.tokenKey}
              t={t}
              onChanged={() => window.dispatchEvent(new Event(SETTINGS_CHANGED))}
            />
          </details>
        </>
      )}
    </div>
  );
}
