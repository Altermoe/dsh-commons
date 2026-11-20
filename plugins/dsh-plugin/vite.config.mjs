/**
 * Dev server for the standalone preview page.
 *
 * Scope: `serve` only. The shipped `client.js` stays on rolldown because it must
 * remain a classic script that calls `window.__ModuleLoader__.load`; the
 * production preview bundle still comes from `scripts/build-preview.mjs` (IIFE,
 * React inlined, openable from the filesystem).
 *
 * `preview/index.html` keeps the production `<script src="preview.js">` block.
 * In dev this config swaps it for the TSX entry, and React Refresh is what makes
 * component edits update in place without losing panel state.
 *
 * `vite-plugin-inspect` serves the transform pipeline at `/__inspect` (it prints
 * that URL on startup): per module — component file included — which plugin
 * produced which output, plus the resolved source path. It only runs under
 * `serve`, so it cannot leak into `client.js` or `preview.js`.
 *
 * `code-inspector-plugin` adds click-to-source: hold Alt+Shift over the page to
 * show the component's file:line:column, click to open it in the editor. It also
 * gates itself to `serve`, and it must run before the React plugin because it
 * rewrites JSX. Editor resolution belongs to its `launch-ide` dependency; under
 * WSL the IDE runs on Windows and is invisible to `ps`, so `CODE_EDITOR` in
 * `plugins/dsh-plugin/.env.local` (gitignored) names it instead.
 * @module
 */
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { codeInspectorPlugin } from 'code-inspector-plugin';
import { defineConfig } from 'vite';
import Inspect from 'vite-plugin-inspect';
import { watchUno } from './scripts/vite-watch-uno.mjs';

const PACKAGE_DIR = fileURLToPath(new URL('.', import.meta.url));

/** Production block in `preview/index.html`; also the marker for the swap. */
const PROD_SCRIPTS = `    <script src="preview.js"></script>
    <script>
      DshcPreview.autoMount();
    </script>`;

/** Dev block: a module entry, which is the only form HMR can accept. */
const DEV_SCRIPTS = `    <script type="module">
      import { autoMount } from '/src/client/preview.tsx';
      autoMount();
    </script>`;

/** Replace the classic-script block with the module entry while serving. */
function devEntry() {
  return {
    name: 'dshc-preview-dev-entry',
    apply: 'serve',
    transformIndexHtml(html) {
      if (!html.includes(PROD_SCRIPTS)) {
        throw new Error('preview/index.html: production script block not found');
      }
      return html.replace(PROD_SCRIPTS, DEV_SCRIPTS);
    },
  };
}

/** Send the bare origin to the preview page, as the static server did. */
function rootRedirect() {
  return {
    name: 'dshc-preview-root',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url === '/' || request.url === '') {
          response.writeHead(302, { location: '/preview/' });
          response.end();
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: PACKAGE_DIR,
  appType: 'mpa',
  // Inspect first: it wraps every plugin hook and needs to see them in the
  // order they run. It prints its own `/__inspect` URL on startup, next to ours.
  plugins: [
    Inspect({ embedded: true }),
    // Before `react()`: code-inspector rewrites JSX to carry `data-insp-path`.
    codeInspectorPlugin({ bundler: 'vite', lang: 'zh' }),
    watchUno(),
    react(),
    devEntry(),
    rootRedirect(),
  ],
  server: {
    // 127.0.0.1, never localhost: on this machine localhost resolves to ::1
    // first and the Windows browser can stall before falling back to IPv4.
    host: '127.0.0.1',
    port: Number(process.env.DSHC_PREVIEW_PORT ?? 4173),
    strictPort: true,
    watch: {
      // Host-half compiler output and the built preview are not inputs.
      ignored: ['**/lib/**', '**/preview/preview.js'],
    },
  },
  optimizeDeps: {
    // The HTML ships a classic script, so Vite cannot discover the TSX graph
    // from it; name the entry explicitly to avoid a mid-session re-optimize.
    entries: ['preview/index.html', 'src/client/preview.tsx'],
  },
  // The dev page uses the real react-dom. The `react-dom` shim in
  // `src/client/shims/` exists only for the host bundle, where the module table
  // has no react-dom entry — aliasing it here would break the preview.
});
