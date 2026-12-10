/**
 * Contract test for the built DSH Commons client bundle.
 *
 * `client.js` is produced from `src/client/` by `scripts/build-client.mjs` and
 * loaded by the Web page through `window.__ModuleLoader__`; it is not a
 * TypeScript build output and no browser exists in the unit project. This test
 * executes the real artifact inside `node:vm` with a fake loader, a fake React
 * and JSX runtime, and a fake Cordis context. It asserts the loader id, the
 * returned plugin shape, the tab type, the body slot key, the header action, the
 * dictionaries and the disposal contract.
 *
 * No React rendering and no DOM: the panel body is inspected as a JSX element
 * and its data-loading component is never invoked.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url));
const PLUGIN_ID = '@dsh-commons/dsh-plugin';
const LOCALE_NS = 'commons';
const TAB_KIND = 'commons';

/** Product components that make up the shipped panel. */
const COMPONENTS_DIR = fileURLToPath(new URL('../src/client/components/', import.meta.url));

/** Preview-only sources: page chrome that must never reach the shipped bundle. */
const PREVIEW_DIR = fileURLToPath(new URL('../src/client/preview/', import.meta.url));
const PREVIEW_ENTRY = fileURLToPath(new URL('../src/client/preview.tsx', import.meta.url));
const PREVIEW_PAGE = fileURLToPath(new URL('../preview/index.html', import.meta.url));

/** Prefix reserved for preview chrome: classes, CSS variables and drag handles. */
const PREVIEW_MARKER = /\bpv-[a-z0-9]+(?:-[a-z0-9]+)*/g;

/** The plugin record handed to `window.__ModuleLoader__.load`. */
interface LoadedPlugin {
  readonly id: string;
  readonly factory: (require: (id: string) => unknown) => PluginModule;
}

/** What the client factory returns to the loader. */
interface PluginModule {
  readonly inject: readonly string[];
  readonly apply: (ctx: FakeContext) => void;
}

/** One slot contribution recorded by the fake slot registry. */
interface SlotEntry {
  readonly name: string;
  readonly options: Record<string, unknown>;
  readonly component: unknown;
}

/** One dictionary registration recorded by the fake locale service. */
interface LocaleRegistration {
  readonly ns: string;
  readonly locale: string;
  readonly dict: Record<string, string>;
}

/** The fake context surface the bundle is allowed to touch. */
interface FakeContext {
  readonly slots: {
    inject: (key: string, callback: () => unknown) => () => void;
    register: (options: Record<string, unknown>, component: unknown) => () => void;
  };
  readonly sidebarRightTabs: { register: (definition: Record<string, unknown>) => () => void };
  readonly sidebarRight: { openTab: (kind: string) => void };
  readonly locale: {
    register: (ns: string, locale: string, dict: Record<string, string>) => () => void;
    bind: (ns: string) => (key: string, params?: Record<string, unknown>) => string;
  };
  readonly effect: (callback: () => unknown, label?: string) => () => void;
  readonly inject: (
    dependencies: readonly string[],
    callback: (scoped: FakeContext) => void,
  ) => void;
}

/** Recorded effects of one `apply` call. */
interface FakeLog {
  readonly context: FakeContext;
  readonly slots: SlotEntry[];
  readonly tabDefinitions: Record<string, unknown>[];
  readonly localeRegistrations: LocaleRegistration[];
  readonly openTab: ReturnType<typeof vi.fn>;
  readonly injectedDependencies: string[][];
  /** Every effect's idempotent disposer, in registration order. */
  readonly disposers: (() => void)[];
  disposeAll: () => void;
}

/**
 * Fake React: `createElement` only records its arguments because nothing renders.
 *
 * The bundle now inlines Radix primitives. They evaluate `forwardRef` and
 * `createContext` at module load time, so the fake module table has to mirror
 * those entry points of the host's real React. None of them render anything;
 * this is a faithful stand-in, not a relaxation of any assertion below.
 */
