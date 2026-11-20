---
title: 兼容性与限制
type: reference
status: current
audience: [contributor, agent, operator]
owner: cyrene
verified: 2026-11-20
applies_to: 当前 main
---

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

### 2.2 DSH 插件本地错误码

插件层（`packages/dsh-adapter`）在协议错误之外新增的错误码。协议错误码原样透出，不重新包装；调用方仍按 `code` 分支。

| 错误码 | HTTP | 触发条件 | 建议 |
| --- | --- | --- | --- |
| `COMMONS_PLUGIN_CONFIG_INVALID` | 500 | 插件配置未通过 schema 校验 | 按 `details.issues` 修正配置 |
| `COMMONS_PLUGIN_NOT_CONFIGURED` | 503 | 插件以未配置状态启动 | 配置 identity / node / peers 后重启 |
| `COMMONS_PLUGIN_KEY_UNAVAILABLE` | 500 | key 文件不可读、格式错误或 nodeId 不一致 | 检查 `identity.keyFile` / `DSH_KEY_FILE` / `DSH_PRIVATE_KEY_JWK` |
| `COMMONS_PLUGIN_ADMIN_DISABLED` | 403 | 未启用管理或未配置 token | 设置 `admin.enabled` 与凭证 |
| `COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE` | 503 | 宿主没有 credentials 服务 | 用环境变量提供 token |
| `COMMONS_PLUGIN_UNKNOWN_NODE` | 404 | 请求的节点 alias 不在配置中 | 检查 `node` / `peers` |
| `COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE` | 400 | 试图调用本地节点自己的能力 | 目标是 peer，不是本节点 |
| `COMMONS_PLUGIN_SESSION_NOT_LIVE` | 409 | 启用工具时该会话没有 live agent | 打开该会话后重试 |
| `COMMONS_PLUGIN_TOOL_UNKNOWN` | 404 | 关闭一个未启用的工具 | 刷新启用列表 |
| `COMMONS_PLUGIN_PANEL_UNAVAILABLE` | 503 | 宿主没有 `connection` 服务（非 Web profile） | 只用工具，或改用 Web profile |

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
- DSH 插件已落地为 `plugins/dsh-plugin` 原生 bundle（ADR-0005），替代 `.data/live` 下的一次性 MCP 桥；宿主版本与验证状态见 §5。
- OpenAPI 只导出 JSON（`pnpm --filter @dsh-commons/node-server openapi`），不提供 UI。

## 5. DSH 插件集成

| 项 | 实际值 | 说明 |
| --- | --- | --- |
| 目标 DSH 版本 | `0.2.2-rc.2`（源码 checkout） | 插件 API 与槽位契约随该版本验证 |
| 插件格式 | `dsh.bundle.patch` + `dsh.client` | Host 半 `lib/index.js`；Client 半由 `src/client/` 的 TSX 构建为 `client.js`（rolldown） |
| Host 依赖 | 仅 `@dsh-commons/dsh-adapter` + Node 内置 + `zod` | 不 import `@deepseek-ai/*`；DSH API 用结构化类型声明 |
| 面板数据通路 | `ctx.connection.fetch.register` → `/api/dsh-commons/*` | 仅 owner peer；浏览器不直连节点 |
| 默认工具 | `commons_catalog` | 能力工具必须在面板显式启用（会话级，内存态） |
| 安装方式 | 本地目录 / `link:` | 未发布 npm；见 `docs/dsh-plugin.md` §1 |

已知限制：

- 启用状态不持久化：DSH 重启后能力工具回到默认关闭。
- 本地节点不能调用自己的 capability（协议要求 issuer 是已登记 peer）。
- 无 admin token 时看不到 grants/audit 汇总；用户级节点 API 尚未实现。
- 不做自动密钥生成；插件复用 node-server 的 key 文件或 `DSH_PRIVATE_KEY_JWK`。
- bundle 已安装到 web profile（`link:`）且 Host 行 `fiberPhase=active`，状态路由在真实 `/api` bridge 上可达；配置追加后的工具链、面板视觉与 Desktop 仍未验证。自动测试使用真实节点 HTTP + fake DSH context，见 `docs/verification.md` §7。

## 6. 待补项（P1）

| 项 | 原因 |
| --- | --- |
| 真实 Synapse 端到端 | 本环境无 Docker，只有 stub 验证 |
| testcontainers 多连接并发 | 同上 |
| DSH 宿主体内的面板视觉与完整工具链验证 | 见下方 §6.1：MVP 已在独立预览页验证，但实机未执行 |
| 非 DeepSeek 模型 route 的 mid-conversation 工具变更 | 仅在 DeepSeek Messages route 上验证过 |
| 用户级节点 API（grant/audit 按 subject 查询） | 需要用户鉴权模型 |
| 限流与配额 | P0 明确排除 |
| 密钥轮换自动化 | P0 只支持显式替换密钥与 peer 撤销 |
| 以真实 Host 路由替换 mock 的端到端体验验收 | MVP 阶段数据全部来自内存 mock，未接真实节点 |

### 6.1 P1 MVP 的验证边界（2026-11-18）

P1 的 MVP 采用体验先行，实现范围与验收见 [`p1-plan.md`](p1-plan.md)。已实际执行与未执行的边界如下：

| 已执行 | 未执行 |
| --- | --- |
| Windows Chrome 157（CDP）下独立预览页的真实渲染与交互：面板挂载、生成 CSS 生效、宿主 token 解析、mock 状态加载、目录/详情下钻、四个 Tab 的真实鼠标切换、明暗主题切换，无控制台错误 | DSH 宿主体内加载新版 `client.js` 的视觉与工具链验收 |
| Playwright/Chromium 复跑：左侧状态面板切换 7 个 UI 场景（完整 / 骨架屏 / 慢网络 / 空数据 / 状态错误 / 节点离线 / 未配置）、画幅 320–430、URL 状态同步、重置闭环，无控制台错误 | 真实 Commons 节点 + 真实 Host 路由下的面板端到端操作 |
| 画幅拖拽跟手与光标锁定（2026-11-20）：居中/锚定两段布局的边缘-指针 1:1、全视口蒙层的命中/光标/移除、经典滚动条复跑、边界 clamp、键盘/双击/Esc/URL 回归，1895 项断言通过，`file://` 产物冒烟通过 | DSH 宿主体内右栏拖拽与面板视觉验收（P1-08） |
| 客户端契约测试 12 项（产物形态、注册面、释放、CSS 作用域、骨架屏、无 `react-dom` 依赖、mock 与预览壳不进产物）+ `api.spec.ts` 3 项响应分类断言 | Synapse 与 DSH Desktop 的活体验证 |
| `fmt:check` / `lint` / `build` / 单元 / 契约 / 集成 / e2e 门禁 | |

预览页中的 `--dsw-*` 变量是**宿主主题垫片**，仅用于脱离 DSH 时模拟宿主环境；真实主题值以 DSH 宿主题包为准，因此预览观感不等于实机观感。预览页不发起任何网络请求，`api/dsh-commons/*` 由内存 transport 应答，故本节不把它计入 Host 路由验证。

新增的构建期约束（不改变宿主契约）：产物外部依赖仍只有 `react` 与 `react/jsx-runtime`；Radix 的 `react-dom` 需求由本地 shim 内联；生成 CSS 只作用于 `.dshc-root`，不含全局 reset 或 `:root` 变量。
