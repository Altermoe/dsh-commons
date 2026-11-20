/**
 * Data-side settings pages: storage, appearance, folders, stickers and about.
 *
 * Storage numbers are derived from the live client state (message, media and
 * file counts) instead of a hard-coded demo figure, so an empty community shows
 * an honest empty usage bar. Appearance writes through `set-setting`; the shell
 * reacts by changing the wallpaper/corner data attributes and the text scale.
 * @module
 */

import type { ReactNode } from 'react';
import { gradientCss } from '../content.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { chatInFolder, formatBytes } from '../model.js';
import type { ImFolder } from '../types.js';
import {
  Avatar,
  ChipTabs,
  EmptyState,
  IconButton,
  ListRow,
  PrimaryButton,
  ProgressBar,
  Section,
  StatLine,
  ToggleRow,
} from '../primitives.js';
import type { ChipOption } from '../primitives.js';
import { InfoNote, SettingsPageShell } from './shared.js';

/** Messages and media aggregated for the storage page. */
interface UsageSummary {
  messages: number;
  media: number;
  files: number;
  fileBytes: number;
  voice: number;
}

/** Derive the storage page numbers from the live message lists. */
function usageSummary(state: ReturnType<typeof useImApp>['state']): UsageSummary {
  const summary: UsageSummary = { messages: 0, media: 0, files: 0, fileBytes: 0, voice: 0 };
  for (const messages of Object.values(state.messages)) {
    for (const message of messages) {
      summary.messages += 1;
      const content = message.content;
      switch (content.type) {
        case 'photo':
          summary.media += content.media.length;
          break;
        case 'video':
          summary.media += 1;
          break;
        case 'file':
          summary.files += 1;
          summary.fileBytes += content.sizeBytes;
          break;
        case 'voice':
        case 'audio':
          summary.voice += 1;
          break;
        default:
          break;
      }
    }
  }
  return summary;
}

/** Data and storage: derived usage, auto-download choice, cache action. */
export function DataPage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const usage = usageSummary(state);
  const tracked = usage.media + usage.files + usage.voice;
  const mediaShare = usage.messages === 0 ? 0 : Math.round((tracked / usage.messages) * 100);
  const autoOptions: readonly ChipOption<'always' | 'wifi' | 'never'>[] = [
    { value: 'always', label: t('Always') },
    { value: 'wifi', label: t('Wi-Fi only') },
    { value: 'never', label: t('Never') },
  ];
  return (
    <SettingsPageShell title={t('Data and storage')}>
      <Section title={t('Storage')}>
        <div className="dshc-im-storage">
          <div className="dshc-im-storage__head">
            <span>{t('Used storage')}</span>
            <span className="dshc-im-storage__value">{formatBytes(usage.fileBytes)}</span>
          </div>
          <ProgressBar value={mediaShare} label={t('Media and files')} />
          <span className="dshc-im-storage__legend">
            {t('{count} of {total} messages carry media, files or voice', {
              count: tracked,
              total: usage.messages,
            })}
          </span>
        </div>
        <StatLine label={t('Messages')} value={usage.messages} />
        <StatLine label={t('Media')} value={usage.media} />
        <StatLine label={t('Files')} value={usage.files} />
        <StatLine label={t('Voice messages')} value={usage.voice} />
      </Section>
      <Section title={t('Auto-download')} footnote={t('Applies to incoming media on this client.')}>
        <div className="dshc-im-chiprow">
          <ChipTabs
            value={state.settings.autoDownload}
            options={autoOptions}
            onChange={(next) => dispatch({ type: 'set-setting', key: 'autoDownload', value: next })}
            label={t('Auto-download')}
          />
        </div>
        <ToggleRow
          title={t('Save to gallery')}
          subtitle={t('Keep received photos and videos in the gallery')}
          checked={state.settings.saveToGallery}
          onChange={(next) => dispatch({ type: 'set-setting', key: 'saveToGallery', value: next })}
        />
      </Section>
      <Section title={t('Cache')}>
        <ListRow
          icon="trash"
          tone="error"
          title={t('Clear cache')}
          subtitle={t('Remove cached media from this client')}
          chevron
          onClick={() => ui.toast(t('Cache cleared'))}
        />
      </Section>
      <InfoNote>
        {t('The MVP keeps everything in memory, so all storage counters cover this session only.')}
      </InfoNote>
    </SettingsPageShell>
  );
}

