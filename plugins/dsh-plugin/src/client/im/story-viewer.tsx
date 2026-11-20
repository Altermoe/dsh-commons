/**
 * Full-screen story viewer.
 *
 * The shell opens it with one story id; the viewer owns the slide index, the
 * segmented progress and the reply draft. Slides advance automatically every
 * five seconds (progress ticked at 90 ms so the bar stays smooth), by tapping
 * the left/right zones, and close when the last slide ends. Viewed slides are
 * persisted through `see-story` so the story ring reflects them.
 * @module
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import type { StoryViewerProps } from './contracts.js';
import { gradientCss } from './content.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import { formatRelative, userById } from './model.js';
import { Avatar } from './primitives.js';

/** One slide lasts five seconds. */
const SLIDE_MS = 5_000;

/** Progress tick; small enough to look continuous without animating CSS. */
const TICK_MS = 90;

/** Progress percent added per tick. */
const STEP = (TICK_MS / SLIDE_MS) * 100;

/** Clamp a slide index into `[0, max]`. */
function clampIndex(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(0, Math.round(value)), Math.max(0, max));
}

/** Story viewer overlay. */
export function StoryViewer({ request, onClose }: StoryViewerProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const story = state.stories.find((entry) => entry.id === request.storyId);
  const items = story?.items ?? [];
  const [index, setIndex] = useState(() => clampIndex(request.index ?? 0, items.length - 1));
  const [progress, setProgress] = useState(0);
  const [draft, setDraft] = useState('');
  const closedRef = useRef(false);
  const missingRef = useRef(false);
  const emptyRef = useRef(false);

  const closeOnce = useCallback((): void => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose();
  }, [onClose]);

  const finish = useCallback((): void => {
    if (story !== undefined) dispatch({ type: 'see-story', storyId: story.id });
    closeOnce();
  }, [closeOnce, dispatch, story]);

  const current = Math.min(index, Math.max(0, items.length - 1));
  const item = items[current];

  // A story id can go stale between opening and render (deleted locally).
  useEffect(() => {
    if (story !== undefined || missingRef.current) return;
    missingRef.current = true;
    ui.toast(t('This story is no longer available.'));
    closeOnce();
  }, [closeOnce, story, t, ui]);

  // An empty story cannot be played; say so instead of rendering an empty frame.
  useEffect(() => {
    if (story === undefined || items.length > 0 || emptyRef.current) return;
    emptyRef.current = true;
    ui.toast(t('This story has no slides.'));
    closeOnce();
  }, [closeOnce, items.length, story, t, ui]);

  // Mark the slide that is on screen as seen; the guard keeps the resulting
  // state update from re-triggering the effect in a loop.
  useEffect(() => {
    if (story === undefined || item === undefined || item.seen) return;
    dispatch({ type: 'see-story', storyId: story.id, itemId: item.id });
  }, [dispatch, item, story]);

  // Progress ticker for the current slide.
  useEffect(() => {
    if (story === undefined || items.length === 0) return;
    const interval = window.setInterval(() => {
      setProgress((value) => Math.min(100, value + STEP));
    }, TICK_MS);
    return () => window.clearInterval(interval);
  }, [current, items.length, story]);

  // At 100% advance to the next slide, or close after the last one.
  useEffect(() => {
    if (progress < 100 || items.length === 0) return;
    if (current + 1 < items.length) {
      setProgress(0);
      setIndex(current + 1);
      return;
    }
    finish();
  }, [current, finish, items.length, progress]);

  const goPrev = (): void => {
    setProgress(0);
    if (current > 0) setIndex(current - 1);
  };

  const goNext = (): void => {
    if (current + 1 < items.length) {
      setProgress(0);
      setIndex(current + 1);
      return;
    }
    finish();
  };

  const submitReply = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = draft.trim();
    if (text === '') return;
    setDraft('');
    ui.toast(t('Reply sent'), '💬');
  };

  if (story === undefined || item === undefined) return null;

  const owner = story.userId === state.me.id ? undefined : userById(state, story.userId);
  const ownerName = story.userId === state.me.id ? state.me.name : (owner?.name ?? story.userId);
  const ownerColor = story.userId === state.me.id ? state.me.color : owner?.color;

  return (
    <div
      className="dshc-im-overlay dshc-im-overlay--dark dshc-im-storyview"
      role="dialog"
      aria-modal="true"
      aria-label={t('Stories from {name}', { name: ownerName })}
    >
      <div className="dshc-im-storyview__bars">
        {items.map((entry, position) => (
          <span className="dshc-im-storyview__bar" key={entry.id}>
            <span
              className="dshc-im-storyview__fill"
              style={{
                width: `${position < current ? 100 : position === current ? progress : 0}%`,
              }}
            />
          </span>
        ))}
      </div>
      <div className="dshc-im-storyview__top">
        <Avatar name={ownerName} color={ownerColor} size="sm" online={owner?.online === true} />
        <span className="dshc-im-storyview__who">
          <span className="dshc-im-storyview__name">{ownerName}</span>
          <span className="dshc-im-storyview__time">{formatRelative(item.createdAt, t)}</span>
        </span>
        <button
          type="button"
          className="dshc-im-overlay__close"
          onClick={finish}
          aria-label={t('Close story')}
        >
          <Icon name="close" size={20} />
        </button>
      </div>
      <div
        className="dshc-im-storyview__stage"
        style={{ backgroundImage: gradientCss(item.gradient) }}
      >
        {item.emoji === undefined ? null : (
          <span className="dshc-im-storyview__emoji" aria-hidden="true">
            {item.emoji}
          </span>
        )}
        {item.caption === undefined ? null : (
          <p className="dshc-im-storyview__caption">{item.caption}</p>
        )}
        <button
          type="button"
          className="dshc-im-storyview__nav dshc-im-storyview__nav--prev"
          onClick={goPrev}
          aria-label={t('Previous slide')}
        />
        <button
          type="button"
          className="dshc-im-storyview__nav dshc-im-storyview__nav--next"
          onClick={goNext}
          aria-label={t('Next slide')}
        />
      </div>
      <div className="dshc-im-storyview__bottom">
        <span className="dshc-im-storyview__views">
          <Icon name="eye" size={15} />
          {t('{count} views', { count: item.viewers })}
        </span>
        <form className="dshc-im-storyview__reply" onSubmit={submitReply}>
          <input
            type="text"
            value={draft}
            placeholder={t('Reply to story')}
            aria-label={t('Reply to story')}
            spellCheck={false}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
          />
          <button type="submit" className="dshc-im-storyview__send" aria-label={t('Send reply')}>
            <Icon name="send" size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
