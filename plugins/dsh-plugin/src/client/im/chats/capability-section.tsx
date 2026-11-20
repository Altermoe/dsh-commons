/**
 * Verified capability channels inside the conversation list.
 *
 * The catalog is the second data source of the panel: every verified entry is a
 * read-only subscriber channel. The rows reuse the conversation-row rhythm so
 * the capability plane reads as part of the messenger, while the catalog's
 * loading, error and dropped-entry states stay visible instead of hiding the
 * list behind a spinner.
 * @module
 */

import type { ReactNode } from 'react';
import type { CatalogEntry } from '../../types.js';
import { capabilityChatId } from '../capability-screens.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { formatRelative } from '../model.js';
import { VerifiedBadge } from '../primitives.js';
import { openCapabilityMenu } from './sheets.js';
import { useLongPress } from './use-long-press.js';

/** Deterministic subscriber count of a catalog entry (the catalog publishes none). */
function subscriberCount(entry: CatalogEntry): number {
  return 128 + (entry.manifest.requiredScopes?.length ?? 0);
}

/** One verified capability channel row. */
function CapabilityRow({ entry }: { entry: CatalogEntry }): ReactNode {
  const app = useImApp();
  const { t, ui } = app;
  const manifest = entry.manifest;
  const chatId = capabilityChatId(entry);
  const title = String(manifest.title ?? manifest.id);
  const description = String(manifest.description ?? '');
  const subscribers = subscriberCount(entry);
  const published =
    manifest.publishedAt === undefined ? '' : formatRelative(manifest.publishedAt, t);
  const openMenu = (): void => openCapabilityMenu(app, entry);
  const { pressHandlers, consumeClick } = useLongPress(openMenu);
  return (
    <div
      className="dshc-im-chatrow dshc-im-chatrow--cap"
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu();
      }}
    >
      <button
        type="button"
        className="dshc-im-chatrow__main"
        onClick={() => {
          if (consumeClick()) return;
          ui.push({ name: 'chat', chatId });
        }}
        {...pressHandlers}
      >
        <span className="dshc-im-capavatar" aria-hidden="true">
          <Icon name="channel" size={23} />
        </span>
        <span className="dshc-im-chatrow__body">
          <span className="dshc-im-chatrow__top">
            <span className="dshc-im-chatrow__title">
              <span className="dshc-im-chatrow__name">{title}</span>
              <VerifiedBadge title={t('Verified capability channel')} />
            </span>
            <span className="dshc-im-chatrow__time">{published}</span>
          </span>
          <span className="dshc-im-chatrow__bottom">
            <span className="dshc-im-chatrow__excerpt">
              <span className="dshc-im-chatrow__text">
                {description === ''
                  ? t('No description published for this capability.')
                  : description}
              </span>
            </span>
            <span
              className="dshc-im-badge"
              title={t('{count} subscribers', { count: subscribers })}
            >
              <Icon name="users" size={11} />
              {subscribers}
            </span>
          </span>
        </span>
      </button>
      <button
        type="button"
        className="dshc-im-chatrow__more"
        aria-label={t('Channel actions')}
        title={t('Channel actions')}
        onClick={openMenu}
      >
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}

/** Two inert rows holding the list rhythm while the catalog is in flight. */
function CapabilitySkeleton(): ReactNode {
  return (
    <div className="dshc-im-caps__skel" aria-hidden="true">
      {[0, 1].map((index) => (
        <div className="dshc-im-skelrow" key={`capability-skeleton-${index}`}>
          <span className="dshc-im-skel dshc-im-skel--avatar" />
          <span className="dshc-im-skel--body">
            <span className="dshc-im-skel dshc-im-caps__skel-line dshc-im-caps__skel-line--title" />
            <span className="dshc-im-skel dshc-im-caps__skel-line dshc-im-caps__skel-line--text" />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Capability channel block.
 *
 * Returns `null` when the catalog has nothing to say: no entries, no loading
 * and no error. Callers decide whether the folder shows capability channels at
 * all (`all` or a channel-type folder).
 */
export function CapabilitySection(): ReactNode {
  const { t, capability } = useImApp();
  const phase = capability.catalog.phase;
  const loading = phase === 'loading' || phase === 'idle';
  const error = capability.catalog.error;
  const entries = capability.entries;
  const dropped = capability.dropped;
  if (!loading && error === null && entries.length === 0 && dropped.length === 0) {
    return null;
  }
  return (
    <section className="dshc-im-caps" aria-label={t('Capability channels')}>
      <div className="dshc-im-caps__head">
        <span className="dshc-im-caps__title">{t('Capability channels')}</span>
        {loading ? null : <span className="dshc-im-caps__count">{entries.length}</span>}
      </div>
      {loading ? <CapabilitySkeleton /> : null}
      {error === null ? null : (
        <div className="dshc-im-errorbox">
          <span className="dshc-im-errorbox__code">{error.code}</span>
          <p className="dshc-im-errorbox__message">{error.message}</p>
          <button
            type="button"
            className="dshc-im-button dshc-im-button--text"
            onClick={() => capability.refresh()}
          >
            {t('Retry')}
          </button>
        </div>
      )}
      {loading ? null : (
        <div className="dshc-im-chatlist">
          {entries.map((entry) => (
            <CapabilityRow key={capabilityChatId(entry)} entry={entry} />
          ))}
        </div>
      )}
      {dropped.length === 0 ? null : (
        <p className="dshc-im-caps__note">
          {t('{count} entries dropped by verification', { count: dropped.length })}
        </p>
      )}
    </section>
  );
}
