---
title: 场景规格 001 — 跨节点能力调用（v0，冻结）
type: reference
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: dsh.envelope/1
---

# 场景规格 001 — 跨节点能力调用（v0，冻结）

> 这是**契约**，不是计划：本文冻结对外承诺，计划与进度见 [`docs/plans/`](../../docs/plans/)。
> 状态：v0 冻结 · 2026-11-16
> 适用范围：P0-A / P0-B / P0-C
> 关联：[`plans/archive/p0.md`](../../docs/plans/archive/p0.md) · [`reference/compatibility.md`](../../docs/reference/compatibility.md)

本文件是 P0 的协议契约。实现必须先满足本规格，再讨论扩展；P0 内只允许新增可选字段，不允许改变既有字段语义（见 plans/archive/p0.md R6）。字段在本仓库的落地方式（文件、表、函数）见 [`docs/reference/`](../../docs/reference/)，本文不复述实现细节。

## 1. 参与者与术语

| 术语 | 含义 |
| --- | --- |
| 节点（node） | 独立部署的 Commons 服务，持有自己的 Ed25519 密钥、数据库与策略 |
| `nodeId` | 节点公钥 JWK 的 RFC 7638 指纹再取 SHA-256，base64url 编码，前缀 `dsh:` |
| 调用方（issuer） | 发起调用的节点；其公钥必须已登记为目标节点的 peer |
| 目标节点（audience） | 接收调用的节点；独立作出授权决定 |
| 主体（subject） | 调用所代表的用户或节点，形如 `user:<id>` 或 `node:<id>` |
| 能力（capability） | `id@version` 唯一标识的已发布能力 |
| 授权（grant） | 目标节点签发的授权记录：`subject` + `capabilityId` + `scopes` + 有效期/撤销状态 |
| 信封（envelope） | 调用方签名的请求载荷 + 分离签名 |

节点签名只证明"持有该私钥"，不证明"该用户被授权"。授权永远由目标节点决定。

## 2. 正常流

1. 运维通过管理接口在本节点注册 provider（内置 `echo` / `sleep`）。
2. 运维发布 Capability Manifest（`POST /v1/catalog/capabilities`），版本一经发布不可变更。
3. 目标节点为 `subject` 签发 grant（`POST /v1/grants`），或调用方读取目标节点公开目录（`GET /v1/catalog/capabilities`）。
4. 调用方构造信封：`requestId`、`issuer`、`audience`、`capability`、`subject`、`scopes`、`issuedAt`、`expiresAt`、`nonce`、`input`。
5. 调用方对信封载荷的 RFC 8785 规范化字节签名（EdDSA / Ed25519），`POST /v1/invocations`。
6. 目标节点依次校验：信封结构 → issuer 为已登记且仍有效的 peer → 签名 → 协议版本 → audience 为本节点 → 时钟窗口 → nonce 未使用 → peer 信任级别 → 能力存在且未下架 → grant 决策 → 站点配额 → provider 执行。
7. 目标节点返回结构化结果；无论成功或失败都写入一条本地审计记录（不含请求载荷与能力输出）。
8. 调用方自行决定结果如何呈现，是否回帖到 IM 频道与本协议无关。

## 3. 拒绝行为（P0 必须全部覆盖）

| # | 场景 | HTTP | 错误码 | 审计 |
| --- | --- | --- | --- | --- |
| 1 | 无签名 / 签名不匹配 / 非规范化重编码 | 401 | `SIGNATURE_INVALID` | `denied/rejected` |
| 2 | issuer 未登记或已撤销 | 401 | `UNKNOWN_ISSUER` | `denied/rejected` |
| 3 | 超过 `expiresAt`（超出 ±60s 容差） | 401 | `ENVELOPE_EXPIRED` | `denied/rejected` |
| 3b | `issuedAt` 超前（超出 ±60s 容差） | 401 | `ENVELOPE_NOT_YET_VALID` | `denied/rejected` |
| 4 | 同一 `(issuer, nonce)` 重放 | 409 | `REPLAY_DETECTED` | `denied/rejected` |
| 5 | 无 grant | 403 | `NO_GRANT` | `denied/rejected` |
| 6 | scope 不足（含部分覆盖） | 403 | `SCOPE_INSUFFICIENT` | `denied/rejected` |
| 7 | grant 已撤销 | 403 | `GRANT_REVOKED` | `denied/rejected` |
| 7b | grant 已过期 | 403 | `GRANT_EXPIRED` | `denied/rejected` |
| 8 | 能力从未发布 | 404 | `CAPABILITY_NOT_FOUND` | `denied/rejected` |
| 8b | 版本不匹配（id 存在） | 409 | `CAPABILITY_VERSION_MISMATCH` | `denied/rejected` |
| 8c | 能力已下架 | 404 | `CAPABILITY_RETIRED` | `denied/rejected` |
| 9 | provider 超时 | 504 | `PROVIDER_TIMEOUT` | `allowed/timed_out` |
| 10 | peer 仅 `catalog` 信任级别 | 403 | `PEER_TRUST_INSUFFICIENT` | `denied/rejected` |
| 11 | audience 不是本节点 | 401 | `AUDIENCE_MISMATCH` | `denied/rejected` |
| 12 | 协议版本不受支持 | 400 | `PROTOCOL_VERSION_UNSUPPORTED` | `denied/rejected` |
| 13 | 已获授权的 issuer 用尽当前能力配额 | 429 | `INVOCATION_RATE_LIMITED` | `denied/rejected` |

