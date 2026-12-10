---
title: 社区 IM UI 验证记录（P1 MVP）
type: evidence
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-12-09
applies_to: 当前 main
---

# 社区 IM UI 验证记录（P1 MVP，2026-11-20）

P1 MVP 把右侧面板从「能力目录 + 简单会话」推进为一个**社区型 IM 客户端**：数据全部 mock，不新增 Host 路由，能力平面与 IM 面共用一个壳。本文记录这次交付**实际执行过**的验证；没执行的部分在 [gaps.md](gaps.md) 里。

## 1. 范围与结构

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 数据模型 / 纯逻辑 | `plugins/dsh-plugin/src/client/im/{types,actions,reducer,model}.ts` | 会话、消息、社区、故事、通话、文件夹、设置；reducer 全本地、无后端 |
| 壳与导航 | `im/app.tsx`、`im/nav.ts`、`im/context.ts`、`im/primitives.tsx` | 四根导航（联系人 / 通话 / 聊天 / 我的）、导航栈、sheet/toast/媒体/故事/通话浮层 |
| 屏幕 | `im/{chats,chat,info,profile,community,contacts,calls,search,settings,create}-screen.tsx`、`im/composer.tsx`、`im/{story,media}-viewer.tsx`、`im/call-overlay.tsx` | 列表、会话、信息页、资料、社区、搜索、设置、创建、浮层 |
| 能力频道 | `im/capability-screens.tsx` | 已验证目录作为只读频道；manifest 信息与启用/停用在「功能」tab；工具/调用/管理在「我的 → Commons」 |
| 样式层 | `im/styles/*`（`IM_CSS` → `PANEL_CSS`） | 手写 `dshc-im-*` 层，全选择器限定在 IM 根类，颜色只用宿主 token（内容色除外） |
| 数据契约 | `StatusPayload.community`（`ImBootstrap`） | Host 载荷里的可选字段；MVP 只有预览 mock transport 返回 |
| mock | `src/client/mock/community.ts`、`community-messages.ts`、`fixtures.ts` | 16 用户 / 14 会话 / 153 条消息 / 2 社区 / 3 故事 / 6 通话 / 5 文件夹；`nocommunity` 场景验证退化 |

产品组件不 import `mock/` 或 `preview/`；`client.js` 不含 mock 数据（由客户端契约测试断言）。

## 2. 验证环境

- WSL2 Ubuntu，Node 26.7.0，pnpm 10.34.9。
- `pnpm --filter @dsh-commons/dsh-plugin dev:ui`（Vite 8，`127.0.0.1:4173`）。
- Chromium 154（Playwright 1.63 headless），面板画幅通过预览页 URL 参数设定；驱动脚本在 `/tmp`（临时脚本，不在仓库）。
- 截图环境额外注入了一份 Noto Color Emoji 作为**截图字体回退**（WSL 未安装 emoji 字体，产品与 `client.js` 不含该注入）。因此截图里的 emoji 比未装字体的机器完整，这只是截图环境差异。

## 3. 命令与门禁

```bash
pnpm --filter @dsh-commons/dsh-plugin dev:ui     # 预览服务
pnpm test                                        # unit：数据/交互语义 + 契约
pnpm test:contract && pnpm test:integration && pnpm test:e2e
pnpm build                                       # client.js + preview.js
pnpm lint && pnpm fmt:check && pnpm docs:check
```

## 4. 结果

### 4.1 场景（8/8）

| 场景 | 结果 |
| --- | --- |
| `ready` | 社区 IM 完整渲染：10 个会话行、3 条故事、2 条能力频道；0 console error |
| `nocommunity` | 只剩 2 条能力频道行与空社区列表，不崩溃；0 console error |
| `empty` | 空态出现；0 console error |
| `unconfigured` | 配置引导横幅，不渲染 IM 壳；0 console error |
| `error` | `status` 500 → 错误块；0 console error |
| `skeleton` | 骨架屏常驻（19 个骨架节点）；0 console error |
| `offline` | IM 壳正常，peer 离线由目录/调用路径呈现；0 console error |
| `slow` | 2.4s 内骨架，之后正常；0 console error |

### 4.2 交互闭环（0 console error / pageerror）

- 四根导航切换；11 条设置入口打开；10 个设置子页逐一打开/返回。
- 会话：发文本、回复、反应、投票（含 quiz 改投）、编辑、删除（二次确认）、转发、多选、置顶/取消、频道只读提示。
- 输入区：附件 sheet 7 项、表情/贴纸/GIF 面板、投票创建、麦克风录制与发送、Enter 发送/Shift+Enter 换行。
- 搜索：全局搜索命中「彩排」并跳转带 messageId 的会话；会话内搜索与高亮跳转。
- 浮层：媒体查看器、故事查看器（进度/切换/关闭）、全屏通话浮层（挂断后落通话记录）、FAB 新建 sheet。
- 社区：社区页加入/退出、关联会话跳转、成员列表、管理入口；聊天列表社区行展开/收起。
- 能力频道：只读频道页与「功能」tab、启用/停用、工具/调用/管理入口可达。
- 归档页、文件夹筛选、未读/静音/草稿/送达勾、暗色主题逐屏核对。

### 4.3 响应式

画幅 220 / 300 / 390 / 480 / 720 / 1000（另做 1200 审计），明暗主题各测一遍：

- 布局溢出审计（排除横向滚动容器与装饰性故事环）**0 项**；文档级横向滚动 **false**。
- mini（220px）：底栏退化为纯图标（文字进入无障碍树）、故事条横向滚动、社区行不再挤压标题。
- wide / expanded：列表与聊天内容居中限宽、底栏为居中胶囊、媒体网格增加一列。

### 4.4 单元 / 契约 / 构建

