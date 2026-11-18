/**
 * Standalone developer-preview entry. Deliberately NOT reachable from
 * `index.tsx`, so the shipped `client.js` never contains mock data or the
 * preview shell.
 *
 * It mounts the real `CommonsPanel` inside the preview shell, against an
 * in-memory Host route transport. That is the whole point of experience-first
 * verification: the exact component tree used in DSH, with no node server, no
 * keys and no network.
 * @module
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PreviewShell } from './preview/shell.js';

/** Mount the preview page into `root`. */
export function mountPreview(root: HTMLElement): () => void {
  const reactRoot = createRoot(root);
  reactRoot.render(
    <StrictMode>
      <PreviewShell />
    </StrictMode>,
  );
  return () => reactRoot.unmount();
}

/** Convenience for the generated preview HTML. */
export function autoMount(): () => void {
  const root = document.getElementById('root');
  if (root === null) throw new Error('preview root #root is missing');
  return mountPreview(root);
}
