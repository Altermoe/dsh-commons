---
title: 架构（P0 已实现部分）
type: explanation
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-23
applies_to: 当前 main
---

# 架构（P0 已实现部分）

> 本文描述本仓库中可运行、可测试的实现。P0 的设计取舍与当前缺口分别见实施计划和未实现与未验证清单。 [P0 实施计划](../plans/archive/p0.md) · [缺口清单](../evidence/gaps.md)

## 1. 总览

```text
            ┌──────────────────────────────┐
            │  packages/protocol            │
            │  Manifest / Envelope / 错误码  │
            │  JCS 规范化 / Ed25519 签名     │
            └──────────────┬───────────────┘
                           │ 被所有层依赖
     ┌─────────────────────┼─────────────────────┐
     │                     │                     │
┌────▼─────────┐   ┌───────▼────────┐   ┌────────▼────────┐
│ packages/sdk │   │ apps/node-server│   │ packages/im-    │
│ 出站客户端    │   │ 能力平面         │   │ adapter         │
└──────────────┘   └───────┬────────┘   └────────┬────────┘
                           │                     │
                    ┌──────▼──────┐       ┌──────▼──────┐
                    │ PostgreSQL  │       │ Matrix / 内存│
                    │ / PGlite    │       │  IM 系统     │
                    └─────────────┘       └─────────────┘
```

三个逻辑平面：Agent 层（P0 不在仓库内）、能力平面（`apps/node-server`）、IM 平面（通过 `packages/im-adapter` 接入）。能力平面的代码不 import 任何 IM SDK 类型。

## 2. 启动与配置

- `loadConfig(env)`（`apps/node-server/src/config/env.ts`）是唯一配置入口：Zod 校验、类型收窄、跨字段约束（pg 需要 URL、matrix 需要 homeserver + token、生产禁用默认 admin token）。
- `AppModule.forRoot(config)` 每个实例持有独立配置，因此同一个进程可以起两个互不影响的节点（e2e 依赖这一点）。
- `IdentityService` 从文件或 `DSH_PRIVATE_KEY_JWK` 加载 Ed25519 密钥；缺失时生成并以 `0600` 写入（Windows 打告警）。
- `DbModule` 按 `DSH_DB_DRIVER` 选择 `pg` 或 `pglite`，可选启动时迁移。迁移文件是 TypeScript 模块（`src/db/migrations/*.ts`），随 `tsc` 产物部署，不依赖运行时读目录。

## 3. 调用路径

`POST /v1/invocations` 的执行顺序（顺序本身就是安全边界）：

1. `EnvelopeAuthGuard` 解析信封（Zod）。
2. 查 peer：未登记或已撤销 → `UNKNOWN_ISSUER`（**先于任何能力查询**，不泄漏能力是否存在）。
3. 用 peer 公钥验签；要求 JWS 内载荷与重新规范化的字节完全一致 → 失败 `SIGNATURE_INVALID`。
4. 协议版本 → `PROTOCOL_VERSION_UNSUPPORTED`。
5. audience 必须等于本节点 → `AUDIENCE_MISMATCH`。
6. 时间窗（±`DSH_CLOCK_SKEW_SECONDS`）→ `ENVELOPE_EXPIRED` / `ENVELOPE_NOT_YET_VALID`。
7. `InvocationService` 写入 `seen_nonces`，主键冲突时返回 `REPLAY_DETECTED`。
8. peer 信任级别必须为 `invoke` → `PEER_TRUST_INSUFFICIENT`。
9. 解析能力：不存在 404 / 版本不匹配 409 / 已下架 404。
10. 纯函数 `decide(grants, request, now)` → 403 系列错误码。
11. 原子扣减当前 issuer 和能力 ID 的分钟配额，配额用尽返回 429。
12. provider 执行，`AbortController` 施加 `DSH_PROVIDER_TIMEOUT_MS`，超时返回 504。
13. 写审计并返回结果。 [配额和审计的 HTTP 用例](../../tests/e2e/capability-operations.spec.ts)

审计写入失败不会让成功的调用变成 500，但会记录错误日志；这是刻意取舍：审计可用性不应反压业务。

## 4. 数据模型

| 表 | 作用 | 关键约束 |
| --- | --- | --- |
| `providers` | 本地 provider 注册 | `id` 主键 |
| `capabilities` | 已发布能力 | `(id, version)` 主键；`status` CHECK |
| `capability_releases` | 不可变发布记录 | `(capability_id, version, manifest_hash)` 唯一 |
| `peers` | 信任的远端节点 | `node_id` 主键；`trust_level` CHECK |
| `grants` | 授权记录 | `subject + capability_id` 索引 |
| `seen_nonces` | 防重放 | `(issuer, nonce)` 主键 |
| `invocations` | 审计 | 只存 `request_hash` + `result_summary` |

