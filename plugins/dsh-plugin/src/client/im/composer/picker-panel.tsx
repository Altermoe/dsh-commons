/**
 * Emoji / sticker / GIF picker panel of the conversation composer.
 *
 * The panel is a plain region above the input row (not an overlay): it pushes
 * the message column up, the way a mobile messenger keyboard panel does. All
 * content comes from the product palettes (`EMOJI_GRID`) or the bootstrap
 * payload (`stickerPacks`, `gifs`), never from mock fixtures.
 * @module
 */

import type { ReactNode } from 'react';
import type { Translate } from '../../types.js';
import { EMOJI_GRID, gradientCss } from '../content.js';
import { Icon } from '../icons.js';
import type { ImGif, ImStickerPack } from '../types.js';

/** Tabs of the composer's content picker. */
export type ComposerPickerTab = 'emoji' | 'stickers' | 'gifs';

/** Props of `<ComposerPicker>`. */
export interface ComposerPickerProps {
  tab: ComposerPickerTab;
  emojiOnly?: boolean;
  onTabChange: (tab: ComposerPickerTab) => void;
  onClose: () => void;
  packs: readonly ImStickerPack[];
  gifs: readonly ImGif[];
  onEmoji: (emoji: string) => void;
  onSticker: (pack: ImStickerPack, emoji: string) => void;
  onGif: (gif: ImGif) => void;
  t: Translate;
}

/** Grid of every emoji in the product palette. */
function EmojiGrid({ t, onEmoji }: { t: Translate; onEmoji: (emoji: string) => void }): ReactNode {
  return (
    <div className="dshc-im-composer__emoji-grid">
      {EMOJI_GRID.map((emoji, index) => (
        <button
          key={`${emoji}-${index}`}
          type="button"
          className="dshc-im-composer__emoji"
          aria-label={t('Insert {emoji}', { emoji })}
          onClick={() => onEmoji(emoji)}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

/** One sticker pack: its name above the emoji grid that stands in for art. */
function StickerPack({
  pack,
  t,
  onSticker,
}: {
  pack: ImStickerPack;
  t: Translate;
  onSticker: (pack: ImStickerPack, emoji: string) => void;
}): ReactNode {
  return (
    <div className="dshc-im-composer__pack">
      <span className="dshc-im-composer__pack-name">{pack.name}</span>
      <div className="dshc-im-composer__sticker-grid">
        {pack.emoji.map((emoji, index) => (
          <button
            key={`${pack.id}-${emoji}-${index}`}
            type="button"
            className="dshc-im-composer__sticker"
            aria-label={t('Send sticker')}
            onClick={() => onSticker(pack, emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Gradient GIF tiles from the bootstrap payload. */
function GifGrid({
  gifs,
  onGif,
}: {
  gifs: readonly ImGif[];
  onGif: (gif: ImGif) => void;
}): ReactNode {
  return (
    <div className="dshc-im-composer__gif-grid">
      {gifs.map((gif) => (
        <button
          key={gif.id}
          type="button"
          className="dshc-im-composer__gif"
          style={{ background: gradientCss(gif.gradient) }}
          aria-label={gif.label}
          title={gif.label}
          onClick={() => onGif(gif)}
        >
          <span className="dshc-im-composer__gif-emoji" aria-hidden="true">
            {gif.emoji}
          </span>
          <span className="dshc-im-composer__gif-label">{gif.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Tabbed emoji, sticker and GIF picker pinned above the composer input. */
export function ComposerPicker({
  tab,
  emojiOnly,
  onTabChange,
  onClose,
  packs,
  gifs,
  onEmoji,
  onSticker,
  onGif,
  t,
}: ComposerPickerProps): ReactNode {
  const tabs: { value: ComposerPickerTab; label: string }[] = [
    { value: 'emoji', label: t('Emoji') },
  ];
  if (!emojiOnly)
    tabs.push({ value: 'stickers', label: t('Stickers') }, { value: 'gifs', label: t('GIF') });
  return (
    <div className="dshc-im-composer__panel" role="region" aria-label={t('Composer panels')}>
      <div
        className="dshc-im-composer__panel-tabs"
        role="tablist"
        aria-label={t('Composer panels')}
      >
        {tabs.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="tab"
            aria-selected={entry.value === tab}
            className={
              entry.value === tab
                ? 'dshc-im-composer__panel-tab dshc-im-composer__panel-tab--on'
                : 'dshc-im-composer__panel-tab'
            }
            onClick={() => onTabChange(entry.value)}
          >
            {entry.label}
          </button>
        ))}
        <button
          type="button"
          className="dshc-im-composer__panel-close dshc-im-iconbtn dshc-im-iconbtn--sm"
          aria-label={t('Close')}
          title={t('Close')}
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="dshc-im-composer__panel-body">
        {tab === 'emoji' ? <EmojiGrid t={t} onEmoji={onEmoji} /> : null}
        {tab === 'stickers' ? (
          packs.length === 0 ? (
            <p className="dshc-im-composer__panel-empty">{t('No sticker packs configured.')}</p>
          ) : (
            packs.map((pack) => (
              <StickerPack key={pack.id} pack={pack} t={t} onSticker={onSticker} />
            ))
          )
        ) : null}
        {tab === 'gifs' ? (
          gifs.length === 0 ? (
            <p className="dshc-im-composer__panel-empty">{t('No GIFs configured.')}</p>
          ) : (
            <GifGrid gifs={gifs} onGif={onGif} />
          )
        ) : null}
      </div>
    </div>
  );
}
