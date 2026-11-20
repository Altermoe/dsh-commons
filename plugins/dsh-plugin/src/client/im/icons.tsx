/**
 * SVG icon set for the community-IM surface.
 *
 * One 24×24 viewBox, stroke-based, `currentColor`, so icons follow host theme
 * tokens automatically. Icons are decorative unless a `title` is supplied; the
 * button around them carries the accessible name in that case.
 * @module
 */

import type { ReactNode } from 'react';

/** Every icon name the UI may ask for. */
export type IconName =
  | 'back'
  | 'close'
  | 'search'
  | 'more'
  | 'compose'
  | 'chats'
  | 'contacts'
  | 'calls'
  | 'profile'
  | 'users'
  | 'channel'
  | 'community'
  | 'bot'
  | 'saved'
  | 'add'
  | 'add-user'
  | 'check'
  | 'checks'
  | 'clock'
  | 'pin'
  | 'bell'
  | 'bell-off'
  | 'archive'
  | 'trash'
  | 'reply'
  | 'forward'
  | 'copy'
  | 'edit'
  | 'download'
  | 'share'
  | 'chevron-right'
  | 'chevron-down'
  | 'chevron-left'
  | 'attach'
  | 'emoji'
  | 'mic'
  | 'send'
  | 'camera'
  | 'image'
  | 'file'
  | 'music'
  | 'poll'
  | 'location'
  | 'gift'
  | 'settings'
  | 'lock'
  | 'data'
  | 'palette'
  | 'devices'
  | 'language'
  | 'sticker'
  | 'folder'
  | 'info'
  | 'link'
  | 'play'
  | 'pause'
  | 'video'
  | 'phone'
  | 'phone-off'
  | 'speaker'
  | 'heart'
  | 'eye'
  | 'star'
  | 'warning'
  | 'refresh'
  | 'funnel'
  | 'calendar'
  | 'contact-card'
  | 'arrow-up-right'
  | 'shield'
  | 'sparkle';