迁移可 up → down → up 重放；`schema_migrations` 记录 checksum，迁移文件被改动会拒绝启动迁移。

## 5. 协议与签名

- 签名对象是 `payload` 的 RFC 8785 规范化字节；验签时重新规范化并做字节级比对，因此非规范编码和任意字段篡改都会失败。
- `nodeId = dsh:` + base64url(SHA-256(JWK thumbprint `{crv,kty,x}`))。同一个密钥恒定，不同密钥不会碰撞。
- 目录条目 = `{ manifest, signer, signature }`。拉取方三查：响应的 `nodeId`、条目的 `signer`、签名对 peer 公钥。任一失败即丢弃该条目，并在响应里给出 `dropped.reason`。

## 6. 授权决策

`apps/node-server/src/grants/decision.ts` 是纯函数，不碰数据库：

- 默认拒绝；grant 必须匹配 subject 与 capability；
- 有效 grant = 未撤销且未过期（`expiresAt <= now` 即过期）；
- 覆盖范围 = `manifest.requiredScopes ∪ envelope.scopes`；
- 部分覆盖不放行，多个 grant 取缺口最小者，全部覆盖即通过。

仓储只负责取数，判断全部在纯函数里，因此 14 个否定分支可以无数据库地覆盖。

## 7. IM 平面

- `packages/im-adapter` 定义 `ImAdapter` 端口：`ensureChannel` / `joinChannel` / `postMessage` / `listMessages` / `listMembers` / `mapEvent`。
- `InMemoryImAdapter` 用于本地与 e2e；`MatrixImAdapter` 直接调用 Matrix Client-Server API，不引入 SDK。
- `ChannelCatalogService` 只做一件事：拉取并验证 peer 目录 → 渲染成一条消息 → 发到房间。调用授权与调用路径完全不经过 IM。
- `ImAdapter` 的 channel 表示 IM 房间，Matrix 用 `room_id` 标识。社区 IM 把群组和频道作为两种发言模式。群成员可以发言，频道公告由具备会话运营权限的成员发布。能力目录的 `cap:` 频道继续使用已验证的目录条目。 [社区选择器](../../plugins/dsh-plugin/src/client/im/model.ts) · [能力频道](../../plugins/dsh-plugin/src/client/im/capability-screens.tsx)
- 独立预览使用同一份内存状态，按照当前身份生成 `StatusPayload.community`。社区用有序 `chatIds` 记录会话归属，成员角色按会话记录。操作成功后面板重读状态，保留当前用户的草稿和本地偏好。 [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts) · [真实 Host 接线缺口](../evidence/gaps.md)

## 8. DSH 插件层

`plugins/dsh-plugin` 是仓库里的 Agent 层适配器，由 `packages/dsh-adapter` 支撑：

```text
DSH Web Client (right panel Tab)
        │ fetch api/dsh-commons/*
        ▼
DSH Host plugin (ctx.connection.fetch 路由, owner-only)
        │
        ├── CommonsGateway ──► 节点 HTTP（catalog / admin）
        │                   └► DshClient（Ed25519 签名 invoke）──► peer 节点
        ├── ctx.tools.register('commons_catalog')             （全局，只读）
        └── agent.ctx.tools.register('commons__…')            （按会话，显式启用）
```

- 适配层不 import 任何 `@deepseek-ai/*` 包，DSH API 以结构化类型声明；兼容性由活体验证与 [`reference/compatibility.md`](../reference/compatibility.md) §5 记录。
- 默认只注册一个只读目录工具；能力工具必须由用户在面板中按会话启用，关闭即释放。
- 面板数据只走 Host 路由，私钥与管理 token 不进入浏览器。
- 管理操作有独立开关（`admin.enabled` + credentials），不以模型工具形式暴露。

## 9. 已知边界


- 能力目录以显式登记的公钥逐页验签；出站请求受精确 origin 配置约束。 [能力出站用例](../../tests/e2e/capability-operations.spec.ts)
- PGlite 是单连接，集成测试的"并发"是串行化竞争；多连接并发需 Docker + testcontainers。
- Matrix 不支持加密房间，`/messages` 只取最近 N 条。
- 详细差异见 [`reference/compatibility.md`](../reference/compatibility.md)。
