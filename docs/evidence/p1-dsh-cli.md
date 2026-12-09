---
title: P1 DSH CLI 验收记录
type: evidence
status: current
audience: [contributor, operator, agent]
owner: cyrene
verified: 2026-12-09
applies_to: DSH 0.2.2-rc.5，Windows PowerShell 的 web 与 headless profile
---

# P1 DSH CLI 验收记录（2026-11-24）

在 Windows PowerShell 中运行已安装的 `dsh` 0.2.2-rc.5，用隔离的 `DSH_HOME` 分别链接仓库构建后的插件到 `web` 和 `headless` profile。Web 验收使用 `dsh --profile web --no-open` 启动的真实页面和无头 Chrome 157.0.8103.79。节点 A、B 各自使用独立的 PGlite 数据库和测试密钥，经 loopback HTTP 处理真实目录与签名调用。会话用本机 OpenAI Chat Completions 测试端返回确定性的工具请求，DSH agent 负责真实的工具注册、执行和结果投影。 [插件安装与配置](../guides/dsh-plugin.md) · [节点测试入口](../../apps/node-server/src/testing/node-harness.ts)

## P1-08 宿主面板与会话工具

- 未配置时，从右侧栏指引打开 Commons，看到 `COMMONS_PLUGIN_KEY_UNAVAILABLE` 和配置提示。配置后会话头按钮打开本机目录。按 DSH 右栏导航 API 指定 `params.target = 'b'` 后显示 peer 的已验证目录。传未知别名或从会话头重新打开会回到本机目录。能力频道显示 manifest 权限范围及数量。真实 Host 缺省 `community` 时显示社区空态。 [右栏接线](../../plugins/dsh-plugin/src/client/index.tsx) · [渲染回归](../../plugins/dsh-plugin/src/client/im/capability-screens.spec.ts)
- 实际拖动侧栏从 604 到 299 CSS px，将 Commons 标签拖出形成 380 CSS px 浮动栏，再收回到侧栏，保持 peer 目录。实际切换宿主浅色、深色和英文、简体中文。检查面板横向尺寸、宿主颜色 token、底栏、目录和详情。 [断点](../../plugins/dsh-plugin/src/client/layout.ts)
- 新会话发送给模型的 Commons 工具只有 `commons_catalog`。工具返回两节点共三条测试能力。经频道操作启用 `b/echo.echo@1.0.0` 后，下一轮请求带 `message` 字段的 manifest schema，工具实际执行并回显文本。第二个会话保持空的已启用工具列表。停用后原会话下一轮工具声明回到 `commons_catalog`。另用 `dsh --profile headless --json` 对相同测试节点运行了目录工具。 [Host 工具注册](../../plugins/dsh-plugin/src/index.ts) · [工具构造](../../packages/dsh-adapter/src/tool.ts)

## P1-09 真实 Host 路由

| 路径 | 结果 |
| --- | --- |
| `status` | 匿名请求返回 401。owner 会话读取配置状态与本机、peer 的健康信息。 |
| `catalog` | 本机目录 1 条、peer 目录 2 条，签名校验通过。单个 manifest 返回稳定工具名及输入 schema。 |
| `invoke` | 面板和 PowerShell 请求均走真实 Host 签名调用，返回 echo 输出。无授权返回 `NO_GRANT`，本机自调用返回 `COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE`。 |
| `tools` | 会话列表、显式启停和独立会话隔离通过。对无 live agent 的会话启用返回 `COMMONS_PLUGIN_SESSION_NOT_LIVE`。 |
| `secrets`、`admin` | 临时管理凭证写入、配置状态读取和清除通过。持有凭证时可读 peers、grants 和 audit，清除后管理请求返回 403。响应中未发现测试 token 或私钥。 |

浏览器记录的 Commons 请求均走同源 `/api/dsh-commons/*`，未直连测试节点。走查未出现未捕获的浏览器异常。 [Host 路由实现](../../plugins/dsh-plugin/src/routes.ts) · [插件自动 e2e](../../tests/e2e/dsh-plugin.spec.ts)

## 仓库门禁

