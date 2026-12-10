---
title: 场景规格 002 — 社区服务接口
type: reference
status: current
audience: [contributor, operator, agent]
owner: cyrene
verified: 2026-12-10
applies_to: dsh.community/1
---

# 场景规格 002 — 社区服务接口

站内身份、授权和资源属于社区节点。`/.well-known/dsh-commons` 的 `endpoints.community` 为可选的绝对目录地址，P0 的调用与授权继续使用原协议。需要签名的社区名片与写入动作由 `@dsh-commons/protocol/community` 导出。[冻结的能力调用契约](../001-cross-node-invocation/spec.md) · [社区线协议 schema](../../packages/protocol/src/community.ts)

## 发现与登录

| 接口 | 契约 |
| --- | --- |
| `GET /v1/community/directory?after=` | `{version,entries,next?}`，下一页用返回的 slug。只列收录且活动的社区。 |
| `GET /c/{slug}`、`GET /invite/{token}` | JSON 为 `{card,signature}`。浏览器可请求 HTML。名片绑定版本、节点与社区 ID、规范 origin、slug、策略和有效期。用规范站点公钥复算 `nodeId` 并校验原字段签名。邀请预览为只读。 |
| `POST /v1/community/auth/device` | `{mode,label}` 创建短码流程。`operate` 附带当前站内 Bearer，`add-passkey` 还附带运营凭证。回给客户端 `{deviceCode,userCode,verificationUri,expiresIn,interval}`。 |
| `POST /v1/community/auth/options`、`/approve`、`/deny` | 站点验证页使用短码读取挑战，用户确认后凭签名或登记证明完成。`recover` 模式同时输入离线恢复码。 |
| `POST /v1/community/auth/token`、`/refresh` | `{deviceCode}` 查询并一次性兑换设备授权。等候时回 `IM_AUTH_PENDING`。运营凭证使用 `X-DSH-Operator-Token`；访问凭证用 `Authorization: Bearer …`。`{refreshToken}` 换领新访问与刷新令牌。 |
| `GET /v1/community/auth/sessions`、`DELETE /v1/community/auth/sessions/{id}` | 当前账号列出设备、按会话 ID 撤销。 |
| `POST /v1/community/auth/recovery-codes`、`GET /v1/community/auth/credentials`、`DELETE /v1/community/auth/credentials/{id}` | 恢复码签发与凭证移除需要运营验证。恢复码只在签发时返回，消费后保留账号与成员关系并清除该账号此前的凭证、会话及剩余恢复码。 |
| `PUT /v1/community/me/profile/avatar`、`GET /v1/community/profiles/{id}/avatar` | 账号以站内会话提交 `{image}`。值为 128 × 128 PNG 的 base64，或为 `null` 以移除。公开读取返回 PNG。快照和成员页可通过 `hasAvatar` 表示附件存在。 |

设备授权 10 分钟，访问令牌 15 分钟，刷新会话闲置上限 30 天。运营凭证最多 10 分钟，并受登录会话和当前委派范围约束。浏览器验证页只处理短码和 Passkey 证明。设备码及取得的会话由发起方保管。[身份实现](../../apps/node-server/src/community/auth.ts) · [虚拟认证器测试](../../tests/integration/community.spec.ts)

## 读写资源

所有私有读写使用站内 Bearer，运营动作加短期运营凭证。`GET /v1/community/me` 返回账号、本人社区、可见房间和包创建范围。`GET /v1/community/{packages,communities,rooms}` 可继续分页。`PATCH /v1/community/me/profile` 修改当前账号显示名。房间和社区下有成员分页，房间下有消息分页与 `q` 搜索。审计通过 `/v1/community/{packages,rooms}/{id}/audit` 读取，房间运营权限或包所属人权限均由节点逐页校验。私有页返回 `{items,next?}`，用 `cursor` 传回不透明游标，读取时重查权限。 [读模型](../../apps/node-server/src/community/read.ts)

