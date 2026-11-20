/**
 * Administration and credential surfaces. Every request goes through the Host's
 * admin route, which owns the token and the node link; the token value is written
 * once and never read back.
 * @module
 */
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { failureOf, getJson, invalidJson, postJson, useRequest } from '../api.js';
import type {
  AdminFormState,
  AdminPayload,
  AdminStatus,
  Failure,
  RequestState,
  Translate,
} from '../types.js';
import {
  Button,
  Empty,
  ErrorBlock,
  Field,
  Loading,
  SectionHead,
  TextArea,
  TextInput,
  PasswordInput,
} from './primitives.js';

/** Guided admin actions with a data-driven form. */
type GuidedAction = 'grants.create' | 'peers.upsert';

/** One guided form: field list, labels, and the request body it builds. */
interface AdminFormSpec {
  title: string;
  fields: [name: string, label: string, multiline?: boolean][];
  build: (state: AdminFormState) => Record<string, unknown>;
}

/** Action forms; `build` turns the shared form object into the admin request body. */
const ADMIN_FORMS: Record<GuidedAction, AdminFormSpec> = {
  'grants.create': {
    title: 'Create grant',
    fields: [
      ['subject', 'Subject'],
      ['capabilityId', 'Capability id'],
      ['scopes', 'Scopes (comma separated)'],
      ['expiresAt', 'Expires at (ISO 8601, optional)'],
    ],
    build: (state) => ({
      subject: state.subject ?? '',
      capabilityId: state.capabilityId ?? '',
      scopes: String(state.scopes ?? '')
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part !== ''),
      ...(state.expiresAt ? { expiresAt: state.expiresAt } : {}),
    }),
  },
  'peers.upsert': {
    title: 'Upsert peer',
    fields: [
      ['nodeId', 'Node id'],
      ['name', 'Name'],
      ['endpoint', 'Endpoint'],
      ['publicKeyJwk', 'Public key JWK (JSON)', true],
      ['trustLevel', 'Trust level'],
    ],
    build: (state) => ({
      nodeId: state.nodeId ?? '',
      name: state.name ?? '',
      endpoint: state.endpoint ?? '',
      publicKeyJwk: JSON.parse(String(state.publicKeyJwk ?? '')),
      trustLevel: state.trustLevel === 'catalog' ? 'catalog' : 'invoke',
    }),
  },
};

/** Other admin actions run from one labelled JSON request form. */
const ADMIN_ACTIONS = [
  'catalog.publish',
  'catalog.retire',
  'im.publish',
  'grants.revoke',
  'peers.revoke',
  'grants.list',
  'peers.list',
  'audit.list',
] as const;

/** Which list a successful mutation refreshes. */
const ADMIN_RELOAD: Record<string, string> = {
  'grants.create': 'grants',
  'grants.revoke': 'grants',
  'peers.upsert': 'peers',
  'peers.revoke': 'peers',
};

