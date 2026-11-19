/**
 * Icon set for the app bar and the bottom navigation.
 *
 * Icons are inline SVG in `currentColor`: they inherit the host token colours
 * from their container, never carry a palette of their own, and stay crisp at
 * the 20-22px sizes the navigation uses. Each icon is decorative - the adjacent
 * text label is the accessible name.
 * @module
 */
import type { ReactNode } from 'react';

/** Shared stroke setup so every glyph keeps one visual weight. */
function Glyph({ children, size = 22 }: { children: ReactNode; size?: number }): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Brand mark: a paper plane, drawn as a filled silhouette. */
export function BrandGlyph(): ReactNode {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M21.7 3.3 2.6 10.5c-.9.35-.86 1.63.06 1.93l4.62 1.5 1.76 5.4c.26.8 1.28.98 1.8.32l2.42-3.08 4.3 3.14c.64.47 1.55.13 1.74-.64l3.24-14.1c.21-.92-.7-1.64-1.54-1.3Z" />
    </svg>
  );
}

/** Channels: a broadcast speaker, the feed the first tab leads to. */
export function ChannelsGlyph(): ReactNode {
  return (
    <Glyph>
      <path d="M4 9.4v5.2h3.1l3.9 3.4V6L7.1 9.4H4Z" />
      <path d="M14.8 9.3a4 4 0 0 1 0 5.4" />
      <path d="M17.6 6.8a7.6 7.6 0 0 1 0 10.4" />
    </Glyph>
  );
}

/** Enabled tools: a switch, the state this tab manages. */
export function ToolsGlyph(): ReactNode {
  return (
    <Glyph>
      <rect x="3.2" y="7" width="17.6" height="10" rx="5" />
      <circle cx="8.2" cy="12" r="2.2" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

/** Invoke: a paper plane outline, matching the outbound request action. */
export function InvokeGlyph(): ReactNode {
  return (
    <Glyph>
      <path d="M20.4 3.6 3.6 10.2l6.2 2.1 2.1 6.1 8.5-14.8Z" />
      <path d="m9.8 12.3 4.8-4.8" />
    </Glyph>
  );
}

/** Manage: sliders, the admin surfaces behind the last tab. */
export function ManageGlyph(): ReactNode {
  return (
    <Glyph>
      <path d="M4 7h10" />
      <path d="M18 7h2" />
      <path d="M4 17h4" />
      <path d="M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </Glyph>
  );
}

/** Search: a magnifier for the list filter. */
export function SearchGlyph(): ReactNode {
  return (
    <Glyph size={17}>
      <circle cx="11" cy="11" r="6.4" />
      <path d="m15.8 15.8 4 4" />
    </Glyph>
  );
}

/** Refresh: a circular arrow in the app bar. */
export function RefreshGlyph(): ReactNode {
  return (
    <Glyph size={18}>
      <path d="M20 11a8 8 0 1 0-2.3 6.1" />
      <path d="M20 4.5V11h-6.5" />
    </Glyph>
  );
}

/** Small check mark used for the "enabled in this session" state. */
export function CheckGlyph(): ReactNode {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="m8.2 12.2 2.6 2.6 5.1-5.3"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Back arrow: returns from a chat or the channel detail to the previous view. */
export function BackGlyph(): ReactNode {
  return (
    <Glyph size={20}>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </Glyph>
  );
}

/** More: three vertical dots, opening the channel detail from a chat header. */
export function MoreGlyph(): ReactNode {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="5" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="12" cy="19" r="1.7" />
    </svg>
  );
}

/** Send: a filled paper plane for the message composer. */
export function SendGlyph(): ReactNode {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.4 20.4 21 12 3.4 3.6l.02 6.6L15 12 3.42 13.8 3.4 20.4Z" />
    </svg>
  );
}

/** Emoji: a smiley face in the composer. */
export function EmojiGlyph(): ReactNode {
  return (
    <Glyph size={20}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
      <path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.4" />
    </Glyph>
  );
}

/** Attach: a paperclip for the composer's attachment affordance. */
export function AttachGlyph(): ReactNode {
  return (
    <Glyph size={20}>
      <path d="M20 11.5 12.2 19.3a5 5 0 0 1-7.1-7.1l8.2-8.2a3.4 3.4 0 0 1 4.8 4.8l-8.2 8.2a1.8 1.8 0 0 1-2.5-2.5l7.4-7.4" />
    </Glyph>
  );
}