声明 `features.memberDirectory` 的站点提供 `GET /v1/community/me/members?q=&cursor=`，按站内账号去重列出与本人共享可见房间的其他成员。`GET /v1/community/me/members/{id}?cursor=` 返回 `{member,items,next?}`，`items` 为共享房间 ID。当前共有社区的成员也可打开资料，且共享房间列表可以为空。房间和社区摘要可附 `memberCount`。 [名录权限与投影](../../apps/node-server/src/community/read.ts) · [Host 回归](../../tests/e2e/community-host.spec.ts)

声明 `features.anchoredHistory` 的站点支持 `GET /v1/community/rooms/{id}/messages?anchor={messageId}`。首项从当前可见的锚点消息开始，后续页向前读取。每页校验锚点、当前成员资格与个人历史边界。`q` 匹配消息正文和附件名。`POST /v1/community/rooms/{id}/messages/selection` 读取可见的选中消息及其附件元数据，附件下载仍逐次校验原房间中的可见性。 [历史查询](../../apps/node-server/src/community/read.ts) · [附件读权限](../../apps/node-server/src/community/media.ts)

`POST /v1/community/admin/packages/bootstrap` 供节点管理员给已注册账号开包。请求为 `{key,title,ownerAccountId}`，需要节点管理凭证。成功返回 `{packageId}`。同一开包键和所属账号返回原包，键已归其他账号时返回 `IM_CONFLICT`。账号和包的社区读写仍由站内登录与运营授权控制。节点 HTTP 接口与部署命令共用开包事务。 [节点路由](../../apps/node-server/src/community/controller.ts) · [HTTP 授权与重试用例](../../tests/integration/community.spec.ts)

`POST /v1/community/commands` 携带 UUID `Idempotency-Key`。成功回 `200 {"ok":true,"id":"…"}`，已受理待 Matrix 确认回 `202 {"state":"pending","operationId":"…"}`。运行期间或回包丢失，使用原键访问 `GET /v1/community/operations/{id}`。只有原提交账号在权限仍满足时能读回。重复键与相同输入复用原操作，不同输入返回 `IM_CONFLICT`。更新包、房间设定、挂载和共享清空时传当前 `expectedVersion`。