`pnpm verify` 通过，包含 413 项单元、19 项契约、37 项集成和 90 项 e2e 测试。`pnpm test:coverage` 的 559 项测试通过，全仓行覆盖率 91.49%。`pnpm docs:check --strict` 和 `pnpm docs:config:check` 通过。 [CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 复跑与边界

复跑时，用局部 profile 配置指向带可调用能力和授权的本机双节点，按插件指南安装 bundle。使用真实节点返回目录，与提供确定性工具请求的本机模型端配合，可以离线复验会话工具注册和调用。Windows Desktop profile 已在 [P1 DSH Desktop 验收](p1-dsh-desktop.md) 单独复验；带真实社区房间数据的交互仍登记在缺口清单。 [插件指南](../guides/dsh-plugin.md) · [缺口清单](gaps.md)

## 2026-11-24 社区运行时复验

使用本机 DSH Desktop 0.2.2-rc.3 随附的 CLI 启动独立 `web` profile。插件通过 `link:` 安装仓库产物，`DSH_HOME` 指向仓库忽略的独立目录。社区节点使用 PGlite、本机 HTTP 后端和虚拟通行密钥。运行时台账保存在本机 `.data/commons-live-profile/evidence/`。

同源桥的匿名请求返回 401。owner 会话只需社区配置即可读到空快照。实测完成短码注册、运营验证、建群、消息读回、分片上传和字节下载。状态载荷只给出短码和经授权的数据。冷启动重读房间和消息，再次运营需要重新验证。 [Host 桥](../../plugins/dsh-plugin/src/routes.ts) · [Host 端到端用例](../../tests/e2e/community-host.spec.ts)

第二套独立 Web profile 导入站点地址，使用同一通行密钥登录已有账号并读回历史。撤销第二套会话后，第一套仍能读取房间。 [发现与加入归档](../plans/archive/p1.1-community-discovery-and-join.md)

在隔离 Edge 浏览器里用本地模型端创建 DSH 会话，从真实界面打开 Commons 右栏，进入测试群并读到冷启动前发送的文字和附件行。未捕获异常计数为零，截图位于本机 `.data/commons-live-profile/evidence/browser-group.png`。 [客户端产物契约](../../plugins/dsh-plugin/src/client.contract.spec.ts)

打包 CLI 的 Web 宿主与图形面板已完成上述检查。Desktop 图形界面和同一配置下的真实 Synapse 联合发布验收依赖相应环境。 [实机边界](gaps.md)

## 2026-11-24 插件 MVP 面板复验

在 Windows 上用 DSH 安装包自带的 CLI 启动独立 Web profile，加载本次构建的 `client.js`。社区节点使用 PGlite 和本机 Matrix、S3 HTTP 测试端。Edge 无头走查使用虚拟通行密钥和浏览器测试麦克风。复跑可按上节准备本地站点，为同一群加入第二个账号，并在浏览器进程启用 `--use-fake-device-for-media-stream` 和 `--use-fake-ui-for-media-stream`。 [插件指南](../guides/dsh-plugin.md) · [Host 验收用例](../../tests/e2e/community-host.spec.ts)

- 从「成员」打开第二个账号的资料，确认共同群组与真实成员数，进入群组读到已发送的消息。 [成员页](../../plugins/dsh-plugin/src/client/im/members-screen.tsx) · [资料页](../../plugins/dsh-plugin/src/client/im/profile-screen.tsx)
- 在群内搜索较早的消息并定位，切回最新后进入群资料的文件页，再返回群组，确认继续显示最新历史。 [房内历史](../../plugins/dsh-plugin/src/client/im/chat-screen.tsx) · [房间信息](../../plugins/dsh-plugin/src/client/im/info-screen.tsx)
- 用浏览器测试麦克风录制、发送并读回语音。消息显示原生音频控件，同源下载返回有效的 WAV 文件。浏览器未捕获异常计数为零。 [录音实现](../../plugins/dsh-plugin/src/client/im/composer/recording.ts) · [附件控件](../../plugins/dsh-plugin/src/client/im/chat/attachment.tsx)

Host 端到端回归另验名录按房间成员资格去重、离开后停止返回资料、房内按附件名查找、跨房锚点被拒、收藏附件下载在原历史清空后被拒，以及包所属人仍可回查删房审计。Desktop 图形客户端与生产 Synapse、PostgreSQL 的联合验收仍在首发计划中。 [Host 用例](../../tests/e2e/community-host.spec.ts) · [缺口清单](gaps.md)

本机用 Node 26.12.0 和 pnpm 10.34.9 通过格式检查、类型感知 Lint、构建、文档门禁和配置参考检查。`pnpm test:coverage` 的 57 个测试文件、572 项测试全部通过，整仓行覆盖率为 90.41%。 [CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 2026-11-24 零配置首屏与运行时设置

在 Windows 使用 DSH Desktop 0.2.2-rc.3 随附的 CLI，新建独立 `web` profile，只链接仓库构建出的 Commons 插件。清除进程的 `DSH_KEY_FILE`、`DSH_PRIVATE_KEY_JWK` 和管理令牌后启动，用 Edge 打开真实宿主页面。[安装方法](../guides/dsh-plugin.md#1-安装)

- 右栏直接显示「加入第一个社区」，可从「我的 → 插件设置」进入表单。宿主「插件 → DSH Commons」加载同一表单，从界面切换社区开关并保存后，同源 Host 路由反映新值。界面走查期间未捕获渲染异常。[设置入口](../../plugins/dsh-plugin/src/client/index.tsx) · [首屏回归](../../plugins/dsh-plugin/src/client/im/capability-screens.spec.ts)
- 注入格式错误的内联 JWK 后，社区快照和设置路由仍可用。在设置接口选用有效的测试密钥文件后，同一宿主进程报告正确的节点身份。再次提交旧修订号得到 409，改用不存在的文件得到密钥错误，随后读回的修订号和有效身份均与失败前一致。[Host 设置](../../plugins/dsh-plugin/src/settings.ts) · [路由回归](../../tests/e2e/dsh-plugin.spec.ts)
- 匿名访问设置返回 401。重启这套独立 profile 并清除测试环境变量后，节点身份和保存的签名主体可读回。图形 Desktop profile 的冷启动范围见缺口清单。[密钥解析](../../packages/dsh-adapter/src/config.ts) · [缺口清单](gaps.md)
- 用损坏的文件启动后，原地修复密钥，保留原路径再次保存，同一进程恢复原节点身份。离线回归另验并发保存时只注册一次目录工具。[Host 恢复逻辑](../../plugins/dsh-plugin/src/index.ts) · [恢复回归](../../tests/e2e/dsh-plugin.spec.ts)

本轮通过 `pnpm verify`、预览构建、严格文档检查和配置参考检查。覆盖率运行通过 58 个文件的全部 585 项测试，整仓行覆盖率为 90.52%。[CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 2026-11-24 首次安装引导 Host 复验

用 Windows 上 DSH Desktop 0.2.2-rc.1 随附的 CLI 启动独立 `web` profile，通过 `link:` 装载这次构建的插件。匿名写进度返回 401。宿主 owner 会话可写入枚举检查点，带额外字段的请求返回 400。页面刷新后，两端读取的检查点一致。可复跑的用例使用临时 profile。[Host 回归](../../tests/e2e/first-run-onboarding.spec.ts)

在 Commons 右栏走完一轮练习后，Host 写入完成检查点。后续自动复跑时，宿主的「Get started」账号和模型设置弹层影响进入右栏。真实站点加入、同机开站和图形 Desktop 继续登记在缺口清单。[浏览器产物回归](p1-im-ui.md#14-首次安装引导回归) · [缺口清单](gaps.md)

## 2026-11-25 帮助入口复验

用 DSH Desktop 0.2.2-rc.1 随附的 CLI 启动隔离的 `web` profile，通过 `link:` 加载本次构建的插件。在 Chromium 中打开实际右栏，从「我的 → 帮助 → 新手引导」用键盘进入练习，输入索引地址后退出。焦点回到入口，再次进入时地址框为空。浏览器产物回归另验练习回复前退出、开站表单清理和取消待完成的状态查询。[插件安装](../guides/dsh-plugin.md#1-安装) · [浏览器产物回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs)

## 2026-12-07 真实 DSH Web 切换到本机 Docker 社区栈

运行中的 DSH Web（源码 checkout `~/codes/deepseek-harness`，profile `web`，`127.0.0.1:3080`）原先指向旧双节点 A/B（18181/18182），两个节点均已离线，管理令牌也未配置。本次把插件切换到 2026-12-07 部署的 WSL 原生 Docker 社区栈，节点与社区同源于 `http://localhost:18090`。[部署验证](p1-community-backend.md#2026-12-07) · [部署指南](../guides/community-docker.md)

| 检查 | 实际结果 | 方式 |
| --- | --- | --- |
| 节点身份 | `nodeId=dsh:VEtSwp-i0Hed160QU9cDofB-eHPfaPLRRUNwQy02HfQ`，`online=true` | 从 `node-data` 卷导出 JWK 到 `~/.dsh/dsh-commons-node-key.json`（0600），经 settings 路由提交 `node.endpoint=http://127.0.0.1:18090` 并清空旧 peer |
| 管理令牌 | `admin.tokenConfigured=true` | 经 secrets 路由写入 DSH 凭证库，令牌未写入项目文件 |
| 社区站点 | `http://localhost:18090` 已登录，账号 `2df58a39-...`，显示名 Cyrene | 插件真实设备授权流程；本机无头环境使用 0600 的持久化虚拟通行密钥完成 WebAuthn 证明 |
| 社区内容 | 社区「DSH Commons 社区」，公告频道与闲聊群均可读；一条经插件 Host 发出的消息在站点和面板快照读回 | `community` 快照中的 `communities`、`chats`、`messages` |
| 插件配置 | `peers=[]`，社区允许两个 loopback origin | `cordis.patch.yml` 由设置接口原子更新，旧注释同步更新 |

运营 step-up 未完成：虚拟通行密钥只用于本机无头授权，不能代替用户在浏览器里登记真实通行密钥或确认运营凭证。真实账号的浏览器通行密钥与运营验证仍在缺口清单。[缺口清单](gaps.md) · [统一 AI 控制句柄计划](../plans/archive/ai-control-handle.md)

## 2026-12-09 · 统一 AI 控制句柄

Windows DSH Web 0.2.2-rc.5 用隔离 profile 装载打包插件。CLI 经 Windows 本机 IPC 读取状态和设置、写配置并回读新修订号。旧修订号被拒绝。真实 DSH 凭证库写入、读取配置状态和清除临时管理凭证通过，工具响应、状态及宿主日志中未出现该凭证。另在 WSL Ubuntu 用 Node 26.13.1 检查 Unix socket 请求、权限及卸载清理。 [本机 CLI](../../plugins/dsh-plugin/src/cli/control.ts) · [IPC 回归](../../plugins/dsh-plugin/src/control-ipc.spec.ts)

真实 DSH 会话使用本机测试模型调用 `commons_control`，读回与 CLI 相同的修订号，再提出清除凭证的操作。认证 owner 可在控制页取消，匿名读取请求收到 401。用 Edge 打开打包面板，确认设置卡后实际完成 Loader 热重载并保留回执。密码框写入的测试凭证只回读配置状态。离线浏览器回归另验键盘确认与取消、过期修订冲突及令牌脱敏。 [面板回归](../../plugins/dsh-plugin/tests/browser/control.spec.mjs) · [宿主回归](../../tests/e2e/dsh-plugin.spec.ts)

另用空白 Windows DSH Web profile 接入重建的 WSL Docker 社区栈。通过 CLI 校验节点密钥、写入设置和管理凭证，登录时用虚拟通行密钥完成所属站的真实 WebAuthn 挑战。以同一操作 ID 重查登录，在验证仍待确认时得到交接信息，通过后回读站内账号。用相同 ID 重试开包，得到同一服务包引用。站点拒绝未验证运营权限时的样板创建。随后通过 DSH Web owner 确认入口开始运营验证，完成站点验证后用 CLI 回读权限，创建样板社区和群组。重试同一创建请求所得引用一致，DSH Host 读回真实 Synapse 群组内的一条预期消息。Web owner 也确认开了另一个样板服务包，其引用可从 CLI 回读。 [社区回归](../../tests/e2e/community-host.spec.ts) · [Docker 记录](p1-community-backend.md#2026-12-09--管理员开包-api)

在相同站点复测跨入口重试。待确认时，本机 CLI 使用相同 ID 请求开包被拒绝。owner 确认后，CLI 使用相同 ID 和输入读回相同的服务包引用。用相同 ID 修改输入被拒绝，站点只新增一个同名服务包。 [控制回归](../../plugins/dsh-plugin/src/control.spec.ts)

格式检查、类型感知 Lint、工作区构建、严格文档检查和配置参考检查通过。Vitest 覆盖率运行通过 647 项用例，行覆盖率 90.30%。Chromium 通过 48 项预览用例及 6 项引导用例。 [CI 配置](../../.github/workflows/ci.yml)
