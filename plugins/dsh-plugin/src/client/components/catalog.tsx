/**
 * Catalog surfaces: the searchable capability list, its verification-failure
 * notice, and the selected manifest detail with the session enable control.
 * @module
 */
import type { ReactNode } from 'react';
import { cut, jsonText } from '../api.js';
import type {
  CatalogEntry,
  CatalogPayload,
  DroppedEntry,
  Manifest,
  RequestState,
  ToolEntry,
  Translate,
} from '../types.js';
import {
  Button,
  Empty,
  ErrorBlock,
  Field,
  KV,
  Loading,
  SearchInput,
  SectionHead,
} from './primitives.js';

/** Space-joined searchable text of one manifest. */
function manifestHaystack(manifest: Manifest): string {
  const parts = [
    manifest.title,
    manifest.id,
    manifest.description,
    manifest.provider?.id,
    ...(Array.isArray(manifest.tags) ? manifest.tags : []),
  ];
  return parts
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .toLowerCase();
}

/** Verification failures are reported, never rendered as capabilities. */
function DroppedNotice({ t, dropped }: { t: Translate; dropped: DroppedEntry[] }): ReactNode {
  return (
    <div className="dshc-banner">
      <span className="dshc-warn">
        {t('{count} entries dropped by verification', { count: dropped.length })}
      </span>
      <span className="dshc-muted">
        {t('Dropped entries have invalid signatures or manifests and are hidden.')}
      </span>
      {dropped.slice(0, 5).map((item, index) => (
        <div key={`dropped-${index}`} className="dshc-muted dshc-code">
          {`${item.id ?? '?'}@${item.version ?? '?'} · ${item.signer ?? '?'} · ${item.reason ?? '?'}`}
        </div>
      ))}
    </div>
  );
}

/** Props of the manifest detail view. */
export interface ManifestDetailProps {
  t: Translate;
  nodeIsLocal: boolean;
  entry: CatalogEntry | null;
  detail: RequestState<CatalogPayload>;
  back: () => void;
  enable: (manifest: Manifest) => void;
  disable: (toolName: string) => void;
  busy: string;
  enabledTools: ToolEntry[];
  sessionId?: string;
}

/** Selectable manifest detail plus the session enable/disable control. */
export function ManifestDetail({
  t,
  nodeIsLocal,
  entry,
  detail,
  back,
  enable,
  disable,
  busy,
  enabledTools,
  sessionId,
}: ManifestDetailProps): ReactNode {
  const manifest = detail.data?.manifest ?? entry?.manifest ?? null;
  if (manifest === null) return null;
  const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes : [];
  const schema = manifest.input?.schema === undefined ? '' : jsonText(manifest.input.schema);
  const toolName = typeof detail.data?.toolName === 'string' ? detail.data.toolName : null;
  const enabled =
    enabledTools.find(
      (tool) =>
        tool.node === entry?.nodeAlias &&
        tool.capabilityId === manifest.id &&
        tool.version === manifest.version,
    ) ?? null;
  const enableButton =
    enabled === null ? (
      <Button
        primary
        label={t('Enable for this session')}
        onClick={() => enable(manifest)}
        disabled={busy !== '' || sessionId === undefined}
      />
    ) : (
      <Button
        small
        label={t('Disable for this session')}
        onClick={() => disable(enabled.toolName)}
        disabled={busy !== ''}
      />
    );
  const liveHint =
    sessionId === undefined && !nodeIsLocal ? (
      <p className="dshc-muted">{t('Enable needs a live session.')}</p>
    ) : null;
  return (
    <div className="dshc-detail">
      <div className="dshc-head">
        <Button small label={t('Back')} onClick={back} />
        <span className="dshc-spacer" />
        {toolName === null ? null : <span className="dshc-muted dshc-code">{toolName}</span>}
      </div>
      <h4 className="dshc-detail-title">{String(manifest.title ?? manifest.id)}</h4>
      <div className="dshc-muted dshc-code">{`${manifest.id}@${manifest.version}`}</div>
      {manifest.description ? (
        <p className="dshc-detail-description">{manifest.description}</p>
      ) : null}
      <KV
        label={t('Provider')}
        value={`${manifest.provider?.id ?? '?'} · ${manifest.provider?.kind ?? '?'}`}
      />
      <KV label={t('Version')} value={String(manifest.version ?? '?')} />
      <KV label={t('Scopes')} value={scopes.length === 0 ? t('none') : scopes.join(', ')} />
      <KV label={t('Published')} value={String(manifest.publishedAt ?? '?')} />
      <Field label={t('Input schema')}>
        {schema === '' ? (
          <p className="dshc-muted">{t('No input schema published.')}</p>
        ) : (
          <pre className="dshc-json">{schema}</pre>
        )}
      </Field>
      {nodeIsLocal ? (
        <p className="dshc-muted">
          {t('Local capabilities cannot be invoked by this node; browse only.')}
        </p>
      ) : (
        <div className="dshc-actions">
          {enableButton}
          {enabled === null ? null : (
            <span className="dshc-muted">{t('Enabled for this session')}</span>
          )}
        </div>
      )}
      {liveHint}
    </div>
  );
}