邀请创建动作接收随机令牌的 SHA-256 十六进制摘要。加入时同样提交摘要，首次加入与扣减名额原子提交。房间读取要求本站会话、当前社区资格和已确认房间成员身份，房间历史从获准入房起算。群可以用 `im.messages.send` 发文字或添加媒体；频道运营者通过 `im.messages.announce` 发布公告。转发仅适用同站同时可读与可写的房间。账号私有的隐藏、清空、已读等通过 `im.personal.update`，共享删除和清空同步移除下载资格。错误回执使用 `{error:{code,message,details?}}`。[命令验证与回执](../../apps/node-server/src/community/operations.ts) · [错误码](../../docs/reference/compatibility.md#24-社区节点错误码)

声明 `features.interactions` 的节点支持群投票和消息反应。`im.messages.poll` 提交问题、选项和投票设置。投票七天后关闭，`im.messages.vote` 提交从零开始的选项编号，空列表撤回本人的票。`im.messages.react` 用 `selected` 设置本人的表情状态。历史页可附计数及本账号的选择。房间与社区资格决定哪些成员的选择计入聚合。 [交互事务与聚合](../../apps/node-server/src/community/interactions.ts) · [跨账号验证](../../tests/e2e/community-host.spec.ts)

## 节点管理员授予社区运营权限

启用社区服务并声明 `community.operator-grants` 的节点提供以下接口。每次请求均校验节点管理凭证。

| 接口 | 契约 |
| --- | --- |
| `GET /v1/community/admin/communities?q=&cursor=` | 按社区名称搜索，返回 `{items:[{id,title}],next?}`。 |
| `GET /v1/community/admin/communities/{id}/members?q=&cursor=` | 按站内显示名搜索该社区的当前成员，返回 `{items:[{id,displayName,role,canManage}],next?}`。 |
| `PUT /v1/community/admin/communities/{id}/operators` | 用 `{accountId}` 为该社区的在册成员授予运营权限，成功时返回该成员的条目。重复授权返回现有结果。 |

列表搜索不区分大小写，沿用同一搜索词与上页的 `next` 继续读取。社区列表只包含启用的服务包里的社区。写入时再次确认成员资格和服务包状态。授权限于所选社区，并且随成员退出或被降为普通成员失效。成员通过所属站的 Passkey 运营验证后可管理该社区的发现策略与邀请。会话创建和房间操作继续校验自身的资源权限。 [查找与授权实现](../../apps/node-server/src/community/operator-grants.controller.ts) · [权限回归](../../tests/integration/community.spec.ts)

## root 管理员的社区运营权限

声明 `community.root-operator` 的节点在验证站内 Bearer 和 Passkey 运营凭证后，接受 `X-DSH-Admin-Token` 中本节点已领取的 root 凭证。每次请求都重查 root 凭证、当前社区成员资格和服务包状态。符合条件的成员可管理发现策略、邀请和普通成员。社区角色、服务包和房间操作继续使用各自的授权规则。无效 root 凭证、部署管理令牌和 IAM 凭证均按原有社区权限处理。 [权限判定](../../apps/node-server/src/community/resources.ts) · [HTTP 回归](../../tests/integration/community.spec.ts)

额外凭证用于 `GET /v1/community/me`、`/v1/community/communities`、`/v1/community/communities/{id}/invites`、相关社区命令及其回执读取。通过 root 自动获得权限时，社区摘要的 `canManage` 为 `true`，并附带 `canManageRooms` 表示原有社区权限是否允许挂载和移出房间。房间自身的运营权限仍逐次校验。 [读模型](../../apps/node-server/src/community/read.ts) · [命令与回执](../../apps/node-server/src/community/operations.ts)

## 频道临时头像治理

声明 `features.governance` 的节点提供频道治理。以下路径以 `/v1/community` 开头。成员访问每个接口时都须有站内会话、已确认的频道成员资格，频道所属社区还须有有效的社区成员资格。读取头像、规则、候选图片和回执均使用这一边界。房间摘要可附 `avatarVersion` 和 `hasAvatar`。[频道治理服务](../../apps/node-server/src/community/governance.ts) · [HTTP 回归](../../tests/integration/community-governance.spec.ts)

| 接口 | 契约 |
| --- | --- |
| `GET /rooms/{roomId}/avatar` | 回 `{version,image}`。无头像时 `image` 为 `null`，初始版本为 0。 |
| `GET /rooms/{roomId}/governance` | 回 `{rule?,agent?,writeBlockedBy?,proposals}`。规则为 `{version,text}`，委派仅展示名称，最新的 50 条提案按发起时间倒序。频道归档时回 `writeBlockedBy: "archived"`，频道或所属社区的服务包暂停或退役时回 `"inactive-package"`。这两种状态下提案仍可读取，列表和详情的 `canVote` 为 `false`。 |
| `PUT /rooms/{roomId}/governance/rule` | 频道所属人用短期运营凭证写入 `{text}`。文本修改推进规则版本，`null` 停用。回当前规则或 `null`。 |
| `PUT /rooms/{roomId}/governance/agent` | 频道所属人用短期运营凭证写入 `{name}`。设置名称时回 `{agent:{name},token}`，新凭证只在本次响应提供，替换旧凭证。名称为 `null` 时撤销委派并回 `{}`。 |
| `PUT /rooms/{roomId}/governance/avatar` | 频道所属人用短期运营凭证提交 `{expectedVersion,image}`，图片为 `null` 时移除头像。回更新后的 `{version,image}`。 |
| `POST /rooms/{roomId}/governance/proposals` | 成员提交 `{id,text,image,closesAt,restoreAt}`，回 `{proposal}`。提案 UUID 在本人重试相同提交时复用。发起时规则及 Agent 均已启用，且频道没有正在使用的临时头像。 |
| `GET /rooms/{roomId}/governance/proposals/{proposalId}` | 回 `{proposal,candidateImage,originalImage}`，原画像在发起时冻结。没有原头像时为 `null`。 |
| `PUT /rooms/{roomId}/governance/proposals/{proposalId}/vote` | 提交 `{vote}`，可取 `yes`、`no` 或 `null`（撤票）。回 `{proposal}`。每个站内账号在一项提案中有一个票位。 |
| `GET /governance/agent/tasks` | 用频道 Agent Bearer 凭证。回 `{task:null}` 或当前待审、待执行任务，含提案编号、频道、候选 PNG、规则版本、状态与绝对时间。 |
| `PUT /governance/agent/proposals/{proposalId}/decision` | 同一 Agent 提交 `{decision,reason}`，决定为 `approve` 或 `deny`。回 `{proposal}`。 |
| `POST /governance/agent/proposals/{proposalId}/apply` | 同一 Agent 仅提供路径中的提案编号，回 `{proposal}`。节点使用已封存的候选图，检查多数票、审批状态、当前委派、规则版本、头像版本及使用期限后在单个事务中应用。重试读回当前回执。 |

图片用无前缀的 Base64 传输，接受 128 × 128、8 位、非交错的静态 RGB 或 RGBA PNG，原图、候选图和当前图分别读回。规则、提案及理由最长 1,000 字符。截止与恢复用 UTC ISO 8601 时间，后者晚于前者。节点时钟决定到期，运行中的站点主动结算并恢复，重启后从 PostgreSQL 继续处理。发起时固定投票资格和分母，封存只计算在截止时仍具访问资格的票。赞成票严格超过分母一半才待审。提案回执含票数、分母、状态及出现时的审核依据和执行说明。规则或委派修改使旧待执行决议失效。到期恢复仅在当前头像仍是该提案写入的版本时发生，频道所属人之后的手动更改继续有效。[状态推进](../../apps/node-server/src/community/governance-state.ts) · [线协议](../../packages/protocol/src/community.ts)

Agent 凭证只绑定一个频道，只可领取该频道多数通过且仍可处理的头像议题，不能作为站内账号、运营凭证或节点管理凭证。另一频道的提案在此接口不可见。规则和候选图都由服务器与权威议题绑定，执行不接受自选 URL、图像、频道或时间。 [频道授权与应用](../../apps/node-server/src/community/governance.ts)

## 私有媒体

| 操作 | 契约 |
| --- | --- |
| `POST /v1/community/rooms/{id}/media` | 提交客户端生成的 `uploadId`（UUID）、`size`、`name` 和 `kind`。回 `{uploadId,partSize,partCount,expiresAt,ready}`。 |
| `PUT /v1/community/rooms/{id}/media/{uploadId}/parts/{index}` | 从零编号、定长二进制分片，`Content-Type: application/octet-stream`。同一分片重传时校验字节一致性，最后一片按声明总长度计算。 |
| `POST /v1/community/rooms/{id}/media/{uploadId}/finish` | 确认分片齐全、大小和文件类型，存入私有 S3 桶，回 `{mediaId}`。群消息或频道公告以 `mediaIds` 引用已完成上传。 |
| `GET /v1/community/rooms/{id}/media/{mediaId}` | 节点先校验账户对关联消息的当前可见性，再读对象并返回字节流。支持单一 Range 和 `?download=1`。普通文件作为附件下载。 |

媒体分片为 512 KiB，单文件大小由部署配置约束，每条消息最多四个附件。首版识别 PNG、JPEG、GIF、WebP、AVIF、WAV、MP3、Ogg、Opus、M4A、FLAC、AAC、MP4 和 WebM 的容器类型。普通文件返回 `application/octet-stream`。节点按房间和消息控制媒体读取，对象存储凭证不会发给客户端。[媒体校验和下载](../../apps/node-server/src/community/media.ts) · [部署指南](../../docs/guides/community-docker.md)