/** Appearance: text scale, wallpaper and message corner presets. */
export function AppearancePage(): ReactNode {
  const { t, state, dispatch } = useImApp();
  const wallpaperOptions: readonly ChipOption<'plain' | 'dots' | 'grid'>[] = [
    { value: 'plain', label: t('Plain') },
    { value: 'dots', label: t('Dots') },
    { value: 'grid', label: t('Grid') },
  ];
  const cornerOptions: readonly ChipOption<'default' | 'round' | 'square'>[] = [
    { value: 'default', label: t('Default') },
    { value: 'round', label: t('Round') },
    { value: 'square', label: t('Square') },
  ];
  return (
    <SettingsPageShell title={t('Appearance')}>
      <Section title={t('Text size')}>
        <div className="dshc-im-range">
          <div className="dshc-im-range__row">
            <span>{t('Chat text size')}</span>
            <span className="dshc-im-range__value">{`${state.settings.textSize}%`}</span>
          </div>
          <input
            type="range"
            className="dshc-im-range__input"
            min={85}
            max={130}
            step={1}
            value={state.settings.textSize}
            aria-label={t('Chat text size')}
            onChange={(event) =>
              dispatch({
                type: 'set-setting',
                key: 'textSize',
                value: Number(event.currentTarget.value),
              })
            }
          />
          <span className="dshc-im-range__hint">
            {t('Smaller or larger message text in every chat')}
          </span>
        </div>
      </Section>
      <Section title={t('Chat wallpaper')}>
        <div className="dshc-im-chiprow">
          <ChipTabs
            value={state.settings.wallpaper}
            options={wallpaperOptions}
            onChange={(next) => dispatch({ type: 'set-setting', key: 'wallpaper', value: next })}
            label={t('Chat wallpaper')}
          />
        </div>
      </Section>
      <Section title={t('Message corners')}>
        <div className="dshc-im-chiprow">
          <ChipTabs
            value={state.settings.corners}
            options={cornerOptions}
            onChange={(next) => dispatch({ type: 'set-setting', key: 'corners', value: next })}
            label={t('Message corners')}
          />
        </div>
      </Section>
      <InfoNote>
        {t(
          'Theme and language follow the DSH host; only the text size and chat surface are set here.',
        )}
      </InfoNote>
    </SettingsPageShell>
  );
}

/** Chat-folder list: edit custom folders, show built-ins as read-only. */
export function FoldersPage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const countFor = (folder: ImFolder): number =>
    state.chats.filter((chat) => chatInFolder(state, chat, folder)).length;
  const confirmDelete = (folder: ImFolder): void => {
    ui.sheet({
      title: t('Delete folder?'),
      subtitle: folder.name,
      items: [
        {
          id: 'delete',
          label: t('Delete folder'),
          icon: 'trash',
          danger: true,
          onSelect: () => {
            dispatch({ type: 'delete-folder', folderId: folder.id });
            ui.toast(t('Folder deleted'));
          },
        },
      ],
    });
  };
  return (
    <SettingsPageShell title={t('Chat folders')}>
      <Section title={t('Folders')} footnote={t('Built-in folders cannot be renamed or deleted.')}>
        {state.folders.map((folder) => (
          <div className="dshc-im-folderrow" key={folder.id}>
            <button
              type="button"
              className="dshc-im-folderrow__main"
              disabled={folder.builtin === true}
              onClick={() => ui.push({ name: 'create', kind: 'folder', folderId: folder.id })}
            >
              <span className="dshc-im-folderrow__emoji" aria-hidden="true">
                {folder.emoji === undefined ? <Icon name="folder" size={18} /> : folder.emoji}
              </span>
              <span className="dshc-im-folderrow__body">
                <span className="dshc-im-folderrow__name">{folder.name}</span>
                <span className="dshc-im-folderrow__count">
                  {t('{count} chats', { count: countFor(folder) })}
                </span>
              </span>
              {folder.builtin === true ? (
                <span className="dshc-im-badge">{t('Built-in')}</span>
              ) : (
                <span className="dshc-im-row__chevron" aria-hidden="true">
                  <Icon name="chevron-right" size={18} />
                </span>
              )}
            </button>
            {folder.builtin === true ? null : (
              <IconButton
                icon="trash"
                label={t('Delete folder')}
                size="sm"
                tone="danger"
                onClick={() => confirmDelete(folder)}
              />
            )}
          </div>
        ))}
      </Section>
      <div className="dshc-im-pad">
        <PrimaryButton
          label={t('Add folder')}
          onClick={() => ui.push({ name: 'create', kind: 'folder' })}
        />
      </div>
      <InfoNote>{t('Folders filter the chat list by kind, unread state or both.')}</InfoNote>
    </SettingsPageShell>
  );
}

