/**
 * Shared rolldown log filter.
 *
 * Radix ships `"use client"` prologues for React Server Components. This plugin
 * is a browser-only classic script, so the directive is irrelevant; rolldown
 * otherwise prints one multi-line warning per Radix package on every build.
 * Suppress exactly that code and let every other warning through unchanged.
 * @module
 */
export function ignoreRscDirective() {
  return (level, log, defaultHandler) => {
    if (log.code === 'MODULE_LEVEL_DIRECTIVE' && /use client/.test(log.message ?? '')) return;
    defaultHandler(level, log);
  };
}
