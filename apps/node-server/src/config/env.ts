import { z } from 'zod';
import { isCommunityOrigin } from '@dsh-commons/protocol/community';

const serviceUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
}, 'service URL cannot contain credentials, query or fragment');
const parseOrigins = (value: string) => [
  ...new Set(
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  ),
];
const originList = z
  .string()
  .max(8192)
  .refine(
    (value) => parseOrigins(value).every(isCommunityOrigin),
    'each peer origin must be an exact HTTPS origin or a loopback HTTP origin',
  );
const publicJwks = z.object({
  keys: z
    .array(
      z
        .record(z.string(), z.unknown())
        .refine(
          (key) =>
            ['RSA', 'EC', 'OKP'].includes(String(key['kty'])) &&
            !['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth'].some((field) => field in key),
        ),
    )
    .min(1)
    .max(32),
});
const validJwks = (value: string) => {
  try {
    return publicJwks.safeParse(JSON.parse(value) as unknown).success;
  } catch {
    return false;
  }
};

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
    DSH_ROOT_ADMIN_CLAIM_ENABLED: z
      .stringbool()
      .default(false)
      .describe('允许通过节点日志中的一次性凭证领取 root 管理权限；启用 IAM 时无效'),
    DSH_IAM_ISSUER: z
      .url({ protocol: /^https$/ })
      .optional()
      .describe('IAM access token 的签发方 HTTPS URL'),
    DSH_IAM_AUDIENCE: z
      .string()
      .min(1)
      .max(256)
      .optional()
      .describe('IAM access token 的节点 audience'),
    DSH_IAM_JWKS: z
      .string()
      .max(65_536)
      .refine(validJwks, 'must be a public JWKS JSON document')
      .optional()
      .describe('IAM 签发方的公开 JWKS，JSON 字符串'),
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
    DSH_INVOCATION_LIMIT_PER_MINUTE: z.coerce
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .default(120)
      .describe('每个调用节点对每项能力的每分钟调用上限，所有实例共享配额'),
    DSH_AUDIT_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3650)
      .default(90)
      .describe('能力调用审计保留天数，过期记录由节点定期清理'),
    DSH_PEER_ALLOWED_ORIGINS: originList
      .optional()
      .describe('出站能力目录的精确 origin，逗号分隔；生产未配置时默认拒绝'),
    DSH_PEER_PRIVATE_ORIGINS: originList
      .optional()
      .describe('显式允许访问私网的 peer origin，逗号分隔'),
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
    DSH_COMMUNITY_ENABLED: z.stringbool().default(false).describe('启用社区站点、身份与 Matrix AS'),
    DSH_COMMUNITY_MATRIX_URL: serviceUrl.optional().describe('社区 Matrix CS API 基地址'),
    DSH_COMMUNITY_MATRIX_SERVER: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?$/)
      .optional()
      .describe('Matrix server_name，与 AS 注册一致'),
    DSH_COMMUNITY_MATRIX_NAMESPACE: z
      .string()
      .regex(/^[a-z][a-z0-9_]{1,31}$/)
      .default('dsh')
      .describe('Matrix AS 专属用户和房间别名前缀'),
    DSH_COMMUNITY_MATRIX_AS_TOKEN: z
      .string()
      .min(24)
      .optional()
      .describe('社区 AS 请求 homeserver 的凭证'),
    DSH_COMMUNITY_MATRIX_HS_TOKEN: z
      .string()
      .min(24)
      .optional()
      .describe('homeserver 请求社区 AS 的凭证'),
    DSH_S3_BUCKET: z
      .string()
      .min(3)
      .max(63)
      .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/)
      .optional()
      .describe('社区媒体的私有存储桶，省略时 Docker 部署附带 RustFS'),
    DSH_S3_ENDPOINT: serviceUrl.optional().describe('S3 兼容服务地址，AWS 默认端点可省略'),
    DSH_S3_REGION: z.string().min(1).default('us-east-1').describe('存储桶所属区域'),
    DSH_S3_ACCESS_KEY_ID: z
      .string()
      .min(1)
      .optional()
      .describe('S3 访问密钥 ID，可改用 AWS 凭证链'),
    DSH_S3_SECRET_ACCESS_KEY: z.string().min(1).optional().describe('S3 访问密钥'),
    DSH_S3_SESSION_TOKEN: z.string().min(1).optional().describe('S3 临时凭证会话令牌'),
    DSH_S3_FORCE_PATH_STYLE: z
      .stringbool()
      .optional()
      .describe('以路径指定存储桶，定制端点默认为 true'),
    DSH_S3_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(64 * 1024 * 1024)
      .default(20 * 1024 * 1024)
      .describe('单个媒体文件的字节上限'),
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
    const iam = value.DSH_IAM_ISSUER && value.DSH_IAM_AUDIENCE && value.DSH_IAM_JWKS;
    if (!iam && (value.DSH_IAM_ISSUER || value.DSH_IAM_AUDIENCE || value.DSH_IAM_JWKS)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_IAM_JWKS'],
        message: 'IAM issuer, audience and JWKS must be configured together',
      });
    }
    if (value.NODE_ENV === 'production' && !iam && value.DSH_ADMIN_TOKEN === 'dev-admin-token') {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_ADMIN_TOKEN'],
        message: 'the development admin token is not allowed in production',
      });
    }
    if (value.DSH_COMMUNITY_ENABLED) {
      for (const key of [
        'DSH_PUBLIC_BASE_URL',
        'DSH_COMMUNITY_MATRIX_URL',
        'DSH_COMMUNITY_MATRIX_SERVER',
        'DSH_COMMUNITY_MATRIX_AS_TOKEN',
        'DSH_COMMUNITY_MATRIX_HS_TOKEN',
      ] as const) {
        if (!value[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'required when DSH_COMMUNITY_ENABLED=true',
          });
      }
      if (value.DSH_PUBLIC_BASE_URL && !isCommunityOrigin(value.DSH_PUBLIC_BASE_URL)) {
        ctx.addIssue({
          code: 'custom',
          path: ['DSH_PUBLIC_BASE_URL'],
          message: 'community requires a canonical HTTPS origin or loopback HTTP',
        });
      }
      if (value.NODE_ENV !== 'test' && value.DSH_DB_DRIVER !== 'pg') {
        ctx.addIssue({
          code: 'custom',
          path: ['DSH_DB_DRIVER'],
          message: 'community requires PostgreSQL outside tests',
        });
      }
      if (
        value.DSH_COMMUNITY_MATRIX_AS_TOKEN &&
        value.DSH_COMMUNITY_MATRIX_AS_TOKEN === value.DSH_COMMUNITY_MATRIX_HS_TOKEN
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['DSH_COMMUNITY_MATRIX_HS_TOKEN'],
          message: 'Matrix AS and HS tokens must differ',
        });
      }
    }
    if (
      Boolean(value.DSH_S3_ACCESS_KEY_ID) !== Boolean(value.DSH_S3_SECRET_ACCESS_KEY) ||
      (value.DSH_S3_SESSION_TOKEN && !value.DSH_S3_ACCESS_KEY_ID)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_S3_ACCESS_KEY_ID'],
        message: 'S3 static access key and secret must be provided together',
      });
    }
    if (!value.DSH_S3_BUCKET && (value.DSH_S3_ENDPOINT || value.DSH_S3_ACCESS_KEY_ID)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DSH_S3_BUCKET'],
        message: 'required with a custom S3 endpoint or static credentials',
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
  rootAdminClaimEnabled: boolean;
  iam?: { issuer: string; audience: string; jwks: z.infer<typeof publicJwks> };
  clockSkewMs: number;
  envelopeTtlSeconds: number;
  providerTimeoutMs: number;
  invocationLimitPerMinute: number;
  auditRetentionDays: number;
  peerOrigins?: string[];
  peerPrivateOrigins?: string[];
  db: {
    driver: 'pg' | 'pglite';
    url?: string;
    pgliteDir?: string;
    autoMigrate: boolean;
  };
  im: ImConfig;
  community?: CommunityConfig;
  s3?: S3Config;
}