/** Sticker packs and GIF picker content. */
export function StickersPage(): ReactNode {
  const { t, state } = useImApp();
  return (
    <SettingsPageShell title={t('Stickers and emoji')}>
      <Section title={t('Sticker packs')}>
        {state.stickerPacks.length === 0 ? (
          <EmptyState
            icon="sticker"
            title={t('No sticker packs yet')}
            text={t('Packs will appear here once you add one.')}
          />
        ) : (
          state.stickerPacks.map((pack) => (
            <div className="dshc-im-stickerpack" key={pack.id}>
              <div className="dshc-im-stickerpack__head">
                <span>{pack.name}</span>
                <span className="dshc-im-stickerpack__count">
                  {t('{count} stickers', { count: pack.emoji.length })}
                </span>
              </div>
              <div className="dshc-im-stickergrid">
                {pack.emoji.map((glyph, index) => (
                  <span
                    className="dshc-im-stickercell"
                    key={`${pack.id}-${index}`}
                    aria-hidden="true"
                  >
                    {glyph}
                  </span>
                ))}
              </div>
            </div>
          ))
        )}
      </Section>
      <Section title={t('GIFs')}>
        {state.gifs.length === 0 ? (
          <EmptyState
            icon="play"
            title={t('No GIFs yet')}
            text={t('Saved GIFs will appear here.')}
          />
        ) : (
          <div className="dshc-im-gifgrid">
            {state.gifs.map((gif) => (
              <span
                className="dshc-im-gifcard"
                key={gif.id}
                style={{ background: gradientCss(gif.gradient) }}
              >
                <span className="dshc-im-gifcard__emoji" aria-hidden="true">
                  {gif.emoji}
                </span>
                <span className="dshc-im-gifcard__label">{gif.label}</span>
              </span>
            ))}
          </div>
        )}
      </Section>
      <InfoNote>{t('Sticker and GIF content is provided by the community payload.')}</InfoNote>
    </SettingsPageShell>
  );
}

/** About page: product, protocol, version and license status. */
export function AboutPage(): ReactNode {
  const { t, capability, state } = useImApp();
  const status = capability.status.data;
  const version = status?.version ?? t('not configured');
  return (
    <SettingsPageShell title={t('About')}>
      <div className="dshc-im-abouthero">
        <Avatar name={state.me.name} color={state.me.color} size="xl" />
        <h2 className="dshc-im-abouthero__title">{t('Commons Messenger')}</h2>
        <span className="dshc-im-abouthero__meta">{version}</span>
      </div>
      <Section title={t('Product')}>
        <ListRow
          icon="sparkle"
          tone="accent"
          title={t('Community messenger for the capability plane')}
          subtitle={t('Chats, communities and capabilities in one panel.')}
        />
        <StatLine label={t('Version')} value={version} />
        <StatLine label={t('Node')} value={status?.node?.alias ?? t('not configured')} />
        <StatLine
          label={t('Configured')}
          value={status?.configured === true ? t('Yes') : t('No')}
        />
      </Section>
      <Section title={t('Protocol')}>
        <p className="dshc-im-note">
          {t(
            'Independent nodes sign envelopes and call each other directly; there is no central service.',
          )}
        </p>
        <StatLine label={t('License')} value={t('To be decided')} />
      </Section>
      <div className="dshc-im-pad">
        <PrimaryButton label={t('Refresh')} onClick={() => capability.refresh()} />
      </div>
      {capability.status.error === null ? null : (
        <div className="dshc-im-errorbox">
          <span className="dshc-im-errorbox__code">{capability.status.error.code}</span>
          <p className="dshc-im-errorbox__message">{capability.status.error.message}</p>
        </div>
      )}
      <InfoNote>
        {t('The about page reads the live capability status; it falls back to "not configured".')}
      </InfoNote>
    </SettingsPageShell>
  );
}
