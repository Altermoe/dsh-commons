/**
 * Narrow stand-in for `react-dom` inside the DSH client bundle.
 *
 * `@radix-ui/react-primitive` imports `react-dom` solely for `flushSync` when it
 * dispatches a discrete custom event. The DSH host module table provides `react`
 * and `react/jsx-runtime` but not `react-dom` (ADR-0005), and pulling the real
 * DOM renderer into a classic script would both break the loader contract and
 * need a document at module-evaluation time.
 *
 * Radix does not require React's batching semantics here: `flushSync` wraps a
 * synchronous `dispatchEvent`, so invoking the callback directly is equivalent.
 * This shim is wired into `build-client.mjs` by exact alias; `react-dom/client`
 * used by the standalone preview is resolved normally and never reaches it.
 * @module
 */
/** Run a synchronous callback immediately. */
export function flushSync(callback: () => void): void {
  callback();
}
