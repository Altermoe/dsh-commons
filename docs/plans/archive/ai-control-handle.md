---
title: DSH Commons 统一 AI 控制句柄
type: plan
status: archived
audience: [contributor, agent, operator]
owner: cyrene
verified: 2026-12-09
applies_to: dsh-commons 插件、运行中的 DSH Web/Desktop 宿主与已部署社区栈
---

# DSH Commons 统一 AI 控制句柄

2026-12-09 完成验收。DSH owner 可从会话提议操作，在面板确认，也可用本机 CLI 执行。隔离的 Windows DSH Web 与 WSL 原生 Docker 社区栈跑通连接节点、配置管理凭证、站点登录、运营验证、开包、建群及消息回读。社区验证用测试通行密钥签署真实 WebAuthn 挑战。 [使用指南](../../guides/dsh-plugin.md#在会话或本机-cli-控制-commons) · [DSH 验收](../../evidence/p1-dsh-cli.md#2026-12-09--统一-ai-控制句柄) · [Docker 验收](../../evidence/p1-community-backend.md#2026-12-09--管理员开包-api)

把运行中的 DSH Web 从旧双节点切到本机 Docker 社区栈时，需要同时改编排文件、owner-only HTTP 桥、DSH 凭证库、站点设备授权和临时脚本。操作结论虽可验证，但过程不能复用，也不能交给面板里的 AI 直接完成。本计划提供一个 owner 作用域的统一控制句柄，让 DSH 内的 AI、本地 CLI 和验证脚本共用一套语义，并按调用场景返回带 UI 响应或不带 UI 响应两种结果。[本轮切换证据](../../evidence/p1-dsh-cli.md#2026-12-07-真实-dsh-web-切换到本机-docker-社区栈) · [设置实现](../../../plugins/dsh-plugin/src/settings.ts) · [Host 路由](../../../plugins/dsh-plugin/src/routes.ts)

## 1. 现状与问题

| 本次遇到的障碍 | 实际处理 | 需要的句柄能力 |
| --- | --- | --- |
| 插件配置只在 profile 的 `cordis.patch.yml`，没有 CLI，正常入口是面板设置表单 | 通过 owner-only `settings` 路由读写，并保留修订号防止覆盖并发编辑 | `settings.read` / `settings.write`，带修订冲突和字段级报错 |
| `/api/dsh-commons/*` 只接受 DSH owner 会话，本地脚本匿名访问返回 401 | 从 DSH 凭证库的浏览器签名密钥临时签出 owner cookie | owner 作用域的本地 IPC/CLI，不把 cookie 或密钥交给模型与日志 |
| 节点签名密钥在容器卷，插件需要宿主上的文件路径 | 从 `node-data` 卷导出到 `~/.dsh/dsh-commons-node-key.json`（0600） | `node.connect`：校验密钥、推导 `nodeId`、探测节点身份后再提交 |
| 管理令牌只能写进 DSH 凭证库，不能写到项目 `.env` | 经插件 `secrets` 路由写入 `DSH_COMMONS_ADMIN_TOKEN` | `admin-token.set` / `clear`，只回配置状态，不回令牌 |
| 社区登录是 WebAuthn 设备流，普通人要打开站点验证页 | 用持久化虚拟通行密钥在无浏览器环境完成设备授权 | `sign-in.start` / `complete`：返回短码与验证地址，由调用方在可信页面完成证明 |
| 站点、会话和运营令牌分散在 `dsh-commons-community.json` 与 `DSH_COMMONS_IM_*` 凭证 | 一次性脚本按命名规则写入并等待插件热加载 | `site.list` / `site.forget` / `community.status`，不暴露原始凭证 |
| 创建社区、频道或公告需要再次 step-up，脚本无法替用户持有运营凭证 | 本轮只完成读取和成员写入，运营 step-up 留给用户在面板完成 | `operator.step-up` 的显式交接，UI 模式可发起，headless 模式只能提示或使用已授权会话 |

## 2. 目标与非目标

**目标。** 在 `plugins/dsh-plugin` 内注册一个常驻控制工具，暂名 `commons_control`。它用同一个操作注册表管理查询、配置、节点、凭证、社区登录与样板数据，并让 `ui` 与 `headless` 两种模式返回同一份业务结果。首批消费者是 DSH 会话中的 AI、插件面板和本地验证脚本。

**非目标。** 不绕过 DSH 的 owner 鉴权，不直接改数据库，不把节点私钥或站点令牌回传给模型，不做通用 shell，也不把社区运营权限降级为无确认的自动化。

## 3. 两种响应模式

| 模式 | 调用方 | 返回 | 确认与可见性 | 适用 |
| --- | --- | --- | --- | --- |
| `ui` | 面板或会话中的 AI | 结构化操作卡：动作、目标、影响、当前值、修订号、确认/取消 | 写入类动作必须在卡片确认后执行，面板立即刷新并保留操作回执 | 用户在场时开站、换节点、登录社区、建样板社区 |
| `headless` | 本地 CLI、验证脚本、受信 agent | 纯 JSON 结果；错误为稳定 `ErrorCode` | 只允许 owner 本机调用；破坏性动作要求显式 `confirm: true`，并按动作记录审计 | 自动化切换、CI 实机验证、批量诊断 |

两种模式共用参数校验、权限判定、幂等键和结果投影。差别只在结果呈现与确认方式，不能出现“UI 能改、headless 不能改”或相反的语义分叉。

## 4. 控制面

| 动作 | 输入要点 | 成功结果 | 风险 |
| --- | --- | --- | --- |
| `status.read` | 无 | 节点身份、在线状态、管理凭证状态、社区站点与选项 | 只读 |
| `settings.read` / `settings.write` | 完整配置、当前修订号 | 新配置与修订号 | 中：身份或端点变更需要确认 |
| `node.connect` | endpoint、keyFile、别名 | 探测到的 `nodeId`、名称、在线状态 | 中：换钥会改变本机签名主体 |
| `admin-token.set` / `clear` | 令牌值或清除标记 | 是否已配置及来源，不返回令牌 | 中 |
| `site.list` / `site.forget` | 站点 origin | 已保存站点、会话、成员社区摘要 | 中：忘记站点会清除本地会话 |
| `sign-in.start` / `complete` | origin、模式、短码 | 验证地址、短码、登录账号摘要 | 中：设备授权可被拒绝或过期 |
| `operator.step-up` | origin、模式 | 运营凭证有效期与可见范围 | 高：只在 UI 确认后进入 |
| `package.bootstrap` / `community.seed` | 账号、包名、社区标题、房间 | 包、社区、房间的引用 | 中：重复调用必须幂等 |
| `diagnostics` | 无 | 最近失败、配置来源、可选脱敏日志 | 只读 |

工具返回的资源引用沿用面板现有的不透明引用，不新增可猜测的站内 ID。只读动作可以直接执行；写入动作必须带修订号或幂等键，且不能把成功回执当成业务终态，仍需按现有回读规则确认。

## 5. 安全与审计

- 工具只在 DSH owner 作用域注册。`headless` 入口使用本机 Unix socket 或 DSH CLI 转发的 owner 凭证，不监听公网端口。
- 令牌、私钥、邀请原文和恢复码永不进入工具输出、日志或模型上下文；`keyFile` 只返回路径与校验结果。
- UI 模式复用 DSH 交互卡或面板确认框，卡片写明目标站点、账号和影响。headless 模式对破坏性动作要求显式确认，并记录调用者、动作、目标、修订号和结果。
- 运营 step-up 不由工具代持。UI 模式发起站点验证页，headless 模式仅返回待完成状态或使用仍在有效期内的运营凭证。
- 所有动作写入有界审计，不含正文和秘密；失败返回可执行的下一步，例如检查密钥路径、重新登录站点或确认节点可达。

## 6. 验收

1. 在空配置的隔离 DSH profile 上，仅通过 `headless` 句柄完成：读取状态、连接本机 Docker 节点、写入管理令牌、登录部署站、开样板社区并发送一条消息；再通过插件状态读回相同数据。
2. 在真实 DSH Web 面板用 `ui` 模式完成同类操作，确认卡片、取消路径、修订冲突和刷新后状态。两种模式对同一操作得到相同业务结果。
3. 错误路径覆盖：节点不可达、密钥不匹配、站点短码过期、运营权限不足、凭证库只读、修订号陈旧。输出不得包含秘密。
4. 新增行为带离线可重复测试；真实宿主与 Docker 栈的复验写入 evidence，未执行项留在缺口清单。完成后更新本计划状态，补验收链接并归档。

## 7. 实施顺序

1. 定义操作契约、权限分级、错误码与审计字段，补 schema 和单元测试。
2. 实现 `headless` 核心与本地入口，在本机 Docker 栈上复跑本轮切换和种子步骤。
3. 实现 `ui` 模式卡片与面板刷新，覆盖确认、取消、冲突和秘密脱敏。
4. 在真实 DSH Web 与隔离 profile 各跑一次验收，补证据、关闭缺口并归档本计划。
