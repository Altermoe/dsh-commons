---
title: Commons 架构
type: explanation
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-25
applies_to: 当前 main
---

# Commons 架构

Commons 节点提供跨节点能力调用，并可按配置启用社区服务。两条路径分别判权，社区 Matrix 离线时，已获授权的能力调用可以继续执行。 [应用模块](../../apps/node-server/src/app.module.ts) · [独立性回归](../../tests/e2e/community-independence.spec.ts)

> [P0 实施计划](../plans/archive/p0.md) · [社区后端验证](../evidence/p1-community-backend.md) · [缺口清单](../evidence/gaps.md)

## 1. 总览

### 部署与资源层级

一套站点部署栈运行一个 Commons 节点。Compose 中的 `node` 和 `migrate` 共用 Commons 应用镜像，节点在数据库迁移成功后启动。PostgreSQL 单独运行，默认部署也启动 Synapse 和 RustFS。服务主可以接入已有的 Matrix homeserver 和 S3 对象存储。 [Dockerfile](../../deploy/Community.Dockerfile) · [Compose 清单](../../deploy/community.compose.yml) · [部署指南](../guides/community-docker.md)

```mermaid
flowchart TD
  Deploy["站点部署栈"] --> Node["Commons 节点 / 站点"]
  Node -->|社区服务| Package["服务包 packageId"]
  Package -->|资源归属| Community["社区 communityId"]
  Package -->|资源归属| Room["房间 chatId · 群组 / 频道"]
  Community -.->|可选挂载| Room
  Room --> Message["消息及其附件、投票与反应"]
  Node -->|发布| Capability["可调用能力 id@version"]
  Capability -->|委托执行| Provider["Provider"]
```

