/**
 * Generate the panel's atomic CSS from the TSX sources.
 *
 * Why a checked-in generated module instead of a runtime UnoCSS bundle: the DSH
 * page loads `client.js` as one classic script, so there is no CSS entry, no
 * module loader for stylesheets and no build step on the page. The generator
 * emits a string constant that `styles.ts` interpolates into the panel's single
 * injected <style> block.
 *
 * Isolation is enforced, not assumed:
 *   - preflights/reset are disabled (the host owns the document reset);
 *   - wind4 theme variables are declared on `.dshc-root`, never `:root`;
 *   - global @property registrations are stripped and their initial values are
 *     provided by the same scoped declaration;
 *   - every shortcut selector must be inside `.dshc-root`.
 *
 * Run: `node scripts/build-css.mjs` (also the first step of `pnpm build`).
 * @module
 */
import { createGenerator } from 'unocss';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import config from '../uno.config.mjs';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const clientDir = new URL('../src/client/', import.meta.url);
const outputPath = new URL('../src/client/uno.generated.ts', import.meta.url);
const byName = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
// Keep specificity unchanged so the container query layer can refine shortcuts.
const scope = ':where(.dshc-root)';

/** Collect source files whose class names feed the generator. */
async function sourceFiles(relative = '') {
  const dir = new URL(relative, clientDir);
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = `${relative}${entry.name}`;
    if (entry.isDirectory()) files.push(...(await sourceFiles(`${path}/`)));
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.generated.ts')) files.push(path);
  }
  return files;
}

/** Every `dshc-u-*` token used in TSX, in stable order. */
async function usedShortcuts() {
  const files = await sourceFiles();
  const found = new Set();
  for (const relative of files) {
    const source = await readFile(new URL(relative, clientDir), 'utf8');
    for (const match of source.matchAll(/\bdshc-u-[a-z0-9-]+\b/g)) found.add(match[0]);
  }
  return [...found].sort(byName);
}

/** Initial values for the wind4 internal variables, scoped to the panel root. */
function scopedVariables(css) {
  const names = new Set();
  for (const match of css.matchAll(/var\(\s*(--un-[a-z0-9-]+)/g)) names.add(match[1]);
  const declarations = [...names].sort(byName).map((name) => {
    if (name.endsWith('-opacity')) return `${name}: 100%`;
    if (name.includes('shadow')) return `${name}: 0 0 #0000`;
    if (name.endsWith('-width') || name.endsWith('-spacing')) return `${name}: 0px`;
    if (name.endsWith('-color')) return `${name}: currentColor`;
    return `${name}: initial`;
  });
  return [
    ...declarations,
    // wind4 spacing/radius scales. Values match Tailwind v4 defaults, but they
    // live on the panel root so the host's own scales are untouched.
    '--spacing: 4px',
    '--radius-xs: 3px',
    '--radius-sm: 5px',
    '--radius-md: 8px',
    '--radius-lg: 12px',
  ].join(';\n  ');
}

/** Fail the build if UnoCSS ever emits a selector that can restyle the host. */
function assertScoped(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const withoutAtRules = withoutComments
    .replace(/@property[\s\S]*?\}/g, '')
    .replace(/@media[^{]*\{/g, '')
    .replace(/@supports[^{]*\{/g, '')
    .replace(/@keyframes[\s\S]*?\}\s*\}/g, '');
  const offenders = [];
  for (const match of withoutAtRules.matchAll(/([^{}]+)\{/g)) {
    const selector = match[1].trim();
    if (selector === '' || selector.startsWith('@')) continue;
    for (const part of selector.split(',')) {
      const trimmed = part.trim();
      if (trimmed === '') continue;
      if (!trimmed.startsWith(`${scope} .dshc-u-`)) offenders.push(trimmed);
    }
  }
  if (offenders.length > 0) {
    throw new Error(`UnoCSS emitted unscoped selectors: ${JSON.stringify(offenders.slice(0, 10))}`);
  }
}

const shortcuts = await usedShortcuts();
const uno = await createGenerator(config);

// Self-check every declared shortcut, even ones no component uses yet. A typo
// in a shortcut body (or a variant wind4 does not implement) must fail the
// build here rather than silently producing a half-styled panel.
const declared = (config.shortcuts ?? [])
  .map((entry) => (Array.isArray(entry) ? entry[0] : Object.keys(entry)[0]))
  .filter((name) => typeof name === 'string' && name.startsWith('dshc-u-'));
const bodies = new Map(
  (config.shortcuts ?? [])
    .filter((entry) => Array.isArray(entry))
    .map(([name, body]) => [name, body]),
);
// UnoCSS only warns about an unknown utility inside a shortcut body, so check
// each body on its own: a missing rule would otherwise ship silently.
for (const [name, body] of bodies) {
  const atoms = body.split(/\s+/).filter((atom) => atom !== '');
  const check = await uno.generate(atoms.join(' '), { preflights: false });
  const unresolved = atoms.filter((atom) => !check.matched.has(atom));
  if (unresolved.length > 0) {
    throw new Error(`Unresolvable utilities in shortcut ${name}: ${JSON.stringify(unresolved)}`);
  }
}
const declaredResult = await uno.generate(declared.join(' '), { preflights: false });
const undeclared = declared.filter((name) => !declaredResult.matched.has(name));
if (undeclared.length > 0) {
  throw new Error(`Unresolvable UnoCSS shortcuts: ${JSON.stringify(undeclared)}`);
}

const result = await uno.generate(shortcuts.join(' '), { preflights: false, minify: true });
const unmatched = shortcuts.filter((name) => !result.matched.has(name));
if (unmatched.length > 0) {
  throw new Error(`Unknown dshc-u-* shortcuts in TSX: ${JSON.stringify(unmatched)}`);
}

const shortcutCss = result.css
  .replace(/@property\s+--un-[^{]*\{[^}]*\}/g, '')
  .replace(/\/\*[^*]*\*\//g, '')
  .trim()
  // Prefix once after UnoCSS has assembled each shortcut's selector.
  .replace(/(^|[{},])(\s*)\.dshc-u-/g, `$1$2${scope} .dshc-u-`);
assertScoped(shortcutCss);

const banner = `/**\n * Generated by \`node scripts/build-css.mjs\`. Do not edit.\n * Scoped atomic CSS for the Commons panel; host tokens remain the single skin.\n * @module\n */\n`;
const scoped = `.dshc-root {\n  ${scopedVariables(shortcutCss)}\n}\n${shortcutCss}\n`;
const moduleSource = `${banner}export const UNO_CSS: string = ${JSON.stringify(scoped)};\n`;

const relative = fileURLToPath(outputPath).replace(packageDir, '');
const previous = await readFile(outputPath, 'utf8').catch(() => '');
if (previous === moduleSource) {
  // The dev server calls this on every component save. Rewriting an unchanged
  // module would retrigger the watcher and push a no-op HMR update.
  process.stdout.write(`unchanged ${relative} (${shortcuts.length} shortcuts)\n`);
} else {
  await writeFile(outputPath, moduleSource, 'utf8');
  process.stdout.write(
    `built ${relative} (${shortcuts.length} shortcuts, ${scoped.length} bytes)\n`,
  );
}