| 门禁 | 结果 |
| --- | --- |
| `plugins/dsh-plugin/src/client/im/model.spec.ts` | 18 项通过 |
| `plugins/dsh-plugin/src/client/im/reducer.spec.ts` | 22 项通过 |
| `plugins/dsh-plugin/src/client/im/styles/im-css.spec.ts` | 5 项通过（作用域 / 无 `:root` / 无视口媒体查询 / 动画前缀） |
| 客户端契约测试 `src/client.contract.spec.ts` | 21 项通过（产物形态、注册面、IM 层、mock/preview 隔离） |
| 其余既有单测（layout / responsive / scenarios / api 等） | 通过 |
| `tsc -p tsconfig.client.json` / `build-css` / `build-client` / `build:preview` | 通过 |
| `oxlint --type-aware` / `oxfmt --check` | 0 error / 0 warning、格式通过 |
| `client.js` | 经典脚本产物，外部依赖只有 `react` 与 `react/jsx-runtime` |

## 5. 边界（未验证 / 不在 MVP）

- **真实 DSH 宿主体内**的社区 IM 视觉与交互未验证（需要装好 DSH profile，属 P1-08）；预览页不等同实机。
- 真实 Host 尚未返回 `StatusPayload.community`，所以 DSH 内实际看到的是 `nocommunity` 退化形态；Host 接线待补。
- IM 后端 / Matrix 消息同步未实现：发送、反应、投票、静音、归档、通话记录只改面板内存，刷新即丢失。
- 能力频道的「历史消息」来自已验证目录的 manifest 文本，不是真实频道消息。
- 截图使用注入的 emoji 字体（仅截图环境）；未在该环境下重新验证无 emoji 字体时的降级观感。

当时的截图保存在本机预览产物目录 `plugins/dsh-plugin/preview/`，文件名如下。

- `im-ready-zh.png`、`im-chat-zh.png`
- `im-info-zh.png`、`im-community-zh.png`
- `im-contacts-zh.png`、`im-settings-zh.png`
- `im-media-zh.png`、`im-story-zh.png`、`im-dark-zh.png`

复跑：`pnpm --filter @dsh-commons/dsh-plugin dev:ui`，打开 `http://127.0.0.1:4173/?scene=ready&theme=dark&lang=zh&frame=390&height=844`，按 [guides/dsh-plugin.md](../guides/dsh-plugin.md) §0 的场景与交互说明逐项点。

## 6. 2026-11-23 · MVP 界面修订验收

本轮验收覆盖社区、会话与成员（A）以及频道运营（B）。社区列表从社区实体生成，成员名录与共同会话从有效成员关系计算。频道的共享写入、个人会话操作和运营审计由同一份预览内存状态提供。 [列表选择器](../../plugins/dsh-plugin/src/client/im/chats/rows.ts) · [成员与回读测试](../../plugins/dsh-plugin/src/client/im/model.spec.ts) · [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts)

Playwright 用 Chromium 打开独立预览产物。在 `ready`、`nocommunity`、`skeleton`、`slow`、`empty`、`error`、`offline`、`unconfigured`、`operator`、`nonoperator` 十个场景中，分别检查 220、480、1200px 三档画幅、明暗主题和中英文，共 120 个组合。检查了画幅尺寸、底栏或场景预期的占位和错误形态。浏览器控制台错误和未处理异常均为 0。

- A 的走查覆盖两个种子社区、空社区的打开与展开、群组、频道和未读筛选、独立群组的创建、发言、编辑、转发至收藏夹、成员资料中的共同群组和频道以及故事浏览。`nocommunity` 可进入能力频道和 Commons 节点，社区显示空态。
- B 的走查从「我的 → Commons → 频道运营」建频道，挂入社区、加成员、发公告、置顶并共享归档。在归档中读到公告和频道署名，房间审计显示该流程的 6 条成功记录。通过会话开关重新挂载面板后仍可读回，重置 mock 后恢复种子。另检查了 220px 暗色中文的运营表单。
- 在 `operator` 的求助答疑群和 `nonoperator` 的综合讨论群，信息页、置顶条、更多菜单及多选删除按本会话角色显示操作。普通成员可清空自己的视图。共用同一 mock 实例的两个身份读回公告与置顶，成员的个人清空保留他人的历史，权限拒绝保持状态和成功审计原样。 [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts)
- 在 Vite 预览中，公告提交成功后模拟一次状态读取失败。使用「重新读取社区数据」只发送一次读取请求，公告和审计各一条，成员能读到正文和频道署名。
- 在 Vite 预览中让第一次状态读取晚于第二次返回，面板保留第二次结果。在发送请求尚未返回时切换到 `nonoperator`，上一场景的消息和反馈均未出现在新场景。

| 门禁 | 实际结果 |
| --- | --- |
| `pnpm fmt:check`、`pnpm lint`、`pnpm docs:check --strict`、`pnpm docs:config:check` | 通过 |
| `pnpm build`、`pnpm --filter @dsh-commons/dsh-plugin build:preview` | 通过，重建经典脚本和独立预览 |
| `pnpm test` | 394 项通过，含客户端产物隔离、IM 样式、列表、reducer、权限与审计 |
| `pnpm test:contract`、`pnpm test:integration`、`pnpm test:e2e` | 分别 19、30、89 项通过 |

运行环境为 Node.js 26.7.0、pnpm 10.34.9、PGlite 与本机 Matrix HTTP stub。预览复跑入口和角色场景见插件指南。真实 Host 和 Matrix 接线对应里程碑 C。 [插件指南](../guides/dsh-plugin.md) · [缺口清单](gaps.md) · [MVP 界面修改计划](../plans/archive/p1-mvp-ui-revision.md)

## 7. 2026-11-23 · 社区详情导航复验