| 层级 | 标识 | 职责 |
| --- | --- | --- |
| 节点 / 站点 | `nodeId`、规范 HTTPS origin | 节点持有自己的签名密钥。启用社区服务后，由站点签发个人账号与设备会话，一个站点可托管多个服务包。 [站内身份与签发边界](../adr/0006-community-service-identity-and-rooms.md#身份和资源由谁签发) |
| 服务包 | `packageId` | 站内的资源归属、运营委派和审计范围。每个包绑定一个站内所属人，可委派创建、社区管理、房间运营权限。开包时社区与房间均为空。 [开包流程](../guides/community-docker.md#开包并验证) · [服务包模型](../../apps/node-server/src/db/migrations/0002-community.ts) |
| 社区 | `communityId`、站内 `slug` | 管发现、加入策略、邀请和社区成员资格。可从空社区开始挂载房间。已挂载房间的私有内容同时要求社区成员资格和房间成员资格。 [社区模型与读取判定](../../apps/node-server/src/community/resources.ts) |
| 房间 | `chatId`，绑定 Matrix `room_id` | 承载独立的成员关系、角色和消息历史。群组与频道共用房间模型。群组成员可在房间可写时发言、回复和发起投票。频道由有房间运营权限的成员发公告，消息使用频道署名，审计记录实际操作者。 [房间类型与消息命令](../../packages/protocol/src/community.ts) · [Matrix 房间映射](../adr/0006-community-service-identity-and-rooms.md#身份和资源由谁签发) |

房间的 `package_id` 决定运营授权和审计归属，`space_id` 决定当前挂载的社区。房间可独立存在，建房时若指定社区，房间与该社区须归同一包。后续可在同一站点跨包移动，节点核验房间及所涉及社区的管理权限，并按目标社区复核房间成员资格。 [创建与移动](../../apps/node-server/src/community/rooms.ts) · [跨包移动及审计回归](../../tests/integration/community.spec.ts)

### 社区功能与可调用能力

- 社区功能是对资源的操作，例如服务包委派、社区邀请、群发言、频道公告和房间置顶。已读、静音和个人清空按账号与房间保存。站点通过 `/v1/community/me` 的 `features` 声明支持的功能，媒体功能取决于对象存储配置。 [社区接口契约](../../specs/002-community-service/spec.md#读写资源) · [个人视图模型](../../apps/node-server/src/db/migrations/0002-community.ts) · [功能声明](../../apps/node-server/src/community/read.ts)
- 可调用能力由节点发布，以 `id@version` 标识。Manifest 声明输入、输出、所需 scopes 和负责执行的 Provider。目标节点核验 peer、签名和 grant 后调用 Provider。面板中带「功能」页的 `cap:` 频道入口由已验签的能力目录生成。 [能力调用契约](../../specs/001-cross-node-invocation/spec.md) · [面板能力入口](../../plugins/dsh-plugin/src/client/im/capability-screens.tsx)

### 代码边界

`apps/node-server` 把能力目录、授权、调用和审计模块与可选的 `CommunityModule` 组装在同一个 Nest 应用中。工作区的 `packages/protocol` 定义能力与社区线协议，`packages/sdk` 提供签名出站客户端，`packages/im-adapter` 提供能力目录发布和社区房间的 IM 端口。 [节点模块](../../apps/node-server/src/app.module.ts) · [协议导出](../../packages/protocol/package.json) · [出站调用客户端](../../packages/sdk/src/client.ts) · [IM 端口](../../packages/im-adapter/src/index.ts)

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

能力平面使用以下数据库表。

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

### 能力目录发布

- `ImAdapter` 提供 `ensureChannel`、`joinChannel`、`postMessage`、`listMessages`、`listMembers` 和 `mapEvent`。此处的 `channelId` 指发布目录的 IM 房间，在 Matrix 中用 `room_id` 标识。 [适配器端口](../../packages/im-adapter/src/types.ts)
- `InMemoryImAdapter` 用于本地与 e2e。`MatrixImAdapter` 直接调用 Matrix Client-Server API。`ChannelCatalogService` 将拉取并验证过的 peer 目录作为一条消息发往目标房间。 [适配器选择](../../apps/node-server/src/im/im.module.ts) · [目录发布](../../apps/node-server/src/im/channel-catalog.service.ts)

### 社区房间

- 节点用 PostgreSQL 管理资源归属、成员资格、审计和可见性。后台 worker 通过 `CommunityRooms` 端口和 Matrix Application Service 建房、入房和投递消息。Matrix 承载消息时间线，节点逐请求授权房间、历史和运营审计的读取。 [Matrix 与节点分工](../adr/0006-community-service-identity-and-rooms.md#matrix-与节点的分工) · [工作队列](../../apps/node-server/src/community/worker.ts) · [社区读模型](../../apps/node-server/src/community/read.ts)
- 私有附件的字节存入配置的 S3 兼容存储。下载经节点校验该账号对关联消息的当前可见性。 [媒体接口契约](../../specs/002-community-service/spec.md#私有媒体) · [媒体读权限](../../apps/node-server/src/community/media.ts)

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
        ├── CommunityBridge ──► 社区所属站 HTTP
        ├── ctx.tools.register('commons_catalog')             （全局，只读）
        ├── ctx.tools.register('commons_control')             （owner 回合，写入交面板确认）
        └── agent.ctx.tools.register('commons__…')            （按会话，显式启用）
```

- 适配层不 import 任何 `@deepseek-ai/*` 包，DSH API 以结构化类型声明；兼容性由活体验证与 [`reference/compatibility.md`](../reference/compatibility.md) §5 记录。
- 默认只注册一个只读目录工具；能力工具必须由用户在面板中按会话启用，关闭即释放。
- 面板数据只走 Host 路由，私钥与管理 token 不进入浏览器。
- 预览和真实 Host 通过 `StatusPayload.community` 向面板提供当前身份的数据。真实 Host 使用 DSH profile 凭证服务按站点保管会话，面板经同源入口分页读取。 [社区桥接](../../plugins/dsh-plugin/src/community/bridge.ts) · [Host 端到端测试](../../tests/e2e/community-host.spec.ts)
- 管理操作有独立开关（`admin.enabled` + credentials），不以模型工具形式暴露。

## 9. 已知边界

- 能力目录以显式登记的公钥逐页验签；出站请求受精确 origin 配置约束。 [能力出站用例](../../tests/e2e/capability-operations.spec.ts)
- PGlite 是单连接，集成测试的"并发"是串行化竞争；多连接并发需 Docker + testcontainers。
- 社区接入普通 Matrix 房间，历史按当前可见性逐页查询。目录发布所用的 Matrix 适配器读取最近 N 条消息。 [社区历史契约](../../specs/002-community-service/spec.md#读写资源) · [目录发布适配器](../../packages/im-adapter/src/matrix.adapter.ts)
- 详细差异见 [`reference/compatibility.md`](../reference/compatibility.md)。
