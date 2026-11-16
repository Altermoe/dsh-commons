# 兼容性与限制

> 更新：2026-11-16 · 对应 P0 实现
> 关联：[`specs/001-cross-node-invocation/spec.md`](../specs/001-cross-node-invocation/spec.md)

## 1. 协议版本

| 项 | 值 | 说明 |
| --- | --- | --- |
| 信封协议版本 | `dsh.envelope/1` | 唯一被接受的版本；未知版本返回 `PROTOCOL_VERSION_UNSUPPORTED` |
| Manifest schema 版本 | `dsh.manifest/1` | 见 `packages/protocol` |
| 签名算法 | `EdDSA`（Ed25519） | 固定，不做算法协商 |
| 规范化 | RFC 8785（JCS） | 签名与验签都基于规范化字节 |
| 节点标识 | `dsh:` + base64url(SHA-256(JWK 指纹)) | 43 字符 |

向前兼容规则：读取方忽略未知字段；新增字段必须可选；错误码只增不改；删除或改变既有语义视为破坏性变更。

## 2. 错误码表

所有错误响应统一为：

```json
{ "error": { "code": "NO_GRANT", "message": "…", "details": {} } }
```

调用方必须按 `code` 分支，不得解析 `message`。

| 错误码 | HTTP | 触发条件 | 调用方建议 |
| --- | --- | --- | --- |
| `BAD_REQUEST` | 400 | 信封/请求体未通过 schema 校验 | 修正请求，不重试 |
| `PROTOCOL_VERSION_UNSUPPORTED` | 400 | `payload.protocolVersion` 不受支持 | 升级或降级协议，不重试 |
| `UNAUTHENTICATED` | 401 | 管理接口缺少/错误的 `x-dsh-admin-token` | 修正凭证 |
| `SIGNATURE_INVALID` | 401 | 签名不匹配、载荷被篡改或 JWS 损坏 | 检查签名私钥与规范化实现，不重试 |
| `UNKNOWN_ISSUER` | 401 | issuer 未登记为本节点 peer，或 peer 已撤销 | 先完成 peer 登记/恢复信任 |
| `AUDIENCE_MISMATCH` | 401 | `payload.audience` 不是本节点 | 修正目标地址 |
| `ENVELOPE_EXPIRED` | 401 | 超过 `expiresAt` 且超出时钟容差 | 重新签名并发送 |
| `ENVELOPE_NOT_YET_VALID` | 401 | `issuedAt` 超前且超出时钟容差 | 校时后重试 |
| `REPLAY_DETECTED` | 409 | `(issuer, nonce)` 已使用 | 生成新 nonce，勿原样重试 |
| `FORBIDDEN` | 403 | 通用拒绝（未细分的授权失败） | 检查策略 |
| `NO_GRANT` | 403 | 该 subject 对此能力没有任何 grant | 申请授权 |
| `GRANT_REVOKED` | 403 | 匹配的 grant 已撤销 | 重新申请授权 |
| `GRANT_EXPIRED` | 403 | 匹配的 grant 已过期 | 续期 |
| `SCOPE_INSUFFICIENT` | 403 | grant 未覆盖 manifest 必需 scope 或请求 scope（含部分覆盖） | 补足 scope |
| `PEER_TRUST_INSUFFICIENT` | 403 | peer 信任级别仅为 `catalog` | 提升为 `invoke` |
| `CAPABILITY_NOT_FOUND` | 404 | 该 id 从未在本节点发布 | 读取目录确认 |
| `CAPABILITY_RETIRED` | 404 | 能力已下架 | 使用其他版本或联系发布方 |
| `CAPABILITY_VERSION_MISMATCH` | 409 | id 存在但请求的版本不存在 | 选择 `details.availableVersions` 中的版本 |
| `IDEMPOTENCY_CONFLICT` | 409 | 同版本重复发布不同内容 | 提升版本号 |
| `NOT_FOUND` | 404 | 路由不存在，或管理资源不存在（如 grant/peer） | 检查路径与 id |
| `PROVIDER_TIMEOUT` | 504 | provider 超过 `DSH_PROVIDER_TIMEOUT_MS` | 可带幂等键重试 |
| `PROVIDER_CANCELLED` | 504 | provider 被取消（通常由超时触发） | 同 `PROVIDER_TIMEOUT` |
| `PROVIDER_ERROR` | 502 | provider 未注册或执行失败 | 检查 provider 配置 |
| `PEER_UNREACHABLE` | 502 | 拉取 peer 目录失败（网络/非 2xx/非法 JSON） | 稍后重试 |
| `CATALOG_SIGNATURE_INVALID` | 502 | 目录整体不可信（保留码，逐条丢弃时使用 `dropped`） | 检查 peer 密钥 |
| `INTERNAL_ERROR` | 500 | 未分类的内部错误 | 记录 requestId 后重试 |

