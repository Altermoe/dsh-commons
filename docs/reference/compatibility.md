---
title: 兼容性与限制
type: reference
status: current
audience: [contributor, agent, operator]
owner: cyrene
verified: 2026-12-08
applies_to: 当前 main
---

# 兼容性与限制

> 本文只写**当前版本仍成立**的精确事实；未实现与未验证项统一在 [`evidence/gaps.md`](../evidence/gaps.md)。
> 关联：[`specs/001`](../../specs/001-cross-node-invocation/spec.md) · [`architecture.md`](../explanation/architecture.md)

## 1. 协议版本

| 项 | 值 | 说明 |
| --- | --- | --- |
| 信封协议版本 | `dsh.envelope/1` | 唯一被接受的版本；未知版本返回 `PROTOCOL_VERSION_UNSUPPORTED` |
| Manifest schema 版本 | `dsh.manifest/1` | 见 `packages/protocol` |
| 节点服务端版本 | `/.well-known/dsh-commons` 的 `server.version` | 来自节点服务端包版本。面板按 `server.features` 和最低支持版本提示升级 |
| 签名算法 | `EdDSA`（Ed25519） | 固定，不做算法协商 |
| 规范化 | RFC 8785（JCS） | 签名与验签都基于规范化字节 |
| 节点标识 | `dsh:` + base64url(SHA-256(JWK 指纹)) | 43 字符 |

向前兼容规则：读取方忽略未知字段；新增字段必须可选；错误码只增不改；删除或改变既有语义视为破坏性变更。