- Playwright 在 1200px 英文预览中从社区详情进入「频道运营」，核对当前社区的授权会话、创建时预选社区、删除后返回运营列表，以及 Commons 设置页的入口调整。
- 在 220px 中文预览中，普通成员滚动到底部可退出社区，并可再次加入。在 390px 英文预览中，新社区的所有者可进入空运营列表并新建会话。
- 构建、预览构建、格式、Lint 和严格文档检查通过，395 项单元测试通过。选择器与 transport 用例覆盖分社区的权限和授权删除审计。 [选择器测试](../../plugins/dsh-plugin/src/client/im/model.spec.ts) · [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts)

## 8. 2026-11-23 · P1.1 社区发现与加入独立预览

`discovery` 场景从没有社区、来源和创建权限的新人开始。从聊天页进入「加入第一个社区」，可按域名查看公开目录、粘贴邀请查看名片，以及预览并订阅多个静态索引。候选和来源按可选的 `StatusPayload.community.discovery` 投影，聊天列表按当前会话读回的成员关系展示社区。左侧的两份 DSH 会话绑定同一预览账号。 [场景与复跑入口](../guides/dsh-plugin.md) · [数据模型](../../plugins/dsh-plugin/src/client/im/discovery.ts)

- 用 Playwright Chromium 打开独立构建产物。390px 浅色中文完成域名浏览、邀请预览、注册与加入，并切换到公司 DSH 按域名登录原账号，从聊天页读回观星小组。加入后的社区显示欢迎频道，私密观测计划仍不可见。
- 在 220px 深色英文、480px 深色中文和 1200px 浅色英文走查来源预览、同地址合并、来源筛选、标签搜索、合法别名合并、身份不符拒绝、刷新超时、合法空清单和移除来源。`nocommunity` 在 220px 深色英文显示 Host 社区服务缺省提示，仍可打开能力频道。上述走查的控制台错误、未处理异常和外部 HTTP 请求均为 0。
- 内存 transport 用例验证最后一个名额只能兑换一次、重提同一个加入请求、状态回读和独立房间授权。还验证了过期与撤销邀请、不可核验地址、站点离线、坏 JSON、未知索引版本、缓存读回时的 24 小时有效期以及订阅隔离。 [发现与加入 transport 测试](../../plugins/dsh-plugin/src/client/mock/discovery-transport.spec.ts)
- `pnpm verify` 通过，含 401 项单元测试、19 项契约测试、30 项 PGlite 集成测试和 89 项 e2e 测试。独立预览构建通过。客户端产物检查含场景控件、样例站点、索引和邀请凭据隔离。 [客户端产物测试](../../plugins/dsh-plugin/src/client.contract.spec.ts)

本轮的站点身份校验、账号登录和邀请兑换在共享内存中模拟。真实节点和 Host 验证条件见缺口清单。 [P1.1 改进计划](../plans/archive/p1.1-community-discovery-and-join.md) · [缺口清单](gaps.md)

## 9. 2026-11-23 · 「我的」与 Commons 操作页

- Playwright Chromium 打开独立预览，在 390px 浅色中文画幅编辑公开资料，验证资料卡片的入口与旧设置和故事入口的移除。在「账号」用示例图缩放预览裁剪，检查通行密钥的创建和恢复界面及三个提供方。实际文件上传与密钥操作待接线。 [账号页](../../plugins/dsh-plugin/src/client/im/settings/account.tsx) · [缺口清单](gaps.md)
- 同一场景验证会话工具停用和重新启用，使用普通字段和 JSON 调用能力，并检查无授权、非法 JSON、远程节点离线时的提示。保存、确认移除再设置预览令牌，回到节点管理验证新增和撤销授权，查看信任节点、调用记录和发布表单。 [Commons 入口](../../plugins/dsh-plugin/src/client/im/capability-screens.tsx)
- 在 220px 深色英文的 `nocommunity` 无会话场景检查「我的」、账号和 Commons 四页，在 1200px 深色英文画幅复验调用表单、关于和语言。上述检查未出现横向溢出、浏览器异常或外部 HTTP 请求。 [预览指南](../guides/dsh-plugin.md)
- `pnpm verify` 通过，含 400 项单元测试、19 项契约测试、30 项 PGlite 集成测试和 89 项 e2e 测试。经典脚本与独立预览均已重建。真实 DSH 宿主验收仍待执行。 [客户端产物测试](../../plugins/dsh-plugin/src/client.contract.spec.ts) · [缺口清单](gaps.md)

## 10. 2026-11-24 · DSH CLI Web 面板

在 PowerShell 启动真实 DSH Web Host，验收能力频道与社区空态、实际侧栏和浮动栏、主题和语言。能力频道列表显示 manifest 的权限数量，详情页保留 manifest 和本会话工具操作。带真实社区房间数据的验收条件见缺口清单。 [P1 DSH CLI 验收](p1-dsh-cli.md) · [缺口清单](gaps.md)

## 11. 2026-11-24 · DSH Desktop 客户端

在运行的 DSH Desktop 0.2.2-rc.3 中安装同一 bundle，用两台真实节点验收右侧面板的入口、未配置/已配置状态、能力频道、管理页与跨节点调用，并检查深色/英文与右栏宽度下的面板。社区面仍只有真实 Host 缺省 `community` 的空态，房间与消息的实机交互依赖服务包 C1–C3 接线。 [P1 DSH Desktop 验收](p1-dsh-desktop.md) · [缺口清单](gaps.md)

## 12. 面板交互与对比度基线

2026-11-24，在提交 `2ca1e77` 上构建独立预览，用 Playwright 驱动 Windows 上的 Edge 158.0.4370.33。复跑时执行 `pnpm --filter @dsh-commons/dsh-plugin preview`，打开 `/?scene=ready&theme=light&lang=en&frame=390&height=844`，第二轮将 `theme` 改为 `dark`。取样范围是 390×844 CSS px 的产品面板。读取浏览器计算的前景色和背景色，沿透明父元素找到实际底色，按 WCAG 相对亮度计算。下表保留两位小数。[预览入口](../guides/dsh-plugin.md) · [预览主题取值](../../plugins/dsh-plugin/preview/index.html) · [对比度计算定义](https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio)