### 2.1 审计语义

| decision | outcome | 含义 |
| --- | --- | --- |
| `denied` | `rejected` | 认证或授权阶段拒绝，provider 未执行 |
| `allowed` | `succeeded` | provider 成功返回 |
| `allowed` | `failed` | provider 抛错，授权本身通过 |
| `allowed` | `timed_out` | provider 超时，返回 504 |

审计只保存 `request_hash` 与 provider 提供的结果摘要，不保存请求载荷和能力输出。

## 3. 时间与容量边界

| 项 | 默认 | 配置 |
| --- | --- | --- |
| 时钟容差 | ±60s | `DSH_CLOCK_SKEW_SECONDS` |
| 信封 TTL | 60s | `DSH_ENVELOPE_TTL_SECONDS`（SDK 每请求可覆盖） |
| provider 超时 | 5000ms | `DSH_PROVIDER_TIMEOUT_MS` |
| 重放窗口 | 信封 TTL | `seen_nonces` 以 `(issuer, nonce)` 为主键 |
| 请求体大小 | 100KB | Express 默认，未放宽 |
| 目录分页 | 无（P0 一次拉全量） | P1 引入分页 |

## 4. P0 已知限制与取舍

### 4.1 数据库驱动

- 生产默认 `pg`（`DSH_DATABASE_URL`）；测试与本地开发使用 `DSH_DB_DRIVER=pglite`，即嵌入式 PostgreSQL（WASM）。
- PGlite 是真实 PostgreSQL 引擎，唯一约束、CHECK、事务语义与 Docker 镜像一致；区别是单连接，因此"并发"测试实际是串行化竞争，不是多连接并发。
- 本机没有 Docker，`@testcontainers/postgresql` 未启用；`deploy/docker-compose.yml` 提供真实部署路径，但**未在本环境执行**。需要多连接并发验证时应在装有 Docker 的机器上运行。

### 4.2 双节点编排

- 双节点能力已由 `tests/e2e`（两个进程内 Nest 实例、两套独立 PGlite 库、两套密钥）和 `pnpm seed:two-nodes`（一条命令起两个节点并打印可达地址）覆盖。
- `deploy/docker-compose.yml` 只提供 PostgreSQL；**双节点 compose profile 未落地**，因为本机无 Docker，未验证的编排文件不纳入仓库。需要容器化双节点时，以 `scripts/seed-two-nodes.ts` 的配置为模板自行扩展。

### 4.3 Matrix / IM

- `MatrixImAdapter` 直接使用 Matrix Client-Server API（`/_matrix/client/v3`），不依赖 `matrix-js-sdk` 或 `matrix-bot-sdk`（ADR-0003）。
- P0 只做单向发现：把 peer 能力目录作为一条 `m.room.message` 发到房间；不做房间内调用、不解析命令。
- 不支持加密房间（E2EE）；不支持以非 bot 身份加入房间；房间管理、分页历史（`/messages` 只取最近 N 条）超出 P0。
- 本环境无 Docker，Synapse 未实际部署；adapter 以本地 stub HTTP 服务验证请求/响应与错误映射，独立性别验（停 IM 后 A→B 调用成功）使用同一 stub 完成。真实 Synapse 验证登记为 P1。

### 4.4 Windows 平台

- 节点密钥文件在 POSIX 上以 `0600` 创建并 `chmod`；Windows 不强制 POSIX 权限位，进程会打印告警，要求运维用 NTFS ACL 限制文件访问。
- 该差异已在 `identity.service.spec.ts` 中以平台条件断言覆盖，非跳过测试。

### 4.5 其他

- P0 不含限流、配额、密钥轮换自动化、grant 委派、目录分页与缓存。
- `dsh-admin` 插件、插件加载格式（P0-07）未落地；插件探针结论待补（见 §5）。
- OpenAPI 只导出 JSON（`pnpm --filter @dsh-commons/node-server openapi`），不提供 UI。

## 5. 待补项（P1）

| 项 | 原因 |
| --- | --- |
| 真实 Synapse 端到端 | 本环境无 Docker，只有 stub 验证 |
| testcontainers 多连接并发 | 同上 |
| DSH 插件加载格式探针 | 需要 DSH 宿主环境，P0-07 未执行 |
| 限流与配额 | P0 明确排除 |
| 密钥轮换自动化 | P0 只支持显式替换密钥与 peer 撤销 |