约束：

- 错误响应统一为 `{ "error": { "code", "message", "details"? } }`；调用方按 `code` 分支，不解析 `message`。
- 未登记 issuer、签名错误必须在任何能力查询之前拒绝，响应不得泄漏能力是否存在。
- 审计必须区分 `decision`（allowed/denied）与 `outcome`（succeeded/failed/timed_out/rejected）。

## 4. 边界与时间语义

| 项 | 取值 | 说明 |
| --- | --- | --- |
| 时钟容差 | ±60s（可配置 `DSH_CLOCK_SKEW_SECONDS`） | `now - skew > expiresAt` 判过期；`issuedAt - skew > now` 判未生效 |
| 信封 TTL | 默认 60s（`DSH_ENVELOPE_TTL_SECONDS`） | 仅约束签名新鲜度，不代替 grant 有效期 |
| nonce | 16–128 字符，`(issuer, nonce)` 主键 | 重放窗口由信封 TTL 决定，过期可清理 |
| provider 超时 | 默认 5000ms（`DSH_PROVIDER_TIMEOUT_MS`） | 超时即 aborts provider，返回 504 |
| grant 过期 | `expiresAt <= now` 即失效 | 与信封一致，边界含等号 |
| scope 判定 | grant.scopes ⊇ (manifest.requiredScopes ∪ envelope.scopes) | 部分覆盖不放行 |

## 5. 数据结构

### 5.1 Capability Manifest（`schemaVersion: "dsh.manifest/1"`）

必填：`id`、`version`、`title`、`description`、`provider{id,kind}`、`requiredScopes`、`input{mediaType,schema?}`、`output{mediaType,schema?}`、`tags`、`publishedAt`。
可选：`compatibility{minProtocol,maxProtocol?}`。

- `id`：小写，允许 `.` `_` `-`，长度 3–128，首尾为字母或数字。
- `version`：语义化版本，P0 不允许版本内变更内容。
- 未知字段：解析时忽略（向前兼容），但签名覆盖原始字节。
- 未知协议版本：显式拒绝，不做静默降级。

### 5.2 Invocation Envelope

```json
{
  "payload": {
    "protocolVersion": "dsh.envelope/1",
    "requestId": "<uuid>",
    "issuer": "dsh:…",
    "audience": "dsh:…",
    "capability": { "id": "echo.echo", "version": "1.0.0" },
    "subject": "user:alice",
    "scopes": ["echo.read"],
    "issuedAt": "2026-11-16T06:00:00.000Z",
    "expiresAt": "2026-11-16T06:01:00.000Z",
    "nonce": "<uuid>",
    "idempotencyKey": "optional",
    "input": {}
  },
  "signature": "<compact JWS over RFC 8785 canonical payload>"
}
```

签名覆盖 `payload` 的规范化字节；验签时要求 JWS 内载荷与接收方重新规范化的字节完全一致，任何字段篡改或非规范化编码都会失败。

### 5.3 目录条目

`GET /v1/catalog/capabilities` 返回：

```json
{
  "protocolVersion": "dsh.envelope/1",
  "nodeId": "dsh:…",
  "generatedAt": "…",
  "entries": [{ "manifest": { }, "signer": "dsh:…", "signature": "…" }]
}
```

拉取方必须同时校验：`nodeId` 等于预期 peer、`signer` 等于该 nodeId、签名可用该 peer 公钥验证、manifest 通过 schema。任一失败即丢弃该条目（不渲染、不进入缓存），并记录 `dropped` 原因。

支持分页的节点可接受 `limit` 和 `cursor`，响应可增加不透明的 `next`。读取方逐页验签，以 `next` 请求下一页。缺省 `next` 表示已读完；旧发布者的单响应仍可读取，调用方可限制响应大小、页数和累计条目数。 [目录契约测试](../../packages/protocol/src/catalog.spec.ts)

## 6. 非目标（P0）

- 公共目录服务、自动节点发现、能力市场 UI；
- 多 IM 适配、Workflow、配额计费、水平扩展；
- 密钥轮换自动化（P0 只做显式替换与 peer 撤销）；
- grant 委派（grant 只能由目标节点签发，P0 不支持链路委派）。

## 7. 兼容性规则

