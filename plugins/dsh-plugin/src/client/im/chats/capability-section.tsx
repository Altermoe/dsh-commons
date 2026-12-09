/**
 * Verified capability channels inside the conversation list.
 *
 * The catalog is the second data source of the panel: every verified entry is a
 * read-only capability channel. The rows reuse the conversation-row rhythm so
 * the capability plane reads as part of the messenger.
 * @module
 */

import type { ReactNode } from 'react';
import { isInitialRequest } from '../../api.js';
import type { CatalogEntry, Translate } from '../../types.js';
import { capabilityChatId } from '../capability-screens.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { formatRelative } from '../model.js';
import { VerifiedBadge } from '../primitives.js';
import { openCapabilityMenu } from './sheets.js';
import { useLongPress } from './use-long-press.js';

/** One verified capability channel row. */
function CapabilityRow({ entry }: { entry: CatalogEntry }): ReactNode {
  const app = useImApp();
  const { t, ui, route } = app;
  const manifest = entry.manifest;
  const chatId = capabilityChatId(entry);
  const title = String(manifest.title ?? manifest.id);
  const description = String(manifest.description ?? '');
  const scopeCount = manifest.requiredScopes?.length ?? 0;
  const published =
    manifest.publishedAt === undefined ? '' : formatRelative(manifest.publishedAt, t);
  const openMenu = (trigger?: HTMLElement): void => openCapabilityMenu(app, entry, trigger);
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
        aria-current={'chatId' in route && route.chatId === chatId ? 'page' : undefined}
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
            {scopeCount === 0 ? null : (
              <span className="dshc-im-badge">{t('Scopes ({count})', { count: scopeCount })}</span>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="dshc-im-chatrow__more"
        aria-label={t('Channel actions')}
        aria-haspopup="dialog"
        title={t('Channel actions')}
        onClick={(event) => openMenu(event.currentTarget)}
      >
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}

/** Two inert rows holding the list rhythm while the catalog is in flight. */
function CapabilitySkeleton({ t }: { t: Translate }): ReactNode {
  return (
    <div className="dshc-im-caps__skel" role="status">
      <span className="dshc-u-sr">{t('Loading…')}</span>
      {[0, 1].map((index) => (
        <div className="dshc-im-skelrow" key={`capability-skeleton-${index}`} aria-hidden="true">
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

/** Verified channels and their loading placeholder in the selected folder. */
export function CapabilitySection(): ReactNode {
  const { t, capability } = useImApp();
  const loading = isInitialRequest(capability.catalog);
  const entries = capability.entries;
  if (!loading && entries.length === 0) return null;
  return (
    <section className="dshc-im-caps" aria-label={t('Capability channels')}>
      <div className="dshc-im-caps__head">
        <span className="dshc-im-caps__title">{t('Capability channels')}</span>
        {loading ? null : <span className="dshc-im-caps__count">{entries.length}</span>}
      </div>
      {loading ? (
        <CapabilitySkeleton t={t} />
      ) : (
        <div className="dshc-im-chatlist">
          {entries.map((entry) => (
            <CapabilityRow key={capabilityChatId(entry)} entry={entry} />
          ))}
        </div>
      )}
    </section>
  );
}
