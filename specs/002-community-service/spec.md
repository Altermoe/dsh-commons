---
title: 场景规格 002 — 社区服务接口
type: reference
status: current
audience: [contributor, operator, agent]
owner: cyrene
verified: 2026-12-09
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

## 私有媒体

| 操作 | 契约 |
| --- | --- |
| `POST /v1/community/rooms/{id}/media` | 提交客户端生成的 `uploadId`（UUID）、`size`、`name` 和 `kind`。回 `{uploadId,partSize,partCount,expiresAt,ready}`。 |
| `PUT /v1/community/rooms/{id}/media/{uploadId}/parts/{index}` | 从零编号、定长二进制分片，`Content-Type: application/octet-stream`。同一分片重传时校验字节一致性，最后一片按声明总长度计算。 |
| `POST /v1/community/rooms/{id}/media/{uploadId}/finish` | 确认分片齐全、大小和文件类型，存入私有 S3 桶，回 `{mediaId}`。群消息或频道公告以 `mediaIds` 引用已完成上传。 |
| `GET /v1/community/rooms/{id}/media/{mediaId}` | 节点先校验账户对关联消息的当前可见性，再读对象并返回字节流。支持单一 Range 和 `?download=1`。普通文件作为附件下载。 |

媒体分片为 512 KiB，单文件大小由部署配置约束，每条消息最多四个附件。首版识别 PNG、JPEG、GIF、WebP、AVIF、WAV、MP3、Ogg、Opus、M4A、FLAC、AAC、MP4 和 WebM 的容器类型。普通文件返回 `application/octet-stream`。节点按房间和消息控制媒体读取，对象存储凭证不会发给客户端。[媒体校验和下载](../../apps/node-server/src/community/media.ts) · [部署指南](../../docs/guides/community-docker.md)
