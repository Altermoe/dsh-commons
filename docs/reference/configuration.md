---
title: 环境变量参考
type: reference
status: current
audience: [operator, contributor, agent]
owner: cyrene
verified: 2026-11-20
applies_to: 当前 main
generated_by: scripts/gen-config-reference.mjs
source: apps/node-server/src/config/env.ts
source_sha256: e7fce69a05eb10d7d2935570ac46b37fd209581ae267fda2a4146e62af1a1dd8
---

# 环境变量参考

> 本文件由 [`scripts/gen-config-reference.mjs`](../../scripts/gen-config-reference.mjs) 从
> [`apps/node-server/src/config/env.ts`](../../apps/node-server/src/config/env.ts) 的 Zod schema 生成，**不要手改**。
> 改 schema 后运行 `pnpm docs:config`；CI 用 `pnpm docs:config:check` 校验生成物是否最新。

`loadConfig(env)` 是唯一配置入口：解析失败抛 `ConfigError` 并拒绝启动，不做部分降级。进程启动时会从工作目录向上查找并加载最近的 `.env`，已存在的环境变量优先。

## 1. 变量（共 19 个）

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
| `DSH_CLOCK_SKEW_SECONDS` | integer | `60` | 范围 0–600 | 信封时间戳容差（秒） |
| `DSH_ENVELOPE_TTL_SECONDS` | integer | `60` | 范围 1–3600 | SDK 生成信封的默认有效期（秒） |
| `DSH_PROVIDER_TIMEOUT_MS` | integer | `5000` | 范围 1–600000 | provider 执行超时（毫秒）；超时返回 504 |
| `DSH_IM_DRIVER` | `memory` / `matrix` | `memory` | — | IM 驱动：memory 仅进程内，matrix 走 Matrix CS API |
| `DSH_MATRIX_HOMESERVER` | URL | — | — | Matrix homeserver 基地址；DSH_IM_DRIVER=matrix 时必填 |
| `DSH_MATRIX_ACCESS_TOKEN` | string | — | 非空 | Matrix bot access token；DSH_IM_DRIVER=matrix 时必填 |
| `DSH_MATRIX_ROOM_ID` | string | — | 非空 | 默认发布房间 ID（可选） |

## 2. 跨字段约束

> 这些规则由 `superRefine` 实现，JSON Schema 表达不了，因此由生成脚本的模板维护。schema 改动后重跑生成时必须人工核对本节；脚本会断言每条校验仍存在于源码。

- 当 `DSH_DB_DRIVER=pg` 时，`DSH_DATABASE_URL` 必填。
- 当 `DSH_IM_DRIVER=matrix` 时，`DSH_MATRIX_HOMESERVER` 与 `DSH_MATRIX_ACCESS_TOKEN` 必填。
- 当 `NODE_ENV=production` 时，`DSH_ADMIN_TOKEN` 不能是默认的 `dev-admin-token`。

## 3. 相关事实

- 时间窗、provider 超时与目录容量的语义见 [compatibility.md](compatibility.md) §3。
- Matrix 部署步骤见 [guides/matrix.md](../guides/matrix.md)。
- 从零跑通单节点见 [getting-started.md](../getting-started.md)。
