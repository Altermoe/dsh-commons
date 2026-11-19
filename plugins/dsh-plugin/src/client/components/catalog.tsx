/**
 * Capability catalogue in Telegram's list-to-conversation structure.
 *
 * The list is a dense conversation-like feed (avatar rail, title, excerpt,
 * timestamp, status chips); selecting a row now opens the IM conversation in
 * `chat.tsx`. The manifest information moved to the 功能 tab of the channel
 * detail page (`channel-detail.tsx`). Verification-failure entries are reported
 * but never rendered as capabilities. All visuals come from host tokens via
 * `dshc-u-*` shortcuts.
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
import { ChatRow, Chip, initials, ListEmpty } from './chat-row.js';
import { Button, ErrorBlock, Field, KV, SearchInput } from './primitives.js';
import { SkeletonFeed } from './skeleton.js';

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
    <div className="dshc-u-banner">
      <span className="dshc-u-errorcode">
        {t('{count} entries dropped by verification', { count: dropped.length })}
      </span>
      <span className="dshc-u-muted">
        {t('Dropped entries have invalid signatures or manifests and are hidden.')}
      </span>
      {dropped.slice(0, 5).map((item, index) => (
        <div key={`dropped-${index}`} className="dshc-u-muted dshc-u-code">
          {`${item.id ?? '?'}@${item.version ?? '?'} · ${item.signer ?? '?'} · ${item.reason ?? '?'}`}
        </div>
      ))}
    </div>
  );
}

/** Props of the manifest information block, hosted by the detail's 功能 tab. */
export interface ManifestInfoProps {
  t: Translate;
  nodeIsLocal: boolean;
  entry: CatalogEntry | null;
  detail: RequestState<CatalogPayload>;
  enable: (manifest: Manifest) => void;
  disable: (toolName: string) => void;
  busy: string;
  enabledTools: ToolEntry[];
  sessionId?: string;
}

/** Capability manifest facts and the session-scoped enable/disable controls. */
export function ManifestInfo({
  t,
  nodeIsLocal,
  entry,
  detail,
  enable,
  disable,
  busy,
  enabledTools,
  sessionId,
}: ManifestInfoProps): ReactNode {
  const manifest = detail.data?.manifest ?? entry?.manifest ?? null;
  if (manifest === null) return null;
  const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes : [];
  const tags = Array.isArray(manifest.tags)
    ? manifest.tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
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
      <p className="dshc-u-muted">{t('Enable needs a live session.')}</p>
    ) : null;
  return (
    <div className="dshc-u-detail">
      <div className="dshc-u-detailhead">
        <span className="dshc-u-avatar" aria-hidden="true">
          {initials(String(manifest.title ?? manifest.id))}
        </span>
        <div className="dshc-u-col">
          <h4 className="dshc-u-detailtitle">{String(manifest.title ?? manifest.id)}</h4>
          <div className="dshc-u-muted dshc-u-code">{`${manifest.id}@${manifest.version}`}</div>
        </div>
      </div>
      {toolName === null ? null : (
        <div className="dshc-u-actions">
          <Chip text={toolName} />
        </div>
      )}
      {scopes.length === 0 ? null : (
        <div className="dshc-u-actions">
          {scopes.map((scope) => (
            <Chip key={scope} text={scope} />
          ))}
        </div>
      )}
      {tags.length === 0 ? null : (
        <div className="dshc-u-actions">
          {tags.map((tag) => (
            <Chip key={tag} text={tag} />
          ))}
        </div>
      )}
      {manifest.description ? <p className="dshc-u-detaildesc">{manifest.description}</p> : null}
      <KV
        label={t('Provider')}
        value={`${manifest.provider?.id ?? '?'} · ${manifest.provider?.kind ?? '?'}`}
      />
      <KV label={t('Version')} value={String(manifest.version ?? '?')} />
      <KV label={t('Scopes')} value={scopes.length === 0 ? t('none') : scopes.join(', ')} />
      <KV label={t('Published')} value={String(manifest.publishedAt ?? '?')} />
      <Field label={t('Input schema')}>
        {schema === '' ? (
          <p className="dshc-u-muted">{t('No input schema published.')}</p>
        ) : (
          <pre className="dshc-u-json">{schema}</pre>
        )}
      </Field>
      {nodeIsLocal ? (
        <p className="dshc-u-muted">
          {t('Local capabilities cannot be invoked by this node; browse only.')}
        </p>
      ) : (
        <div className="dshc-u-actions">
          {enableButton}
          {enabled !== null ? (
            <span className="dshc-u-badge">{t('Enabled for this session')}</span>
          ) : null}
        </div>
      )}
      {liveHint}
    </div>
  );
}

