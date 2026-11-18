/**
 * Build the self-contained experience-first preview bundle.
 *
 * Unlike `build-client.mjs`, React is NOT external here: the preview is a plain
 * HTML page with no DSH host module table. The output is an IIFE classic script
 * so it can be opened straight from the filesystem (no server, no CORS).
 * @module
 */
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import { ignoreRscDirective } from './rolldown-log.mjs';

const bundle = await rolldown({
  input: fileURLToPath(new URL('../src/client/preview.tsx', import.meta.url)),
  platform: 'browser',
  // React's dev/prod branch is chosen here. rolldown expects `define` inside
  // `transform`; a top-level `define` is rejected as an unknown option.
  transform: {
    jsx: 'react-jsx',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  },
  logLevel: 'warn',
  onLog: ignoreRscDirective(),
});

try {
  await bundle.write({
    file: fileURLToPath(new URL('../preview/preview.js', import.meta.url)),
    format: 'iife',
    name: 'DshcPreview',
    sourcemap: false,
  });
} finally {
  await bundle.close();
}

process.stdout.write('built preview/preview.js\n');
