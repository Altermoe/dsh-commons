---
title: ADR-0003：IM 适配器不引入 Matrix SDK
type: adr
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: packages/im-adapter
---

# ADR-0003：IM 适配器不引入 Matrix SDK

> 状态：已接受（P0-C）· 日期：2026-11-16
> 关联：`packages/im-adapter`、[`plans/archive/p0.md`](../plans/archive/p0.md) P0-29 / Q2

## 背景

P0-C 只需要一件事：把某个节点的能力目录作为一条消息发到 Matrix 房间，用于验证"频道可发现能力，但授权与调用不依赖 IM"。`docs/plans/archive/p0.md` 的 Q2 提出两个候选：`matrix-js-sdk`（ESM）与 `matrix-bot-sdk`（CJS）。

约束与事实：

- 仓库全 ESM，CJS 依赖会引入互操作层；
- 只需要 `join`、`send/m.room.message`、`joined_members`、`messages` 四个端点；
- 本机没有 Docker，无法部署 Synapse 做真实验证；
- 引入 SDK 会把 Matrix 的事件模型、同步循环、加密栈带进能力平面的依赖树。

## 决策

**不引入任何 Matrix SDK**，直接用 `fetch` 调用 Matrix Client-Server API（`/_matrix/client/v3`），实现 `ImAdapter` 端口。

理由：

1. 端点数量极少，SDK 带来的同步循环、store、加密模块在 P0 全是负担；
2. 零依赖让 `packages/im-adapter` 保持可替换：未来接 Mattermost / XMPP 只需新增实现；
3. 错误模型可控：把 Matrix 的 `errcode` 映射为 `ImError`，不把 SDK 的异常类型泄漏到上层；
4. 测试可以用一个本地 HTTP stub 精确断言请求形状，而不是 mock SDK 内部。

## 后果

正面：依赖树小、启动快、测试确定、端口边界清晰。

负面与限制（已登记到 `docs/reference/compatibility.md` §4.3）：

- 不支持加密房间（E2EE）；
- 不支持以非 bot 身份加入房间，成员管理需用户自己的客户端；
- 历史消息只有 `/messages?dir=b&limit=N`，无分页游标；
- **真实 Synapse 未验证**：本环境无 Docker，只用 stub 验证了请求/响应与错误映射。P1 必须在真实 Synapse 上复跑 join / send / 读取三条路径。

## 何时重新评估

- 需要 E2EE 房间，或需要在房间内接收并处理用户命令；
- 需要可靠的长连接同步（`/sync`）而不是单次发送；
- 真实 Synapse 验证发现 CS API 的兼容性差异（如房间别名解析、rate limit 处理）。

届时应以新的 ADR 记录 SDK 选型，而不是在本文件上打补丁。