1. `protocolVersion` 为单一字符串，未知值显式拒绝（400 `PROTOCOL_VERSION_UNSUPPORTED`）。
2. 新增字段必须可选，读取方忽略未知字段。
3. 错误码只增不改；删除或改语义视为破坏性变更。
4. 目录条目签名算法固定 `EdDSA`（Ed25519）；算法协商留待 P1。
5. 启用社区服务的节点可在 `/.well-known/dsh-commons` 的 `endpoints` 中增加可选的 `community` 目录地址。社区身份和资源访问使用独立契约。[社区服务接口](../002-community-service/spec.md)

## 8. 节点 root 管理员领取

- `GET /v1/admin/root` 返回 `{nodeId,state,administrator}`。`state` 为 `available`、`claimed` 或 `unavailable`。只有请求的 `x-dsh-admin-token` 是本节点已登记的 root 凭证时，`administrator` 才为 `true`。
- `POST /v1/admin/root` 接受 `{nodeId,setupCode,credential}`，成功后返回当前状态。部署日志提供 `dsh-setup-` 开头的领取凭证，客户端生成并事先保存 `dsh-root-` 开头的管理凭证。两种前缀都跟随 32 字节的无填充 base64url 编码。远端客户端通过 HTTPS 传输凭证，本地回环可用 HTTP。
- 节点只登记首个有效领取提交的管理凭证摘要。原提交可用相同凭证重试。其他客户端无法用同一领取凭证覆盖管理员。节点管理接口接受已登记的凭证，既有令牌和 IAM 按部署配置鉴权。启用 IAM 的节点返回 `unavailable`。
- `NODE_ROOT_ALREADY_CLAIMED` 表示已登记其他 root 凭证。`NODE_ROOT_CLAIM_UNAVAILABLE` 表示部署不提供领取。`UNAUTHENTICATED` 表示领取凭证无效。`AUDIENCE_MISMATCH` 表示请求指定了其他节点。 [HTTP 回归](../../tests/e2e/node-root-admin.spec.ts)

## 9. 节点运维设置

`GET /v1/admin/settings` 读取当前设置。`PUT /v1/admin/settings` 接受 `{nodeId,revision,settings}`，根据读取时的修订号完整替换该节点的设置。两个接口都沿用节点管理鉴权，成功返回 `{nodeId,revision,settings,uploadLimitBytes?}`，并声明 `Cache-Control: no-store`。`uploadLimitBytes` 在社区媒体存储已配置时给出实际单文件字节上限。修订号不符时返回 `NODE_SETTINGS_CONFLICT`，请重新读取并核对最新设置。`nodeId` 与本节点不一致时返回 `AUDIENCE_MISMATCH`。字段校验失败返回 `BAD_REQUEST`。 [设置 schema](../../packages/protocol/src/node-settings.ts)

| `settings` 字段 | 取值 | 生效范围 |
| --- | --- | --- |
| `nodeName` | 去除首尾空白后 1–120 字符 | `/.well-known/dsh-commons` 的显示名称，节点标识保持稳定 |
| `logMaxSizeMb` | 0–102400 整数，单位 MiB | 能力调用审计序列化记录的体积。超过上限时定期清理最旧记录，0 表示不限 |
| `logRetentionDays` | 0–3650 整数，单位天 | 能力调用审计的留存期限，0 表示不限 |
| `uploadMaxSizeMb` | 0–64 整数，单位 MiB | 新社区媒体上传的单文件上限，最高为部署的字节上限，0 表示使用部署上限 |
| `chatRetentionDays` | 0–3650 整数，单位天 | 社区消息的留存期限。过期消息定期清理并向 Matrix 排队提交撤回，0 表示不限 |

## 10. 节点服务端版本与功能声明

`/.well-known/dsh-commons` 可包含 `server: { version, features }`。`version` 是节点服务端的语义化版本。`features` 是该实现提供的功能标识列表，读取方忽略不认识的标识。版本和功能声明均独立于信封协议版本。声明功能只表示该节点实现了接口，调用仍受部署配置和凭证授权约束。包含声明的描述符发送 `Cache-Control: no-store`，方便客户端在服务端升级后重新检测。 [描述符 schema](../../packages/protocol/src/catalog.ts)

| 功能标识 | 接口 |
| --- | --- |
| `node.root-admin` | 节点 root 管理员领取 |
| `node.settings` | 节点运维设置 |
| `community.operator-grants` | [按社区查找在册成员并授予运营权限](../002-community-service/spec.md#节点管理员授予社区运营权限) |
| `community.root-operator` | [本节点 root 管理员自动获得社区运营权限](../002-community-service/spec.md#root-管理员的社区运营权限) |

若节点提供 `server`，读取方按 `features` 判断是否可以使用相关功能。面板为未声明的功能展示其最低支持版本。旧节点若省略 `server`，读取方可用现有只读接口确认功能是否已实现。只读接口返回 404 或 405 时可判定该接口未提供。鉴权、网络或返回内容异常应保留为未确认状态。 [面板回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs)
