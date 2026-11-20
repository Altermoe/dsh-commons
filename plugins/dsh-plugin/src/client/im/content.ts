/**
 * Product-owned content palettes and pickers.
 *
 * These are not mock fixtures: emoji, reaction sets, story gradients and avatar
 * colours are UI content the user picks from, so they belong to the product
 * (the mock payload only carries the rows that reference them). The palettes
 * are deliberately small; the point is a complete picker interaction, not a
 * full emoji catalogue.
 * @module
 */

/** Emoji grid offered by the composer's emoji panel. */
export const EMOJI_GRID: readonly string[] = [
  '😀',
  '😁',
  '😂',
  '🤣',
  '😊',
  '😍',
  '🥰',
  '😘',
  '😎',
  '🤔',
  '😅',
  '🙃',
  '😉',
  '😢',
  '😭',
  '😤',
  '😡',
  '🥺',
  '🤯',
  '😴',
  '👍',
  '👎',
  '👏',
  '🙏',
  '💪',
  '🤝',
  '👌',
  '✌️',
  '🫶',
  '👀',
  '🔥',
  '✨',
  '🎉',
  '❤️',
  '💔',
  '💯',
  '⭐',
  '🌈',
  '☀️',
  '🌙',
  '🍀',
  '🌸',
  '🍕',
  '☕',
  '🎵',
  '📌',
  '✅',
  '❌',
  '⚠️',
  '💡',
  '🚀',
  '🎯',
  '🏆',
  '📎',
  '📷',
  '🎁',
  '🐳',
  '🦊',
  '🐱',
  '🐶',
];

/** Quick reaction bar shown above the message context actions. */
export const QUICK_REACTIONS: readonly string[] = ['👍', '❤️', '🔥', '😂', '😮', '😢', '🎉'];

/** Reaction choices in the "react" action sheet. */
export const REACTION_CHOICES: readonly string[] = [
  '👍',
  '👎',
  '❤️',
  '🔥',
  '🥰',
  '👏',
  '😁',
  '🤔',
  '🤯',
  '😱',
  '😢',
  '🎉',
  '💯',
  '⚡',
  '🌚',
  '🕊',
  '🍾',
  '💅',
  '🤡',
  '🥴',
];

/** Story slide gradients (content colours, not theme colours). */
export const STORY_GRADIENTS: readonly (readonly [string, string])[] = [
  ['#f6d365', '#fda085'],
  ['#a1c4fd', '#c2e9fb'],
  ['#84fab0', '#8fd3f4'],
  ['#fbc2eb', '#a6c1ee'],
  ['#fdcbf1', '#e6dee9'],
  ['#667eea', '#764ba2'],
  ['#f093fb', '#f5576c'],
  ['#4facfe', '#00f2fe'],
];

/** Avatar colours offered by the profile/creation forms. */
export const AVATAR_COLORS: readonly string[] = [
  '#e17076',
  '#7bc862',
  '#e5ca77',
  '#65aadd',
  '#a695e7',
  '#ee7aae',
  '#6ec9cb',
  '#faa774',
];

/** Sticker glyphs for "my story"/photo mock content creation. */
export const CONTENT_EMOJI: readonly string[] = [
  '🌅',
  '🏞️',
  '🌊',
  '🎆',
  '🪴',
  '🍰',
  '🚲',
  '🎸',
  '🐬',
  '🛰️',
];

/** Resolve a gradient pair into a CSS background value. */
export function gradientCss(gradient: readonly [string, string], angle = 145): string {
  return `linear-gradient(${angle}deg, ${gradient[0]}, ${gradient[1]})`;
}