/** Stroke paths of each icon. Filled icons use `fill="currentColor"` instead. */
const PATHS: Record<IconName, readonly string[]> = {
  back: ['M15 5 8 12l7 7'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'm20 20-3.8-3.8'],
  more: ['M12 5.5h.01', 'M12 12h.01', 'M12 18.5h.01'],
  compose: ['M4 20h4l10-10-4-4L4 16v4Z', 'm13 7 4 4'],
  chats: ['M20 12a8 8 0 0 1-8 8H5l-1 1V12a8 8 0 1 1 16 0Z'],
  contacts: [
    'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M9 8h6',
    'M9 12h6',
    'M9 16h4',
  ],
  calls: [
    'M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4 6.2 2 2 0 0 1 6 4v-1Z',
  ],
  profile: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 21a8 8 0 0 1 16 0'],
  users: [
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    'M2 21a7 7 0 0 1 14 0',
    'M17 11a3.5 3.5 0 1 0 0-7',
    'M18 14a6 6 0 0 1 4 5.5',
  ],
  channel: ['M4 10v4a1 1 0 0 0 1 1h3l7 4V5L8 9H5a1 1 0 0 0-1 1Z', 'M18 9a4 4 0 0 1 0 6'],
  community: ['M12 3 3 8l9 5 9-5-9-5Z', 'M3 12l9 5 9-5', 'M3 16l9 5 9-5'],
  bot: [
    'M7 8h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
    'M12 4v4',
    'M9.5 13h.01',
    'M14.5 13h.01',
  ],
  saved: ['M6 3h12v18l-6-4-6 4V3Z'],
  add: ['M12 5v14', 'M5 12h14'],
  'add-user': ['M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M2 21a7 7 0 0 1 14 0', 'M18 8v6', 'M15 11h6'],
  check: ['m4 12 5 5L20 6'],
  checks: ['m2 13 4 4L16 7', 'm10 17 3 3 9-10'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3 2'],
  pin: ['M12 16v5', 'M8 3h8l-1 6 3 4H6l3-4-1-6Z'],
  bell: ['M18 9a6 6 0 0 0-12 0c0 6-2 7-2 7h16s-2-1-2-7', 'M10 20a2 2 0 0 0 4 0'],
  'bell-off': [
    'M9 5a6 6 0 0 1 9 5c0 2 .3 3.4.8 4.4',
    'M5.5 8.5C4.6 10 4 11.8 4 15c0 0-2-1-2-7',
    'M2 2l20 20',
    'M10 20a2 2 0 0 0 4 0',
    'M5 9c0 6-2 7-2 7h13',
  ],
  archive: ['M3 4h18v4H3V4Z', 'M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8', 'M10 12h4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v5', 'M14 11v5'],
  reply: ['M9 7 4 12l5 5', 'M4 12h9a7 7 0 0 1 7 7'],
  forward: ['M15 7l5 5-5 5', 'M20 12h-9a7 7 0 0 0-7 7'],
  copy: [
    'M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z',
    'M16 5H5a1 1 0 0 0-1 1v11',
  ],
  edit: ['M4 20h4l10-10-4-4L4 16v4Z', 'm13 7 4 4'],
  download: ['M12 3v12', 'm7 10 5 5 5-5', 'M4 20h16'],
  share: ['M12 3v12', 'm7 8 5-5 5 5', 'M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5'],
  'chevron-right': ['m9 5 7 7-7 7'],
  'chevron-down': ['m5 9 7 7 7-7'],
  'chevron-left': ['m15 5-7 7 7 7'],
  attach: ['M20 11 11 20a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8'],
  emoji: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M8.5 14a4.5 4.5 0 0 0 7 0',
    'M9 9.5h.01',
    'M15 9.5h.01',
  ],
  mic: ['M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3'],
  send: ['M3 11 21 3l-8 18-2-8-8-2Z'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4V8Z', 'M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z'],
  image: ['M4 4h16v16H4V4Z', 'm4 16 5-5 4 4 2-2 5 5', 'M15 8.5h.01'],
  file: ['M6 3h8l4 4v14H6V3Z', 'M14 3v5h5'],
  music: [
    'M9 18V6l10-2v11',
    'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z',
    'M19 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z',
  ],
  poll: ['M6 20V10', 'M12 20V4', 'M18 20v-7'],
  location: [
    'M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11Z',
    'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  ],
  gift: [
    'M4 10h16v10H4V10Z',
    'M3 7h18v3H3V7Z',
    'M12 7v13',
    'M12 7c-3 0-4-1-4-2.5S9 3 10 3s2 1.5 2 4c0-2.5 1-4 2-4s2 .5 2 1.5S15 7 12 7Z',
  ],
  settings: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    'M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4.4l-.4 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.7h4.4l.4-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z',
  ],
  lock: ['M6 11h12v9H6v-9Z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  data: [
    'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z',
    'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6',
    'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  ],
  palette: [
    'M12 21a9 9 0 1 1 9-9c0 3-2 4-4 4h-2a2 2 0 0 0-2 2c0 2 1 3-1 3Z',
    'M7.5 10.5h.01',
    'M10.5 7.5h.01',
    'M14.5 7.5h.01',
    'M16.5 10.5h.01',
  ],
  devices: ['M3 5h13v11H3V5Z', 'M16 9h5v10h-5V9Z', 'M6 19h7'],
  language: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M3 12h18',
    'M12 3a14 14 0 0 1 0 18',
    'M12 3a14 14 0 0 0 0 18',
  ],
  sticker: [
    'M4 5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v9l-5 5H5a1 1 0 0 1-1-1V5Z',
    'M15 19v-4a1 1 0 0 1 1-1h4',
    'M8 10h.01',
    'M14 10h.01',
    'M8.5 13.5a4 4 0 0 0 7 0',
  ],
  folder: ['M3 6a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6Z'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 11v5', 'M12 8h.01'],
  link: [
    'M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1',
    'M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1',
  ],
  play: ['M8 5v14l11-7L8 5Z'],
  pause: ['M8 5v14', 'M16 5v14'],
  video: ['M3 6h12v12H3V6Z', 'm15 10 6-3v10l-6-3'],
  phone: [
    'M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4 6.2 2 2 0 0 1 6 4v-1Z',
  ],
  'phone-off': [
    'M2 2l20 20',
    'M6.5 3.5 9 4l2 5-2.5 1.5c.5 1.2 1.2 2.3 2 3.2',
    'M14 13l5 2v3a2 2 0 0 1-2.2 2A17 17 0 0 1 6.2 9',
  ],
  speaker: ['M4 9h3l5-4v14l-5-4H4V9Z', 'M16 8a6 6 0 0 1 0 8', 'M18.5 5.5a10 10 0 0 1 0 13'],
  heart: ['M12 20s-8-4.8-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.2-8 10-8 10Z'],
  eye: ['M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  star: ['m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z'],
  warning: ['M12 3 2.5 20h19L12 3Z', 'M12 9v5', 'M12 17h.01'],
  refresh: ['M20 11a8 8 0 1 0-2 5.5', 'M20 4v7h-7'],
  funnel: ['M3 5h18l-7 8v6l-4 2v-8L3 5Z'],
  calendar: ['M4 6h16v15H4V6Z', 'M8 3v5', 'M16 3v5', 'M4 10h16'],
  'contact-card': [
    'M4 5h16v14H4V5Z',
    'M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
    'M7.5 16a4.5 4.5 0 0 1 9 0',
  ],
  'arrow-up-right': ['M7 17 17 7', 'M8 7h9v9'],
  shield: ['M12 3 4 6v6c0 5 4 8 8 9 4-1 8-4 8-9V6l-8-3Z', 'm8.5 12 2.5 2.5 4.5-5'],
  sparkle: [
    'm12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3Z',
    'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z',
  ],
};

/** Icons drawn as filled shapes instead of strokes. */
const FILLED = new Set<IconName>(['saved', 'send', 'play', 'star', 'heart', 'sparkle']);

/** Props of `<Icon>`. */
export interface IconProps {
  name: IconName;
  /** Edge length in CSS pixels; default 20. */
  size?: number;
  /** Accessible name; when present the icon becomes `role="img"`. */
  title?: string;
  className?: string;
}

/** Render one themed icon. */
export function Icon({ name, size = 20, title, className }: IconProps): ReactNode {
  const paths = PATHS[name];
  const filled = FILLED.has(name);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title === undefined ? undefined : 'img'}
      aria-hidden={title === undefined ? true : undefined}
      aria-label={title}
      focusable="false"
    >
      {paths.map((path, index) => (
        <path key={index} d={path} />
      ))}
    </svg>
  );
}