/** Admin token status and one-way value write; the value itself never returns. */
export function SecretsSection({ t }: { t: Translate }): ReactNode {
  const [state, run] = useRequest<{
    configured?: boolean;
    key?: string;
    source?: string;
    writable?: boolean;
  }>();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => run(() => getJson('secrets')), [run]);
  useEffect(() => {
    void load();
  }, [load]);
  const write = async (clearing: boolean): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      await postJson('secrets', clearing ? { clear: true } : { value });
      setValue('');
      await load();
      setNotice(t(clearing ? 'Token cleared.' : 'Token saved.'));
    } catch (error) {
      setNotice(t('Request failed: {message}', { message: failureOf(error).message }));
    } finally {
      setBusy(false);
    }
  };
  const save = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void write(value === '');
  };
  const data = state.data;
  let statusLine: ReactNode = <Loading t={t} />;
  if (state.phase === 'error') {
    statusLine =
      state.error === null ? null : <ErrorBlock t={t} failure={state.error} onRetry={load} />;
  } else if (data !== null && data !== undefined) {
    statusLine = (
      <div className="dshc-u-actions">
        <span className="dshc-u-badge">
          {data.configured === true ? t('Token configured') : t('Token missing')}
        </span>
        {typeof data.key === 'string' ? (
          <span className="dshc-u-muted dshc-u-code">{data.key}</span>
        ) : null}
        {data.source === undefined ? null : (
          <span className="dshc-u-muted">
            {t('source: {source}', { source: String(data.source) })}
          </span>
        )}
        <span className="dshc-u-muted">
          {data.writable === true
            ? t('Credentials are writable in this profile.')
            : t('Credentials are read-only in this profile.')}
        </span>
      </div>
    );
  }
  const clear = (): void => {
    void write(true);
  };
  return (
    <div className="dshc-u-section">
      <h3 className="dshc-u-title">{t('Admin token')}</h3>
      {statusLine}
      <p className="dshc-u-muted">{t('The token value is never read back or displayed.')}</p>
      <form className="dshc-u-form" onSubmit={save}>
        <Field label={t('Token value')}>
          <PasswordInput value={value} onChange={setValue} />
        </Field>
        <div className="dshc-u-actions">
          <Button type="submit" primary label={t('Save')} disabled={busy} />
          <Button small label={t('Clear token')} onClick={clear} disabled={busy} />
        </div>
      </form>
      {notice === null ? null : <p className="dshc-u-muted">{notice}</p>}
    </div>
  );
}

/** One data-driven admin form for the guided write actions. */
function AdminForm({
  t,
  action,
  busy,
  submit,
}: {
  t: Translate;
  action: GuidedAction;
  busy: boolean;
  submit: (action: string, body: unknown) => void;
}): ReactNode {
  const spec = ADMIN_FORMS[action];
  const [formState, setFormState] = useState<AdminFormState>({});
  const bind =
    (name: string) =>
    (value: string): void => {
      setFormState((current) => ({ ...current, [name]: value }));
    };
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    let body: Record<string, unknown>;
    try {
      body = spec.build(formState);
    } catch {
      submit('invalid', invalidJson(t));
      return;
    }
    submit(action, body);
  };
  return (
    <form className="dshc-u-form dshc-u-formgrid" onSubmit={onSubmit}>
      <h4 className="dshc-u-subtitle">{t(spec.title)}</h4>
      {spec.fields.map(([name, label, multiline]) => (
        <Field key={name} label={t(label)} wide={multiline === true}>
          {multiline === true ? (
            <TextArea value={formState[name] ?? ''} onChange={bind(name)} />
          ) : (
            <TextInput value={formState[name] ?? ''} onChange={bind(name)} />
          )}
        </Field>
      ))}
      <Button type="submit" primary label={t(spec.title)} disabled={busy} />
    </form>
  );
}

/** Free-form admin request: action select plus JSON body. */
function AdminConsole({
  t,
  busy,
  submit,
}: {
  t: Translate;
  busy: boolean;
  submit: (action: string, body: unknown) => void;
}): ReactNode {
  const [action, setAction] = useState<string>(ADMIN_ACTIONS[0]);
  const [body, setBody] = useState('{}');
  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    let parsed: unknown;
    try {
      parsed = body.trim() === '' ? {} : JSON.parse(body);
    } catch {
      submit('invalid', invalidJson(t));
      return;
    }
    submit(action, parsed);
  };
  return (
    <form className="dshc-u-form" onSubmit={onSubmit}>
      <h4 className="dshc-u-subtitle">{t('Other admin action')}</h4>
      <Field label={t('Action')}>
        <select
          className="dshc-u-select"
          value={action}
          onChange={(event) => setAction(event.target.value)}
        >
          {ADMIN_ACTIONS.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('JSON body')}>
        <TextArea value={body} onChange={setBody} placeholder="{}" />
      </Field>
      <Button type="submit" primary label={t('Run')} disabled={busy} />
    </form>
  );
}

