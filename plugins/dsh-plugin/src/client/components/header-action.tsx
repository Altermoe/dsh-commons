/**
 * Session-header button that opens the Commons tab. It carries no data: a click
 * delegates to the sidebar service the plugin already injected.
 * @module
 */
import type { ReactNode } from 'react';
import { HEADER_BUTTON_STYLE } from '../styles.js';
import type { Translate } from '../types.js';

/** Props the Host passes to a session-header action. */
export interface HeaderActionProps {
  t?: Translate;
  openCommons: () => void;
}

/** Session-header button that opens the Commons tab. */
export function CommonsHeaderAction({ t: translate, openCommons }: HeaderActionProps): ReactNode {
  const t: Translate = typeof translate === 'function' ? translate : (key) => key;
  const title = t('Open the Commons panel');
  return (
    <button
      type="button"
      style={HEADER_BUTTON_STYLE}
      title={title}
      aria-label={title}
      onClick={openCommons}
    >
      <svg viewBox="0 0 16 16" width={14} height={14} aria-hidden={true} focusable={false}>
        <circle cx={8} cy={8} r={6} fill="none" stroke="currentColor" strokeWidth={1.4} />
        <circle cx={8} cy={8} r={1.8} fill="currentColor" />
        <circle cx={13} cy={4} r={1.5} fill="currentColor" />
        <circle cx={3} cy={12} r={1.5} fill="currentColor" />
        <path
          d="M9.2 6.8 11.7 5M6.8 9.2 4.3 11"
          stroke="currentColor"
          strokeWidth={1.2}
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      <span>{t('Commons')}</span>
    </button>
  );
}
