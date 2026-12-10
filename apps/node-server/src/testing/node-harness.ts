import type { AddressInfo } from 'node:net';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../app.module.js';
import { loadConfig, type AppConfig } from '../config/env.js';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import { configureHttp } from '../http.js';

export interface NodeInstance {
  app: INestApplication;
  config: AppConfig;
  baseUrl: string;
  nodeId: string;
  close(): Promise<void>;
}

export interface CreateNodeOptions {
  listen?: boolean;
  logger?: NestApplicationOptions['logger'];
  /** Fixed port for local orchestration scripts; tests use an ephemeral port. */
  port?: number;
  /** An empty PGlite data directory archive for an independent in-memory database. */
  pgliteTemplate?: Blob;
}

/**
 * Boots a complete node in-process. Tests use it to run two independent nodes
 * (separate databases, keys and configs) inside one runner.
 */
export async function createNodeApp(
  config: AppConfig,
  options: CreateNodeOptions = {},
): Promise<NodeInstance> {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(config, options.pgliteTemplate),
    { logger: options.logger ?? false, abortOnError: true },
  );
  configureHttp(app, config);
  await app.init();

  let baseUrl = '';
  if (options.listen !== false) {
    await app.listen(options.port ?? 0, '127.0.0.1');
    const address = (app.getHttpServer() as { address(): AddressInfo | string | null }).address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  }

  const identity = app.get(IdentityService);
  return {
    app,
    config,
    baseUrl,
    nodeId: identity.nodeId,
    async close(): Promise<void> {
      await app.close();
    },
  };
}

/** Config for tests: embedded Postgres, no external services, admin token. */
export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '0',
    DSH_DB_DRIVER: 'pglite',
    DSH_AUTO_MIGRATE: 'true',
    DSH_ADMIN_TOKEN: 'test-admin-token',
    DSH_CLOCK_SKEW_SECONDS: '60',
    DSH_ENVELOPE_TTL_SECONDS: '60',
    DSH_PROVIDER_TIMEOUT_MS: '2000',
    DSH_IM_DRIVER: 'memory',
    ...overrides,
  });
}

export async function getDb(app: INestApplication): Promise<DbService> {
  return app.get(DbService);
}