/** Props of the channel list view. */
export interface CatalogSectionProps {
  t: Translate;
  catalog: RequestState<CatalogPayload>;
  entries: CatalogEntry[];
  dropped: DroppedEntry[];
  search: string;
  setSearch: (value: string) => void;
  refresh: () => void;
  view: (entry: CatalogEntry) => void;
  enabledTools: ToolEntry[];
  /** Node rail rendered between the search pill and the feed. */
  targets?: ReactNode;
}

/** Search, dense feed and dropped notice; selection now opens the chat view. */
export function CatalogSection(props: CatalogSectionProps): ReactNode {
  const { t } = props;
  const query = props.search.trim().toLowerCase();
  const visible =
    query === ''
      ? props.entries
      : props.entries.filter((entry) => manifestHaystack(entry.manifest).includes(query));
  let body: ReactNode;
  if (props.catalog.phase === 'loading') {
    body = <SkeletonFeed t={t} />;
  } else if (props.catalog.phase === 'error') {
    body = (
      <div className="dshc-u-liststate">
        {props.catalog.error === null ? null : (
          <ErrorBlock t={t} failure={props.catalog.error} onRetry={props.refresh} />
        )}
      </div>
    );
  } else if (visible.length === 0) {
    body = (
      <div className="dshc-u-liststate">
        <ListEmpty
          text={
            query === ''
              ? t('This node published no capabilities.')
              : t('No capabilities match this search.')
          }
        />
      </div>
    );
  } else {
    body = (
      <div className="dshc-u-list">
        {visible.map((entry, index) => {
          const manifest = entry.manifest ?? {};
          const scopeCount = Array.isArray(manifest.requiredScopes)
            ? manifest.requiredScopes.length
            : 0;
          const key = `${manifest.id ?? '?'}@${manifest.version ?? '?'}-${index}`;
          const enabled = props.enabledTools.some(
            (tool) => tool.capabilityId === manifest.id && tool.version === manifest.version,
          );
          return (
            <ChatRow
              key={key}
              t={t}
              glyph={initials(String(manifest.title ?? manifest.id ?? '?'))}
              title={String(manifest.title ?? manifest.id ?? '?')}
              excerpt={
                manifest.description === undefined
                  ? `${manifest.id ?? '?'}@${manifest.version ?? '?'}`
                  : cut(manifest.description, 110)
              }
              time={manifest.publishedAt}
              badge={
                scopeCount === 0
                  ? undefined
                  : { text: String(scopeCount), label: `${scopeCount} ${t('Scopes')}` }
              }
              enabled={enabled}
              onClick={() => props.view(entry)}
              ariaLabel={t('Open {name}', {
                name: String(manifest.title ?? manifest.id ?? '?'),
              })}
            />
          );
        })}
      </div>
    );
  }
  return (
    <div className="dshc-u-catalog">
      <div className="dshc-u-cataloghead">
        <div className="dshc-u-searchwrap">
          <SearchInput
            value={props.search}
            onChange={props.setSearch}
            placeholder={t('Search channels')}
          />
        </div>
        {props.targets}
      </div>
      {body}
      {props.dropped.length === 0 ? null : (
        <div className="dshc-u-liststate">
          <DroppedNotice t={t} dropped={props.dropped} />
        </div>
      )}
    </div>
  );
}
