import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development')
      .describe('运行环境；production 下拒绝默认 admin token'),
    PORT: z.coerce.number().int().min(0).max(65535).default(8080).describe('HTTP 监听端口'),
    HOST: z.string().min(1).default('127.0.0.1').describe('HTTP 监听地址'),
    DSH_NODE_NAME: z
      .string()
      .min(1)
      .max(120)
      .default('dsh-node')
      .describe('节点显示名；出现在 /.well-known 与目录响应中'),
    DSH_PUBLIC_BASE_URL: z.url().optional().describe('节点对外可达的基地址；跨节点部署应显式设置'),
    DSH_KEY_FILE: z
      .string()
      .min(1)
      .default('./.data/node-key.json')
      .describe('Ed25519 私钥文件（POSIX 下 0600）；文件不存在时自动生成'),
    DSH_PRIVATE_KEY_JWK: z
      .string()
      .min(2)
      .optional()
      .describe('内联私钥 JWK（JSON 字符串）；优先于 DSH_KEY_FILE'),
    DSH_DB_DRIVER: z
      .enum(['pg', 'pglite'])
      .default('pg')
      .describe('数据库驱动：pg 走 PostgreSQL，pglite 是嵌入式 WASM 引擎'),
    DSH_DATABASE_URL: z
      .string()
      .min(1)
      .optional()
      .describe('PostgreSQL 连接串；DSH_DB_DRIVER=pg 时必填'),
    DSH_PGLITE_DIR: z
      .string()
      .min(1)
      .optional()
      .describe('PGlite 数据目录；省略时使用进程内内存库'),
    DSH_AUTO_MIGRATE: z
      .stringbool()
      .default(true)
      .describe(
        '启动时自动应用未执行的迁移（布尔字符串，如 true/false）；生产建议单独跑 pnpm db:migrate',
      ),
    DSH_ADMIN_TOKEN: z
      .string()
      .min(8)
      .default('dev-admin-token')
      .describe('运维接口 token（x-dsh-admin-token）；production 禁止默认值'),
    DSH_CLOCK_SKEW_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(600)
      .default(60)
      .describe('信封时间戳容差（秒）'),
    DSH_ENVELOPE_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(60)
      .describe('SDK 生成信封的默认有效期（秒）'),
    DSH_PROVIDER_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1)
      .max(600_000)
      .default(5_000)
      .describe('provider 执行超时（毫秒）；超时返回 504'),
    DSH_IM_DRIVER: z
      .enum(['memory', 'matrix'])
      .default('memory')
      .describe('IM 驱动：memory 仅进程内，matrix 走 Matrix CS API'),
    DSH_MATRIX_HOMESERVER: z
      .url()
      .optional()
      .describe('Matrix homeserver 基地址；DSH_IM_DRIVER=matrix 时必填'),
    DSH_MATRIX_ACCESS_TOKEN: z
      .string()
      .min(1)
      .optional()
      .describe('Matrix bot access token；DSH_IM_DRIVER=matrix 时必填'),
    DSH_MATRIX_ROOM_ID: z.string().min(1).optional().describe('默认发布房间 ID（可选）'),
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
