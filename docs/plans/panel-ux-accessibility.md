---
title: DSH 面板 UI 优化方案
type: plan
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-24
applies_to: DSH 右侧面板、插件设置及社区设备验证入口
---

# DSH 面板 UI 优化方案

优先解决两件会直接阻碍操作的事。浅色主题中，鼠标移到「发送请求」或选中的「全部聊天」上，白字与底色的对比度从 **4.88:1 降到 1.12:1**。用键盘关闭「更多」菜单，焦点会落到页面根部，用户得重新寻找入口。首批修复以这两条路径作为回归用例。[独立预览实测与复现步骤](../evidence/p1-im-ui.md#12-面板交互与对比度基线)

方案覆盖「成员 / 聊天 / 我的」、会话编辑器、社区发现与运营、能力调用与管理，以及「我的 → 插件设置」和 DSH 原生插件设置两个入口。社区登录跳出的设备验证页也纳入表单走查。两种面板样式共用验收标准，宿主头部入口在侧栏关闭时也要可用。[面板入口](../../plugins/dsh-plugin/src/client/index.tsx) · [会话头部入口](../../plugins/dsh-plugin/src/client/components/header-action.tsx) · [设备验证页](../../apps/node-server/src/community/browser.ts)

## 交付顺序

按一名开发者、可使用 DSH Web 与 Desktop 复验估算，自开工起约两个工作周。每批交付时复跑前一批的用例。

| 顺序 | 首批落点 | 交付条件 |
| --- | --- | --- |
| P0 · 第 1–2 天 | 聊天筛选、调用主按钮、搜索提示、焦点环、「更多」操作菜单 | 明暗两套主题通过下表阈值。键盘可打开、遍历、关闭菜单并回到原按钮 |
| P1 · 第 3–6 天 | 先改共用字段，再迁移设置、调用、发现与运营表单。同步补齐按钮、开关、列表行的交互态 | 两个设置入口行为一致。填错能定位和修正，重复点击只产生一次写入，失败后能继续编辑 |
| P1 · 第 7–8 天 | 底部导航、列表与详情之间的前进/返回、操作菜单及媒体浮层 | 方向与焦点一致，快速往返和开启减少动态效果均可完成同一任务 |
| 验收 · 第 9–10 天 | 离线浏览器回归、Windows 高对比度与读屏、真实 DSH Web / Desktop | 提交逐项结果、剩余缺口和修复前后数据。宿主复验完成后归档 |

P0 已完成独立预览复验。[对比度实测与键盘回归](../evidence/p1-im-ui.md#13-面板-p0-交互复验)

## 配色与交互态

在 `.dshc-root` 定义普通表面、次级文本、实心操作、选中、危险和焦点所需的语义色对，值来自宿主 `--dsw-*`。UnoCSS 快捷类和 `dshc-im-*` 规则都读取这些色对，使独立设置页也能解析。首改 `.dshc-u-btn-primary:hover` 和 `.dshc-im-chip--on:hover` 的前景与背景，再验证按下、聚焦时的组合。[UnoCSS 配置](../../plugins/dsh-plugin/uno.config.mjs) · [IM 基础样式](../../plugins/dsh-plugin/src/client/im/styles/base.ts) · [面板样式入口](../../plugins/dsh-plugin/src/client/styles.ts)

| 对象 | 设计与验收值 |
| --- | --- |
| 正文、标签、占位符、说明、报错、徽标数字 | 每种可用状态与实际底色至少 **4.5:1**。大字达到 18pt 或粗体 14pt 时可用 **3:1**。搜索提示改用宿主次级文字色，在浅色预览中试配可从 **3.59:1 提高到 7.62:1** |
| 主按钮、已选标签、自己的消息气泡 | 给默认、悬停、按下分别选定完整色对。暗色预览的默认白字/蓝底只有 **3.66:1**。品牌填色无法承载小字时可用宿主主文字色作实底、基础背景色作字色，强调色用于标记 |
| 输入框边界、必要图标、选中标记、焦点环 | 用于识别控件或状态的信息与相邻底色至少 **3:1**。焦点环项目目标为连续 2 CSS px，检查白底、卡片、选中底和裁切容器。搜索框与编辑器使用外框焦点时也须可见 |
| 危险操作、禁用、只读 | 危险操作写清动作和对象，错误配文字或图标。禁用有明确原因，原因文字达到 **4.5:1**。WCAG 对非活动控件本身豁免。只读值仍要可读，普通文本应可选择复制 |
| 头像、渐变媒体、透明叠层 | 载荷继续提供内容色。把有意义的首字母、字幕、播放键或计数置于可控底板上，测量含透明度的最终颜色。在 Windows 强制颜色下实际查看选中标记与焦点轮廓 |

按 WCAG 2.2 AA 检查文本和非文本对比。用浏览器最终计算色沿透明祖先合成背景，遇到媒体或渐变时检查文字背后最弱的区域。用未舍入值判定是否通过。预览和宿主主题分别取样。[色对试配记录](../evidence/p1-im-ui.md#12-面板交互与对比度基线) · [文字对比](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [非文字对比](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

| 控件 | 需要显式处理的交互 |
| --- | --- |
| 主次按钮、危险按钮、图标按钮、列表行 | 默认、悬停、按下、键盘焦点、禁用、处理中。按下有即时反馈，禁用或处理中停止悬停强化和重复触发。键盘聚焦列表行时可找到「更多」，触屏有同等入口 |
| 标签、筛选、开关、复选框 | 选中叠加悬停或焦点时仍保留选中形状。用勾、下划线或滑块位置区分状态。切换型按钮暴露完整的 `aria-pressed` 真/假，开关与复选框暴露 `aria-checked` |
| 文本、密码、数字、下拉、多行、搜索 | 覆盖空值、已填、聚焦、无效、只读与禁用。错误边界可以和焦点环同时显示。检查原生下拉菜单、自动填充和清除按钮的文字和底色，尤其是系统为浅色而宿主为深色的组合 |

## 表单 UX

保留能力面板的 `Field` 与 IM 的 `TextField`、`SelectField` 两组现有入口，为它们补同一套字段语义。标签、说明、错误分别有稳定 ID，同一页多个面板也能正确关联。原生控件接收 `id`、`required`、`aria-describedby`、`aria-invalid` 以及适用的类型、范围与输入模式。占位符给示例，输入后仍能看到字段名称、单位和要求。[能力表单组件](../../plugins/dsh-plugin/src/client/components/primitives.tsx) · [IM 表单组件](../../plugins/dsh-plugin/src/client/im/primitives.tsx)

首次输入时显示格式提示。离开已编辑字段或提交时校验，修正后及时清掉旧错误。提交失败时展开含错的折叠区，聚焦首个错误字段，行内说明原因和改法。跨字段或服务错误显示在表单附近，保留稳定错误码与重试入口。请求期间按钮显示“正在保存…”，表单标记 `aria-busy` 并防止重复提交。成功用一个 `role="status"` 通知，阻断错误只播报一次。普通草稿在失败后保留，令牌与恢复码仅在当前操作中使用。[错误识别](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html) · [状态消息](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

| 落地流程 | 具体行为与回归用例 |
| --- | --- |
| 插件设置与节点管理 | 两个入口共用字段规则。超时等数字显示单位和 schema 范围。在高级设置填入越界值后保存，焦点回到该字段。只读 profile 显示原因。遇修订冲突保留普通输入，让用户选择重新读取。增删 peer 后焦点落到新增行或相邻行。[设置表单](../../plugins/dsh-plugin/src/client/components/plugin-settings.tsx) · [配置约束](../../packages/dsh-adapter/src/config.ts) · [管理表单](../../plugins/dsh-plugin/src/client/components/admin.tsx) |
| 运行能力 | 原生字段和 JSON 两种输入模式各自保留本次编辑。隐藏字段退出校验。输入 `{` 后提交，焦点回到 JSON 输入框，读出“JSON 格式有误，请检查括号和引号”。修正后可直接重试。远端拒绝、离线与本地格式错误分别给出下一步。[调用表单](../../plugins/dsh-plugin/src/client/components/invoke.tsx) |
| 发现、加入、创建与运营 | 域名、邀请链接和索引使用各自的格式说明。输入无效邀请时在字段旁说明需要 HTTPS。创建页标明必填名称和长度，将页头提交按钮关联到原生表单，单行 Enter 和点击走同一提交路径，多行可换行。权限不足、命令处理中、写入成功但回读失败分别提供原因和操作，最后一种复用现有的重新读取逻辑。[发现表单](../../plugins/dsh-plugin/src/client/im/discovery-screen.tsx) · [创建表单](../../plugins/dsh-plugin/src/client/im/create-screen.tsx) · [运营页](../../plugins/dsh-plugin/src/client/im/ops/screen.tsx) · [回执与回读](../../plugins/dsh-plugin/src/client/im/use-commands.ts) |
| 消息编辑器与设备验证 | 编辑器的中文输入法选词、Shift+Enter 换行、Enter 发送分别验证。发送失败保留草稿，上传与重试反馈关联到编辑区。站点设备页用原生标签说明短码和恢复码用途，核对后将焦点引到确认操作，成功时说明如何返回 DSH。[编辑器](../../plugins/dsh-plugin/src/client/im/composer.tsx) · [站点设备表单](../../apps/node-server/src/community/browser.ts) |

## 键盘、读屏与窄面板

- 底部「成员 / 聊天 / 我的」沿用导航与 `aria-current="page"`。页内切换内容面板的 `ChipTabs` 建立 tab 和 tabpanel 关联，方向键移动、Home/End 到首尾、Tab 离开整组。「全部聊天」等互斥筛选项采用有名称的原生单选组，保留胶囊外观，用方向键切换并在原列表显示结果。[导航壳](../../plugins/dsh-plugin/src/client/im/app.tsx) · [文件夹筛选](../../plugins/dsh-plugin/src/client/im/chats/folder-bar.tsx) · [WAI 标签页模式](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
- 操作菜单和媒体浮层打开时，将焦点放到首个安全操作或标题。声明为模态时，Tab/Shift+Tab 在内部循环，背景退出焦点和读屏顺序。Esc 只处理焦点所在面板的最上层。媒体菜单打开时第一次 Esc 关闭菜单并返回「更多」，再按 Esc 才关闭查看器并返回原图。如果操作进入新页或删除了触发按钮，则聚焦新标题或相邻项。与宿主其他面板可同时操作的浮层使用非模态语义。[操作菜单](../../plugins/dsh-plugin/src/client/im/app.tsx) · [媒体查看器](../../plugins/dsh-plugin/src/client/im/media-viewer.tsx) · [WAI 对话框模式](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
- 页面标题能通过读屏标题导航找到。纯图标操作提供当前语言的名称，包括搜索的返回和清除。装饰图标从读屏树隐藏。骨架、加载结果和错误各只播报一次，用户需要采取行动的反馈留在相关区域。[共用标题与搜索框](../../plugins/dsh-plugin/src/client/im/primitives.tsx) · [骨架屏](../../plugins/dsh-plugin/src/client/components/skeleton.tsx)
- 触达目标至少 24×24 CSS px，密集区域按 WCAG 的间距等例外逐项核对。返回、发送、关闭优先给到 44×44。220px 时控件允许换行或纵向排列，长地址和错误可折行。检查 200% 字号及 320 CSS px 等效宽度的重排，底栏、输入区与浮层不遮住当前焦点或提交按钮。[布局断点](../../plugins/dsh-plugin/src/client/layout.ts) · [目标尺寸](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) · [重排](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) · [焦点可见范围](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)
- 列表用标题、摘要、时间的顺序表达主次。标题可截断，关键错误、必填提示和下一步操作可换行。搜索无结果时保留关键词并提供清除入口，首次加入时提供发现入口，离线时给出重试，等待回读时保留现有内容与滚动位置。[聊天列表](../../plugins/dsh-plugin/src/client/im/chats-screen.tsx) · [搜索页](../../plugins/dsh-plugin/src/client/im/search-screen.tsx)

## 面板切换动效

在 `ImApp` 渲染当前 `screen` 的位置增加内容容器，从现有 `push / back / replace / reset` 区分导航意图。只给新内容做入场，底部导航、全局反馈和浮层保持各自的生命周期。路由身份包含实际实体或设置页，输入、状态回读及重复选择当前页均不触发入场。[导航栈与屏幕渲染](../../plugins/dsh-plugin/src/client/im/app.tsx) · [路由定义](../../plugins/dsh-plugin/src/client/im/nav.ts)

| 操作 | 建议动效 | 焦点与状态 |
| --- | --- | --- |
| 同级底部导航 / 替换当前页 | 100–120ms 淡入 | 根导航保留选中按钮焦点。替换为另一流程步骤时聚焦新标题 |
| 列表进入详情 / 返回列表 | 前进从右侧 8–12px 入场，140–180ms。返回从左侧入场，120–150ms | 前进聚焦标题或该任务的输入框。返回恢复原列表滚动位置和触发项。保留会话草稿与搜索命中锚点 |
| 操作菜单 / 媒体浮层 | 复用已有约 160ms 的上移与淡入。关闭即交还交互 | 菜单与页面过渡交接时只有一个可操作内容层，播报和按钮事件各发生一次 |
| 系统启用减少动态效果 | 页面与浮层直接显示终态，骨架使用静态形状 | 焦点和业务提交均即时完成，适用于所有导航路径 |

动效仅使用 `opacity` 和 `transform`，样式沿用 `dshc-im-*` 动画名与现有的减少动态效果规则。业务完成和焦点移动独立于 `animationend`。连续快速前进、返回、切换三次后，应只有最后一页可点击和朗读，状态刷新不会重挂载当前表单。[现有浮层动效](../../plugins/dsh-plugin/src/client/im/styles/shell.ts) · [减少动态效果规则](../../plugins/dsh-plugin/src/client/styles.ts)

导航内容入场与返回位置恢复已通过独立预览回归，DSH Web 右栏已复验动画与焦点。[导航切换验收](../evidence/p1-im-ui.md#28-2026-12-10--导航切换过渡)

## 测试与完成条件

| 验证层 | 执行方式与通过条件 |
| --- | --- |
| 离线浏览器回归 | 用 Playwright 加载本地构建的独立预览，模拟服务数据，经产品入口触发各状态。明暗主题逐一断言默认、悬停、按下、键盘焦点和选中叠加时的最终色对。检查字段名称、错误关联、写入次数、浮层焦点往返和快速导航。并排面板中按 Esc 只影响当前面板。对动效跑默认和减少动态效果两组用例。图片或渐变叠字留人工取样。[复现基线](../evidence/p1-im-ui.md#12-面板交互与对比度基线) |
| 场景与布局 | 常规用 390px 走完整路径，220 / 300 / 480 / 720px 覆盖其余宽度档，1200px 看展开态。中英文、明暗各走主流程。用 `ready`、`discovery`、`operator/nonoperator` 检查操作与权限，用 `slow/skeleton/error/offline` 检查反馈，用 `empty/nocommunity/unconfigured` 检查恢复入口。只读预览覆盖设置的展示，可写、修订冲突用隔离的可写 Host profile 验证。[预览场景](../../plugins/dsh-plugin/src/client/preview/scenarios.ts) · [预览与启动方式](../guides/dsh-plugin.md) |
| 宿主与辅助技术 | 分别在 DSH Web、Desktop 检查浅色/深色及两个设置入口，记录版本和实际色值。用键盘和 Windows 讲述人或 NVDA 完成「发现入口 → 填错 → 修正」「更多 → 取消 → 原按钮」「能力调用 → 结果」。记录焦点顺序、听到的名称/错误，并复验 Windows 强制颜色和减少动态效果。可重复的缺陷附场景、画幅、语言及步骤。[宿主验证记录](../evidence/p1-dsh-desktop.md) · [Web 验证记录](../evidence/p1-dsh-cli.md) |
| 仓库门禁与归档 | 保持 UnoCSS 作用域，重新生成并提交样式产物。宽度规则集中在容器查询层，调试场景留在预览层。右栏由 `target` 定位，缺少 `StatusPayload.community` 时能访问能力平面与社区空态。按 CI 完成格式、Lint、构建、测试和严格文档检查。验收结果写入现有证据记录，关闭对应缺口，同一变更将本计划移入归档并更新入口。[客户端契约](../../plugins/dsh-plugin/src/client.contract.spec.ts) · [IM 样式测试](../../plugins/dsh-plugin/src/client/im/styles/im-css.spec.ts) · [响应式样式](../../plugins/dsh-plugin/src/client/responsive.ts) · [CI](../../.github/workflows/ci.yml) · [缺口清单](../evidence/gaps.md) |
