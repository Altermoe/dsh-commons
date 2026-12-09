/**
 * Administration and credential surfaces. Every request goes through the Host's
 * admin route, which owns the token and the node link; the token value is written
 * once and never read back.
 * @module
 */
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { failureOf, getJson, invalidJson, isInitialRequest, postJson, useRequest } from '../api.js';
import { managedNodeFailure } from '../managed-nodes.js';
import { SETTINGS_CHANGED } from '../constants.js';
import { ChipTabs } from '../im/primitives.js';
import { SkeletonBlocks } from './skeleton.js';
import type {
  AdminFormState,
  AdminPayload,
  Failure,
  ManagedNode,
  RequestState,
  SecretsPayload,
  Translate,
} from '../types.js';
import {
  Button,
  Empty,
  ErrorBlock,
  Field,
  KV,
  Loading,
  TextArea,
  TextInput,
  PasswordInput,
} from './primitives.js';

/** Guided admin actions with a data-driven form. */
type PublishAction = 'catalog.publish' | 'catalog.retire' | 'im.publish';
type GuidedAction = 'grants.create' | 'peers.upsert' | PublishAction;
type AdminTab = 'grants' | 'peers' | 'audit' | 'publishing';

/** One guided form: field list, labels, and the request body it builds. */
interface AdminFormSpec {
  title: string;
  fields: [name: string, label: string, multiline?: boolean][];
  build: (state: AdminFormState) => Record<string, unknown>;
}

