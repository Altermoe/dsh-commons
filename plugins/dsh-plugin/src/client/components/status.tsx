/**
 * Status surfaces: the header strip, the unconfigured banner, and the node
 * picker. They read the status route only through props, so the panel owns every
 * request.
 * @module
 */
import type { ReactNode } from 'react';
import { cut } from '../api.js';
import { CONFIG_EXAMPLE } from '../constants.js';
import type { Failure, NodeHealth, RequestState, StatusPayload, Translate } from '../types.js';
import { Button, Empty, Section } from './primitives.js';

/** Online/offline dot plus the node alias; the title carries endpoint and error. */
function Health({ t, node }: { t: Translate; node: NodeHealth }): ReactNode {
  const online = node.online === true;
  const dot =
    node.online === undefined ? 'dshc-dot-unknown' : online ? 'dshc-dot-on' : 'dshc-dot-off';
  const state = online ? t('online') : node.online === false ? t('offline') : t('none');
  const title = node.error === undefined ? node.endpoint : `${node.endpoint} · ${node.error}`;
  return (
    <span className="dshc-line" title={title}>
      <span className={`dshc-dot ${dot}`} />
      <span className="dshc-node-name">{node.alias}</span>
      <span className="dshc-muted">{state}</span>
    </span>
  );
}

/** Header status: identity, subject, local node health, admin badge, refresh. */
export function StatusBar({
  t,
  status,
  onRefresh,
}: {
  t: Translate;
  status: RequestState<StatusPayload>;
  onRefresh: () => void;
}): ReactNode {
  const data = status.data;
  const on = data?.configured === true;
  const admin = data?.admin ?? null;
  const identity = t('identity: {value}', {
    value: cut(data?.identity?.nodeId ?? t('none'), 26),
  });
  const subject = data?.subject ? t('subject: {value}', { value: cut(data.subject, 26) }) : null;
  const peers = t('peers: {count}', { count: data?.peers?.length ?? 0 });
  const adminText = t(admin?.enabled === true ? 'admin: on' : 'admin: off');
  return (
    <div className="dshc-status">
      <div className="dshc-line">
        <span className="dshc-muted">{identity}</span>
        {subject === null ? null : <span className="dshc-muted">{subject}</span>}
        <span className="dshc-spacer" />
        {data?.version ? <span className="dshc-muted">{`v${data.version}`}</span> : null}
        <Button
          small
          label={t('Refresh')}
          onClick={onRefresh}
          disabled={status.phase === 'loading'}
        />
      </div>
      <div className="dshc-line">
        <span className="dshc-muted">{on ? t('local') : t('not configured')}</span>
        {on && data?.node ? <Health t={t} node={data.node} /> : null}
        {on ? (
          <span className="dshc-badge">{data?.tools?.catalog ?? 'commons_catalog'}</span>
        ) : null}
        <span className="dshc-spacer" />
        {on ? <span className="dshc-muted">{peers}</span> : null}
        {on ? <span className="dshc-muted">{adminText}</span> : null}
      </div>
    </div>
  );
}

/** Unconfigured startup: the Host explains what is missing, the rest stays usable. */
export function SetupBanner({
  t,
  failure,
  onRetry,
}: {
  t: Translate;
  failure: Failure;
  onRetry: () => void;
}): ReactNode {
  const details = failure.details as { issues?: unknown[] } | undefined;
  const issues = Array.isArray(details?.issues) ? details.issues : [];
  return (
    <div className="dshc-banner">
      <span className="dshc-subtitle">{t('Commons is not configured yet')}</span>
      <span className="dshc-error-code">{failure.code}</span>
      <p className="dshc-muted">{failure.message}</p>
      {issues.map((issue, index) => (
        <div key={`issue-${index}`} className="dshc-code">
          {String(issue)}
        </div>
      ))}
      <p className="dshc-muted">
        {t('Add a config block to your profile cordis.patch.yml and reload DSH:')}
      </p>
      <pre className="dshc-json">{CONFIG_EXAMPLE}</pre>
      <p className="dshc-muted">{t('The panel stays empty until the configuration is valid.')}</p>
      <Button small label={t('Retry')} onClick={onRetry} />
    </div>
  );
}

/** Node selector: the configured local node and every pinned peer. */
export function TargetPicker({
  t,
  nodes,
  selected,
  onSelect,
}: {
  t: Translate;
  nodes: NodeHealth[];
  selected: string;
  onSelect: (alias: string) => void;
}): ReactNode {
  if (nodes.length === 0)
    return <Section title={t('Targets')}>{<Empty text={t('No nodes configured.')} />}</Section>;
  return (
    <Section title={t('Targets')}>
      <div className="dshc-rows">
        {nodes.map((node) => {
          const dot =
            node.online === true
              ? 'dshc-dot-on'
              : node.online === false
                ? 'dshc-dot-off'
                : 'dshc-dot-unknown';
          const state =
            node.online === true ? t('online') : node.online === false ? t('offline') : t('none');
          return (
            <button
              type="button"
              key={node.alias}
              className={node.alias === selected ? 'dshc-row dshc-row-active' : 'dshc-row'}
              onClick={() => onSelect(node.alias)}
              title={node.endpoint}
            >
              <span className="dshc-row-title">{node.alias}</span>
              {node.name === undefined ? null : (
                <span className="dshc-muted">{` · ${node.name}`}</span>
              )}
              <div className="dshc-actions">
                <span className="dshc-badge">{t(node.local === true ? 'local' : 'peer')}</span>
                <span className={`dshc-dot ${dot}`} />
                <span className="dshc-muted">{state}</span>
                <span className="dshc-muted">{node.endpoint}</span>
              </div>
            </button>
          );
        })}
      </div>
    </Section>
  );
}
