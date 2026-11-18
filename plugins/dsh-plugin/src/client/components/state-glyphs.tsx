/**
 * State glyphs for the avatar rail. Each reachability state has a distinct
 * geometric shape as well as a colour and (elsewhere) a text label, so the UI
 * remains legible without colour vision. Icons are drawn, never emoji.
 * @module
 */
import type { ReactNode } from 'react';

/** Common SVG frame. */
function Glyph({ children }: { children: ReactNode }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** Online: filled circle. */
export function OnlineGlyph(): ReactNode {
  return (
    <Glyph>
      <circle
        cx="12"
        cy="12"
        r="7"
        fill="none"
        stroke="var(--dsw-alias-state-success-primary)"
        strokeWidth="1.6"
      />
      <circle cx="12" cy="12" r="3" fill="var(--dsw-alias-state-success-primary)" />
    </Glyph>
  );
}

/** Offline: square, deliberately different from the circle. */
export function OfflineGlyph(): ReactNode {
  return (
    <Glyph>
      <rect
        x="6"
        y="6"
        width="12"
        height="12"
        rx="1"
        fill="none"
        stroke="var(--dsw-alias-state-error-primary)"
        strokeWidth="1.6"
      />
      <path
        d="M8 8 L16 16"
        stroke="var(--dsw-alias-state-error-primary)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </Glyph>
  );
}

/** Unknown: diamond outline. */
export function UnknownGlyph(): ReactNode {
  return (
    <Glyph>
      <path
        d="M12 5 L19 12 L12 19 L5 12 Z"
        fill="none"
        stroke="var(--dsw-alias-state-idle-primary)"
        strokeWidth="1.6"
      />
    </Glyph>
  );
}