新增受版本约束的面板功能时，在共享功能声明中记录最低支持版本，由实现该接口的服务端在节点描述符里发布对应功能。旧节点已实现的接口可提供只读探测。 [功能版本表](../../packages/protocol/src/node-features.ts) · [功能声明与检测契约](../../specs/001-cross-node-invocation/spec.md#10-节点服务端版本与功能声明) · [节点版本来源](../../apps/node-server/package.json)

## 2. 错误码表

所有错误响应统一为：

```json
{ "error": { "code": "NO_GRANT", "message": "…", "details": {} } }
```

调用方必须按 `code` 分支，不得解析 `message`。

| 错误码 | HTTP | 触发条件 | 调用方建议 |
| --- | --- | --- | --- |
| `BAD_REQUEST` | 400 | 信封或请求体未通过 schema 校验，含节点设置字段越界 | 按响应中的字段信息修正请求 |
| `PROTOCOL_VERSION_UNSUPPORTED` | 400 | `payload.protocolVersion` 不受支持 | 升级或降级协议，不重试 |
| `UNAUTHENTICATED` | 401 | 管理或 root 领取凭证无效，或本人查询缺少有效的 IAM access token | 核对凭证，领取 root 时从当前节点日志重新复制 |
| `SIGNATURE_INVALID` | 401 | 签名不匹配、载荷被篡改或 JWS 损坏 | 检查签名私钥与规范化实现，不重试 |
| `UNKNOWN_ISSUER` | 401 | issuer 未登记为本节点 peer，或 peer 已撤销 | 先完成 peer 登记/恢复信任 |
| `AUDIENCE_MISMATCH` | 401 | `payload.audience`、root 领取或节点设置写入的 `nodeId` 与目标节点不一致 | 核对所选节点地址和身份 |
| `ENVELOPE_EXPIRED` | 401 | 超过 `expiresAt` 且超出时钟容差 | 重新签名并发送 |
| `ENVELOPE_NOT_YET_VALID` | 401 | `issuedAt` 超前且超出时钟容差 | 校时后重试 |
| `REPLAY_DETECTED` | 409 | `(issuer, nonce)` 已使用 | 生成新 nonce，勿原样重试 |
| `FORBIDDEN` | 403 | 通用拒绝（未细分的授权失败） | 检查策略 |
| `NODE_ROOT_ALREADY_CLAIMED` | 409 | 本节点已登记其他 root 凭证 | 回到领取时的 DSH profile，或联系节点管理员 |
| `NODE_ROOT_CLAIM_UNAVAILABLE` | 409 | 部署未启用 root 领取或由 IAM 管理 | 请节点管理员核对部署版本及管理认证配置 |
| `NODE_SETTINGS_CONFLICT` | 409 | 节点设置的修订号已更新 | 重新读取并核对最新设置后再保存 |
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
| `INVOCATION_RATE_LIMITED` | 429 | 已获授权的 issuer 达到该能力的分钟配额 | 等待 `Retry-After`，重新签名后再发 |
| `PROVIDER_CANCELLED` | 504 | provider 被取消（通常由超时触发） | 同 `PROVIDER_TIMEOUT` |
| `PROVIDER_ERROR` | 502 | provider 未注册或执行失败 | 检查 provider 配置 |
| `PEER_UNREACHABLE` | 502 | 拉取 peer 目录失败（网络/非 2xx/非法 JSON） | 稍后重试 |
| `PEER_OUTBOUND_DENIED` | 403 | 对端 origin、协议或解析地址不满足节点出站策略 | 核对节点出站配置 |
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

### 2.2 DSH 插件本地错误码

插件层（`packages/dsh-adapter`）在协议错误之外新增的错误码。协议错误码原样透出，不重新包装；调用方仍按 `code` 分支。

| 错误码 | HTTP | 触发条件 | 建议 |
| --- | --- | --- | --- |
| `COMMONS_PLUGIN_CONFIG_INVALID` | 500 | 插件配置未通过 schema 校验 | 按 `details.issues` 修正配置 |
| `COMMONS_PLUGIN_SETTINGS_CONFLICT` | 409 | 设置或所选的受管节点在表单打开后被更新 | 重新读取设置，或回到节点列表重新选择 |
| `COMMONS_PLUGIN_SETTINGS_UNAVAILABLE` | 503 | profile 缺少配置编辑器、条目只读、节点连接清单读写失败或 DSH 未能应用写入 | 检查 profile 写权限和高优先级配置覆盖 |
| `COMMONS_PLUGIN_NOT_CONFIGURED` | 503 | 缺少签名身份时调用能力路由 | 在插件设置中选择节点密钥文件 |
| `COMMONS_PLUGIN_KEY_UNAVAILABLE` | 500 | 密钥源不可读、密钥格式错误或 nodeId 不一致 | 在插件设置修正密钥文件路径，或检查可选的环境配置 |
| `COMMONS_PLUGIN_ADMIN_DISABLED` | 403 | 未启用管理或未配置 token | 设置 `admin.enabled` 与凭证 |
| `COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE` | 503 | 宿主凭证服务不可用，或所选节点缺少已保存的凭证 | 请 DSH 管理者检查凭证存储，再编辑节点并输入凭证。本机也可用环境变量提供 token |
| `COMMONS_PLUGIN_UNKNOWN_NODE` | 404 | 请求的节点 alias 不在配置中，或所选连接已不存在 | 检查 `node` / `peers`，或回到管理列表重新选择节点 |
| `COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE` | 400 | 试图调用本地节点自己的能力 | 目标是 peer，不是本节点 |
| `COMMONS_PLUGIN_SESSION_NOT_LIVE` | 409 | 启用工具时该会话没有 live agent | 打开该会话后重试 |
| `COMMONS_PLUGIN_TOOL_UNKNOWN` | 404 | 关闭一个未启用的工具 | 刷新启用列表 |
| `COMMONS_PLUGIN_PANEL_UNAVAILABLE` | 503 | 宿主没有 `connection` 服务（非 Web profile） | 只用工具，或改用 Web profile |

AI 控制句柄复用本表的错误码。确认卡保存前检查 profile 修订号，返回 `COMMONS_PLUGIN_SETTINGS_CONFLICT` 时应读回设置并重新准备操作。相同操作 ID 已绑定不同输入或另一个入口时返回 `IDEMPOTENCY_CONFLICT`。本机 IPC 认证失败返回 `UNAUTHENTICATED`，请在 DSH 所属的系统用户下使用当前 profile。 [控制与审计](../../plugins/dsh-plugin/src/control.ts) · [本机 IPC](../../plugins/dsh-plugin/src/control-ipc.ts)

添加节点时，地址重复或字段无效会返回 `BAD_REQUEST`。已有旧版管理连接保留原认证方式。通过旧接口更换地址或认证方式时，目标节点会用 `UNAUTHENTICATED` 或 `FORBIDDEN` 拒绝无效或权限不足的凭证，可请节点管理员确认令牌或 IAM 权限。 [注册表测试](../../plugins/dsh-plugin/src/managed-nodes.spec.ts) · [双节点鉴权回归](../../tests/e2e/managed-nodes.spec.ts)

节点设置请求或更换凭证时遇到 `UNAUTHENTICATED` 或 `FORBIDDEN`，请返回节点列表重试校验，或向该节点的管理员获取有效的管理令牌或具有 `dsh.admin` 权限的 IAM 令牌。远端连接修订号变动时返回 `COMMONS_PLUGIN_SETTINGS_CONFLICT`，请刷新节点列表后再更换。 [节点管理 Host 路由](../../plugins/dsh-plugin/src/routes.ts) · [凭证更换回归](../../tests/e2e/managed-nodes.spec.ts)

`POST /api/dsh-commons/onboarding` 沿用协议错误码。动作或检查点无效时返回 `BAD_REQUEST`（400）。Host 无 profile 存储时返回 `IM_FEATURE_UNAVAILABLE`（409）。进度文件读取或写入失败时返回 `IM_BACKEND_UNAVAILABLE`（503）。面板会保留本次进度，并提示下次打开可能需要重新开始。[Host 路由回归](../../tests/e2e/first-run-onboarding.spec.ts) · [浏览器回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs)

| 收藏操作错误码 | HTTP | 触发条件 | 处理方式 |
| --- | --- | --- | --- |
| `IM_INVALID_INPUT` | 400 | 收藏分类、条目标识或选中状态未通过校验 | 刷新 Commons，再从目标详情操作 |
| `IM_NOT_FOUND` | 404 | 收藏目标不可用、分类不符或属于其他站点账号 | 刷新社区，确认登录账号后重新打开目标 |
| `IM_RATE_LIMITED` | 429 | 当前 DSH profile 的条目收藏达到上限 | 取消一项收藏后重试 |

收藏错误码适用于 Host 的 `im.favorites.update`。 [收藏写入](../../plugins/dsh-plugin/src/community/bridge.ts) · [Host 回归](../../tests/e2e/community-host.spec.ts)

### 2.3 社区 IM 预览错误码

预览的 `POST im/command` 在写入前校验当前身份、作用域和输入。拒绝时保留原状态与审计。 [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts)

| 错误码 | HTTP | 触发条件 |
| --- | --- | --- |
| `IM_FORBIDDEN` | 403 | 当前身份缺少 IM 凭证、资源授权或所需的成员关系，或预览未提供社区服务 |
| `IM_NOT_FOUND` | 404 | 会话、社区、成员或消息已不存在，或消息不在请求指定的会话中 |
| `IM_INVALID_INPUT` | 400 | 动作、请求体或消息内容未通过校验 |
| `IM_CONFLICT` | 409 | 动作与当前资源状态冲突，例如重复添加成员或尝试退出自己拥有的会话 |
| `IM_ROOM_ARCHIVED` | 409 | 尝试在共享归档的会话中发送消息或发布公告 |
| `IM_SLOWMODE` | 429 | 普通成员在慢速间隔内再次发送或转发，`details.seconds` 给出剩余秒数 |

发现与加入的预览命令也使用同一响应格式。名片上的准入问题在 `community.discovery.communityPreview.issue` 中携带错误码。已订阅来源刷新失败时，状态在 `community.discovery.sources[].error` 中可读。 [发现与加入 transport 测试](../../plugins/dsh-plugin/src/client/mock/discovery-transport.spec.ts)

| 错误码 | HTTP | 触发条件 |
| --- | --- | --- |
| `IM_COMMUNITY_UNVERIFIED` | 422 | 预览无法确认站点身份，或站点与规范地址的社区身份不一致 |
| `IM_COMMUNITY_OFFLINE` | 503 | 目标社区站点离线 |
| `IM_COMMUNITY_NOT_LISTED` | 404 | 尝试从目录加入已关闭公开收录的社区 |
| `IM_COMMUNITY_SIGN_IN_REQUIRED` | 401 | 当前 DSH 客户端在目标站没有会话 |
| `IM_COMMUNITY_ACCOUNT_EXISTS` | 409 | 当前预览身份已在该站开户 |
| `IM_COMMUNITY_ACCOUNT_NOT_FOUND` | 404 | 当前预览身份在该站没有已有账号 |
| `IM_INVITE_REQUIRED` | 403 | 首次加入需要邀请，且未提供邀请 |
| `IM_INVITE_EXPIRED` | 410 | 邀请有效期已到 |
| `IM_INVITE_REVOKED` | 410 | 邀请已撤销 |
| `IM_INVITE_EXHAUSTED` | 409 | 邀请的使用名额已用完 |
| `IM_SOURCE_UNREACHABLE` | 504 | 社区索引拉取超时或地址不可达 |
| `IM_SOURCE_INVALID` | 422 | 社区索引 JSON、清单结构或有效条目校验失败 |
| `IM_SOURCE_VERSION_UNSUPPORTED` | 422 | 社区索引的格式版本不受支持 |

### 2.4 社区节点错误码

社区节点使用 `{error:{code,message,details?}}`。`IM_COMMUNITY_SIGN_IN_REQUIRED`、`IM_FORBIDDEN`、`IM_NOT_FOUND`、`IM_INVALID_INPUT`、`IM_CONFLICT`、`IM_ROOM_ARCHIVED`、`IM_SLOWMODE` 和已有邀请错误码的 HTTP 状态沿用前表。`IM_NOT_FOUND` 也用于当前账号无权读取的私有资源。慢速模式的 `details.seconds` 和 `Retry-After` 给出剩余秒数。[节点协议](../../specs/002-community-service/spec.md) · [HTTP 测试](../../tests/integration/community.spec.ts)

节点管理员授权时，`IM_NOT_FOUND` 表示社区或在册成员已不可用，请重新读取名单。`IM_CONFLICT` 表示服务包暂停或退役，请联系节点管理员核对包状态。`IM_INVALID_INPUT` 表示搜索参数、分页或授权请求无效，请重新打开该节点后选择社区和成员。节点凭证错误沿用 `UNAUTHENTICATED` 和 `FORBIDDEN`。 [授权契约](../../specs/002-community-service/spec.md#节点管理员授予社区运营权限)

频道治理沿用这些错误码。无效或被撤销的 Agent 凭证为 `IM_FORBIDDEN`，需要频道所属人重新签发。超出当前频道的提案为 `IM_NOT_FOUND`，应重新领取本频道任务。表决已关闭、头像版本不匹配或规则已变更为 `IM_CONFLICT`，应重新读取最新状态。无效期限为 `IM_INVALID_INPUT`，不合要求的 PNG 为 `IM_MEDIA_TYPE_UNSUPPORTED`。[治理契约](../../specs/002-community-service/spec.md#频道临时头像治理) · [治理回归](../../tests/integration/community-governance.spec.ts)

| 错误码 | HTTP | 触发条件 |
| --- | --- | --- |
| `IM_OPERATOR_REQUIRED` | 403 | 当前会话需要近期 Passkey 验证 |
| `IM_INVITE_INVALID` | 404 | 邀请摘要与目标社区不匹配，或邀请不可用 |
| `IM_FEATURE_UNAVAILABLE` | 409 | 媒体功能未配置，或 Matrix 房间标记不匹配、启用了不受支持的加密 |
| `IM_BACKEND_UNAVAILABLE` | 503 | S3 读取或写入未能完成 |
| `IM_AUTH_PENDING` | 428 | 设备授权等待用户确认 |
| `IM_AUTH_EXPIRED` | 410 | 设备授权过期、已拒绝或已兑换 |
| `IM_RATE_LIMITED` | 429 | 设备登录、验证、恢复、轮询或未发送媒体超过上限 |
| `IM_MEDIA_TOO_LARGE` | 413 | 声明文件长度或上传分片超出上限 |
| `IM_MEDIA_TYPE_UNSUPPORTED` | 415 | 文件类型识别失败或分片使用了不支持的请求类型 |
| `IM_MEDIA_RANGE_INVALID` | 416 | 媒体下载 Range 无效 |

## 3. 时间与容量边界

| 项 | 默认 | 配置 |
| --- | --- | --- |
| 时钟容差 | ±60s | `DSH_CLOCK_SKEW_SECONDS` |
| 信封 TTL | 60s | `DSH_ENVELOPE_TTL_SECONDS`（SDK 每请求可覆盖） |
| provider 超时 | 5000ms | `DSH_PROVIDER_TIMEOUT_MS` |
| 重放窗口 | 信封 TTL | `seen_nonces` 以 `(issuer, nonce)` 为主键 |
| 请求体大小 | 100KB | Express 默认，未放宽 |
| 调用配额 | 每 issuer、能力 ID 120 次/分钟 | `DSH_INVOCATION_LIMIT_PER_MINUTE` |
| 能力审计留存 | 90 天，按 UTC 月分区 | `DSH_AUDIT_RETENTION_DAYS` |
| 能力目录 | 每页最多 100 条，读取方最多合并 1,000 条、20 页 | 可选 `limit`、`cursor`，继续页使用 `next` |

## 4. P0 已知限制与取舍

### 4.1 数据库驱动

- 生产默认 `pg`（`DSH_DATABASE_URL`）；测试与本地开发使用 `DSH_DB_DRIVER=pglite`，即嵌入式 PostgreSQL（WASM）。
- PGlite 是真实 PostgreSQL 引擎，唯一约束、CHECK、事务语义与 Docker 镜像一致；区别是单连接，因此"并发"测试实际是串行化竞争，不是多连接并发。
- 社区节点的并发邀请兑换和慢速模式已在 Compose PostgreSQL 18 上验证。旧单服务清单与多副本验证范围见[缺口清单](../evidence/gaps.md)。

### 4.2 双节点编排

- 双节点能力已由 `tests/e2e`（两个进程内 Nest 实例、两套独立 PGlite 库、两套密钥）和 `pnpm seed:two-nodes`（一条命令起两个节点并打印可达地址）覆盖。
- `deploy/docker-compose.yml` 提供教程用 PostgreSQL。社区 Compose 以一站一项目部署，多站可用独立项目名和持久卷。[社区 Docker 部署](../guides/community-docker.md)

### 4.3 Matrix / IM

- `MatrixImAdapter` 直接使用 Matrix Client-Server API（`/_matrix/client/v3`），不依赖 `matrix-js-sdk` 或 `matrix-bot-sdk`（ADR-0003）。
- P0 只做单向发现：把 peer 能力目录作为一条 `m.room.message` 发到房间；不做房间内调用、不解析命令。
- 不支持加密房间（E2EE）；不支持以非 bot 身份加入房间；房间管理、分页历史（`/messages` 只取最近 N 条）超出 P0。
- 社区房间端口另有真实 Synapse 的 AS 双向连通、成员身份、频道发布与恢复验证。P0 目录发布使用本地 Matrix HTTP 测试端。 [P1 后端证据](../evidence/p1-community-backend.md) · [P0 目录发布回归](../../tests/e2e/im-independence.spec.ts)

### 4.4 Windows 平台

- 节点密钥文件在 POSIX 上以 `0600` 创建并 `chmod`；Windows 不强制 POSIX 权限位，进程会打印告警，要求运维用 NTFS ACL 限制文件访问。
- 该差异已在 `identity.service.spec.ts` 中以平台条件断言覆盖，非跳过测试。

### 4.5 其他

- 轮换保留节点标识与公钥一一对应。管理员登记新身份并给旧身份设定到期时间，调用双方分别更新信任和授权。 [轮换验收](../../tests/e2e/node-iam-rollover.spec.ts)
- DSH 插件已落地为 `plugins/dsh-plugin` 原生 bundle（ADR-0005），替代 `.data/live` 下的一次性 MCP 桥；宿主版本与验证状态见 §5。
- OpenAPI 只导出 JSON（`pnpm --filter @dsh-commons/node-server openapi`），不提供 UI。

## 5. DSH 插件集成

| 项 | 实际值 | 说明 |
| --- | --- | --- |
| 已验 DSH 版本 | `0.2.2-rc.5`（Windows PowerShell CLI）与 `0.2.2-rc.3`（DSH Desktop） | 已验 Web 与 Headless profile，以及桌面打包应用的 `desktop` profile。[P1 DSH CLI 验收](../evidence/p1-dsh-cli.md) · [P1 DSH Desktop 验收](../evidence/p1-dsh-desktop.md) |
| 插件格式 | `dsh.bundle.patch` + `dsh.client` | Host 半 `lib/index.js`；Client 半由 `src/client/` 的 TSX 构建为 `client.js`（rolldown） |
| Host 依赖 | `@dsh-commons/dsh-adapter`、`@dsh-commons/sdk`、`@dsh-commons/protocol`、Node 内置和 `zod` | DSH API 用结构化类型声明 |
| 面板数据通路 | `ctx.connection.fetch.register` → `/api/dsh-commons/*` | 仅 owner peer；浏览器不直连节点 |
| 默认工具 | `commons_control` 面向 DSH owner，配置签名身份后提供 `commons_catalog` | 其余能力工具按会话启用。[Host 回归](../../tests/e2e/dsh-plugin.spec.ts) |
| 安装方式 | 本地目录 / `link:` | 未发布 npm；见 [`guides/dsh-plugin.md`](../guides/dsh-plugin.md) §1 |

已知限制：

- 启用状态不持久化：DSH 重启后能力工具回到默认关闭。
- 本地节点不能调用自己的 capability（协议要求 issuer 是已登记 peer）。
- 节点启用 IAM 后，用户持 `dsh.read` 权限可查询本人的 grant 与调用记录。全局节点管理要求 `dsh.admin`。 [IAM HTTP 验收](../../tests/e2e/node-iam-rollover.spec.ts)
- 不做自动密钥生成；插件复用 node-server 的 key 文件或 `DSH_PRIVATE_KEY_JWK`。
- PowerShell CLI 已验 bundle 链接、真实 Web 面板、会话工具以及 `/api` 同源桥；DSH Desktop 已验热安装、运行时配置重载、面板读写与跨节点调用。 [CLI 验收记录](../evidence/p1-dsh-cli.md) · [Desktop 验收记录](../evidence/p1-dsh-desktop.md)

## 6. 缺口索引

云厂商 S3、旧能力目录发布及其他待验证事项见 [缺口清单](../evidence/gaps.md)。