/** One loaded admin list; rows come from the caller so each shape stays explicit. */
function AdminList<T>({
  t,
  state,
  emptyText,
  rows,
  reload,
}: {
  t: Translate;
  state: RequestState<T>;
  emptyText: string;
  rows: ReactNode[];
  reload: () => void;
}): ReactNode {
  if (state.phase === 'loading') return <Loading t={t} />;
  if (state.phase === 'error') {
    return state.error === null ? null : (
      <ErrorBlock t={t} failure={state.error} onRetry={reload} />
    );
  }
  return rows.length === 0 ? <Empty text={emptyText} /> : <div className="dshc-u-list">{rows}</div>;
}

/**
 * Administration: grants, peers, audit, and publishing. Every request goes
 * through the Host's admin route, which owns the token and the node link.
 */
export function AdminSection({ t, admin }: { t: Translate; admin: AdminStatus }): ReactNode {
  const [tab, setTab] = useState('grants');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [response, setResponse] = useState<{ action: string; data: AdminPayload } | null>(null);
  const [grants, runGrants] = useRequest<AdminPayload>();
  const [peers, runPeers] = useRequest<AdminPayload>();
  const [audit, runAudit] = useRequest<AdminPayload>();
  const reloadGrants = useCallback(
    () => runGrants(() => postJson<AdminPayload>('admin', { action: 'grants.list' })),
    [runGrants],
  );
  const reloadPeers = useCallback(
    () => runPeers(() => postJson<AdminPayload>('admin', { action: 'peers.list' })),
    [runPeers],
  );
  const reloadAudit = useCallback(
    () => runAudit(() => postJson<AdminPayload>('admin', { action: 'audit.list' })),
    [runAudit],
  );
  useEffect(() => {
    if (tab === 'grants') void reloadGrants();
    else if (tab === 'peers') void reloadPeers();
    else if (tab === 'audit') void reloadAudit();
  }, [tab, reloadGrants, reloadPeers, reloadAudit]);
  const submit = async (action: string, body: unknown): Promise<void> => {
    if (action === 'invalid') {
      setFailure(body as Failure);
      return;
    }
    setBusy(true);
    setFailure(null);
    setResponse(null);
    try {
      const data = await postJson<AdminPayload>('admin', { action, ...(body as object) });
      setResponse({ action, data });
      const reload = ADMIN_RELOAD[action];
      if (reload === 'grants') await reloadGrants();
      else if (reload === 'peers') await reloadPeers();
      else if (reload === 'audit') await reloadAudit();
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      setBusy(false);
    }
  };
  const labels: Record<string, string> = {
    grants: 'Grants',
    peers: 'Peers',
    audit: 'Audit',
    publishing: 'Publishing',
  };
  let body: ReactNode = null;
  if (tab === 'grants') {
    const rows = (grants.data?.grants ?? []).map((grant, index) => (
      <div className="dshc-u-listitem" key={grant.grantId ?? `grant-${index}`}>
        <div className="dshc-u-row">
          <span className="dshc-u-code">{String(grant.grantId ?? `grant-${index}`)}</span>
          <span className="dshc-u-spacer" />
          <Button
            small
            label={t('Revoke')}
            onClick={() => void submit('grants.revoke', { grantId: grant.grantId })}
          />
        </div>
        <span className="dshc-u-muted">
          {`${grant.subject ?? '?'} · ${grant.capabilityId ?? '?'} · ${Array.isArray(grant.scopes) ? grant.scopes.join(', ') : '?'}`}
        </span>
        <span className="dshc-u-muted">
          {`issued ${grant.issuedAt ?? '?'} · expires ${grant.expiresAt ?? 'never'}${grant.revokedAt ? ` · revoked ${grant.revokedAt}` : ''}`}
        </span>
      </div>
    ));
    body = (
      <div className="dshc-u-section">
        <AdminList
          t={t}
          state={grants}
          emptyText={t('No grants returned.')}
          rows={rows}
          reload={reloadGrants}
        />
        <AdminForm t={t} action="grants.create" busy={busy} submit={(a, b) => void submit(a, b)} />
      </div>
    );
  } else if (tab === 'peers') {
    const rows = (peers.data?.peers ?? []).map((peer, index) => (
      <div className="dshc-u-listitem" key={peer.nodeId ?? `peer-${index}`}>
        <div className="dshc-u-row">
          <span className="dshc-u-code">{String(peer.nodeId ?? `peer-${index}`)}</span>
          <span className="dshc-u-spacer" />
          <Button
            small
            label={t('Revoke')}
            onClick={() => void submit('peers.revoke', { nodeId: peer.nodeId })}
          />
        </div>
        <span className="dshc-u-muted">
          {`${peer.name ?? '?'} · ${peer.endpoint ?? '?'} · ${peer.trustLevel ?? '?'}`}
        </span>
        <span className="dshc-u-muted">
          {`${peer.createdAt ?? '?'}${peer.revokedAt ? ` · revoked ${peer.revokedAt}` : ''}`}
        </span>
      </div>
    ));
    body = (
      <div className="dshc-u-section">
        <AdminList
          t={t}
          state={peers}
          emptyText={t('No peers returned.')}
          rows={rows}
          reload={reloadPeers}
        />
        <AdminForm t={t} action="peers.upsert" busy={busy} submit={(a, b) => void submit(a, b)} />
      </div>
    );
  } else if (tab === 'audit') {
    const rows = (audit.data?.invocations ?? []).map((record, index) => (
      <div className="dshc-u-listitem" key={record.requestId ?? `audit-${index}`}>
        <span className="dshc-u-code">
          {`${record.requestId ?? '?'} · ${record.capabilityId ?? '?'}@${record.capabilityVersion ?? '?'}`}
        </span>
        <span className="dshc-u-muted">
          {`${record.outcome ?? '?'} · ${record.decision ?? '?'} · ${record.durationMs ?? '?'} ms · ${record.createdAt ?? '?'}`}
        </span>
      </div>
    ));
    body = (
      <AdminList
        t={t}
        state={audit}
        emptyText={t('No audit records returned.')}
        rows={rows}
        reload={reloadAudit}
      />
    );
  } else {
    body = <AdminConsole t={t} busy={busy} submit={(a, b) => void submit(a, b)} />;
  }
  const data = response?.data ?? {};
  let responseLine: ReactNode = null;
  if (response !== null) {
    if (data.peer) {
      responseLine = (
        <p className="dshc-u-muted">
          {t('Peer saved: {nodeId}', { nodeId: String(data.peer.nodeId ?? '?') })}
        </p>
      );
    } else if (data.grant) {
      responseLine = (
        <p className="dshc-u-muted">
          {t('Grant saved: {grantId}', { grantId: String(data.grant.grantId ?? '?') })}
        </p>
      );
    } else if (data.capability) {
      responseLine = (
        <p className="dshc-u-muted">
          {t('Capability {id}@{version}: {status}', {
            id: String(data.capability.id ?? '?'),
            version: String(data.capability.version ?? '?'),
            status: String(data.capability.status ?? '?'),
          })}
        </p>
      );
    } else {
      responseLine = <p className="dshc-u-muted">{t('Request completed.')}</p>;
    }
  }
  return (
    <div className="dshc-u-section">
      <SectionHead title={t('Administration')} />
      {admin.tokenConfigured !== true ? (
        <p className="dshc-u-warn">{t('Write the admin token below.')}</p>
      ) : null}
      <div className="dshc-u-tabs">
        {Object.entries(labels).map(([id, label]) => (
          <Button key={id} small primary={tab === id} label={t(label)} onClick={() => setTab(id)} />
        ))}
      </div>
      {busy ? <Loading t={t} /> : null}
      {failure === null ? null : <ErrorBlock t={t} failure={failure} />}
      {body}
      {responseLine}
    </div>
  );
}