/** Props of the catalog section. */
export interface CatalogSectionProps {
  t: Translate;
  catalog: RequestState<CatalogPayload>;
  entries: CatalogEntry[];
  dropped: DroppedEntry[];
  search: string;
  setSearch: (value: string) => void;
  refresh: () => void;
  selected: CatalogEntry | null;
  detail: RequestState<CatalogPayload>;
  view: (entry: CatalogEntry) => void;
  back: () => void;
  enable: (manifest: Manifest) => void;
  disable: (toolName: string) => void;
  busy: string;
  enabledTools: ToolEntry[];
  sessionId?: string;
  nodeIsLocal: boolean;
}

/** Catalog search, verified list, dropped notice, and the selected manifest detail. */
export function CatalogSection(props: CatalogSectionProps): ReactNode {
  const { t } = props;
  const title = (
    <SectionHead title={t('Catalog')}>
      <Button
        small
        label={t('Refresh')}
        onClick={props.refresh}
        disabled={props.catalog.phase === 'loading'}
      />
    </SectionHead>
  );
  if (props.selected !== null) {
    return (
      <div className="dshc-section">
        {title}
        <ManifestDetail
          t={t}
          nodeIsLocal={props.nodeIsLocal}
          entry={props.selected}
          detail={props.detail}
          back={props.back}
          enable={props.enable}
          disable={props.disable}
          busy={props.busy}
          enabledTools={props.enabledTools}
          sessionId={props.sessionId}
        />
      </div>
    );
  }
  const query = props.search.trim().toLowerCase();
  const visible =
    query === ''
      ? props.entries
      : props.entries.filter((entry) => manifestHaystack(entry.manifest).includes(query));
  let body: ReactNode;
  if (props.catalog.phase === 'loading') body = <Loading t={t} />;
  else if (props.catalog.phase === 'error') {
    body =
      props.catalog.error === null ? null : (
        <ErrorBlock t={t} failure={props.catalog.error} onRetry={props.refresh} />
      );
  } else if (visible.length === 0) {
    body = (
      <Empty
        text={
          query === ''
            ? t('This node published no capabilities.')
            : t('No capabilities match this search.')
        }
      />
    );
  } else {
    body = (
      <div className="dshc-rows">
        {visible.map((entry, index) => {
          const manifest = entry.manifest ?? {};
          const scopes = Array.isArray(manifest.requiredScopes)
            ? manifest.requiredScopes.length
            : 0;
          const key = `${manifest.id ?? '?'}@${manifest.version ?? '?'}-${index}`;
          return (
            <button type="button" key={key} className="dshc-row" onClick={() => props.view(entry)}>
              <span className="dshc-row-title">{String(manifest.title ?? manifest.id ?? '?')}</span>
              <div className="dshc-line">
                <span className="dshc-muted dshc-code">{`${manifest.id ?? '?'}@${manifest.version ?? '?'}`}</span>
                <span className="dshc-spacer" />
                <span className="dshc-badge">{`${scopes} ${t('Scopes')}`}</span>
              </div>
              {manifest.description ? (
                <span className="dshc-muted">{cut(manifest.description, 140)}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="dshc-section">
      {title}
      <SearchInput
        value={props.search}
        onChange={props.setSearch}
        placeholder={t('Search capabilities by title, id, provider or tag')}
      />
      {body}
      {props.dropped.length === 0 ? null : <DroppedNotice t={t} dropped={props.dropped} />}
    </div>
  );
}