export interface CommunityConfig {
  origin: string;
  name: string;
  matrix: {
    homeserver: string;
    serverName: string;
    namespace: string;
    asToken: string;
    hsToken: string;
  };
}

export interface S3Config {
  bucket: string;
  region: string;
  endpoint?: string;
  credentials?: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
  forcePathStyle: boolean;
  maxBytes: number;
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
    rootAdminClaimEnabled: value.DSH_ROOT_ADMIN_CLAIM_ENABLED,
    ...(value.DSH_IAM_ISSUER && value.DSH_IAM_AUDIENCE && value.DSH_IAM_JWKS
      ? {
          iam: {
            issuer: value.DSH_IAM_ISSUER,
            audience: value.DSH_IAM_AUDIENCE,
            jwks: publicJwks.parse(JSON.parse(value.DSH_IAM_JWKS) as unknown),
          },
        }
      : {}),
    clockSkewMs: value.DSH_CLOCK_SKEW_SECONDS * 1000,
    envelopeTtlSeconds: value.DSH_ENVELOPE_TTL_SECONDS,
    providerTimeoutMs: value.DSH_PROVIDER_TIMEOUT_MS,
    invocationLimitPerMinute: value.DSH_INVOCATION_LIMIT_PER_MINUTE,
    auditRetentionDays: value.DSH_AUDIT_RETENTION_DAYS,
    peerOrigins:
      value.DSH_PEER_ALLOWED_ORIGINS === undefined
        ? undefined
        : parseOrigins(value.DSH_PEER_ALLOWED_ORIGINS),
    peerPrivateOrigins:
      value.DSH_PEER_PRIVATE_ORIGINS === undefined
        ? undefined
        : parseOrigins(value.DSH_PEER_PRIVATE_ORIGINS),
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
    ...(value.DSH_COMMUNITY_ENABLED
      ? {
          community: {
            origin: value.DSH_PUBLIC_BASE_URL as string,
            name: value.DSH_NODE_NAME,
            matrix: {
              homeserver: value.DSH_COMMUNITY_MATRIX_URL as string,
              serverName: value.DSH_COMMUNITY_MATRIX_SERVER as string,
              namespace: value.DSH_COMMUNITY_MATRIX_NAMESPACE,
              asToken: value.DSH_COMMUNITY_MATRIX_AS_TOKEN as string,
              hsToken: value.DSH_COMMUNITY_MATRIX_HS_TOKEN as string,
            },
          },
        }
      : {}),
    ...(value.DSH_S3_BUCKET
      ? {
          s3: {
            bucket: value.DSH_S3_BUCKET,
            region: value.DSH_S3_REGION,
            endpoint: value.DSH_S3_ENDPOINT,
            forcePathStyle: value.DSH_S3_FORCE_PATH_STYLE ?? Boolean(value.DSH_S3_ENDPOINT),
            maxBytes: value.DSH_S3_MAX_BYTES,
            ...(value.DSH_S3_ACCESS_KEY_ID
              ? {
                  credentials: {
                    accessKeyId: value.DSH_S3_ACCESS_KEY_ID,
                    secretAccessKey: value.DSH_S3_SECRET_ACCESS_KEY as string,
                    sessionToken: value.DSH_S3_SESSION_TOKEN,
                  },
                }
              : {}),
          },
        }
      : {}),
  };
}