| 路径与状态 | 前景 / 背景 | 对比度 |
| --- | --- | ---: |
| 浅色，聊天页选中的 All chats、运行能力的 Send request，指针移开 | `#ffffff` / `#2f6fd0` | 4.88:1 |
| 浅色，同两处，指针悬停 | `#ffffff` / `#f0f2f6` | **1.12:1** |
| 深色，同两处，指针移开 | `#ffffff` / `#4b86dc` | **3.66:1** |
| 深色，同两处，指针悬停 | `#ffffff` / `#2c313a` | 13.06:1 |
| 浅色，聊天首页搜索入口的提示文字 | `#7b828c` / `#f5f6f8` | **3.59:1** |
| 浅色，聊天页顶部 More 按钮的键盘焦点环 / 环外相邻底色 | `#9fb8d8` / `#ffffff` | **2.03:1** |

在同一预览里临时替换两个元素的样式，验证候选色对。搜索提示使用 `--dsw-alias-label-secondary`，在原底色上分别达到浅色 **7.62:1**、深色 **7.57:1**。悬停的选中标签使用 `--dsw-alias-label-primary` 作实底、`--dsw-alias-bg-base` 作字色，分别达到 **16.71:1** 和 **13.71:1**。试配作用于当次浏览器页面。[IM 默认配色](../../plugins/dsh-plugin/src/client/im/styles/base.ts)

- **筛选与菜单。** 聚焦 All chats 后按 Right，焦点和选中项都停在原位，该组当前声明为 `tablist`。从顶部 More 按 Enter 打开操作菜单，初始焦点在对话框内。在最后一项 Cancel 按 Tab，焦点移出仍打开的对话框。重新聚焦 Cancel 并按 Esc，菜单关闭，`document.activeElement` 为 `body`。[筛选标签](../../plugins/dsh-plugin/src/client/im/primitives.tsx) · [操作菜单](../../plugins/dsh-plugin/src/client/im/app.tsx)
- **字段出错。** 从 My profile → Run a capability，保留默认在线节点，选第一项具体能力。展开 Advanced request options，选择 JSON 输入模式，仅输入左花括号后点击 Send request。页面显示 `INVALID_JSON`，输入框没有 `aria-invalid` 或 `aria-describedby`，焦点也没有返回输入框。[调用表单](../../plugins/dsh-plugin/src/client/components/invoke.tsx) · [字段与错误块](../../plugins/dsh-plugin/src/client/components/primitives.tsx)

上述结果是修复前的独立预览基线。真实宿主、读屏、强制颜色和修复后的复验条件已登记。[实施方案](../plans/panel-ux-accessibility.md) · [缺口清单](gaps.md)

## 13. 面板 P0 交互复验

2026-11-24，Playwright 1.65.1 在 Windows 复跑独立预览。Chromium 159 和 Edge 158.0.4370.33 各通过 6 条用例。回归直接加载本地构建产物，浏览器处于离线模式，服务数据由预览提供。[浏览器用例](../../plugins/dsh-plugin/tests/browser/panel-accessibility.spec.mjs) · [CI](../../.github/workflows/ci.yml)

```bash
pnpm build
pnpm --filter @dsh-commons/dsh-plugin exec playwright install chromium
pnpm --filter @dsh-commons/dsh-plugin test:preview
```

