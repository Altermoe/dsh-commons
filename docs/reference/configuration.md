---
title: 环境变量参考
type: reference
status: current
audience: [operator, contributor, agent]
owner: cyrene
verified: 2026-11-23
applies_to: 当前 main
generated_by: scripts/gen-config-reference.mjs
source: apps/node-server/src/config/env.ts
source_sha256: cdaabf0a6f2aa0b7d8057484a9a91202a4ea70cc3f629673e57c71760af60ee3
---

# 环境变量参考

> 本文件由 [`scripts/gen-config-reference.mjs`](../../scripts/gen-config-reference.mjs) 从
> [`apps/node-server/src/config/env.ts`](../../apps/node-server/src/config/env.ts) 的 Zod schema 生成，**不要手改**。
> 改 schema 后运行 `pnpm docs:config`；CI 用 `pnpm docs:config:check` 校验生成物是否最新。

`loadConfig(env)` 是唯一配置入口：解析失败抛 `ConfigError` 并拒绝启动，不做部分降级。进程启动时会从工作目录向上查找并加载最近的 `.env`，已存在的环境变量优先。

## 1. 变量（共 41 个）

| 变量 | 类型 | 默认 | 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `NODE_ENV` | `development` / `test` / `production` | `development` | — | 运行环境；production 下拒绝默认 admin token |
| `PORT` | integer | `8080` | 范围 0–65535 | HTTP 监听端口 |
| `HOST` | string | `127.0.0.1` | 非空 | HTTP 监听地址 |
| `DSH_NODE_NAME` | string | `dsh-node` | 长度 1–120 | 节点显示名；出现在 /.well-known 与目录响应中 |
| `DSH_PUBLIC_BASE_URL` | URL | — | — | 节点对外可达的基地址；跨节点部署应显式设置 |
| `DSH_KEY_FILE` | string | `./.data/node-key.json` | 非空 | Ed25519 私钥文件（POSIX 下 0600）；文件不存在时自动生成 |
| `DSH_PRIVATE_KEY_JWK` | string | — | 长度 ≥ 2 | 内联私钥 JWK（JSON 字符串）；优先于 DSH_KEY_FILE |
| `DSH_DB_DRIVER` | `pg` / `pglite` | `pg` | — | 数据库驱动：pg 走 PostgreSQL，pglite 是嵌入式 WASM 引擎 |
| `DSH_DATABASE_URL` | string | — | 非空 | PostgreSQL 连接串；DSH_DB_DRIVER=pg 时必填 |
| `DSH_PGLITE_DIR` | string | — | 非空 | PGlite 数据目录；省略时使用进程内内存库 |
| `DSH_AUTO_MIGRATE` | boolean | true | — | 启动时自动应用未执行的迁移（布尔字符串，如 true/false）；生产建议单独跑 pnpm db:migrate |
| `DSH_ADMIN_TOKEN` | string | `dev-admin-token` | 长度 ≥ 8 | 运维接口 token（x-dsh-admin-token）；production 禁止默认值 |
| `DSH_ROOT_ADMIN_CLAIM_ENABLED` | boolean | false | — | 允许通过节点日志中的一次性凭证领取 root 管理权限；启用 IAM 时无效 |
| `DSH_IAM_ISSUER` | URL | — | — | IAM access token 的签发方 HTTPS URL |
| `DSH_IAM_AUDIENCE` | string | — | 长度 1–256 | IAM access token 的节点 audience |
| `DSH_IAM_JWKS` | string | — | 长度 ≤ 65536 | IAM 签发方的公开 JWKS，JSON 字符串 |
| `DSH_CLOCK_SKEW_SECONDS` | integer | `60` | 范围 0–600 | 信封时间戳容差（秒） |
| `DSH_ENVELOPE_TTL_SECONDS` | integer | `60` | 范围 1–3600 | SDK 生成信封的默认有效期（秒） |
| `DSH_PROVIDER_TIMEOUT_MS` | integer | `5000` | 范围 1–600000 | provider 执行超时（毫秒）；超时返回 504 |
| `DSH_INVOCATION_LIMIT_PER_MINUTE` | integer | `120` | 范围 1–1000000 | 每个调用节点对每项能力的每分钟调用上限，所有实例共享配额 |
| `DSH_AUDIT_RETENTION_DAYS` | integer | `90` | 范围 1–3650 | 能力调用审计保留天数，过期记录由节点定期清理 |
| `DSH_PEER_ALLOWED_ORIGINS` | string | — | 长度 ≤ 8192 | 出站能力目录的精确 origin，逗号分隔；生产未配置时默认拒绝 |
| `DSH_PEER_PRIVATE_ORIGINS` | string | — | 长度 ≤ 8192 | 显式允许访问私网的 peer origin，逗号分隔 |
| `DSH_IM_DRIVER` | `memory` / `matrix` | `memory` | — | IM 驱动：memory 仅进程内，matrix 走 Matrix CS API |
| `DSH_MATRIX_HOMESERVER` | URL | — | — | Matrix homeserver 基地址；DSH_IM_DRIVER=matrix 时必填 |
| `DSH_MATRIX_ACCESS_TOKEN` | string | — | 非空 | Matrix bot access token；DSH_IM_DRIVER=matrix 时必填 |
| `DSH_MATRIX_ROOM_ID` | string | — | 非空 | 默认发布房间 ID（可选） |
| `DSH_COMMUNITY_ENABLED` | boolean | false | — | 启用社区站点、身份与 Matrix AS |
| `DSH_COMMUNITY_MATRIX_URL` | URL | — | — | 社区 Matrix CS API 基地址 |
| `DSH_COMMUNITY_MATRIX_SERVER` | string | — | — | Matrix server_name，与 AS 注册一致 |
| `DSH_COMMUNITY_MATRIX_NAMESPACE` | string | `dsh` | — | Matrix AS 专属用户和房间别名前缀 |
| `DSH_COMMUNITY_MATRIX_AS_TOKEN` | string | — | 长度 ≥ 24 | 社区 AS 请求 homeserver 的凭证 |
| `DSH_COMMUNITY_MATRIX_HS_TOKEN` | string | — | 长度 ≥ 24 | homeserver 请求社区 AS 的凭证 |
| `DSH_S3_BUCKET` | string | — | 长度 3–63 | 社区媒体的私有存储桶，省略时 Docker 部署附带 RustFS |
| `DSH_S3_ENDPOINT` | URL | — | — | S3 兼容服务地址，AWS 默认端点可省略 |
| `DSH_S3_REGION` | string | `us-east-1` | 非空 | 存储桶所属区域 |
| `DSH_S3_ACCESS_KEY_ID` | string | — | 非空 | S3 访问密钥 ID，可改用 AWS 凭证链 |
| `DSH_S3_SECRET_ACCESS_KEY` | string | — | 非空 | S3 访问密钥 |
| `DSH_S3_SESSION_TOKEN` | string | — | 非空 | S3 临时凭证会话令牌 |
| `DSH_S3_FORCE_PATH_STYLE` | boolean | — | — | 以路径指定存储桶，定制端点默认为 true |
| `DSH_S3_MAX_BYTES` | integer | `20971520` | 范围 1–67108864 | 单个媒体文件的字节上限 |