function fakeReact() {
  const element = (type: unknown, props: unknown, ...children: unknown[]) => ({
    type,
    props,
    children,
  });
  const context = (defaultValue: unknown) => ({
    _currentValue: defaultValue,
    Provider: element('context-provider', null),
    Consumer: element('context-consumer', null),
  });
  return {
    createElement: element,
    Fragment: Symbol.for('react.fragment'),
    useState: (initial: unknown) => [initial, () => undefined],
    useMemo: (compute: () => unknown) => compute(),
    useRef: (initial: unknown) => ({ current: initial }),
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
    useLayoutEffect: () => undefined,
    useInsertionEffect: () => undefined,
    useId: () => ':dshc0:',
    useContext: (value: { _currentValue?: unknown }) => value._currentValue,
    useReducer: (_reducer: unknown, initial: unknown) => [initial, () => undefined],
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
    useImperativeHandle: () => undefined,
    forwardRef: (render: unknown) => ({ $$typeof: Symbol.for('react.forward_ref'), render }),
    memo: (component: unknown) => component,
    createContext: context,
    cloneElement: (node: unknown) => node,
    isValidElement: (value: unknown) =>
      value !== null && typeof value === 'object' && 'type' in value,
    Children: {
      toArray: (value: unknown) => (Array.isArray(value) ? value : [value]),
      count: (value: unknown) => (Array.isArray(value) ? value.length : value == null ? 0 : 1),
      only: (value: unknown) => value,
      forEach: () => undefined,
      map: (value: unknown) => value,
    },
  };
}

/** Fake automatic JSX runtime: records the element instead of rendering it. */
function fakeJsxRuntime() {
  const element = (type: unknown, props: unknown, key?: unknown) => ({ type, props, key });
  return { jsx: element, jsxs: element, Fragment: Symbol.for('react.fragment') };
}

/** Remove one value from an array, reporting whether it was present. */
function removeFrom<T>(values: T[], value: T): boolean {
  const index = values.indexOf(value);
  if (index < 0) return false;
  values.splice(index, 1);
  return true;
}

/** One `@container` block of the shipped stylesheet. */
interface ContainerBlock {
  readonly header: string;
  readonly selectors: readonly string[];
}

/** Index of the block-opening `{`, skipping `${...}` interpolations in the header. */
function blockOpen(css: string, from: number): number {
  for (let index = from; index < css.length; index += 1) {
    if (css[index] === '{' && css[index - 1] !== '$') return index;
  }
  throw new Error('@container block without an opening brace in client.js');
}

/** Index of the `}` matching the `{` at `openIndex`; container rules do not nest. */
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
  throw new Error('unbalanced @container block in client.js');
}

/**
 * Parse every `@container` block of the bundle-rendered stylesheet.
 *
 * Callers pass the artifact with CSS comments stripped: a comment carries no
 * selector and must not be read as one. The artifact keeps the CSS as
 * interpolated template literals, so breakpoint numbers are not literals there;
 * the source-level values are pinned by `responsive.spec.ts`. Here the shape
 * matters: density, split and community shortcut queries, each scoped to the panel root.
 */
function containerBlocks(css: string): ContainerBlock[] {
  const blocks: ContainerBlock[] = [];
  for (const match of css.matchAll(/@container\b/g)) {
    const start = match.index ?? 0;
    const openIndex = blockOpen(css, start);
    const header = css.slice(start, openIndex + 1).trim();
    const body = css
      .slice(openIndex + 1, closingBrace(css, openIndex))
      .replace(/\$\{[^{}]+\}/g, 'value');
    const selectors: string[] = [];
    for (const rule of body.matchAll(/[^{}]+\{[^{}]*\}/g)) {
      const braceIndex = rule[0].indexOf('{');
      for (const selector of rule[0].slice(0, braceIndex).split(',')) {
        const trimmed = selector.trim();
        if (trimmed === '') throw new Error(`empty selector in ${header}`);
        selectors.push(trimmed);
      }
    }
    blocks.push({ header, selectors });
  }
  return blocks;
}

/**
 * Every `pv-*` marker the preview sources currently use.
 *
 * Reading the sources instead of pinning a name list lets this contract cover
 * the frame's drag handles whatever they are finally called: any new preview
 * class or variable is extracted and must stay out of `client.js`.
 */
async function previewMarkers(): Promise<string[]> {
  const directory = await readdir(PREVIEW_DIR, { recursive: true });
  const sources = [
    PREVIEW_PAGE,
    PREVIEW_ENTRY,
    ...directory
      .filter((path) => /\.(?:tsx?|css|html)$/.test(path))
      .map((path) => join(PREVIEW_DIR, path)),
  ];
  const markers = new Set<string>();
  for (const source of sources) {
    const text = await readFile(source, 'utf8');
    for (const [marker] of text.matchAll(PREVIEW_MARKER)) {
      if (marker !== undefined) markers.add(marker);
    }
  }
  return [...markers];
}

