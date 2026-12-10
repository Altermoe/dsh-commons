/**
 * Scoping and composition of the container-query layer.
 *
 * The panel is a guest in a resizable DSH column, so its responsive behaviour
 * must answer "how wide is my container", never "how wide is the viewport".
 * Rules are parsed rather than grepped: one unscoped selector would restyle the
 * host page, so every selector of every band block is checked.
 */
import { describe, expect, it } from 'vitest';
import {
  COMMUNITY_SHORTCUT_ROW_WIDTH,
  PANEL_BREAKPOINTS,
  SPLIT_LAYOUT_BREAKPOINT,
} from './layout.js';
import { PANEL_CONTAINER_NAME, RESPONSIVE_CSS } from './responsive.js';
import { PANEL_CSS } from './styles.js';
import { UNO_CSS } from './uno.generated.js';

/** One `@container` block: the header that opens it and its flat selectors. */
interface ContainerBlock {
  readonly header: string;
  readonly selectors: readonly string[];
}

/** Index of the `}` matching the `{` at `openIndex`; braces do not nest in rules. */
function closingBrace(css: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < css.length; index += 1) {
    const char = css[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error('unbalanced @container block');
}

/** Every selector of one block body, asserting no declaration slips through. */
function blockSelectors(body: string): string[] {
  const selectors: string[] = [];
  const rulePattern = /[^{}]+\{[^{}]*\}/g;
  let cursor = 0;
  for (const rule of body.matchAll(rulePattern)) {
    const gap = body.slice(cursor, rule.index ?? 0);
    if (gap.trim() !== '') throw new Error(`unparsed container CSS: ${gap.trim()}`);
    const braceIndex = rule[0].indexOf('{');
    const selectorGroup = rule[0].slice(0, braceIndex).trim();
    if (selectorGroup === '') throw new Error('empty selector in container block');
    for (const selector of selectorGroup.split(',')) {
      const trimmed = selector.trim();
      if (trimmed === '') throw new Error(`empty selector in ${selectorGroup}`);
      selectors.push(trimmed);
    }
    cursor = (rule.index ?? 0) + rule[0].length;
  }
  const trailing = body.slice(cursor);
  if (trailing.trim() !== '') throw new Error(`unparsed container CSS: ${trailing.trim()}`);
  return selectors;
}

/** Parse every `@container` block of a stylesheet. */
function containerBlocks(css: string): ContainerBlock[] {
  const headerPattern = /@container\s+[^{]+\{/g;
  const blocks: ContainerBlock[] = [];
  for (const match of css.matchAll(headerPattern)) {
    const header = match[0];
    const openIndex = (match.index ?? 0) + header.length - 1;
    const closeIndex = closingBrace(css, openIndex);
    blocks.push({ header, selectors: blockSelectors(css.slice(openIndex + 1, closeIndex)) });
  }
  return blocks;
}

/** The band queries in the order the cascade needs them: compact, mini, wide, expanded. */
const EXPECTED_HEADERS = [
  `@container ${PANEL_CONTAINER_NAME} (max-width:${PANEL_BREAKPOINTS.regular - 1}px){`,
  `@container ${PANEL_CONTAINER_NAME} (max-width:${PANEL_BREAKPOINTS.compact - 1}px){`,
  `@container ${PANEL_CONTAINER_NAME} (min-width:${PANEL_BREAKPOINTS.wide}px){`,
  `@container ${PANEL_CONTAINER_NAME} (min-width:${PANEL_BREAKPOINTS.expanded}px){`,
] as const;
const SPLIT_HEADERS = [
  `@container ${PANEL_CONTAINER_NAME} (width > ${SPLIT_LAYOUT_BREAKPOINT}px){`,
  `@container dshc-im-section (inline-size < ${PANEL_BREAKPOINTS.regular}px){`,
  `@container dshc-im-main (inline-size < ${PANEL_BREAKPOINTS.regular}px){`,
] as const;
const COMMUNITY_HEADER = `@container dshc-community (inline-size < ${COMMUNITY_SHORTCUT_ROW_WIDTH}px){`;

/**
 * The layer as parsed: comments carry no selector, so they are removed before
 * rules are split. A comment inside a band would otherwise look like one.
 */
const PARSED_CSS = RESPONSIVE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');

describe('RESPONSIVE_CSS', () => {
  it('declares the density bands and strictly switches to split layout above 500px', () => {
    expect(PANEL_CONTAINER_NAME).toBe('dshc-panel');
    // Exact literals, so a breakpoint drift shows up here as well as in layout.spec.ts.
    for (const query of [
      '@container dshc-panel (max-width:259px)',
      '@container dshc-panel (max-width:359px)',
      '@container dshc-panel (min-width:480px)',
      '@container dshc-panel (min-width:720px)',
      '@container dshc-panel (width > 500px)',
    ]) {
      expect(RESPONSIVE_CSS).toContain(query);
    }
    const blocks = containerBlocks(PARSED_CSS);
    expect(blocks.map((block) => block.header)).toEqual([
      ...EXPECTED_HEADERS,
      ...SPLIT_HEADERS,
      COMMUNITY_HEADER,
    ]);
  });

  it('orders compact before mini so the narrower band wins the cascade', () => {
    const indexOf = (query: string): number => RESPONSIVE_CSS.indexOf(query);
    const compact = indexOf(EXPECTED_HEADERS[0]);
    const mini = indexOf(EXPECTED_HEADERS[1]);
    const wide = indexOf(EXPECTED_HEADERS[2]);
    const expanded = indexOf(EXPECTED_HEADERS[3]);
    expect(compact).toBeGreaterThanOrEqual(0);
    expect(mini).toBeGreaterThan(compact);
    expect(wide).toBeGreaterThan(mini);
    expect(expanded).toBeGreaterThan(wide);
  });

  it('scopes every selector to the panel root', () => {
    const blocks = containerBlocks(PARSED_CSS);
    expect(blocks).toHaveLength(EXPECTED_HEADERS.length + SPLIT_HEADERS.length + 1);
    for (const block of blocks.slice(0, EXPECTED_HEADERS.length)) {
      expect(block.selectors.length).toBeGreaterThan(10);
    }
    for (const block of blocks) {
      for (const selector of block.selectors) {
        // A bare selector would restyle the host page; the extra root class also
        // gives the band rule the specificity to refine a generated utility.
        expect(selector.startsWith('.dshc-root ')).toBe(true);
        expect(selector).not.toContain(':root');
        expect(selector).not.toMatch(/(^|[\s,])html\b/);
        expect(selector).not.toMatch(/(^|[\s,])body\b/);
        expect(selector).not.toMatch(/^\*/);
      }
    }
  });

  it('never falls back to viewport media queries or global resets', () => {
    expect(RESPONSIVE_CSS).not.toMatch(/:root/);
    expect(RESPONSIVE_CSS).not.toMatch(/@media/);
    expect(RESPONSIVE_CSS).not.toMatch(/@supports/);
    expect(RESPONSIVE_CSS).not.toMatch(/html\s*\{/);
    expect(RESPONSIVE_CSS).not.toMatch(/body\s*\{/);
  });
});

describe('PANEL_CSS composition', () => {
  it('establishes the named inline-size container on the panel root', () => {
    expect(PANEL_CSS).toMatch(/\.dshc-root\{[^}]*container:dshc-panel \/ inline-size/);
    expect(PANEL_CSS.indexOf('container:dshc-panel / inline-size')).toBeLessThan(
      PANEL_CSS.indexOf(RESPONSIVE_CSS),
    );
  });

  it('appends the responsive layer after the generated utilities', () => {
    expect(UNO_CSS.length).toBeGreaterThan(0);
    // The cascade contract, exactly: structural rules, utilities, then bands.
    expect(PANEL_CSS.endsWith(`${UNO_CSS}\n${RESPONSIVE_CSS}`)).toBe(true);
    expect(PANEL_CSS.indexOf(UNO_CSS)).toBeGreaterThan(0);
    expect(PANEL_CSS.indexOf(RESPONSIVE_CSS)).toBe(PANEL_CSS.indexOf(UNO_CSS) + UNO_CSS.length + 1);
  });

  it('keeps the composed stylesheet free of :root pollution', () => {
    expect(PANEL_CSS).not.toMatch(/:root/);
  });
});
