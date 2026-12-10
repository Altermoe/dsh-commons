import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const resolveLocal = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Workspace packages are aliased to their TypeScript sources so that test runs
 * exercise the same files that coverage measures. Production and `tsc` still
 * resolve cross-package imports through each package's `exports` map - no
 * tsconfig `paths` are involved (see AGENTS.md).
 */
const workspaceAliases = {
  '@dsh-commons/protocol/community': resolveLocal('./packages/protocol/src/community.ts'),
  '@dsh-commons/protocol/node-features': resolveLocal('./packages/protocol/src/node-features.ts'),
  '@dsh-commons/protocol': resolveLocal('./packages/protocol/src/index.ts'),
  '@dsh-commons/sdk/outbound': resolveLocal('./packages/sdk/src/outbound.ts'),
  '@dsh-commons/sdk': resolveLocal('./packages/sdk/src/index.ts'),
  '@dsh-commons/im-adapter': resolveLocal('./packages/im-adapter/src/index.ts'),
  '@dsh-commons/dsh-adapter': resolveLocal('./packages/dsh-adapter/src/index.ts'),
  '@dsh-commons/dsh-plugin': resolveLocal('./plugins/dsh-plugin/src/index.ts'),
};

/**
 * esbuild cannot emit decorator metadata, which NestJS DI depends on.
 * SWC is configured exactly like `tsc` (legacy decorators + metadata).
 */
const decoratorPlugin = swc.vite({
  jsc: {
    target: 'es2023',
    parser: { syntax: 'typescript', decorators: true },
    transform: { legacyDecorator: true, decoratorMetadata: true },
  },
  module: { type: 'es6' },
});

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [decoratorPlugin],
        resolve: { alias: workspaceAliases },
        test: {
          name: 'unit',
          include: [
            'packages/*/src/**/*.spec.ts',
            'apps/*/src/**/*.spec.ts',
            'plugins/*/src/**/*.spec.ts',
            'scripts/*.spec.mjs',
          ],
          globals: true,
          environment: 'node',
          testTimeout: 20_000,
        },
      },
      {
        plugins: [decoratorPlugin],
        resolve: { alias: workspaceAliases },
        test: {
          name: 'contract',
          root: './tests/contract',
          include: ['**/*.spec.ts'],
          globals: true,
          environment: 'node',
        },
      },
      {
        plugins: [decoratorPlugin],
        resolve: { alias: workspaceAliases },
        test: {
          name: 'integration',
          root: './tests/integration',
          include: ['**/*.spec.ts'],
          globals: true,
          environment: 'node',
          testTimeout: 60_000,
          hookTimeout: 120_000,
          fileParallelism: false,
        },
      },
      {
        plugins: [decoratorPlugin],
        resolve: { alias: workspaceAliases },
        test: {
          name: 'e2e',
          root: './tests/e2e',
          include: ['**/*.spec.ts'],
          globalSetup: resolveLocal('./tests/e2e/setup.ts'),
          globals: true,
          environment: 'node',
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**', 'apps/node-server/src/**', 'plugins/*/src/**'],
      exclude: [
        '**/*.spec.ts',
        '**/index.ts',
        '**/cli/**',
        '**/db/migrations/**',
        // Browser half: TSX rendered by DSH in a real page. The node unit project has no
        // DOM or React runtime, so its guarantees come from the client contract test
        // (artifact shape, registrations, disposal) plus live DSH verification.
        'plugins/dsh-plugin/src/client/**',
      ],
      thresholds: {
        lines: 75,
        'packages/protocol/src/**': { lines: 90 },
        'apps/node-server/src/grants/decision.ts': { lines: 90 },
      },
    },
  },
});