/** Every product component source; preview chrome must not reach any of them. */
async function productComponentSources(): Promise<string[]> {
  return (await readdir(COMPONENTS_DIR))
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => join(COMPONENTS_DIR, name));
}

/** Build the fake Cordis context and its interaction log. */
function createFakeContext(): FakeLog {
  const slots: SlotEntry[] = [];
  const tabDefinitions: Record<string, unknown>[] = [];
  const localeRegistrations: LocaleRegistration[] = [];
  const injectedDependencies: string[][] = [];
  const disposers: (() => void)[] = [];
  const openTab = vi.fn((_kind: string) => undefined);

  /** Run an effect body now and keep its idempotent disposer for unload asserts. */
  const effect = (callback: () => unknown, _label?: string): (() => void) => {
    let disposed = false;
    let cleanup: unknown;
    const dispose = (): void => {
      if (disposed) return;
      disposed = true;
      if (typeof cleanup === 'function') cleanup();
    };
    cleanup = callback();
    disposers.push(dispose);
    return dispose;
  };

  const slotsFace = {
    inject: (_key: string, callback: () => unknown): (() => void) => {
      const result = callback();
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (typeof result === 'function') result();
      };
    },
    register: (options: Record<string, unknown>, component: unknown): (() => void) => {
      const entry: SlotEntry = { name: String(options.name), options, component };
      slots.push(entry);
      return () => {
        removeFrom(slots, entry);
      };
    },
  };

  const localeFace = {
    register: (ns: string, locale: string, dict: Record<string, string>): (() => void) => {
      const record: LocaleRegistration = { ns, locale, dict };
      localeRegistrations.push(record);
      return () => {
        removeFrom(localeRegistrations, record);
      };
    },
    bind:
      (ns: string) =>
      (key: string, params?: Record<string, unknown>): string => {
        const template =
          localeRegistrations
            .filter((entry) => entry.ns === ns)
            .map((entry) => entry.dict[key])
            .find((value) => value !== undefined) ?? key;
        if (params === undefined) return template;
        return template.replace(/\{(\w+)\}/g, (match, name: string) =>
          name in params ? String(params[name]) : match,
        );
      },
  };

  const scoped = {} as FakeContext;
  const context = {
    slots: slotsFace,
    sidebarRightTabs: {
      register: (definition: Record<string, unknown>): (() => void) => {
        tabDefinitions.push(definition);
        return () => {
          removeFrom(tabDefinitions, definition);
        };
      },
    },
    sidebarRight: { openTab },
    locale: localeFace,
    effect,
    inject: (dependencies: readonly string[], callback: (scopedContext: FakeContext) => void) => {
      injectedDependencies.push([...dependencies]);
      callback(scoped);
    },
  } as unknown as FakeContext;
  Object.assign(scoped, context);

  const log: FakeLog = {
    context,
    slots,
    tabDefinitions,
    localeRegistrations,
    openTab,
    injectedDependencies,
    disposers,
    disposeAll: () => undefined,
  };
  log.disposeAll = () => {
    for (const dispose of [...disposers].reverse()) dispose();
  };
  return log;
}

/** Execute the real client.js in a fresh VM context and apply it to a fake ctx. */
async function loadWorld(): Promise<{
  readonly loaded: LoadedPlugin;
  readonly plugin: PluginModule;
  readonly log: FakeLog;
  readonly fetchSpy: ReturnType<typeof vi.fn>;
}> {
  const source = await readFile(CLIENT_PATH, 'utf8');
  const loaded: LoadedPlugin[] = [];
  const fetchSpy = vi.fn();
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load: (plugin: LoadedPlugin) => {
          loaded.push(plugin);
        },
      },
    },
    console: { warn: vi.fn(), error: vi.fn(), log: vi.fn() },
    fetch: fetchSpy,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: CLIENT_PATH });
  expect(loaded).toHaveLength(1);
  const plugin = loaded[0];
  if (plugin === undefined) throw new Error('client.js did not register a bundle');
  const react = fakeReact();
  const jsxRuntime = fakeJsxRuntime();
  const module = plugin.factory((id: string) => {
    if (id === 'react') return react;
    if (id === 'react/jsx-runtime') return jsxRuntime;
    throw new Error(`unexpected require("${id}")`);
  });
  const log = createFakeContext();
  module.apply(log.context);
  return { loaded: plugin, plugin: module, log, fetchSpy };
}