/** Action forms; `build` turns the shared form object into the admin request body. */
const ADMIN_FORMS: Record<GuidedAction, AdminFormSpec> = {
  'grants.create': {
    title: 'Grant access',
    fields: [
      ['subject', 'Who gets access (identity ID)'],
      ['capabilityId', 'Capability ID'],
      ['scopes', 'Allowed permissions (comma separated)'],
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
    title: 'Save trusted node',
    fields: [
      ['nodeId', 'Node ID'],
      ['name', 'Name'],
      ['endpoint', 'Node address (URL)'],
      ['publicKeyJwk', 'Node public key (JWK JSON)', true],
      ['trustLevel', 'Allow this node to'],
    ],
    build: (state) => ({
      nodeId: state.nodeId ?? '',
      name: state.name ?? '',
      endpoint: state.endpoint ?? '',
      publicKeyJwk: JSON.parse(String(state.publicKeyJwk ?? '')),
      trustLevel: state.trustLevel === 'invoke' ? 'invoke' : 'catalog',
    }),
  },
  'catalog.publish': {
    title: 'Publish capability',
    fields: [['manifest', 'Capability manifest (JSON)', true]],
    build: (state) => ({ manifest: JSON.parse(state.manifest ?? '') }),
  },
  'catalog.retire': {
    title: 'Retire capability',
    fields: [
      ['capabilityId', 'Capability ID'],
      ['version', 'Version'],
    ],
    build: (state) => ({ capabilityId: state.capabilityId ?? '', version: state.version ?? '' }),
  },
  'im.publish': {
    title: 'Publish catalog to a chat',
    fields: [
      ['channelId', 'Destination chat ID'],
      ['peerNodeId', 'Receiving node ID'],
    ],
    build: (state) => ({
      channelId: state.channelId ?? '',
      peerNodeId: state.peerNodeId ?? '',
    }),
  },
};

const PUBLISH_ACTIONS: readonly PublishAction[] = [
  'catalog.publish',
  'catalog.retire',
  'im.publish',
];

/** Which list a successful mutation refreshes. */
const ADMIN_RELOAD: Record<string, string> = {
  'grants.create': 'grants',
  'grants.revoke': 'grants',
  'peers.upsert': 'peers',
  'peers.revoke': 'peers',
};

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
  if (isInitialRequest(state)) return <SkeletonBlocks t={t} count={1} />;
  if (data === null)
    return state.error && <ErrorBlock t={t} failure={state.error} onRetry={load} />;
  return (
    <div className="dshc-u-section">
      {state.error && <ErrorBlock t={t} failure={state.error} onRetry={load} />}
      <strong>{t(data.configured === true ? 'Token configured' : 'Token missing')}</strong>
      {data.writable === true ? (
        <>
          <p className="dshc-im-commons-copy">
            {t('Ask the node administrator for a token, then save it in this DSH profile.')}
          </p>
          <form className="dshc-u-form" onSubmit={save}>
            <Field label={t('New admin token')}>
              <PasswordInput value={value} onChange={setValue} />
            </Field>
            <div className="dshc-u-actions">
              <Button
                type="submit"
                primary
                label={t('Save token')}
                disabled={busy || value.trim() === ''}
              />
              {data.configured === true && data.source !== 'environment' ? (
                <Button
                  label={t('Remove token')}
                  onClick={() => setConfirming(true)}
                  disabled={busy || confirming}
                />
              ) : null}
            </div>
          </form>
          {confirming && (
            <div className="dshc-u-section">
              <span>{t('Remove the saved admin token?')}</span>
              <div className="dshc-u-actions">
                <Button label={t('Cancel')} onClick={() => setConfirming(false)} disabled={busy} />
                <Button
                  label={t('Remove token')}
                  onClick={() => void write(true)}
                  disabled={busy}
                />
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="dshc-im-commons-copy">
          {t('This profile can only read token status. Set the token in the DSH host environment.')}
        </p>
      )}
      {notice === null ? null : (
        <p className="dshc-im-commons-copy" role="status">
          {notice}
        </p>
      )}
      <details className="dshc-im-commons-details">
        <summary>{t('Token storage details')}</summary>
        <KV label={t('Configuration key')} value={data.key ?? t('Not set')} />
        <KV label={t('Source')} value={data.source ? t(data.source) : t('Not set')} />
      </details>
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
      {spec.fields.map(([name, label, multiline]) => (
        <Field key={name} label={t(label)} wide={multiline === true}>
          {multiline === true ? (
            <TextArea value={formState[name] ?? ''} onChange={bind(name)} />
          ) : name === 'trustLevel' ? (
            <select
              className="dshc-u-select"
              value={formState[name] ?? 'catalog'}
              onChange={(event) => bind(name)(event.currentTarget.value)}
            >
              <option value="catalog">{t('Read the catalog')}</option>
              <option value="invoke">{t('Read the catalog and run capabilities')}</option>
            </select>
          ) : (
            <TextInput value={formState[name] ?? ''} onChange={bind(name)} />
          )}
        </Field>
      ))}
      <Button type="submit" primary label={t(spec.title)} disabled={busy} />
    </form>
  );
}

/** Publishing controls for the existing catalog and IM operations. */
function PublishForm({
  t,
  busy,
  submit,
}: {
  t: Translate;
  busy: boolean;
  submit: (action: string, body: unknown) => void;
}): ReactNode {
  const [action, setAction] = useState<PublishAction>('catalog.publish');
  return (
    <>
      <Field label={t('Publishing action')}>
        <select
          className="dshc-u-select"
          value={action}
          onChange={(event) => {
            const next = PUBLISH_ACTIONS.find((id) => id === event.currentTarget.value);
            if (next !== undefined) setAction(next);
          }}
        >
          {PUBLISH_ACTIONS.map((id) => (
            <option key={id} value={id}>
              {t(ADMIN_FORMS[id].title)}
            </option>
          ))}
        </select>
      </Field>
      <AdminForm key={action} t={t} action={action} busy={busy} submit={submit} />
    </>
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
  if (isInitialRequest(state)) return <SkeletonBlocks t={t} />;
  return (
    <>
      {state.data &&
        (rows.length === 0 ? (
          <Empty text={emptyText} />
        ) : (
          <div className="dshc-u-list">{rows}</div>
        ))}
      {state.error && (
        <ErrorBlock t={t} failure={managedNodeFailure(t, state.error)} onRetry={reload} />
      )}
    </>
  );
}

/**
 * Administration: grants, peers, audit, and publishing. Every request goes
 * through the Host's admin route, which owns the token and the node link.
 */
export function AdminSection({
  t,
  initialTab = 'grants',
  target,
  openToken,
  finishGuide,
}: {
  t: Translate;
  initialTab?: AdminTab;
  target: Pick<ManagedNode, 'id' | 'revision'> | { localEndpoint: string };
  openToken?: () => void;
  finishGuide?: () => void;
}): ReactNode {
  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [response, setResponse] = useState<AdminPayload | null>(null);
  const localEndpoint = 'localEndpoint' in target ? target.localEndpoint : undefined;
  const id = 'id' in target ? target.id : undefined;
  const revision = 'revision' in target ? target.revision : undefined;
  const scope = JSON.stringify([localEndpoint, id, revision]);
  const [grants, runGrants] = useRequest<AdminPayload>(true, scope);
  const [peers, runPeers] = useRequest<AdminPayload>(true, scope);
  const [audit, runAudit] = useRequest<AdminPayload>(true, scope);
  const requestAdmin = useCallback(
    (action: string, body: object = {}) =>
      postJson<AdminPayload>('admin', {
        action,
        ...body,
        target: localEndpoint === undefined ? { id, revision } : { localEndpoint },
      }),
    [id, revision, localEndpoint],
  );
  const reloadGrants = useCallback(
    () => runGrants(() => requestAdmin('grants.list')),
    [requestAdmin, runGrants],
  );
  const reloadPeers = useCallback(
    () => runPeers(() => requestAdmin('peers.list')),
    [requestAdmin, runPeers],
  );
  const reloadAudit = useCallback(
    () => runAudit(() => requestAdmin('audit.list')),
    [requestAdmin, runAudit],
  );
  useLayoutEffect(() => {
    if (tab === 'grants') void reloadGrants();
    else if (tab === 'peers') void reloadPeers();
    else if (tab === 'audit') void reloadAudit();
  }, [tab, reloadGrants, reloadPeers, reloadAudit]);
  useEffect(() => {
    if (tab !== 'peers') return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void reloadPeers();
    };
    window.addEventListener(SETTINGS_CHANGED, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [tab, reloadPeers]);
  const submit = async (action: string, body: unknown): Promise<void> => {
    if (busy) return;
    setResponse(null);
    if (action === 'invalid') {
      setFailure(body as Failure);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const data = await requestAdmin(action, body as object);
      setResponse(data);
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
  const descriptions: Record<AdminTab, string> = {
    grants: 'Choose which identities can run a capability on this node.',
    peers: 'Review which nodes you trust and what they can do.',
    audit: 'Review recent requests and whether they were allowed.',
    publishing: 'Publish or retire a capability, or share the catalog with an IM chat.',
  };
  let body: ReactNode;
  if (tab === 'grants') {
    const rows = (grants.data?.grants ?? []).map((grant, index) => (
      <div className="dshc-u-listitem" key={grant.grantId ?? `grant-${index}`}>
        <div className="dshc-u-row">
          <strong className="dshc-im-commons-copy">
            {grant.capabilityId ?? t('Unknown capability')}
          </strong>
          <span className="dshc-u-spacer" />
          {grant.revokedAt ? (
            <span className="dshc-u-muted">{t('Revoked')}</span>
          ) : (
            <Button
              small
              label={t('Revoke')}
              disabled={busy || grant.grantId === undefined}
              onClick={() => void submit('grants.revoke', { grantId: grant.grantId })}
            />
          )}
        </div>
        <KV label={t('Granted to')} value={grant.subject ?? t('Not set')} />
        <KV label={t('Expires')} value={grant.expiresAt ?? t('No expiration')} />
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          <KV label={t('Grant ID')} value={grant.grantId} />
          <KV label={t('Permissions')} value={grant.scopes?.join(', ')} />
          <KV label={t('Granted at')} value={grant.issuedAt} />
        </details>
      </div>
    ));
    body = (
      <div className="dshc-u-section">
        <AdminList
          t={t}
          state={grants}
          emptyText={t('No access grants yet.')}
          rows={rows}
          reload={reloadGrants}
        />
        <details className="dshc-im-commons-details">
          <summary>{t('New access grant')}</summary>
          <AdminForm
            t={t}
            action="grants.create"
            busy={busy}
            submit={(a, b) => void submit(a, b)}
          />
        </details>
      </div>
    );
  } else if (tab === 'peers') {
    const verified = Array.isArray(peers.data?.peers);
    const denied = peers.error?.status === 401 || peers.error?.status === 403;
    const rows = (peers.data?.peers ?? []).map((peer, index) => (
      <div className="dshc-u-listitem" key={peer.nodeId ?? `peer-${index}`}>
        <div className="dshc-u-row">
          <strong className="dshc-im-commons-copy">
            {peer.name ?? peer.nodeId ?? t('Unknown node')}
          </strong>
          <span className="dshc-u-spacer" />
          {peer.revokedAt ? (
            <span className="dshc-u-muted">{t('Revoked')}</span>
          ) : (
            <Button
              small
              label={t('Revoke trust')}
              disabled={busy || peer.nodeId === undefined}
              onClick={() => void submit('peers.revoke', { nodeId: peer.nodeId })}
            />
          )}
        </div>
        <KV label={t('Node address')} value={peer.endpoint} />
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          <KV label={t('Node ID')} value={peer.nodeId} />
          <KV
            label={t('Trust level')}
            value={
              peer.trustLevel === 'catalog'
                ? t('Read the catalog')
                : peer.trustLevel === 'invoke'
                  ? t('Read the catalog and run capabilities')
                  : peer.trustLevel
            }
          />
          <KV label={t('Added at')} value={peer.createdAt} />
        </details>
      </div>
    ));
    body = (
      <div className="dshc-u-section">
        {verified && (
          <div className="dshc-u-section">
            <p role="status">{t('Node administration verified')}</p>
            <div className="dshc-u-row">
              {finishGuide && <Button small label={t('Finish')} onClick={finishGuide} />}
              <Button small label={t('Refresh')} onClick={() => void reloadPeers()} />
            </div>
          </div>
        )}
        <AdminList
          t={t}
          state={peers}
          emptyText={t('No trusted nodes yet.')}
          rows={rows}
          reload={reloadPeers}
        />
        {denied && openToken && (
          <>
            <p className="dshc-u-muted">
              {t(
                'The node rejected this credential. Save a valid admin token and retry Trusted nodes.',
              )}
            </p>
            <Button small label={t('Set admin token')} onClick={openToken} />
          </>
        )}
        <details className="dshc-im-commons-details">
          <summary>{t('Add or update a trusted node')}</summary>
          <AdminForm t={t} action="peers.upsert" busy={busy} submit={(a, b) => void submit(a, b)} />
        </details>
      </div>
    );
  } else if (tab === 'audit') {
    const rows = (audit.data?.invocations ?? []).map((record, index) => (
      <div className="dshc-u-listitem" key={record.requestId ?? `audit-${index}`}>
        <strong className="dshc-im-commons-copy">
          {record.capabilityId ?? t('Unknown capability')}
        </strong>
        <KV
          label={t('Result')}
          value={record.outcome === undefined ? t('Not set') : t(record.outcome)}
        />
        <KV label={t('Time')} value={record.createdAt} />
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          <KV label={t('Version')} value={record.capabilityVersion} />
          <KV label={t('Request ID')} value={record.requestId} />
          <KV label={t('Decision')} value={record.decision} />
          {record.durationMs === undefined ? null : (
            <KV label={t('Duration')} value={t('{duration} ms', { duration: record.durationMs })} />
          )}
        </details>
      </div>
    ));
    body = (
      <AdminList
        t={t}
        state={audit}
        emptyText={t('No requests recorded yet.')}
        rows={rows}
        reload={reloadAudit}
      />
    );
  } else {
    body = <PublishForm t={t} busy={busy} submit={(a, b) => void submit(a, b)} />;
  }
  const data = response ?? {};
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
      <div className="dshc-im-commons-tabs">
        <ChipTabs
          label={t('Node management sections')}
          value={tab}
          options={[
            { value: 'grants', label: t('Access grants') },
            { value: 'peers', label: t('Trusted nodes') },
            { value: 'audit', label: t('Call history') },
            { value: 'publishing', label: t('Publishing') },
          ]}
          onChange={(next) => {
            setTab(next);
            setFailure(null);
            setResponse(null);
          }}
        />
      </div>
      <p className="dshc-im-commons-copy">{t(descriptions[tab])}</p>
      {busy ? <Loading t={t} /> : null}
      {failure === null ? null : <ErrorBlock t={t} failure={managedNodeFailure(t, failure)} />}
      {body}
      {responseLine}
    </div>
  );
}