下表取自 Edge 的 390px 英文预览。按实际底色合成透明祖先，断言使用未舍入值，下表保留两位小数。[修复前基线](#12-面板交互与对比度基线)

| 路径与状态 | 浅色 | 深色 |
| --- | ---: | ---: |
| 「发送请求」及选中的「全部聊天」，默认 | 16.71:1 | 13.71:1 |
| 同两处，悬停及叠加键盘焦点 | 14.10:1 | 12.24:1 |
| 同两处，按下 | 11.58:1 | 10.87:1 |
| 搜索入口及搜索、消息编辑器的占位文字，默认 | 7.62:1 | 7.57:1 |
| 搜索入口，悬停 / 按下 | 7.36:1 / 7.06:1 | 6.69:1 / 5.71:1 |
| 「更多」按钮 2 CSS px 键盘焦点环 | 16.71:1 | 13.71:1 |
| 搜索输入和消息编辑器外框 2 CSS px 键盘焦点环 | 15.45:1 | 12.27:1 |

- 220px 中文预览中，方向键切换「全部聊天 / 未读」并更新原列表，横向滚动让焦点环完整可见，Tab 离开整组。清除搜索后焦点回到输入框。[筛选组件](../../plugins/dsh-plugin/src/client/im/chats/folder-bar.tsx) · [搜索控件](../../plugins/dsh-plugin/src/client/im/primitives.tsx)
- 从「更多」按 Enter 打开时，焦点进入首个可用的非危险操作。Tab 和 Shift+Tab 循环，底层导航从 Chromium 可访问性树移除。Esc 和「取消」回到触发按钮，选择「归档聊天」聚焦新页标题。两个并排面板的筛选与 Esc 互相独立。[操作菜单](../../plugins/dsh-plugin/src/client/im/app.tsx)
- 浏览器模拟强制颜色时，选中下划线和焦点环仍可见。模拟减少动态效果时，菜单立即交接焦点。真实 DSH Web / Desktop 主题和 Windows 辅助技术复验待执行。[缺口清单](gaps.md)

## 14. 首次安装引导回归

2026-11-25，运行 `pnpm build` 和 `pnpm --filter @dsh-commons/dsh-plugin test:onboarding`。Chromium 加载发布用的 `client.js`，Host 路由写入临时 profile。6 条用例覆盖中英文、明暗主题、220px 面板、键盘焦点、减少动态效果和断线续练。[产物回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs)

- 完成示例索引订阅、模拟验证、加入社区和群组。公告页无输入框。连点发送只显示一条自己的消息。回复前离开仍处于已入群检查点，重开后可以重新发送。完成时显示小芽的一条回复，并提示真实群消息的可见范围。[练习页](../../plugins/dsh-plugin/src/client/onboarding/practice.tsx)
- 练习期间，浏览器调用的写路由只有引导进度。用例同时监测外部请求和宿主凭证写入，计数均为零。断开浏览器与 Host 的连接后仍可完成练习，界面会提示当前进度无法保存。[产物回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs)
- 验证跳过与刷新、带 `target` 的入口、从「我的」重开、开站演示和外部就绪结果的手动比对。进度文件仅含版本、分支、检查点和跳过标记，两个 profile 独立。真实服务包与节点管理结果使用各自的 Host 回读。[进度回归](../../tests/e2e/first-run-onboarding.spec.ts) · [开站向导](../../plugins/dsh-plugin/src/client/onboarding/hosting.tsx) · [验收缺口](gaps.md)

`pnpm fmt:check`、`pnpm lint`、`pnpm build`、严格文档检查、配置参考检查、6 条独立预览回归和 6 条引导产物回归通过。`pnpm test:coverage` 的 591 项测试全部通过，整仓行覆盖率为 90.62%。[CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 15. 2026-11-27 · 预览与插件产物对照

用 Chromium 在 390px 浅色英文和 220px 深色中文画幅，将同一份社区载荷送入独立预览和通过 DSH 模块加载协议注册的 `client.js`。对照聊天列表、操作面板、会话、编辑器、附件面板和个人页的相对位置、尺寸、颜色、字体及键盘焦点。常用预览场景也通过分页路由读取真实结构的历史和成员数据，可用本地文件走完分片上传和读回。 [产物对照用例](../../plugins/dsh-plugin/tests/browser/panel-parity.spec.mjs) · [预览契约用例](../../plugins/dsh-plugin/src/client/mock/im-preview.spec.ts)

在 Windows 安装包附带的 DSH Web 0.2.2-rc.1 中，用隔离 profile 从右栏打开插件。575×922 CSS px 下，底栏浅色为 `#f5f6f7`，深色为 `#212123`，选中项在两种主题中均呈蓝色。邀请填写页的蓝色按钮与白色文字约为 5.39:1。两种主题下 Commons 状态路由均返回 200，浏览器无未捕获异常。图形 Desktop 与生产社区环境的联合复验仍待执行。 [主题映射](../../plugins/dsh-plugin/src/client/styles.ts) · [缺口清单](gaps.md)

## 16. 2026-11-27 · 响应式导航和分栏

Chromium 通过 DSH 模块加载协议挂载构建后的 `client.js`。500 CSS px 时，底栏悬浮在全高滚动区域上，最后一条设置仍可点击。500.5 CSS px 时，面板切为三栏，可在聊天和成员功能中保留左侧列表并打开右侧内容，也可在个人菜单中打开设置。跨过断点再返回后，原会话与输入草稿仍在。鼠标拖动、方向键及 Home / End 均可调整中栏宽度，覆盖 144 CSS px 下限、半宽上限和 320 CSS px 上限。 [产物回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs) · [容器查询与分栏尺寸](../../plugins/dsh-plugin/src/client/responsive.ts)

在 Windows 安装包附带的 DSH Web 0.2.2-rc.1 中，用隔离 profile 从「右侧栏 → 新建标签 → Commons」加载与仓库相同的构建产物。面板为 719×962 CSS px 时，拖动分隔条可将中栏加宽到 320 CSS px。拖动宿主右栏手柄缩到 459×962 CSS px，底栏悬浮，滚动区延伸至面板底部。从「我的」打开「关于」再拉宽，右侧保留「关于」，中栏恢复为个人菜单并保留宽度。真实 Commons 状态路由返回 200，浏览器无未捕获异常。 [宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [缺口清单](gaps.md)

构建、格式、Lint、文档和配置参考检查通过。Chromium 通过 11 项预览及 6 项引导测试。端到端测试以 `--maxWorkers=2` 重跑通过，同样并发下 `pnpm test:coverage` 的 594 项测试通过，行覆盖率为 90.62%。 [CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 17. 2026-11-27 · Host 通知与社区空态

在 DSH Web 独立 profile 中加载构建后的插件，关闭社区服务，将本机节点指向未监听的回环地址。575 CSS px 面板顶部出现一条同宽提示。点开可分别查看社区服务缺失与目录连接失败的处理步骤，展开技术详情可见 `PEER_UNREACHABLE`。重试后宿主再次请求目录，插件设置可从通知直接打开。关闭顶部提示后，「聊天 → 更多 → 通知面板」仍能查看这两项故障。聊天列表的「去发现」可打开发现页。 [宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [通知面板实现](../../plugins/dsh-plugin/src/client/im/host-notifications.tsx)

Chromium 产物回归在 220 和 760 CSS px 下测量顶部提示与面板的边界。用例还验证故障恢复后通知消失、同一故障再次发生时重新提示。列表回归覆盖一个站点离线而另一个站点有群组、文件夹筛选后无匹配项及只有收藏夹的情况。 [产物回归](../../plugins/dsh-plugin/tests/browser/host-notifications.spec.mjs) · [聊天列表测试](../../plugins/dsh-plugin/src/client/im/capability-screens.spec.ts) · [通知聚合测试](../../plugins/dsh-plugin/src/client/im/host-notices.spec.ts)

## 18. 2026-12-08 · 面板顶距与导航选中态

在真实 DSH Web 的隔离 profile 中，从右侧栏打开 Commons → 我的 → 节点管理。将面板调到 1040 CSS px、中栏调到 320 CSS px 后，宿主标签栏底部与面板内容之间相距 8 CSS px，面板底部仍与宿主对齐。「我的」按钮的图标和文字共享选中背景，「节点管理」的标题、说明和箭头所在的整行也同时高亮。 [主导航样式](../../plugins/dsh-plugin/src/client/im/styles/shell.ts) · [个人菜单样式](../../plugins/dsh-plugin/src/client/im/styles/settings.ts)

Chromium 产物回归覆盖 390 与 760 CSS px 宽的主导航，还验证了宽布局中从「聊天文件夹」进入「新建文件夹」后保留高亮、逐级返回首页后清除高亮。 [导航回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs)

## 19. 2026-12-08 · 多节点管理

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中启用节点管理，保留空的本机签名身份和本机凭证。从「我的 → 节点管理」添加两台使用不同管理令牌的 PGlite 节点。无效凭证返回 401，表单保留在当前页。选中 Beta 创建一条授权，改名为「Beta 运维」后切回 Alpha，Alpha 仍只显示原有授权。直接读取两台节点确认新增授权只存在于 Beta。使用同一临时 profile 启动新的 DSH Web 宿主进程后，两条连接的名称和地址仍在，Beta 可用已保存的凭证读取该授权。[面板回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) · [令牌与 IAM 双节点回归](../../tests/e2e/managed-nodes.spec.ts) · [安装与配置](../guides/dsh-plugin.md)

## 20. 2026-12-09 · 聊天第二侧栏选中态

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中加载重建的插件，用社区测试数据在 809 CSS px 宽的面板中打开社区和子会话。浅色和深色主题下，当前行均显示整行底色、加粗的强调色标题及 `aria-current=page`。切换到子会话时高亮随之移动，从详情页返回聊天列表后清除。Chromium 产物回归也覆盖 760 CSS px 下逐级返回时恢复及清除高亮。[选中样式](../../plugins/dsh-plugin/src/client/im/styles/chats.ts) · [产物回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs) · [Desktop 验证缺口](gaps.md)

## 21. 2026-12-09 · 主要资料和社区资料

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中安装重建的插件，通过虚拟通行密钥登录两个独立的回环 PGlite 社区站点。在 625 CSS px 宽的面板中，从会话头打开 Commons → 我的 → 编辑资料。主要资料显示来源站点。切换站点后，原站点的显示名草稿仍可恢复。保存第二个站点的显示名、裁剪并上传头像后，刷新浏览器仍能读回，来源站点的名称和头像保持原样。 [宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [资料编辑](../../plugins/dsh-plugin/src/client/im/settings/edit-profile.tsx)

Chromium 产物回归覆盖已登录站点筛选、按站点保存、账号页直达资料页，以及 220 CSS px 宽面板中的滚动、搜索、键盘选择和关闭后的焦点恢复。 [产物回归](../../plugins/dsh-plugin/tests/browser/profile-editing.spec.mjs)

## 22. 2026-12-09 · 聊天发现入口

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中链接重建后的插件，从右侧栏打开 Commons。新 profile 的真实状态请求返回 200，聊天列表在剩余空间内水平和垂直居中显示「发现与加入」。该按钮与「更多」菜单中的同名入口均能打开发现页。用已加入社区的测试数据复验时，列表保留社区行并隐藏独立按钮，菜单仍可打开发现页。 [宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [浏览器回归](../../plugins/dsh-plugin/tests/browser/panel-accessibility.spec.mjs) · [成员状态回归](../../plugins/dsh-plugin/src/client/im/capability-screens.spec.ts)

## 23. 2026-12-09 · 社区行间距和连接状态

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中加载插件和测试快照。分栏中选中的社区行高 57 CSS px，四边内距均为 8 CSS px，标题下显示绿色圆点和「在线」。Chromium 产物回归覆盖 220、390、760 CSS px 三档宽度，以及宿主刷新失败时标签转为「状态未知」。[布局回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs) · [状态回归](../../plugins/dsh-plugin/tests/browser/host-notifications.spec.mjs)

在 Host 端到端测试中断开已登录站点的 HTTP 连接，同一有效会话只能读回社区标题、图标颜色和 ID。重新连通后恢复社区和会话。凭据到期、切换账号或移除站点后，Host 清除对应的离线标题。[Host 回归](../../tests/e2e/community-host.spec.ts)

## 24. 2026-12-09 · 群组消息首屏

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中，用两个各有 8 条消息的群组测试往返。宿主列表快照中每群各有 1 条摘要。从另一群返回时，暂缓历史分页响应，连续 8 个绘制帧中，列表都包含原有 8 条气泡，首条气泡透明度为 1，首帧已对齐底部。放行分页响应后第 9 条消息追加到末尾，原有消息顺序保持。[宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [消息分页缓存](../../plugins/dsh-plugin/src/client/im/recent-history.ts)

Chromium 产物回归在历史响应暂停时采样进群首帧，覆盖冷读、预取完成后首次打开及切群重进。缓存落后于列表摘要时，收到新消息后才提交对应的已读回执。宿主返回 403 后再进群，已失效的气泡不会重新出现。[浏览器回归](../../plugins/dsh-plugin/tests/browser/panel-parity.spec.mjs) · [缓存竞态测试](../../plugins/dsh-plugin/src/client/im/recent-history.spec.ts)

## 25. 2026-12-09 · 浮动输入栏与媒体草稿

在隔离的 DSH Web profile 中打开本机 PGlite 社区群组。点击「＋」后输入栏上移，工具区出现在下方。把文件插入两段文字之间，剪切后用 Ctrl+V 粘回，系统剪贴板可读到文件名与携带原件的 HTML。此时没有媒体上传请求。点击发送后观察到初始化、分片 PUT 和完成请求，群内收到一条带正文和附件的消息，下载的 34 字节与原件一致。Chromium 虚拟麦克风录制的 WAV 同样先进入草稿，发送后宿主读回音频并显示播放器。换房后草稿恢复、失败重试及窄屏布局另有离线 Chromium 回归。[输入面板与发送](../../plugins/dsh-plugin/src/client/im/composer.tsx) · [布局回归](../../plugins/dsh-plugin/tests/browser/panel-parity.spec.mjs) · [桌面验证缺口](gaps.md)

在 Chromium 中复制 PNG、JPEG 和 WebP 时，图片应用可读取 PNG，草稿可从剪贴板取回原文件。拒绝剪贴板权限时，剪切会保留原件。键盘删除后撤销可恢复可解码的图片与相邻文字。[输入、剪贴板与录音回归](../../plugins/dsh-plugin/tests/browser/composer.spec.mjs)

## 26. 2026-12-09 · 群聊历史虚拟滚动

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中，向本机 PGlite 社区的一个群发送 255 条不同行数的消息。进群时面板对齐第 255 条。向上滚动连续请求 8 页，每页加载完成时，DOM 中有 11 至 13 个消息气泡。到达第 1 条后，向下滚动可重新读取较新页。点击「跳到最新」回到第 255 条，再发送一条消息，面板保持贴底。[插件安装](../guides/dsh-plugin.md#1-安装) · [虚拟视口](../../plugins/dsh-plugin/src/client/im/chat/virtual-chat-log.tsx)

打开会话的历史窗口最多保留 200 条消息，同时裁剪随消息页读入的用户和投票。反向翻页最多保留 32 个返回游标，超出该范围后仍可直接跳到最新。单测遍历 2,000 条消息检查上限，Chromium 产物测试检查变高消息翻页后的像素位置、返回最新与失败重试。[窗口逻辑与单测](../../plugins/dsh-plugin/src/client/im/history-window.spec.ts) · [产物回归](../../plugins/dsh-plugin/tests/browser/chat-history.spec.mjs)

## 27. 2026-12-09 · 「我的」设置页

在隔离的 DSH Web profile 中打开「我的 → 插件设置」。窗口宽 460 和 1390 CSS px 时，明暗主题下内容区均留出 8 CSS px 顶部间距，首张卡片距标题栏底部 18 CSS px，表单没有横向溢出。修改高级设置的请求超时后，宿主返回保存成功和新的配置修订号。Commons 页和 DSH「插件 → DSH Commons」设置页均读回新值。[插件设置表单](../../plugins/dsh-plugin/src/client/components/plugin-settings.tsx) · [宿主安装步骤](../guides/dsh-plugin.md#1-安装)

Chromium 产物回归逐页检查社区账号和本地账号模式下的设置留白，覆盖键盘切换、折叠字段保存与校验，以及管理令牌单独保存。[设置回归](../../plugins/dsh-plugin/tests/browser/settings.spec.mjs) · [Desktop 验证缺口](gaps.md)

## 28. 2026-12-10 · 导航切换过渡

独立预览在 390 CSS px 验证键盘同级切换和替换淡入 110ms、前进从右侧 10px 入场 160ms、返回从左侧 10px 入场 135ms。连续三次往返时焦点即时更新，返回时恢复列表滚动和原触发项。重复选择当前页和启用减少动态效果时的导航均直接显示终态。1200 CSS px 验证从列表切换详情时只有新详情入场。[浏览器回归](../../plugins/dsh-plugin/tests/browser/panel-navigation.spec.mjs) · [样式实现](../../plugins/dsh-plugin/src/client/im/styles/shell.ts)

会话搜索跳转到命中消息后仍保留草稿，同一会话内回到最新位置保持页面实例。全局搜索进入结果再返回时恢复关键词、筛选和结果按钮焦点。[搜索与草稿回归](../../plugins/dsh-plugin/tests/browser/panel-navigation.spec.mjs) · [导航壳](../../plugins/dsh-plugin/src/client/im/app.tsx)

在 DSH Web 0.2.3-alpha.4 的隔离 profile 中用 Chromium 验证 460 CSS px 右栏。键盘从「聊天」切到「我的」，进入插件设置再返回，记录到相同的方向、时长和焦点。启用减少动态效果后重跑，页面直接显示终态，焦点顺序一致。未捕获的页面错误为零。[宿主安装步骤](../guides/dsh-plugin.md#1-安装) · [Desktop 验证缺口](gaps.md)

## 29. 2026-12-10 · 社区控制面板

在隔离的 DSH Web profile 中安装重建后的插件，连接本机 PGlite 社区站点。从聊天列表打开社区，核对成员目录、邀请、频道运营及创建频道时的社区预选，编辑资料时选中当前社区的站点。切换一个会话的静音后返回再进入，保存值仍在。将本社区两个各有一条未读的会话全部标为已读，另一社区的一条未读保留。[控制面板实现](../../plugins/dsh-plugin/src/client/im/community-screen.tsx) · [宿主安装步骤](../guides/dsh-plugin.md#1-安装)

Chromium 离线回归覆盖快捷入口权限、两列与单行排列、键盘返回焦点、退出确认，以及批量已读和静音的作用范围。[浏览器回归](../../plugins/dsh-plugin/tests/browser/community-dashboard.spec.mjs) · [Desktop 验证缺口](gaps.md)

## 30. 2026-12-10 · 节点 root 管理员领取

Chromium 加载重建的插件产物，用两个真实 Nest 节点分别验证保存连接和领取。仅填名称与地址即可添加节点。粘贴另一个节点的凭证会收到操作提示，改用所选节点的凭证后显示管理员状态。改名与刷新后仍能读回状态，切换到另一个节点会显示自己的领取页面。预览 59 项、首次引导 6 项通过。 [节点管理回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) · [引导回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs) · [Desktop 验证缺口](gaps.md)

在真实 DSH Web 的隔离 profile 中链接重建后的插件，通过右栏添加 WSL Docker 上的独立节点。检查领取页及旧页签的移除，从实际容器日志复制凭证并领取。刷新宿主页后重新打开该节点，面板读回 root 管理员状态。 [安装步骤](../guides/dsh-plugin.md#1-安装) · [部署日志指引](../guides/community-docker.md#领取节点-root-管理员)

## 31. 2026-12-10 · 节点运维设置

在 DSH Web 隔离 profile 中加载重建的客户端，连接 WSL Docker 的独立节点。节点列表显示访客，从部署日志领取 root 后显示管理员，详情标题栏移除插件设置入口。保存节点名称及四项日志和社区参数后，公开描述符读回新名称，节点标识一致。刷新宿主页和重启 Docker 节点后均可读回设置。数据库、Matrix、媒体就绪检查均返回 `ok`，Docker 冒烟脚本通过容器重启回归。 [客户端回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) · [部署步骤](../guides/community-docker.md#本机启动) · [Docker 冒烟](../../tests/support/community-docker-smoke.ts)

离线回归覆盖跨节点权限隔离、配置令牌和 IAM、两个管理员提交同一修订号、上传上限、日志体积与时长和聊天过期清理。浏览器收到并发冲突时保留草稿，管理员可以重新读取当前设置。 [多节点鉴权](../../tests/e2e/managed-nodes.spec.ts) · [节点设置回归](../../tests/e2e/node-root-admin.spec.ts) · [社区留存和上传](../../tests/integration/community.spec.ts) · [日志审计](../../tests/integration/audit.spec.ts) · [Desktop 验证缺口](gaps.md)

## 32. 2026-12-10 · 节点服务端版本检测

真实 DSH Web 连接 WSL Docker 上尚无运维设置接口的旧节点时，详情显示最低版本 `0.1.0`，保存按钮置灰。页面未发出业务设置请求。用新镜像升级同一个节点后，同一 profile 重新检测能打开管理员表单，节点标识一致。新镜像的数据库、Matrix、媒体就绪检查和容器重启冒烟通过。 [部署步骤](../guides/community-docker.md#本机启动) · [Docker 冒烟](../../tests/support/community-docker-smoke.ts)

离线回归覆盖服务端声明、两个旧接口的只读探测、访客凭证隔离、连接错误后的重试，以及重新检测恢复领取和编辑。 [描述符回归](../../tests/e2e/single-node.spec.ts) · [宿主检测回归](../../tests/e2e/managed-node-compatibility.spec.ts) · [浏览器回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) · [Desktop 验证缺口](gaps.md)

## 33. 2026-12-10 · 节点管理凭证恢复

在隔离的 DSH Web profile 加载重建的插件。「我的」里的独立令牌入口已移除，从插件设置写入本机令牌仍可打开节点设置。用相同地址、节点身份和数据库重启 PGlite 节点并更换令牌。用旧凭证保存节点设置时被拒绝，返回列表后可以重试校验。面板拒绝旧令牌并接受新令牌，重新打开设置后保存成功，节点描述符读回新名称。 [插件设置回归](../../plugins/dsh-plugin/tests/browser/settings.spec.mjs) · [Desktop 验证缺口](gaps.md)

离线浏览器回归重启真实远端测试节点以更换令牌，覆盖同一列表中的其他节点继续保持管理员状态、失败的更换保留原连接和凭证，以及恢复后保存节点设置。Host 回归还覆盖本机凭证、IAM 权限和远端连接修订号。 [浏览器回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs) · [Host 回归](../../tests/e2e/managed-nodes.spec.ts)

## 34. 2026-12-10 · 社区运营授权

Chromium 加载重建的插件产物并连接真实 Nest 测试节点。在节点详情搜索社区与已加入的成员，通过账号尾号区分同名成员，取消或确认授权。名单在节点健康状态回读时保留所选社区。成员在确认前离开时授权被拒绝，重新搜索可读回当前名单。在同一服务包的另一社区中，受权人仍按该社区原有权限显示。 [浏览器回归](../../plugins/dsh-plugin/tests/browser/community-operator-grants.spec.mjs) · [Host 回归](../../tests/e2e/community-host.spec.ts)

真实 DSH Web 的隔离 profile 加载该产物，连接 WSL Docker 节点并领取 root。搜索并授权一位在册成员后，面板显示已获授权。该成员通过 Passkey 运营验证后可在所选社区创建邀请，另一个社区的同一动作返回 403。 [操作指南](../guides/dsh-plugin.md#2-配置) · [Docker 验收](p1-community-backend.md#2026-12-10--按成员授予社区运营权限) · [Desktop 验证缺口](gaps.md)

## 35. 2026-12-10 · root 管理员自动取得社区运营权限

真实 DSH Web 的隔离 profile 加载重建的插件产物，连接隔离 Docker 节点并通过节点管理面板领取 root。以已加入社区的普通成员账号登录，邀请接口在完成 Passkey 运营验证前返回 403。验证后，Host 摘要显示可运营社区，服务包创建与房间挂载权限均未授予。Host 创建、重试并列出该邀请。用同一站内账号在另一设备会话验证运营权限时，仍按该账号的普通成员权限判定。 [Host 回归](../../tests/e2e/community-host.spec.ts) · [Docker 验收](p1-community-backend.md#2026-12-10--root-管理员自动取得社区运营权限)

Vitest 的 684 项用例通过，行覆盖率为 90.63%。浏览器首次跑完 62 项预览用例时，既有的批量已读用例超时，单独重跑两次均通过。6 项首次引导用例通过。 [覆盖率配置](../../vitest.config.ts) · [批量已读回归](../../plugins/dsh-plugin/tests/browser/community-dashboard.spec.mjs)