describe('DSH Commons client bundle contract', () => {
  it('ships a classic script that registers exactly one factory', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    // A classic script cannot carry module syntax: the page injects it with <script src>.
    expect(source).not.toMatch(/^\s*(import|export)\s/m);
    expect(source.match(/__ModuleLoader__\.load\(/g)).toHaveLength(1);
    expect(source).toContain('factory(require)');
    expect(source).toContain('return module.exports;');
  });

  it('keeps the bundle self-contained: no react-dom dependency on the host module table', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    // The host module table supplies react and react/jsx-runtime only. Any
    // Radix primitive that reaches for `react-dom` is answered by the local
    // shim (`scripts/build-client.mjs`), not by a new host dependency.
    const requires = [
      ...new Set(
        [...source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]),
      ),
    ];
    expect(requires).toContain('react');
    expect(requires).toContain('react/jsx-runtime');
    expect(requires.filter((id) => id?.startsWith('react-dom'))).toEqual([]);
    expect(source).not.toMatch(/require\(\s*["']react-dom/);
  });

  it('ships the generated atomic CSS scoped to the panel, without a global reset', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).toContain(':where(.dshc-root) .dshc-u-chatrow');
    expect(source).toContain('.dshc-root{');
    // A preflight or :root theme block would restyle the host page.
    expect(source).not.toMatch(/:root\s*\{/);
    expect(source).not.toMatch(/\*,::before,::after\s*\{/);
  });

  it('ships the loading skeleton and its motion opt-out with the panel', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).toContain('dshc-u-skelrow');
    expect(source).toContain('dshc-u-skelavatar');
    expect(source).toContain('dshc-skeleton-pulse');
    // The pulse must be cancelled by the existing reduced-motion rule.
    expect(source).toContain('prefers-reduced-motion');
  });

  it('leaves mock fixtures and the preview shell out of the shipped bundle', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).not.toContain('Research cluster');
    expect(source).not.toContain('preview-session');
    expect(source).not.toContain('createMockTransport');
    // The developer preview shell is page chrome, never product code.
    expect(source).not.toContain('pv-inspector');
    expect(source).not.toContain('pv-app');
  });

  it('registers one bundle under the package id and declares the slots injection', async () => {
    const { loaded, plugin } = await loadWorld();
    expect(loaded.id).toBe(PLUGIN_ID);
    expect(plugin.inject).toEqual(['slots']);
    expect(typeof plugin.apply).toBe('function');
  });

  it('loads the panel services through ctx.inject and performs no fetch during activation', async () => {
    const { log, fetchSpy } = await loadWorld();
    expect(log.injectedDependencies).toEqual([['locale'], ['sidebarRightTabs', 'sidebarRight']]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('registers the Commons tab type with its guide entry', async () => {
    const { log } = await loadWorld();
    expect(log.tabDefinitions).toHaveLength(1);
    const definition = log.tabDefinitions[0];
    if (definition === undefined) throw new Error('missing tab definition');
    expect(definition.id).toBe(PLUGIN_ID);
    expect(definition.kind).toBe(TAB_KIND);
    expect(definition.priority).toBe('extension');
    expect(typeof definition.title).toBe('function');
    expect((definition.title as () => string)()).toBe('Commons');
    const guide = definition.guide as Array<Record<string, unknown>>;
    expect(guide).toHaveLength(1);
    const guideEntry = guide[0];
    if (guideEntry === undefined) throw new Error('missing guide entry');
    expect(guideEntry.id).toBe('commons');
    expect(typeof guideEntry.order).toBe('number');
    expect(typeof guideEntry.title).toBe('function');
    expect((guideEntry.title as () => string)()).toBe('Commons');
    expect(typeof (guideEntry.description as () => string)()).toBe('string');
    expect((guideEntry.description as () => string)()).toContain('Commons');
  });

  it('registers the tab body under the type id with the locale namespace', async () => {
    const { log } = await loadWorld();
    const body = log.slots.filter((entry) => entry.name === 'sidebar.right.pane.tab');
    expect(body).toHaveLength(1);
    expect(body[0]?.options.key).toBe(PLUGIN_ID);
    expect(body[0]?.options.locale).toBe(LOCALE_NS);
    expect(typeof body[0]?.component).toBe('function');
  });

  it('registers a settings page under the native bundle package key', async () => {
    const { log } = await loadWorld();
    const pages = log.slots.filter((entry) => entry.name === 'plugins.bundle.config');
    expect(pages).toHaveLength(1);
    expect(pages[0]?.options).toMatchObject({ key: PLUGIN_ID, locale: LOCALE_NS });
    expect(typeof pages[0]?.component).toBe('function');
  });

  it('binds the panel to the sidebar navigation target and resets when the opener omits it', async () => {
    const { log } = await loadWorld();
    const body = log.slots.find((entry) => entry.name === 'sidebar.right.pane.tab');
    if (typeof body?.component !== 'function') throw new Error('missing Commons tab body');
    const t = (key: string) => key;
    const sessionId = 'session-a';
    let params: unknown = { target: 'b' };
    const useTabInfo = () => ({ tab: { navigation: { params } } });

    expect(body.component({ t, sessionId, useTabInfo })).toMatchObject({
      key: 'b',
      props: { t, sessionId, target: 'b' },
    });
    params = undefined;
    expect(body.component({ t, sessionId, useTabInfo })).toMatchObject({
      key: undefined,
      props: { t, sessionId, target: undefined },
    });
    params = { target: 42 };
    expect(body.component({ useTabInfo })).toMatchObject({ props: { target: undefined } });
    expect(body.component({})).toMatchObject({ props: { target: undefined } });
  });

  it('registers the session header action id and opens the Commons tab on click', async () => {
    const { log } = await loadWorld();
    const actions = log.slots.filter(
      (entry) => entry.name === 'conversation.session.header.actions',
    );
    expect(actions).toHaveLength(1);
    const action = actions[0];
    if (action === undefined) throw new Error('missing header action');
    const options = action.options;
    expect(options.id).toBe('commons');
    expect(options.order).toBe(50);
    expect(typeof options.label).toBe('function');
    expect((options.label as () => string)()).toBe('Commons');
    const inject = options.inject;
    expect(typeof inject).toBe('function');
    const face = (inject as () => Record<string, unknown>)();
    expect(typeof face.openCommons).toBe('function');
    expect(log.openTab).not.toHaveBeenCalled();
    (face.openCommons as () => void)();
    expect(log.openTab).toHaveBeenCalledTimes(1);
    expect(log.openTab).toHaveBeenCalledWith(TAB_KIND);
  });

  it('registers the English and Chinese dictionaries in the panel namespace', async () => {
    const { log } = await loadWorld();
    const locales = log.localeRegistrations
      .filter((entry) => entry.ns === LOCALE_NS)
      .map((entry) => entry.locale);
    expect(locales).toEqual(expect.arrayContaining(['en', 'zh']));
    const zh = log.localeRegistrations.find(
      (entry) => entry.ns === LOCALE_NS && entry.locale === 'zh',
    );
    expect(zh?.dict['Commons']).toBe('Commons');
    // "Commons" is a product name: the dictionary must not translate it as "consensus".
    expect(JSON.stringify(zh?.dict)).not.toContain('\u5171\u8bc6');
  });

  it('disposes every registration when the plugin unloads', async () => {
    const { log } = await loadWorld();
    expect(log.disposers.length).toBeGreaterThan(0);
    expect(log.tabDefinitions).toHaveLength(1);
    expect(log.slots.length).toBeGreaterThanOrEqual(2);
    expect(log.localeRegistrations).toHaveLength(2);
    log.disposeAll();
    expect(log.tabDefinitions).toHaveLength(0);
    expect(log.slots).toHaveLength(0);
    expect(log.localeRegistrations).toHaveLength(0);
    expect(log.openTab).not.toHaveBeenCalled();
    // Disposal is idempotent: a second unload pass must not throw.
    expect(() => {
      log.disposeAll();
    }).not.toThrow();
    expect(log.slots).toHaveLength(0);
  });
});

describe('DSH Commons client stylesheet contract', () => {
  it('ships the container-query layer established by the panel root', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    // The stylesheet is assembled from template literals at runtime, so the
    // artifact carries the container name as a string constant plus the
    // declarations rather than one flattened query line. Both halves are
    // asserted: the root establishes `dshc-panel` and the panel queries target it.
    expect(source).toMatch(/["']dshc-panel["']/);
    // Interpolation braces are part of the template literal in the artifact, so
    // the value between `:` and `/` is deliberately not constrained.
    expect(source).toMatch(/container\s*:[^;]{1,160}?\/\s*inline-size/);
    const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = containerBlocks(css);
    expect(blocks).toHaveLength(8);
    const maxBands = blocks.filter((block) => block.header.includes('(max-width:'));
    const minBands = blocks.filter((block) => block.header.includes('(min-width:'));
    expect(maxBands).toHaveLength(2);
    expect(minBands).toHaveLength(2);
    const split = blocks.find((block) => block.header.includes('(width > '));
    expect(split?.selectors).toEqual(
      expect.arrayContaining([
        '.dshc-root .dshc-im-workspace',
        '.dshc-root .dshc-im-shell[data-section-root] .dshc-im-tabbar',
        '.dshc-root .dshc-im-shell[data-section-root] .dshc-im-section-nav',
        '.dshc-root .dshc-im-shell[data-section-root] .dshc-im-main',
      ]),
    );
    for (const pane of ['dshc-im-section', 'dshc-im-main']) {
      const query = blocks.find((block) => block.header.startsWith(`@container ${pane} `));
      expect(query?.selectors.length).toBeGreaterThan(0);
    }
    expect(source).toContain('container:dshc-community / inline-size');
    const community = blocks.find((block) =>
      block.header.startsWith('@container dshc-community (inline-size < '),
    );
    expect(community?.selectors).toEqual([
      '.dshc-root .dshc-im-community-panel .dshc-im-quick:has(>.dshc-im-quick__btn:nth-child(3))',
      '.dshc-root .dshc-im-community-panel .dshc-im-quick__btn:nth-child(3):last-child',
    ]);
    const selectors = blocks.flatMap((block) => block.selectors);
    expect(selectors.length).toBeGreaterThan(40);
    for (const block of [...maxBands, ...minBands])
      expect(block.selectors.length).toBeGreaterThan(10);
    for (const selector of selectors) {
      // An unscoped selector in any band would restyle the host page.
      expect(selector.startsWith('.dshc-root ')).toBe(true);
      expect(selector).not.toContain(':root');
    }
  });

  it('answers width questions with the container and never with the viewport', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).not.toMatch(/@media[^{]*(?:min|max)-width/);
    // The one media query the panel may ship is the motion opt-out; every
    // breakpoint above is a container query.
    const mediaPreludes = [...source.matchAll(/@media([^{]*)\{/g)].map((match) => match[1] ?? '');
    expect(mediaPreludes.length).toBeGreaterThan(0);
    for (const prelude of mediaPreludes) expect(prelude).toContain('prefers-reduced-motion');
    expect(source).not.toMatch(/:root\s*\{/);
    expect(source).not.toMatch(/\*,::before,::after\s*\{/);
  });
});

describe('DSH Commons preview chrome contract', () => {
  it('keeps the preview frame, including its resize handles, out of client.js', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    const markers = await previewMarkers();
    // Non-vacuous: the preview sources really do carry pv-* chrome, so a rename
    // or a newly added drag handle cannot make this assertion pass trivially.
    expect(markers.length).toBeGreaterThan(10);
    for (const marker of markers) {
      expect(source, `preview marker "${marker}" leaked into client.js`).not.toContain(marker);
    }
    // Catch any pv-* marker this test has not learned about yet.
    expect(source).not.toMatch(/\bpv-[a-z0-9]/);
  });
});

describe('DSH Commons community-IM surface contract', () => {
  it('ships the hand-authored, scoped IM stylesheet with the panel', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    // Non-vacuous: the IM layer is real CSS in the bundle, not an empty stub.
    expect(source).toContain('.dshc-im-app');
    expect(source).toContain('dshc-im-tabbar');
    expect(source).toContain('dshc-im-sheet');
    expect(source).toContain('dshc-im-avatar');
    // The IM layer must obey the same isolation contract as the atomic layer.
    expect(source).not.toMatch(/:root\s*\{/);
    expect(source).not.toMatch(/\*,::before,::after\s*\{/);
  });

  it('keeps every IM screen independent of preview chrome and mock fixtures', async () => {
    const directory = fileURLToPath(new URL('../src/client/im/', import.meta.url));
    const files = (await readdir(directory, { recursive: true })).filter(
      (path) => /\.(?:ts|tsx)$/.test(path) && !path.endsWith('.spec.ts'),
    );
    expect(files.length).toBeGreaterThanOrEqual(15);
    for (const relative of files) {
      const text = await readFile(join(directory, relative), 'utf8');
      expect(text, `${relative} imports mock data or preview chrome`).not.toMatch(
        /from\s+['"]\.\.?\/(?:mock|preview)(?:\/|['"])/,
      );
      expect(text, `${relative} carries preview-only pv-* chrome`).not.toMatch(/\bpv-[a-z0-9]/);
    }
  });

  it('takes the community bootstrap from the Host payload instead of a mock import', async () => {
    const panel = await readFile(join(COMPONENTS_DIR, 'panel.tsx'), 'utf8');
    // The optional field is the MVP's UI-first contract with the Host; the panel
    // must consume it as data and never import the preview fixtures.
    expect(panel).toContain('community');
    expect(panel).toContain('ImApp');
    expect(panel).not.toMatch(/from\s+['"]\.\.?\/(?:mock|preview)(?:\/|['"])/);
  });

  it('ships community discovery without its sample sites, indexes or invitation credentials', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).toContain('dshc-im-discovery-card');
    expect(source).toContain('im.discovery.preview-community');
    for (const fixture of [
      'astro.example.test',
      'alumni.example.test',
      'astronomy.example.test',
      'u-discovery-newcomer',
      'first-observation',
    ]) {
      expect(source).not.toContain(fixture);
    }
  });

  it('ships the room operations surface without retired IM entry points or preview identities', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).toContain('dshc-im-ops-audit');
    for (const retired of [
      'dshc-im-calloverlay',
      'dshc-im-stories',
      'dshc-im-storyview',
      'add-story',
      'Add to my story',
      'Reply to story',
      'New contact',
      'privateNotifications',
      'chat-dm-tang',
      'chat-bot',
      'pkg-indie',
      'u-tangguo',
    ]) {
      expect(source).not.toContain(retired);
    }
  });

  it('ships the account examples without calling browser credential APIs', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    expect(source).toContain('dshc-im-avatar-editor');
    expect(source).toContain('Chrome Password Manager');
    expect(source).toContain('Edge Password Manager');
    expect(source).not.toContain('Pick an avatar colour');
    expect(source).not.toContain('navigator.credentials.create');
    expect(source).not.toContain('navigator.credentials.get');
  });
});

describe('DSH Commons panel surface contract', () => {
  it('ships no node-target rail or target switch inside the panel', async () => {
    const source = await readFile(CLIENT_PATH, 'utf8');
    // Node selection is demo chrome, not business UI: the Host binds a target
    // and the preview console drives it. The rail must not creep back in.
    expect(source).not.toContain('dshc-u-targetbar');
    expect(source).not.toContain('dshc-u-target-on');
    expect(source).not.toContain('dshc-u-targetglyph');
    expect(source).not.toContain('目标节点');
  });

  it('gives the panel only Host inputs, never a preview switch', async () => {
    const source = await readFile(join(COMPONENTS_DIR, 'panel.tsx'), 'utf8');
    const start = source.indexOf('export interface CommonsPanelProps {');
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, source.indexOf('}', start));
    // `t` / `sessionId` come from the Host; `target` is the Host's node binding.
    // Anything else here would be a demo switch leaking into the product panel.
    const props = [...block.matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1]);
    expect(props).toEqual(['t', 'sessionId', 'target']);
  });

  it('keeps product components independent of preview chrome and mock data', async () => {
    const files = await productComponentSources();
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      // Debug affordances belong to `src/client/preview/` and can only reach
      // the panel through the Host, never by importing them into a component.
      expect(text, `${file} imports preview chrome or mock data`).not.toMatch(
        /from\s+['"]\.\.?\/(?:preview|mock)(?:\/|['"])/,
      );
      expect(text, `${file} carries preview-only pv-* chrome`).not.toMatch(/\bpv-[a-z0-9]/);
    }
  });
});
