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
 * No React rendering and no DOM: the panel component is never invoked; only the
 * registrations and their injected faces are inspected.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url));
const PLUGIN_ID = '@dsh-commons/dsh-plugin';
const LOCALE_NS = 'commons';
const TAB_KIND = 'commons';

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

/** Fake React: `createElement` only records its arguments because nothing renders. */
function fakeReact() {
  return {
    createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({
      type,
      props,
      children,
    }),
    useState: (initial: unknown) => [initial, () => undefined],
    useMemo: (compute: () => unknown) => compute(),
    useRef: (initial: unknown) => ({ current: initial }),
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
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

  it('registers one bundle under the package id and declares the slots injection', async () => {
    const { loaded, plugin } = await loadWorld();
    expect(loaded.id).toBe(PLUGIN_ID);
    expect(plugin.inject).toEqual(['slots']);
    expect(typeof plugin.apply).toBe('function');
  });

  it('loads the panel services through ctx.inject and performs no fetch during activation', async () => {
    const { log, fetchSpy } = await loadWorld();
    expect(log.injectedDependencies).toHaveLength(1);
    expect(log.injectedDependencies[0]).toEqual(
      expect.arrayContaining(['sidebarRightTabs', 'sidebarRight', 'locale']),
    );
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