## 2. 跨字段约束

> 这些规则由 `superRefine` 实现，JSON Schema 表达不了，因此由生成脚本的模板维护。schema 改动后重跑生成时必须人工核对本节；脚本会断言每条校验仍存在于源码。

- 当 `DSH_DB_DRIVER=pg` 时，`DSH_DATABASE_URL` 必填。
- 当 `DSH_IM_DRIVER=matrix` 时，`DSH_MATRIX_HOMESERVER` 与 `DSH_MATRIX_ACCESS_TOKEN` 必填。
- 生产启用共享令牌鉴权时，`DSH_ADMIN_TOKEN` 需要自定义值。
- IAM 需要同时配置 `DSH_IAM_ISSUER`、`DSH_IAM_AUDIENCE` 和 `DSH_IAM_JWKS`。启用后，管理接口使用 IAM access token。
- 启用社区时设置 `DSH_PUBLIC_BASE_URL`、`DSH_COMMUNITY_MATRIX_URL`、`DSH_COMMUNITY_MATRIX_SERVER` 和两个不同的 AS 凭证。社区站点地址为规范 HTTPS origin，回环开发环境可用 HTTP。社区在测试外使用 PostgreSQL。
- S3 静态访问密钥 ID 与密钥一起提供，会话令牌只与这一对凭证一起设置。使用自定义端点或静态凭证时设置 `DSH_S3_BUCKET`。

## 3. 相关事实

- 时间窗、provider 超时与目录容量的语义见 [compatibility.md](compatibility.md) §3。
- Matrix 部署步骤见 [guides/matrix.md](../guides/matrix.md)。
- 社区节点、Synapse 与媒体存储见 [社区 Docker 部署](../guides/community-docker.md)。
- 从零跑通单节点见 [getting-started.md](../getting-started.md)。
