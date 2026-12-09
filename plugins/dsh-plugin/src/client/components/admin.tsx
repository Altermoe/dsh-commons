/**
 * Node administration screens. The Host's admin route owns the node link and
 * its credentials.
 * @module
 */
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { failureOf, invalidJson, isInitialRequest, postJson, useRequest } from '../api.js';
import { managedNodeFailure } from '../managed-nodes.js';
import { SETTINGS_CHANGED } from '../constants.js';
import {
  ChipTabs,
  ListRow,
  NativeSelectField,
  PrimaryButton,
  Section,
  StatLine,
  TextButton,
  TextField,
} from '../im/primitives.js';
import { InfoNote, SettingsDisclosure } from '../im/settings/shared.js';
import { SkeletonBlocks } from './skeleton.js';
import type {
  AdminFormState,
  AdminPayload,
  Failure,
  ManagedNode,
  RequestState,
  Translate,
} from '../types.js';
import { ErrorBlock } from './primitives.js';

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
    <form onSubmit={onSubmit}>
      {spec.fields.map(([name, label, multiline]) =>
        name === 'trustLevel' ? (
          <NativeSelectField
            key={name}
            label={t(label)}
            value={formState[name] ?? 'catalog'}
            onChange={bind(name)}
          >
            <option value="catalog">{t('Read the catalog')}</option>
            <option value="invoke">{t('Read the catalog and run capabilities')}</option>
          </NativeSelectField>
        ) : (
          <TextField
            key={name}
            label={t(label)}
            value={formState[name] ?? ''}
            multiline={multiline}
            onChange={bind(name)}
          />
        ),
      )}
      <div className="dshc-im-pad">
        <PrimaryButton type="submit" label={t(spec.title)} disabled={busy} />
      </div>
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
    <Section>
      <NativeSelectField
        label={t('Publishing action')}
        value={action}
        onChange={(value) => {
          const next = PUBLISH_ACTIONS.find((id) => id === value);
          if (next !== undefined) setAction(next);
        }}
      >
        {PUBLISH_ACTIONS.map((id) => (
          <option key={id} value={id}>
            {t(ADMIN_FORMS[id].title)}
          </option>
        ))}
      </NativeSelectField>
      <AdminForm key={action} t={t} action={action} busy={busy} submit={submit} />
    </Section>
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
  if (isInitialRequest(state)) {
    return (
      <Section>
        <SkeletonBlocks t={t} />
      </Section>
    );
  }
  return (
    <>
      {state.data &&
        (rows.length === 0 ? (
          <Section>
            <InfoNote>{emptyText}</InfoNote>
          </Section>
        ) : (
          rows
        ))}
      {state.error && (
        <Section>
          <ErrorBlock t={t} failure={managedNodeFailure(t, state.error)} onRetry={reload} />
        </Section>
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
      <Section key={grant.grantId ?? `grant-${index}`}>
        <ListRow
          title={grant.capabilityId ?? t('Unknown capability')}
          right={
            grant.revokedAt ? (
              t('Revoked')
            ) : (
              <TextButton
                tone="danger"
                label={t('Revoke')}
                disabled={busy || grant.grantId === undefined}
                onClick={() => void submit('grants.revoke', { grantId: grant.grantId })}
              />
            )
          }
        />
        <StatLine label={t('Granted to')} value={grant.subject ?? t('Not set')} />
        <StatLine label={t('Expires')} value={grant.expiresAt ?? t('No expiration')} />
        <SettingsDisclosure title={t('Technical details')}>
          <StatLine label={t('Grant ID')} value={grant.grantId} />
          <StatLine label={t('Permissions')} value={grant.scopes?.join(', ')} />
          <StatLine label={t('Granted at')} value={grant.issuedAt} />
        </SettingsDisclosure>
      </Section>
    ));
    body = (
      <>
        <AdminList
          t={t}
          state={grants}
          emptyText={t('No access grants yet.')}
          rows={rows}
          reload={reloadGrants}
        />
        <Section>
          <SettingsDisclosure title={t('New access grant')}>
            <AdminForm
              t={t}
              action="grants.create"
              busy={busy}
              submit={(a, b) => void submit(a, b)}
            />
          </SettingsDisclosure>
        </Section>
      </>
    );
  } else if (tab === 'peers') {
    const verified = Array.isArray(peers.data?.peers);
    const denied = peers.error?.status === 401 || peers.error?.status === 403;
    const rows = (peers.data?.peers ?? []).map((peer, index) => (
      <Section key={peer.nodeId ?? `peer-${index}`}>
        <ListRow
          title={peer.name ?? peer.nodeId ?? t('Unknown node')}
          right={
            peer.revokedAt ? (
              t('Revoked')
            ) : (
              <TextButton
                tone="danger"
                label={t('Revoke trust')}
                disabled={busy || peer.nodeId === undefined}
                onClick={() => void submit('peers.revoke', { nodeId: peer.nodeId })}
              />
            )
          }
        />
        <StatLine label={t('Node address')} value={peer.endpoint} />
        <SettingsDisclosure title={t('Technical details')}>
          <StatLine label={t('Node ID')} value={peer.nodeId} />
          <StatLine
            label={t('Trust level')}
            value={
              peer.trustLevel === 'catalog'
                ? t('Read the catalog')
                : peer.trustLevel === 'invoke'
                  ? t('Read the catalog and run capabilities')
                  : peer.trustLevel
            }
          />
          <StatLine label={t('Added at')} value={peer.createdAt} />
        </SettingsDisclosure>
      </Section>
    ));
    body = (
      <>
        {verified && (
          <Section>
            <InfoNote role="status">{t('Node administration verified')}</InfoNote>
            {finishGuide && <ListRow title={t('Finish')} icon="check" onClick={finishGuide} />}
            <ListRow title={t('Refresh')} icon="refresh" onClick={() => void reloadPeers()} />
          </Section>
        )}
        <AdminList
          t={t}
          state={peers}
          emptyText={t('No trusted nodes yet.')}
          rows={rows}
          reload={reloadPeers}
        />
        {denied && openToken && (
          <Section>
            <InfoNote>
              {t(
                'The node rejected this credential. Save a valid admin token and retry Trusted nodes.',
              )}
            </InfoNote>
            <ListRow title={t('Set admin token')} icon="key" chevron onClick={openToken} />
          </Section>
        )}
        <Section>
          <SettingsDisclosure title={t('Add or update a trusted node')}>
            <AdminForm
              t={t}
              action="peers.upsert"
              busy={busy}
              submit={(a, b) => void submit(a, b)}
            />
          </SettingsDisclosure>
        </Section>
      </>
    );
  } else if (tab === 'audit') {
    const rows = (audit.data?.invocations ?? []).map((record, index) => (
      <Section key={record.requestId ?? `audit-${index}`}>
        <ListRow title={record.capabilityId ?? t('Unknown capability')} />
        <StatLine
          label={t('Result')}
          value={record.outcome === undefined ? t('Not set') : t(record.outcome)}
        />
        <StatLine label={t('Time')} value={record.createdAt} />
        <SettingsDisclosure title={t('Technical details')}>
          <StatLine label={t('Version')} value={record.capabilityVersion} />
          <StatLine label={t('Request ID')} value={record.requestId} />
          <StatLine label={t('Decision')} value={record.decision} />
          {record.durationMs === undefined ? null : (
            <StatLine
              label={t('Duration')}
              value={t('{duration} ms', { duration: record.durationMs })}
            />
          )}
        </SettingsDisclosure>
      </Section>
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
  let responseLine: string | undefined;
  if (response !== null) {
    if (response.peer) {
      responseLine = t('Peer saved: {nodeId}', { nodeId: String(response.peer.nodeId ?? '?') });
    } else if (response.grant) {
      responseLine = t('Grant saved: {grantId}', {
        grantId: String(response.grant.grantId ?? '?'),
      });
    } else if (response.capability) {
      responseLine = t('Capability {id}@{version}: {status}', {
        id: String(response.capability.id ?? '?'),
        version: String(response.capability.version ?? '?'),
        status: String(response.capability.status ?? '?'),
      });
    } else {
      responseLine = t('Request completed.');
    }
  }
  return (
    <>
      <div className="dshc-im-pad dshc-im-commons-tabs">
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
      <InfoNote>{t(descriptions[tab])}</InfoNote>
      {busy ? <SkeletonBlocks t={t} count={2} /> : null}
      {failure === null ? null : (
        <Section>
          <ErrorBlock t={t} failure={managedNodeFailure(t, failure)} />
        </Section>
      )}
      {body}
      {responseLine === undefined ? null : <InfoNote role="status">{responseLine}</InfoNote>}
    </>
  );
}
