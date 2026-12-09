import type { ParsedDshCommonsConfig as Config, PeerConfig } from '@dsh-commons/dsh-adapter';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { failureOf, postJson, request, useRequest } from '../api.js';
import { SETTINGS_CHANGED } from '../constants.js';
import {
  NativeSelectField,
  PrimaryButton,
  Section,
  TextButton,
  TextField,
  ToggleRow,
} from '../im/primitives.js';
import { InfoNote, SettingsDisclosure } from '../im/settings/shared.js';
import type { Failure, Translate } from '../types.js';
import { ErrorBlock } from './primitives.js';
import { SecretsSection } from './secrets.js';
import { SkeletonFeed } from './skeleton.js';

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

function SettingsToggle({
  label,
  name,
  enabled,
}: {
  label: string;
  name: string;
  enabled: boolean;
}): ReactNode {
  const [checked, setChecked] = useState(enabled);
  return <ToggleRow title={label} name={name} checked={checked} onChange={setChecked} />;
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
  return <TextField label={label} name={name} defaultValue={values.join('\n')} multiline />;
}

function Peers({ peers, t }: { peers: PeerConfig[]; t: Translate }): ReactNode {
  const nextId = useRef(peers.length);
  const [rows, setRows] = useState<{ id: number; peer?: PeerConfig }[]>(() =>
    peers.map((peer, id) => ({ id, peer })),
  );
  return (
    <SettingsDisclosure title={`${t('Capability peers')} (${rows.length})`}>
      {rows.map(({ id, peer }) => (
        <fieldset className="dshc-im-settings-fields" key={id}>
          <legend className="dshc-im-section__title">{peer?.alias ?? t('New peer')}</legend>
          <input type="hidden" name="peer" value={id} />
          <TextField
            label={t('Node alias')}
            name={`peer.${id}.alias`}
            defaultValue={peer?.alias}
            required
          />
          <TextField
            label={t('Node address')}
            name={`peer.${id}.endpoint`}
            type="url"
            defaultValue={peer?.endpoint}
            required
          />
          <TextField
            label={t('Node ID')}
            name={`peer.${id}.nodeId`}
            defaultValue={peer?.nodeId}
            required
          />
          <TextField
            label={t('Ed25519 public key (x)')}
            name={`peer.${id}.x`}
            defaultValue={peer?.publicKeyJwk?.x}
            required
          />
          <TextField
            label={t('Key ID (optional)')}
            name={`peer.${id}.kid`}
            defaultValue={peer?.publicKeyJwk?.kid}
          />
          <div className="dshc-im-pad">
            <TextButton
              label={t('Remove peer')}
              tone="danger"
              onClick={() => setRows(rows.filter((row) => row.id !== id))}
            />
          </div>
        </fieldset>
      ))}
      <div className="dshc-im-pad">
        <TextButton
          label={t('Add peer')}
          disabled={rows.length >= 32}
          onClick={() => setRows([...rows, { id: nextId.current++, peer: undefined }])}
        />
      </div>
    </SettingsDisclosure>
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
      <fieldset className="dshc-im-settings-fields" disabled={busy || !snapshot.writable}>
        <Section>
          <SettingsToggle
            label={t('Enable community discovery and chats')}
            name="community"
            enabled={config.community.enabled}
          />
          <TextField
            label={t('Node signing key file')}
            name="keyFile"
            defaultValue={config.identity.keyFile}
            hint={t(
              'Enter the path on the DSH host to enable capability tools. Community chats work without a key.',
            )}
          />
          <TextField
            label={t('Local node address')}
            type="url"
            name="endpoint"
            defaultValue={config.node?.endpoint}
          />
        </Section>
        <Section>
          <Peers t={t} peers={config.peers} />
          <SettingsDisclosure title={t('Advanced settings')}>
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
            <TextField
              label={t('Local node alias')}
              name="alias"
              defaultValue={config.node?.alias ?? 'local'}
            />
            <TextField label={t('Signing subject')} name="subject" defaultValue={config.subject} />
            <SettingsToggle
              label={t('Enable node administration')}
              name="admin"
              enabled={config.admin.enabled}
            />
            <NativeSelectField
              label={t('Admin authentication')}
              name="auth"
              defaultValue={config.admin.auth ?? ''}
            >
              <option value="">{t('Default')}</option>
              <option value="token">{t('Admin token')}</option>
              <option value="iam">IAM</option>
            </NativeSelectField>
            <TextField
              label={t('Admin credential name')}
              name="tokenKey"
              defaultValue={config.admin.tokenKey}
              required
            />
            <Lines
              label={t('Auto-enable tools (one alias/id@version per line)')}
              name="autoEnable"
              values={config.tools.autoEnable}
            />
            <TextField
              label={t('Request timeout (ms)')}
              type="number"
              name="timeoutMs"
              defaultValue={config.limits.timeoutMs}
              required
            />
            <TextField
              label={t('Envelope lifetime (seconds)')}
              type="number"
              name="envelopeTtlSeconds"
              defaultValue={config.limits.envelopeTtlSeconds}
              required
            />
            <TextField
              label={t('Tool output limit (characters)')}
              type="number"
              name="maxOutputChars"
              defaultValue={config.limits.maxOutputChars}
              required
            />
          </SettingsDisclosure>
        </Section>
        <div className="dshc-im-pad">
          <PrimaryButton type="submit" label={t('Save settings')} />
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
    <>
      {state.error && (
        <div className="dshc-im-pad">
          <ErrorBlock t={t} failure={state.error} onRetry={refresh} />
        </div>
      )}
      {!snapshot && !state.error && <SkeletonFeed t={t} />}
      {snapshot && (
        <>
          {!snapshot.writable && (
            <InfoNote>{t('This DSH profile exposes read-only plugin settings.')}</InfoNote>
          )}
          {snapshot.invalid && (
            <InfoNote role="alert">
              {t('Review the fields before saving. Invalid settings will be replaced.')}
            </InfoNote>
          )}
          {(snapshot.error || snapshot.communityError) && (
            <div className="dshc-im-pad">
              {snapshot.error && <ErrorBlock t={t} failure={snapshot.error} />}
              {snapshot.communityError && <ErrorBlock t={t} failure={snapshot.communityError} />}
            </div>
          )}
          <SettingsEditor
            key={snapshot.revision}
            snapshot={snapshot}
            t={t}
            busy={busy}
            save={(config) => void save(config)}
          />
          {saved && <InfoNote role="status">{t('Settings saved.')}</InfoNote>}
          {failure && (
            <div className="dshc-im-pad">
              <ErrorBlock t={t} failure={failure} />
              {failure.code === 'COMMONS_PLUGIN_SETTINGS_CONFLICT' && (
                <TextButton label={t('Reload settings')} onClick={refresh} />
              )}
            </div>
          )}
          <Section>
            <SettingsDisclosure title={t('Admin token')}>
              <SecretsSection
                key={snapshot.config.admin.tokenKey}
                t={t}
                onChanged={() => window.dispatchEvent(new Event(SETTINGS_CHANGED))}
              />
            </SettingsDisclosure>
          </Section>
        </>
      )}
    </>
  );
}
