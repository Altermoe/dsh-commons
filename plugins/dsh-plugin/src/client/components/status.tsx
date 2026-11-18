/**
 * Status surfaces: the header strip, the unconfigured banner, and the node
 * picker. They read the status route only through props, so the panel owns every
 * request. State markers carry a shape and a text label, never colour alone.
 * @module
 */
import type { ReactNode } from 'react';
import { CONFIG_EXAMPLE } from '../constants.js';
import type { Failure, NodeHealth, RequestState, StatusPayload, Translate } from '../types.js';
import { BrandGlyph, RefreshGlyph } from './nav-icons.js';
import { Button, ListEmptySection } from './primitives.js';
import { SkeletonBar } from './skeleton.js';
import { OfflineGlyph, OnlineGlyph, UnknownGlyph } from './state-glyphs.js';

/** Derive the shape + label used for one node's reachability. */
export function healthState(
  node: NodeHealth,
  t: Translate,
): { tone: 'on' | 'off' | 'unknown'; label: string; glyph: ReactNode } {
  if (node.online === true) {
    return { tone: 'on', label: t('online'), glyph: <OnlineGlyph /> };
  }
  if (node.online === false) {
    return { tone: 'off', label: t('offline'), glyph: <OfflineGlyph /> };
  }
  return { tone: 'unknown', label: t('none'), glyph: <UnknownGlyph /> };
}

/**
 * App bar: brand disc, product name, one status line and a refresh action.
 *
 * The status line is the compressed form of the old diagnostic strip - node
 * alias, health, peers, version - because a mobile-style header has one line to
 * spare. The full identity and endpoint stay reachable through the `title`.
 */
export function AppBar({
  t,
  status,
  onRefresh,
}: {
  t: Translate;
  status: RequestState<StatusPayload>;
  onRefresh: () => void;
}): ReactNode {
  const data = status.data;
  const loading = status.phase === 'loading' || status.phase === 'idle';
  const on = data?.configured === true;
  const alias = data?.node?.alias ?? '';
  const health =
    data?.node?.online === true ? t('online') : data?.node?.online === false ? t('offline') : '';
  const bits: string[] = [];
  if (on && alias !== '') bits.push(alias);
  if (on && health !== '') bits.push(health);
  if (on) bits.push(t('peers: {count}', { count: data?.peers?.length ?? 0 }));
  if (on && data?.admin?.enabled === true) bits.push(t('admin: on'));
  if (typeof data?.version === 'string' && data.version !== '') bits.push(`v${data.version}`);
  const subtitle = bits.length > 0 ? bits.join(' · ') : t('not configured');
  const identity = data?.identity?.nodeId ?? t('none');
  const tooltip = [identity, data?.subject, data?.node?.endpoint]
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .join(' · ');
  return (
    <header className="dshc-u-appbar">
      <span className="dshc-u-brand" aria-hidden="true">
        <BrandGlyph />
      </span>
      <span className="dshc-u-apptitles">
        <span className="dshc-u-appname">Commons</span>
        <span className="dshc-u-appsub" title={loading ? undefined : tooltip}>
          {loading ? <SkeletonBar width={148} height={9} /> : subtitle}
        </span>
      </span>
      <button
        type="button"
        className="dshc-u-iconbtn"
        onClick={onRefresh}
        disabled={status.phase === 'loading'}
        aria-label={t('Refresh')}
        title={t('Refresh')}
      >
        <RefreshGlyph />
      </button>
    </header>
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
    <div className="dshc-u-banner">
      <span className="dshc-u-subtitle">{t('Commons is not configured yet')}</span>
      <span className="dshc-u-errorcode">{failure.code}</span>
      <p className="dshc-u-muted">{failure.message}</p>
      {issues.map((issue, index) => (
        <div key={`issue-${index}`} className="dshc-u-code">
          {String(issue)}
        </div>
      ))}
      <p className="dshc-u-muted">
        {t('Add a config block to your profile cordis.patch.yml and reload DSH:')}
      </p>
      <pre className="dshc-u-json">{CONFIG_EXAMPLE}</pre>
      <p className="dshc-u-muted">{t('The panel stays empty until the configuration is valid.')}</p>
      <Button small label={t('Retry')} onClick={onRetry} />
    </div>
  );
}

/**
 * Node selector as a single compact rail. In Telegram's narrow-sidebar layout
 * the conversation list is the primary content; a node switcher must not eat
 * three full rows above it. One chip per node keeps the capability list visible.
 */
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
  if (nodes.length === 0) {
    return <ListEmptySection title={t('Targets')} text={t('No nodes configured.')} />;
  }
  return (
    <div className="dshc-u-targetbar" role="group" aria-label={t('Targets')}>
      {nodes.map((node) => {
        const state = healthState(node, t);
        const active = node.alias === selected;
        return (
          <button
            key={node.alias}
            type="button"
            className={active ? 'dshc-u-target dshc-u-target-on' : 'dshc-u-target'}
            onClick={() => onSelect(node.alias)}
            aria-pressed={active}
            title={`${node.alias} · ${state.label}${node.endpoint ? ` · ${node.endpoint}` : ''}`}
          >
            <span aria-hidden="true" className="dshc-u-targetglyph">
              {state.glyph}
            </span>
            <span className="dshc-u-truncate">{node.alias}</span>
            <span className="dshc-u-muted">{state.label}</span>
          </button>
        );
      })}
    </div>
  );
}
