import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(8080),
    HOST: z.string().min(1).default('127.0.0.1'),
    DSH_NODE_NAME: z.string().min(1).max(120).default('dsh-node'),
    DSH_PUBLIC_BASE_URL: z.url().optional(),
    DSH_KEY_FILE: z.string().min(1).default('./.data/node-key.json'),
    DSH_PRIVATE_KEY_JWK: z.string().min(2).optional(),
    DSH_DB_DRIVER: z.enum(['pg', 'pglite']).default('pg'),
    DSH_DATABASE_URL: z.string().min(1).optional(),
    DSH_PGLITE_DIR: z.string().min(1).optional(),
    DSH_AUTO_MIGRATE: z.stringbool().default(true),
    DSH_ADMIN_TOKEN: z.string().min(8).default('dev-admin-token'),
    DSH_CLOCK_SKEW_SECONDS: z.coerce.number().int().min(0).max(600).default(60),
    DSH_ENVELOPE_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    DSH_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(1).max(600_000).default(5_000),
    DSH_IM_DRIVER: z.enum(['memory', 'matrix']).default('memory'),
    DSH_MATRIX_HOMESERVER: z.url().optional(),
    DSH_MATRIX_ACCESS_TOKEN: z.string().min(1).optional(),
    DSH_MATRIX_ROOM_ID: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.DSH_DB_DRIVER === 'pg' && !value.DSH_DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_DATABASE_URL'],
        message: 'required when DSH_DB_DRIVER=pg',
      });
    }
    if (value.DSH_IM_DRIVER === 'matrix') {
      if (!value.DSH_MATRIX_HOMESERVER) {
        ctx.addIssue({
          code: 'custom',
          path: ['DSH_MATRIX_HOMESERVER'],
          message: 'required when DSH_IM_DRIVER=matrix',
        });
      }
      if (!value.DSH_MATRIX_ACCESS_TOKEN) {
        ctx.addIssue({
          code: 'custom',
          path: ['DSH_MATRIX_ACCESS_TOKEN'],
          message: 'required when DSH_IM_DRIVER=matrix',
        });
      }
    }
    if (value.NODE_ENV === 'production' && value.DSH_ADMIN_TOKEN === 'dev-admin-token') {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_ADMIN_TOKEN'],
        message: 'the development admin token is not allowed in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export interface ImConfig {
  driver: 'memory' | 'matrix';
  matrix?: {
    homeserver: string;
    accessToken: string;
    defaultRoomId?: string;
  };
}

export interface AppConfig {
  env: Env['NODE_ENV'];
  port: number;
  host: string;
  nodeName: string;
  publicBaseUrl?: string;
  keyFile: string;
  inlinePrivateKeyJwk?: string;
  adminToken: string;
  clockSkewMs: number;
  envelopeTtlSeconds: number;
  providerTimeoutMs: number;
  db: {
    driver: 'pg' | 'pglite';
    url?: string;
    pgliteDir?: string;
    autoMigrate: boolean;
  };
  im: ImConfig;
}

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`invalid configuration: ${issues.join('; ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`),
    );
  }
  const value = parsed.data;
  return {
    env: value.NODE_ENV,
    port: value.PORT,
    host: value.HOST,
    nodeName: value.DSH_NODE_NAME,
    ...(value.DSH_PUBLIC_BASE_URL === undefined
      ? {}
      : { publicBaseUrl: value.DSH_PUBLIC_BASE_URL }),
    keyFile: value.DSH_KEY_FILE,
    ...(value.DSH_PRIVATE_KEY_JWK === undefined
      ? {}
      : { inlinePrivateKeyJwk: value.DSH_PRIVATE_KEY_JWK }),
    adminToken: value.DSH_ADMIN_TOKEN,
    clockSkewMs: value.DSH_CLOCK_SKEW_SECONDS * 1000,
    envelopeTtlSeconds: value.DSH_ENVELOPE_TTL_SECONDS,
    providerTimeoutMs: value.DSH_PROVIDER_TIMEOUT_MS,
    db: {
      driver: value.DSH_DB_DRIVER,
      ...(value.DSH_DATABASE_URL === undefined ? {} : { url: value.DSH_DATABASE_URL }),
      ...(value.DSH_PGLITE_DIR === undefined ? {} : { pgliteDir: value.DSH_PGLITE_DIR }),
      autoMigrate: value.DSH_AUTO_MIGRATE,
    },
    im: {
      driver: value.DSH_IM_DRIVER,
      ...(value.DSH_IM_DRIVER === 'matrix'
        ? {
            matrix: {
              homeserver: value.DSH_MATRIX_HOMESERVER as string,
              accessToken: value.DSH_MATRIX_ACCESS_TOKEN as string,
              ...(value.DSH_MATRIX_ROOM_ID === undefined
                ? {}
                : { defaultRoomId: value.DSH_MATRIX_ROOM_ID }),
            },
          }
        : {}),
    },
  };
}
