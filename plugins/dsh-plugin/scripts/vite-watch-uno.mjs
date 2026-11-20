/**
 * Regenerate the scoped atomic CSS while the preview dev server runs.
 *
 * `uno.generated.ts` is a checked-in build artifact: `styles.ts` interpolates it
 * into the panel's single `<style>` block, so the shipped `client.js` needs no
 * CSS entry. In dev that means adding a `dshc-u-*` class to a component (or
 * editing a shortcut body) must rerun `build-css.mjs` before the module graph
 * can see the new string.
 *
 * The plugin serializes regenerations and only invalidates the generated module
 * when its contents actually changed, so a burst of saves cannot race on one
 * output file or push an empty HMR update.
 * @module
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Package root, used to scope the watched sources and the generator cwd. */
const packageDir = fileURLToPath(new URL('..', import.meta.url));
const GENERATOR = fileURLToPath(new URL('./build-css.mjs', import.meta.url));
const UNO_CONFIG = fileURLToPath(new URL('../uno.config.mjs', import.meta.url));
const GENERATED = fileURLToPath(new URL('../src/client/uno.generated.ts', import.meta.url));
const CLIENT_DIR = fileURLToPath(new URL('../src/client/', import.meta.url));

/** Sources whose class names (or shortcut bodies) feed the generator. */
function isStyleSource(file) {
  if (file === UNO_CONFIG) return true;
  return file.startsWith(CLIENT_DIR) && /\.tsx?$/.test(file) && !file.endsWith('.generated.ts');
}

/** Dev-only plugin; the production builds keep calling `build-css.mjs` directly. */
export function watchUno() {
  /** In-flight regeneration, shared by every edit in the same burst. */
  let pending = null;

  const regenerate = () => {
    pending ??= run(process.execPath, [GENERATOR], { cwd: packageDir }).finally(() => {
      pending = null;
    });
    return pending;
  };

  return {
    name: 'dshc-watch-uno',
    apply: 'serve',

    /** Fail the dev server on a bad shortcut instead of serving stale CSS. */
    async buildStart() {
      await regenerate();
    },

    async handleHotUpdate({ file, server, modules }) {
      if (!isStyleSource(file)) return;
      const before = await readFile(GENERATED, 'utf8').catch(() => '');
      await regenerate();
      const after = await readFile(GENERATED, 'utf8').catch(() => '');
      if (before === after) return;
      const generated = await server.moduleGraph.getModulesByFile(GENERATED);
      if (generated === undefined) return;
      for (const module of generated) await server.moduleGraph.invalidateModule(module);
      // Re-render every component that imports the stylesheet string. React
      // Refresh keeps component state, so the panel does not collapse.
      return [...new Set([...modules, ...generated])];
    },
  };
}
