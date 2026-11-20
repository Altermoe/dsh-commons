/**
 * Full-screen media viewer overlay: one gradient/emoji media slide per item,
 * counter, previous/next navigation (buttons and arrow keys), a purely visual
 * video play toggle, the message caption and a local "more" menu that confirms
 * save/share/forward through shell toasts.
 *
 * The overlay is rendered by the shell outside the navigation stack, so it only
 * receives the request and a close callback; the current slide index is local
 * state. Media is mocked as content gradients, never as binary assets.
 * @module
 */

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { MediaViewerProps } from './contracts.js';
import { gradientCss } from './content.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { IconName } from './icons.js';
import { formatDuration } from './model.js';

/** Clamp a requested slide index into the item range. */
function clampIndex(value: number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(Math.max(0, Math.round(value)), length - 1);
}

/** Glyph standing in for a media slide that carries no emoji. */
function mediaGlyph(kind: 'photo' | 'video'): string {
  return kind === 'video' ? '🎬' : '🖼️';
}

/** One media action of the viewer's "more" menu. */
interface ViewerAction {
  icon: IconName;
  label: string;
  toast: string;
}

/** Full-screen photo/video viewer. */
export function MediaViewer({ request, onClose }: MediaViewerProps): ReactNode {
  const { t, ui } = useImApp();
  const items = request.items;
  const [index, setIndex] = useState(() => clampIndex(request.index, items.length));
  const [playing, setPlaying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const media = items[index];
  const total = items.length;

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Arrow keys page through the slides; Escape stays owned by the shell so the
  // overlay closes through the same path as every other overlay.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      setIndex((current) =>
        clampIndex(current + (event.key === 'ArrowRight' ? 1 : -1), items.length),
      );
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [items.length]);

  useEffect(() => {
    setPlaying(false);
    setMenuOpen(false);
  }, [index]);

  const go = (delta: number): void => {
    setIndex((current) => clampIndex(current + delta, items.length));
  };

  const title = request.title ?? t('Media');
  const subtitle =
    media === undefined
      ? ''
      : `${media.kind === 'video' ? t('Video') : t('Photo')}${
          media.label === undefined ? '' : ` · ${media.label}`
        }`;
  const actions: readonly ViewerAction[] = [
    { icon: 'download', label: t('Save to device'), toast: t('Saved to device') },
    { icon: 'share', label: t('Share'), toast: t('Link copied') },
    { icon: 'forward', label: t('Forward'), toast: t('Forwarded') },
  ];

  return (
    <div
      className="dshc-im-overlay dshc-im-overlay--dark dshc-im-mediaview"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="dshc-im-overlay__top">
        <button
          ref={closeRef}
          type="button"
          className="dshc-im-overlay__close"
          aria-label={t('Close')}
          title={t('Close')}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
        <span className="dshc-im-overlay__title">
          <span className="dshc-im-mediaview__heading">{title}</span>
          {subtitle === '' ? null : <span className="dshc-im-overlay__subtitle">{subtitle}</span>}
        </span>
        {total > 0 ? (
          <span className="dshc-im-mediaview__count">
            {t('{current} / {total}', { current: index + 1, total })}
          </span>
        ) : null}
        <button
          type="button"
          className="dshc-im-mediaview__btn"
          aria-label={t('More')}
          title={t('More')}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name="more" size={20} />
        </button>
      </div>
      {menuOpen ? (
        <div className="dshc-im-mediaview__menu" role="menu" aria-label={t('Media actions')}>
          {actions.map((action) => (
            <button
              key={action.icon}
              type="button"
              role="menuitem"
              className="dshc-im-mediaview__menu-item"
              onClick={() => {
                setMenuOpen(false);
                ui.toast(action.toast);
              }}
            >
              <Icon name={action.icon} size={18} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="dshc-im-overlay__body dshc-im-mediaview__stage">
        {media === undefined ? (
          <div className="dshc-im-mediaview__empty" role="status">
            <span className="dshc-im-mediaview__empty-glyph" aria-hidden="true">
              🖼️
            </span>
            <p className="dshc-im-mediaview__empty-title">{t('Nothing to show')}</p>
            <p className="dshc-im-mediaview__empty-text">{t('This message has no media.')}</p>
          </div>
        ) : (
          <>
            {total > 1 ? (
              <button
                type="button"
                className="dshc-im-mediaview__nav dshc-im-mediaview__nav--prev"
                aria-label={t('Previous')}
                title={t('Previous')}
                disabled={index === 0}
                onClick={() => go(-1)}
              >
                <Icon name="chevron-left" size={24} />
              </button>
            ) : null}
            <div
              className="dshc-im-mediaview__canvas"
              style={{ background: gradientCss(media.gradient) }}
            >
              <span className="dshc-im-mediaview__emoji" aria-hidden="true">
                {media.emoji ?? mediaGlyph(media.kind)}
              </span>
              {media.kind === 'video' ? (
                <>
                  <button
                    type="button"
                    className="dshc-im-mediaview__play"
                    aria-label={playing ? t('Pause') : t('Play')}
                    aria-pressed={playing}
                    onClick={() => setPlaying((value) => !value)}
                  >
                    <Icon name={playing ? 'pause' : 'play'} size={26} />
                  </button>
                  {media.durationSec === undefined ? null : (
                    <span className="dshc-im-mediaview__badge">
                      {formatDuration(media.durationSec)}
                    </span>
                  )}
                </>
              ) : null}
            </div>
            {total > 1 ? (
              <button
                type="button"
                className="dshc-im-mediaview__nav dshc-im-mediaview__nav--next"
                aria-label={t('Next')}
                title={t('Next')}
                disabled={index === total - 1}
                onClick={() => go(1)}
              >
                <Icon name="chevron-right" size={24} />
              </button>
            ) : null}
          </>
        )}
      </div>
      <div className="dshc-im-mediaview__footer">
        {total > 1 ? (
          <div className="dshc-im-mediaview__strip" role="tablist" aria-label={t('Media items')}>
            {items.map((item, itemIndex) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={itemIndex === index}
                aria-label={t('Item {index}', { index: itemIndex + 1 })}
                className={
                  itemIndex === index
                    ? 'dshc-im-mediaview__thumb dshc-im-mediaview__thumb--on'
                    : 'dshc-im-mediaview__thumb'
                }
                style={{ background: gradientCss(item.gradient) }}
                onClick={() => setIndex(itemIndex)}
              >
                <span aria-hidden="true">{item.emoji ?? mediaGlyph(item.kind)}</span>
              </button>
            ))}
          </div>
        ) : null}
        {request.caption === undefined || request.caption === '' ? null : (
          <p className="dshc-im-mediaview__caption">{request.caption}</p>
        )}
      </div>
    </div>
  );
}
