/**
 * Scoping contract of the hand-authored community stylesheet.
 *
 * The atomic layer (`dshc-u-*`) is validated by `scripts/build-css.mjs`; the IM
 * surface is much denser than atomic utilities and is written as plain CSS in
 * `im/styles/*`. This spec is the equivalent guard rail: every selector must be
 * scoped to the IM root, no global selector, no viewport media query (the panel
 * adapts through container queries) and no `:root` custom-property block.
 */
import { describe, expect, it } from 'vitest';
import { BASE_CSS } from './base.js';
import { CHAT_CSS } from './chat.js';
import { CHATS_CSS } from './chats.js';
import { COMPOSER_CSS } from './composer.js';
import { INFO_CSS } from './info.js';
import { IM_CSS } from './index.js';
import { SETTINGS_CSS } from './settings.js';
import { SHELL_CSS } from './shell.js';

/** Remove comments so a commented brace cannot be read as a rule. */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Index of the brace matching the one at `openIndex`, ignoring strings. */
function closingBrace(css: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error('unbalanced braces in IM stylesheet');
}

/** Strip @keyframes blocks and return their names plus the remaining CSS. */
function splitKeyframes(css: string): { names: string[]; rest: string } {
  const names: string[] = [];
  let rest = '';
  let cursor = 0;
  for (const match of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    const start = match.index ?? 0;
    const openIndex = start + match[0].length - 1;
    rest += css.slice(cursor, start);
    names.push(match[1] ?? '');
    cursor = closingBrace(css, openIndex) + 1;
  }
  rest += css.slice(cursor);
  return { names, rest };
}

/** Split a selector group on top-level commas only (commas inside :is() stay put). */
function splitSelectors(group: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of group) {
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part !== '');
}

/** Every selector of the stylesheet, with at-rule blocks removed. */
function selectors(css: string): string[] {
  const withoutKeyframes = splitKeyframes(stripComments(css)).rest;
  const withoutAtRules = withoutKeyframes
    .replace(/@media[^{]*\{/g, '')
    .replace(/@supports[^{]*\{/g, '')
    .replace(/@container[^{]*\{/g, '');
  const found: string[] = [];
  for (const match of withoutAtRules.matchAll(/([^{}]+)\{/g)) {
    const selectorGroup = (match[1] ?? '').trim();
    if (selectorGroup === '') continue;
    for (const selector of splitSelectors(selectorGroup)) {
      if (selector.startsWith('@')) continue;
      found.push(selector);
    }
  }
  return found;
}

/** The stylesheet areas that make up the IM layer. */
const AREAS = [
  ['base', BASE_CSS],
  ['shell', SHELL_CSS],
  ['chats', CHATS_CSS],
  ['chat', CHAT_CSS],
  ['composer', COMPOSER_CSS],
  ['info', INFO_CSS],
  ['settings', SETTINGS_CSS],
] as const;

describe('community-IM stylesheet', () => {
  it('composes every area into one non-empty stylesheet', () => {
    expect(IM_CSS.length).toBeGreaterThan(1_000);
    for (const [name, css] of AREAS) {
      expect(typeof css, name).toBe('string');
    }
  });

  it('scopes every selector to an IM root class', () => {
    for (const selector of selectors(IM_CSS)) {
      // Element-qualified rules (e.g. `button.dshc-im-row`) are scoped by the
      // class; a selector without any IM class would leak onto the host page.
      expect(selector, `unscoped selector: ${selector}`).toContain('.dshc-im-');
      expect(selector).not.toMatch(/^html\b/);
      expect(selector).not.toMatch(/^body\b/);
      expect(selector).not.toMatch(/^\*/);
    }
  });

  it('never declares global custom properties or a reset', () => {
    const css = stripComments(IM_CSS);
    expect(css).not.toMatch(/:root/);
    expect(css).not.toMatch(/(^|[\s,])html\s*\{/);
    expect(css).not.toMatch(/(^|[\s,])body\s*\{/);
    expect(css).not.toMatch(/\*,::?before,::?after\s*\{/);
  });

  it('answers width questions with container queries, never viewport media queries', () => {
    const preludes = [...stripComments(IM_CSS).matchAll(/@media([^{]*)\{/g)].map(
      (match) => match[1] ?? '',
    );
    for (const prelude of preludes) {
      // The only media query the panel may ship is the motion opt-out; IM areas
      // must not add viewport breakpoints of their own.
      expect(prelude).toContain('prefers-reduced-motion');
    }
    // IM width adaptation lives in the existing four container-query bands.
    expect(stripComments(IM_CSS)).not.toMatch(/@container/);
  });

  it('prefixes every keyframes animation with the IM namespace', () => {
    const { names } = splitKeyframes(stripComments(IM_CSS));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name.startsWith('dshc-im-')).toBe(true);
  });
});
