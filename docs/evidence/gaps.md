---
title: 未实现与未验证清单
type: evidence
status: current
audience: [contributor, agent, operator]
owner: cyrene
verified: 2026-12-10
applies_to: 当前 main
---

# 未实现与未验证清单

R4 的落点：文档里每条"已实现"都要有证据指针；拿不出证据的写"未实现"，并登记到这里。这是活清单——关闭一项就删行，把关闭证据追加到对应的验证文档，本表不留历史（历史见 git）。

历史快照仍在 [evidence/p0-verification.md](p0-verification.md) §5（P0 未执行项）与 §8（P1 MVP 执行边界）；本表是"今天还缺什么"的唯一入口。

## 1. 验证缺口（代码有，环境没跑）

| 项 | 原因 | 当前证据 |
| --- | --- | --- |
| 旧能力目录发布到真实 Synapse | P0 目录发布由 Matrix HTTP 测试端覆盖 | P1 社区 AS 另有真实 Synapse 验证。[兼容性说明](../reference/compatibility.md) · [P1 社区后端验证](p1-community-backend.md) |
| 多副本 worker 运行与 PostgreSQL 集群负载 | 验收用单个节点进程和池内多连接，覆盖邀请名额和慢速间隔 | [P1 社区后端验证](p1-community-backend.md) |
| `pnpm db:up` 的旧单服务清单启动 | 本机 5432 已有 PostgreSQL，旧清单通过 Compose 配置校验 | 社区部署单独启动了 PostgreSQL 18。[P1 社区后端验证](p1-community-backend.md) |
| GitHub Actions CI 实跑 | 本轮在本机执行 CI 门禁，远端 workflow 待触发 | [CI 配置](../../.github/workflows/ci.yml) |
| 其他非 DeepSeek 模型协议的会话内工具变更 | 本轮已验证本机 OpenAI Chat Completions | [P1 DSH CLI 验收](p1-dsh-cli.md) |
| DSH Desktop 中按 `params.target` 打开 peer 目标面板 | 桌面内置入口只开本机目录；该入口需页面内调用右栏导航 API，本轮未在 Desktop 重驱 | CLI 已验该 API 行为。[P1 DSH CLI 验收](p1-dsh-cli.md) · [P1 DSH Desktop 验收](p1-dsh-desktop.md) |
| 图形 DSH Desktop profile 的零配置首屏、设置页与重启加载 | 已在 Web 宿主验证零配置首屏及设置页样式与保存回读，既有桌面 profile 的窗口内复验待补 | [Web 首屏与设置实测](p1-dsh-cli.md#2026-11-24-零配置首屏与运行时设置) · [设置页实测](p1-im-ui.md#27-2026-12-09--我的设置页) · [历史 Desktop 验收](p1-dsh-desktop.md) |
| 图形 DSH Desktop 中的响应式分栏、浮动底栏、导航选中态与 Host 通知 | 已用 DSH Web 验证右栏尺寸切换、面板顶距、导航选中态和 Host 故障通知，原生窗口复验待补 | [响应式分栏实测](p1-im-ui.md#16-2026-11-27--响应式导航和分栏) · [Host 通知实测](p1-im-ui.md#17-2026-11-27--host-通知与社区空态) · [导航选中态实测](p1-im-ui.md#18-2026-12-08--面板顶距与导航选中态) · [聊天第二侧栏实测](p1-im-ui.md#20-2026-12-09--聊天第二侧栏选中态) |
| 图形 DSH Desktop 的多节点管理 | 新版节点列表、授权隔离和新宿主进程读回已在 DSH Web 的隔离 profile 实测，桌面窗口验收待补 | [多节点管理实测](p1-im-ui.md#19-2026-12-08--多节点管理) · [面板回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) |
| 图形 DSH Desktop 的节点运维设置、版本检测与凭证恢复 | DSH Web 已验证领取、设置、旧版本置灰及升级恢复，以及令牌轮换后重试和更换，原生窗口复验待补 | [设置验收](p1-im-ui.md#31-2026-12-10--节点运维设置) · [版本检测验收](p1-im-ui.md#32-2026-12-10--节点服务端版本检测) · [凭证恢复验收](p1-im-ui.md#33-2026-12-10--节点管理凭证恢复) |
| 图形 DSH Desktop 的混排草稿、系统剪贴板与麦克风 | 已在 DSH Web 与 Chromium 验证文件剪切粘贴和延迟上传，仍需在原生窗口核对操作系统剪贴板历史及物理麦克风授权 | [浮动输入栏与媒体草稿实测](p1-im-ui.md#25-2026-12-09--浮动输入栏与媒体草稿) |
| 图形 DSH Desktop 的群组消息首屏与虚拟滚动 | DSH Web 已验证切群首帧、长群翻页和返回最新。原生窗口需用两个有历史的群组复验切换及变高消息翻页后的定位 | [群组消息首屏实测](p1-im-ui.md#24-2026-12-09--群组消息首屏) · [群聊虚拟滚动实测](p1-im-ui.md#26-2026-12-09--群聊历史虚拟滚动) |
| 图形 DSH Desktop 的聊天发现入口和社区状态标签 | DSH Web 已验证空态按钮、菜单入口及社区行间距和状态，桌面窗口复验待补 | [聊天发现实测](p1-im-ui.md#22-2026-12-09--聊天发现入口) · [社区行实测](p1-im-ui.md#23-2026-12-09--社区行间距和连接状态) |
| DSH Web / Desktop 的面板对比度、强制颜色与读屏任务走查 | 独立预览已覆盖明暗配色、键盘和模拟强制颜色。DSH Web 实测明暗主题的底栏及邀请页按钮。图形 Desktop、宿主可写设置、讲述人或 NVDA 的复验待执行 | [P0 复验](p1-im-ui.md#13-面板-p0-交互复验) · [预览与插件产物对照](p1-im-ui.md#15-2026-11-27--预览与插件产物对照) · [实施与验收](../plans/panel-ux-accessibility.md) |
| 图形 DSH Desktop 的导航过渡与系统减少动态效果 | 独立预览和 DSH Web 已通过键盘切换、焦点及减少动态效果回归，原生窗口和系统偏好复验待补 | [导航切换验收](p1-im-ui.md#28-2026-12-10--导航切换过渡) |
| 图形 DSH Desktop 的社区控制面板 | DSH Web 已使用隔离站点验收。原生窗口需用已加入两个社区、可管理其中一个的账号复验快捷入口布局、逐会话静音和批量已读 | [社区控制面板验收](p1-im-ui.md#29-2026-12-10--社区控制面板) |
| 图形 DSH Desktop 的社区运营授权 | DSH Web 已连接隔离 Docker 节点验证 root 自动授权和按成员授权，原生窗口待复验 | [root 自动授权验收](p1-im-ui.md#35-2026-12-10--root-管理员自动取得社区运营权限) · [按成员授权验收](p1-im-ui.md#34-2026-12-10--社区运营授权) |
| 预览页点击后在真实编辑器窗口打开并定位光标（WSL → Windows IDE） | 无头环境无法观察 GUI；只验证到 `launch-ide` 的 spawn 参数与 `CODE_EDITOR` 解析 | [p0-verification.md](p0-verification.md) §10 |
| DSH Desktop 社区面板与 Synapse 联合首发验收 | 运行中的 DSH Web 已接本机 Docker Synapse/PostgreSQL 社区栈并可读写（2026-12-07）。Desktop 图形客户端与生产环境的同一套联测待跑 | [真实 DSH Web 切换](p1-dsh-cli.md#2026-12-07-真实-dsh-web-切换到本机-docker-社区栈) · [服务包验收](../plans/p1-service-package.md) |
| 真实 DSH 账号的浏览器通行密钥与运营验证 | 隔离 DSH Web 与真实社区栈已用虚拟通行密钥完成登录、运营验证和写入。用实际账号从浏览器登记设备通行密钥并完成同一流程待补 | [AI 控制验收](p1-dsh-cli.md#2026-12-09--统一-ai-控制句柄) |
| 云厂商 S3 与托管 Matrix 验收 | 本地验收使用 Synapse 和独立 S3 兼容端点，云账号环境待补 | [S3 和 Matrix 外接方式](../guides/community-docker.md) |
| 首次安装引导的真实宿主与新手走查 | DSH Web 已走通练习并核对进度路由和帮助入口重跑。两端的真实社区加入与开站、图形 Desktop 引导、宿主主题、读屏和非开发者试用待补 | [Web Host 复验](p1-dsh-cli.md#2026-11-24-首次安装引导-host-复验) · [帮助入口复验](p1-dsh-cli.md#2026-11-25-帮助入口复验) · [计划验收](../plans/first-run-onboarding.md#排期与验收) |

## 2. 待定与待实施的功能范围

| 项 | 风险 | 建议 / 去向 |
| --- | --- | --- |
| 请求体加密 | 目标节点需要读取 provider 输入，当前传输保护由 TLS 提供 | 若需隔离目标节点与 provider，先确定新的密钥与执行边界。[调用契约](../../specs/001-cross-node-invocation/spec.md) |
| Matrix E2EE、原生客户端与已有房间接管 | 社区端口支持 AS 创建的受管明文房间 | [站内身份与房间映射](../adr/0006-community-service-identity-and-rooms.md) |
| 自动节点发现、多 IM 适配、Workflow | 早期联邦协作设想，超出首个治理样例的范围 | [早期调用范围](../../specs/001-cross-node-invocation/spec.md#6-非目标p0) · [当前路线图](../../README.zh.md#路线图) |
| 贴纸、联系人卡、跨安装偏好同步 | 富内容扩展依赖素材和联系人可见性契约。当前草稿、收藏、文件夹和界面偏好按 DSH profile 保存 | [服务包设计](../plans/p1-service-package.md) §7 · [社区 Host 验收](p1-community-backend.md#2026-11-24) |
| 通知发送、在线状态与账号隐私设置 | 真实面板提供消息摘要开关与站点账号管理。在线状态、社区通知与隐私操作需要相应的数据源和服务语义 | [个人页](../../plugins/dsh-plugin/src/client/im/profile-screen.tsx) · [服务包设计](../plans/p1-service-package.md) §7 |
| 面板 P1 表单与浮层交互 | 共用字段校验、表单反馈、剩余控件交互态及媒体浮层焦点待实施 | [字段实测基线](p1-im-ui.md#12-面板交互与对比度基线) · [分批交付计划](../plans/panel-ux-accessibility.md) |

## 3. 口径

- 本表里的项**不得**在别处写成"已实现"或"已验证"；需要提及时就写"未验证"并链回这里。
- 环境缺失导致的缺口（Docker / Synapse / DSH 宿主）必须在验证文档里同时留下执行条件，便于换机器复跑。
- 关闭一项时，先补测试或验证记录，再删本表行；顺序反了就等于用文档冒充证据。
