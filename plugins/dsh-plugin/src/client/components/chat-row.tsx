/**
 * Telegram-style list row and its supporting primitives.
 *
 * Borrowed from Telegram is the *information architecture*: a dense list where
 * every row carries an avatar rail, a title, a one-line excerpt, a timestamp
 * and a status marker, plus a list-to-detail drill-in. Borrowed visual skin is
 * deliberately absent - everything resolves through `--dsw-*` host tokens.
 *
 * Status is never colour-only: each state has a distinct glyph shape AND a text
 * label, so it survives greyscale, high-contrast and colour-vision differences.
 * @module
 */
import type { ReactNode } from 'react';
import type { Translate } from '../types.js';
import { CheckGlyph } from './nav-icons.js';

/** Visual tone of a state marker; always paired with a shape and a label. */
export type StateTone = 'on' | 'off' | 'unknown' | 'warn';

/** Shape + text rendering of one state. Shape is the primary signal. */
export function StateMark({ tone, label }: { tone: StateTone; label: string }): ReactNode {
  const glyph: Record<StateTone, string> = {
    on: '●',
    off: '■',
    unknown: '?',
    warn: '▲',
  };
  const color: Record<StateTone, string> = {
    on: 'var(--dsw-alias-state-success-primary)',
    off: 'var(--dsw-alias-state-error-primary)',
    unknown: 'var(--dsw-alias-state-idle-primary)',
    warn: 'var(--dsw-alias-state-warn-primary)',
  };
  return (
    <span className="dshc-u-state" title={label}>
      <span aria-hidden="true" style={{ color: color[tone], fontSize: 10, lineHeight: 1 }}>
        {glyph[tone]}
      </span>
      <span className="dshc-u-muted">{label}</span>
    </span>
  );
}

/** Compact chip. Text is mandatory; colour is decorative only. */
export function Chip({ text, strong = false }: { text: string; strong?: boolean }): ReactNode {
  return (
    <span className={strong ? 'dshc-u-badge dshc-u-badge-strong' : 'dshc-u-badge'}>{text}</span>
  );
}

/** Short human timestamp, Telegram-list style. Full value stays in the title. */
export function shortTime(iso: string | undefined, t: Translate): string {
  if (iso === undefined || iso === '') return '';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  const minutes = Math.round((Date.now() - parsed) / 60_000);
  if (minutes < 1) return t('now');
  if (minutes < 60) return t('{count}m', { count: minutes });
  if (minutes < 1_440) return t('{count}h', { count: Math.floor(minutes / 60) });
  if (minutes < 10_080) return t('{count}d', { count: Math.floor(minutes / 1_440) });
  return new Date(parsed).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Props of one dense list row. */
export interface ChatRowProps {
  /** Avatar-rail content: an initial, a glyph, or a small icon. */
  glyph: ReactNode;
  title: string;
  excerpt?: string;
  /** ISO timestamp; short form is displayed, full form exposed as a title. */
  time?: string;
  /** Trailing pill, e.g. the number of scopes; `label` is its accessible text. */
  badge?: { text: string; label: string };
  /** Shows the verified-style check beside the title. */
  enabled?: boolean;
  /** Optional trailing state marker rendered under the timestamp. */
  state?: { tone: StateTone; label: string };
  selected?: boolean;
  onClick: () => void;
  t: Translate;
  /** Accessible label when the visible text is abbreviated. */
  ariaLabel?: string;
}

/** One selectable list row. */
export function ChatRow({
  glyph,
  title,
  excerpt,
  time,
  badge,
  enabled = false,
  state,
  selected = false,
  onClick,
  t,
  ariaLabel,
}: ChatRowProps): ReactNode {
  const short = shortTime(time, t);
  return (
    <button
      type="button"
      className={selected ? 'dshc-u-chatrow dshc-u-chatrow-on' : 'dshc-u-chatrow'}
      onClick={onClick}
      aria-label={ariaLabel ?? title}
      title={title}
    >
      <span className="dshc-u-avatar" aria-hidden="true">
        {glyph}
      </span>
      <span className="dshc-u-chatbody">
        <span className="dshc-u-chattitlerow">
          <span className="dshc-u-chattitle">{title}</span>
          {enabled ? (
            <span className="dshc-u-chatcheck" title={t('Enabled for this session')}>
              <CheckGlyph />
            </span>
          ) : null}
        </span>
        {excerpt === undefined ? null : (
          <span className="dshc-u-chatexcerpt" title={excerpt}>
            {excerpt}
          </span>
        )}
      </span>
      <span className="dshc-u-chatmeta">
        {short === '' ? null : (
          <time className="dshc-u-chattime" dateTime={time} title={time}>
            {short}
          </time>
        )}
        {badge === undefined ? null : (
          <span className="dshc-u-count" title={badge.label}>
            {badge.text}
          </span>
        )}
        {state === undefined ? null : <StateMark tone={state.tone} label={state.label} />}
      </span>
    </button>
  );
}

/** Avatar-rail glyph from the first two letters of a name. */
export function initials(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9一-龥]/g, '');
  return cleaned.slice(0, 2).toUpperCase() || '?';
}

/** Empty state used by every list view. */
export function ListEmpty({ text }: { text: string }): ReactNode {
  return <p className="dshc-u-state-text">{text}</p>;
}
