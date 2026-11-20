---
title: P1 实施计划：产品化 UI 与 MVP
type: plan
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-20
applies_to: 当前 main
---

# P1 实施计划：产品化 UI 与 MVP

> 状态：草案 v0.2 · 2026-11-20
> 范围：P1 的 **MVP 阶段**（体验先行）。其余 P1 条目见 [README 路线图](../README.zh.md#p1可运营的能力网络)。
> 关联：[`docs/p0-plan.md`](p0-plan.md)、[`docs/dsh-plugin.md`](dsh-plugin.md)、[`docs/adr/0005-dsh-native-plugin-bundle.md`](adr/0005-dsh-native-plugin-bundle.md)、[`docs/compatibility.md`](compatibility.md)
> 前置：P0 能力平面与 DSH 原生插件已落地；协议语义不变。

## 1. 目标与验收

P1 的方向是「可运营的能力网络」，但 MVP 阶段只回答一个问题：

> **用户能否在不理解协议的前提下，看懂并操作这个能力平面？**

因此 MVP 采用**体验先行（experience-first）**：先做能真实点、能走完整闭环的客户端 UI，数据全部由内存 mock 提供，**不新增任何后端能力**，不改动 `api/dsh-commons/*` 的 Host 路由语义。

| 阶段 | 可执行的验收标准 |
| --- | --- |
| **M1 UI 底座** | Radix primitive 与 UnoCSS（wind4）落地；构建产物仍是 `window.__ModuleLoader__.load` 经典脚本，外部依赖仍只有宿主提供的 `react` / `react/jsx-runtime`；生成的 CSS 不污染宿主页面 |
| **M2 结构重构** | 面板从「纵向堆叠 section」改为移动端信息结构：固定 app bar + 搜索胶囊 + 密集列表 + 底部图标导航（首项「频道」）+ 列表到 IM 会话下钻；皮肤继续完全由宿主 `--dsw-*` token 决定 |
| **M3 体验验证** | 独立预览页可在无 DSH 宿主、无 Commons 节点、无网络的条件下打开；目录浏览、IM 会话、频道详情（功能 tab 承载 manifest）、启用/停用、调用、管理、明暗主题、中英切换均可操作且无控制台错误 |
| **M4 门禁** | 客户端契约测试扩充到覆盖新约束；`fmt:check` / `lint` / `build` / 相关测试全绿 |

**不在 MVP 范围**：新增或修改 Host 路由、新增后端接口、独立 Web 控制台（`dsh-admin`）、能力市场、用户级节点 API、真实 DSH 宿主体内视觉验收、持久化启用状态、限流与配额、密钥轮换自动化。

> 与 P0 计划的边界：P0 明确排除「能力市场 UI」；本计划做的是**已存在的 DSH 右侧面板的产品化重构**，不是新建能力市场。

## 2. 关键决策与理由

### 2.1 采用 Telegram 的结构，皮肤仍由宿主 token 决定

借鉴的是信息架构与导航层级，不是一套硬编码的视觉：

| 借用的结构 | 落地形式 |
| --- | --- |
| 会话列表 | `dshc-u-chatrow`：48px 头像位 + 标题 + 一行摘要 + 时间戳 + 尾部胶囊 |
| 列表到 IM 会话的下钻 | 点击能力行进入该频道的 IM 消息界面，带返回；频道详情从会话顶部进入，manifest 功能信息放在详情的独立「功能」tab |
| 底部导航 | Radix `Tabs` 移到底部：频道 / 已启用 / 调用 / 管理；图标在上、文字在下，激活项浮起圆盘 |
| 搜索与筛选 | 固定的搜索胶囊 + 单行节点 chip 轨道，列表在其下滚动 |
| 高信息密度 | 行尾 scope 计数胶囊、相对时间（`3h` / `2d`）、启用对勾 |

**仍不借用**：硬编码的主色、字体、圆角与阴影。底部胶囊取宿主 `--dsw-alias-interactive-bg-active`，激活圆盘取 `--dsw-alias-bg-base`，文字与图标取 `--dsw-alias-*` 语义 token，因此宿主切暗色时整条导航一起跟随。面板是 DSH 页面里的**访客**，不拥有页面主题。

### 2.2 技术选型

| 组件 | 选型 | 理由 |
| --- | --- | --- |
| 交互原语 | `@radix-ui/react-tabs`、`@radix-ui/react-collapsible`（按包引入） | headless，只提供键盘导航 / ARIA / 焦点管理，不自带视觉；不引入全量组件包 |
| 样式引擎 | UnoCSS 66 + `@unocss/preset-wind4` | 构建期按需生成原子 CSS；与 oxc / rolldown 技术栈一致 |
| 样式交付 | `scripts/build-css.mjs` 生成 `src/client/uno.generated.ts` 字符串常量 | DSH 页面只加载一个经典脚本，没有 CSS 入口；样式随 `PANEL_CSS` 注入单个 `<style>` |
| 响应式布局 | 命名容器 + 容器查询（`container: dshc-panel / inline-size`） | DSH 右侧栏可拖拽，面板宽度与视口无关；媒体查询答错问题。断点集中在 `src/client/layout.ts`，规则集中在 `src/client/responsive.ts` |
| 客户端打包 | rolldown（保持 CJS 工厂产物） | 不改变 `__ModuleLoader__` 契约 |
| 预览打包 | rolldown IIFE，内联 React / ReactDOM | 独立 HTML 无宿主模块表，需自带运行时 |
| 预览开发服务器 | Vite 8 + `@vitejs/plugin-react` | React Refresh 保留面板状态；只在 dev 使用，交付物仍由 rolldown 产出 |

### 2.3 三条硬约束

1. **样式隔离**：关闭 wind4 的 reset 与全局 preflight；wind4 的 `--spacing` / `--radius-*` / `--un-*` 变量只声明在 `.dshc-root` 上，绝不落在 `:root`；所有类以 `dshc-u-` 为前缀。`build-css.mjs` 对每个选择器做硬断言，出现未限定选择器即构建失败。
2. **模块表约束**：宿主只提供 `react` 与 `react/jsx-runtime`。Radix 的 `@radix-ui/react-primitive` 会为 `flushSync` 引入 `react-dom`，由 `scripts/build-client.mjs` 的**精确 alias** 指向 `src/client/shims/react-dom.ts`（同步执行回调，Radix 此处无批处理语义要求）。产物中不得出现 `require("react-dom")`，由契约测试断言。
3. **mock 不进产物**：`src/client/mock/` 与 `src/client/preview.tsx` 不在 `index.tsx` 的依赖图上。`api.ts` 只暴露一个 `setTransport()` 注入点，预览页在挂载前注入内存 transport；真实 DSH 面板不调用它，继续走 Host 路由。契约测试断言 mock 数据未进入 `client.js`。

## 3. 目录与职责

```text
plugins/dsh-plugin/
├── uno.config.mjs                  # wind4 + 宿主 token 映射 + dshc-u-* shortcuts
├── vite.config.mjs                 # 预览页 dev server（React Refresh + 样式自动重建）
├── scripts/
│   ├── build-css.mjs               # 生成 CSS，含作用域与 shortcut 自检
│   ├── build-client.mjs            # 经典脚本产物（含 react-dom shim alias）
│   ├── build-preview.mjs           # 独立预览 IIFE
│   ├── serve-preview.mjs           # 127.0.0.1 静态服务
│   ├── vite-watch-uno.mjs          # dev 下重跑 build-css 并失效样式模块
│   └── rolldown-log.mjs            # 精确过滤 RSC "use client" 告警
├── src/client/
│   ├── uno.generated.ts            # 生成物（需提交，tsc 依赖）
│   ├── styles.ts                   # 结构性规则 + 合并生成 CSS
│   ├── layout.ts                   # 断点单一来源 + panelBand
│   ├── responsive.ts               # 容器查询层（只在 .dshc-root 内）
│   ├── api.ts                      # setTransport 注入点
│   ├── components/
│   │   ├── chat-row.tsx            # 密集列表行、状态标记、相对时间
│   │   ├── skeleton.tsx            # 骨架屏：列表行 / 卡片 / 目录头
│   │   ├── state-glyphs.tsx        # 形状区分的状态图形
│   │   ├── nav-icons.tsx           # app bar / 底部导航图标
│   │   ├── panel.tsx               # app bar + Tabs 主壳（底部导航）
│   │   ├── catalog.tsx             # 频道列表（manifest 信息已迁至频道详情）
│   │   ├── chat.tsx                # IM 消息界面：气泡、时间戳、输入框
│   │   ├── channel-detail.tsx      # 频道详情：成员/功能/媒体/文件/链接 tab
│   │   └── status.tsx              # app bar 状态 / 节点切换 rail
│   ├── mock/fixtures.ts            # 有状态的内存 Host 路由 + 场景开关
│   ├── preview/
│   │   ├── shell.tsx               # 预览页外壳：状态面板 + 可拖拽画幅（仅预览 chrome）
│   │   └── scenarios.ts            # 场景清单 + 画幅约束/预设/clamp
│   └── preview.tsx                 # 独立挂载入口（不进 client.js）
└── preview/index.html              # 页面布局、宿主主题垫片、预览页配色
```

`preview/index.html` 中的 `--dsw-*` 定义是**宿主主题垫片**，只用于脱离 DSH 时模拟宿主环境，不是产品皮肤。

## 4. 里程碑与任务

| # | 任务 | 交付 | 状态 |
| --- | --- | --- | --- |
| P1-01 | 落地 UnoCSS 生成管线与 token 映射 | `uno.config.mjs`、`build-css.mjs`、作用域断言 | 已完成 |
| P1-02 | 接入 Radix primitive 并保持产物形态 | `build-client.mjs` alias、shim、契约断言 | 已完成 |
| P1-03 | 建立可注入 transport 与有状态 mock | `api.ts`、`mock/fixtures.ts` | 已完成 |
| P1-04 | 面板重构为 Telegram 信息结构 | `panel.tsx` / `chat-row.tsx` / `catalog.tsx` / `status.tsx` | 已完成 |
| P1-05 | 独立预览页与体验验证 | `preview/index.html`、真实浏览器验证 | 已完成 |
| P1-06 | 无障碍与反模式修复 | 状态形状+文字、焦点态、reduced-motion、弹性文本 | 已完成 |
| P1-07 | 扩充客户端契约测试 | 12 项断言覆盖新约束（响应式后 15 项，见 §6） | 已完成 |
| P1-08 | 真实 DSH 宿主体内视觉与工具链验收 | 需在装好 DSH 的环境人工执行 | **待补** |
| P1-09 | 以真实 Host 路由替换 mock 完成端到端验收 | 复用 `docs/verification.md` §7 | **待补** |
| P1-10 | UI 开发者预览页：独立状态面板 + 骨架屏 | `preview/shell.tsx`、`preview/scenarios.ts`、`components/skeleton.tsx` | 已完成 |
| P1-11 | 右侧栏 220–1000px 响应式断点体系 | `src/client/layout.ts`、`src/client/responsive.ts`、`.dshc-root` 容器查询四档 | 已完成 |
| P1-12 | 预览画幅拖拽调整尺寸 | `preview/shell.tsx` 右/下/右下角句柄 + 键盘/双击/Esc + URL `frame`/`height` | 已完成 |

## 5. 体验验证方式

```bash
pnpm --filter @dsh-commons/dsh-plugin dev:ui
# 打开 http://127.0.0.1:4173/（Vite dev server；组件与样式热更新，状态保留）
```

预览页特性：

- 热更新：改 `src/client/**` 由 React Refresh 就地替换组件并保留面板状态；改 `dshc-u-*` 类或 `uno.config.mjs` 会自动重跑 `build-css` 并刷新样式字符串。`build:preview` 仍产出可 `file://` 打开的单文件 IIFE，用于生产形态校验。
- 数据在内存中，无 Commons 节点、无 DSH 宿主、无后端、无网络请求。
- mock 是**有状态**的：启用/停用工具、发起调用写入审计、创建/撤销 grant 都会改变后续响应，可走完整闭环。
- 错误路径可复现：`archive` 节点离线返回 `PEER_UNREACHABLE`，`echo.secret` 返回 `NO_GRANT`，目录含一条签名校验失败被丢弃的条目。
- 顶部状态栏已取消，改为**左侧独立状态面板**：场景、会话开关、面板语言、主题、画幅（宽度预设 + 当前「宽 × 高 · 档位」读数 + 重置画幅）、重置 mock 数据。
- 场景覆盖骨架屏（所有路由挂起）、慢网络（2.4s 后返回）、空数据、`status` 路由错误、peer 全离线、未配置；开关 `session` 可看无 `sessionId` 时的禁用形态。
- 骨架屏覆盖 app bar 副标题、搜索胶囊、节点 chip 与列表行，形状与真实行几何一致（mini / compact / wide 均对齐）；`role="status"` 只朗读 `Loading…`，形状对辅助技术隐藏。
- **画幅可拖拽**：右侧句柄改宽度、下侧句柄改高度、右下角句柄同时改两轴（指针便利，不参与键盘）；右下角双击重置两轴。右/下句柄可聚焦（`role="separator"` + aria 范围语义）：方向键 ±8、Shift ±32、Home/End 到边界、双击重置、拖拽中按 Esc 取消，拖拽时显示实时尺寸/档位徽标。
- **拖拽跟手**：指针位置直接映射到被拖边缘，再反解舞台的居中布局得到宽高——画幅居中对称增长，所以被拖边缘移动 1px 时尺寸变化 2px；画幅超过舞台可用宽高后自动切到 1:1（锚定在内容起点，不再对称增长）。拖拽期间挂一层**全视口透明蒙层**接管光标（resize 类型挂在蒙层上），面板内容同时退出命中测试：调尺寸时控件在指针下方扫过、甚至掠过原生滚动条，也不会让光标在 resize 与 `pointer` 之间闪烁。
- 画幅尺寸即面板内容盒宽高：宽 220–1200（默认 390）、高 420–1100（默认 844）；预设 220 / 300 / 390 / 480 / 720 / 1000。档位读数使用预览层的中文名（迷你 / 窄 / 常规 / 宽 / 扩展），与宿主右栏对应：浮动分栏最窄 220px、右侧栏拖拽底线 300px、默认约 45% 视口、最大 70%。
- 状态同步进 URL，可交付复现链接：`?scene=skeleton&theme=dark&lang=en&frame=320&height=844&session=off`；`frame` 为宽、`height` 为高，非法值回退默认、越界值 clamp；`file://` 下 `history.replaceState` 失败时忽略（仅 URL 不再跟踪状态）。
- 画幅默认 390×844（贴近参考图，也覆盖 DSH 右侧栏的窄宽约束），拖动或预设可跨过全部档位检查弹性文本。

已执行的验证（2026-11-18）：

1. Windows Chrome 157 + CDP：面板挂载、生成 CSS 生效、宿主 token 解析、mock 状态加载、密集列表渲染、详情下钻与返回、底部四项导航（含首项「频道」）的真实鼠标切换、明暗主题切换；除 favicon 缺失外无控制台错误。
2. Playwright / Chromium（WSL，`file://` 打开）：七个场景逐一截图核对；详情下钻与返回、底部导航切换、画幅 320 / 390 / 430、明暗主题、中英切换、URL 状态同步；控制台无错误。
3. Windows Edge 157（agent-browser）：频道行点击进入 IM 会话、会话顶部进入频道详情、「功能」tab 的 manifest 信息与滚动、消息本地 echo 与自动滚动、详情返回会话、暗色主题 + 320px 画幅；布局无溢出。

响应式与画幅（2026-11-20，Playwright / Chromium + 4173 dev server）：

1. 画幅拖拽：真实指针拖动右/下/右下角句柄改变宽高并同步 URL；右/下句柄的方向键 ±8、Shift ±32、Home/End、双击重置；拖拽中 Esc 取消；各档位（迷你 / 窄 / 常规 / 宽 / 扩展）切换核对；32 项断言通过，无控制台错误。
2. 布局审计：宽度 220 / 300 / 390 / 480 / 576 / 720 / 1000 × 高度 420 / 844 × 明暗主题 × 中英 × 七个场景 × 四个底部导航视图 / 会话 / 频道详情等组合，共 1736 次测量，0 项溢出、挤压或重叠；mini 错误码换行、短高度下全局提示块内部滚动、expanded 详情限宽 680px、expanded 管理表单两列等修复随之落地。

拖拽跟手与光标（2026-11-20，Playwright / Chromium + 4173 dev server + `build:preview` 产物）：

1. 修复前复现：居中布局用 `margin:auto` 居中，宽高变化被左右/上下平分——拖右句柄指针移动 120px 时画幅右边缘只移动 60px；指针还会逐渐滑出 16px 句柄、扫过面板控件，光标在 `col-resize` 与控件自身的 `pointer` 之间高频切换。
2. 实现：`outerSizeForEdge`（`preview/scenarios.ts`）反解布局——居中时边缘位于 `(available + size) / 2`，溢出后 auto margin 归零、边缘与尺寸 1:1；拖拽把指针映射到边缘再反解，居中时尺寸变化 2×、溢出后 1:1。舞台 client box 与滚动偏移在每次 pointermove 重读，滚动条在拖拽中进出不会把边缘从指针上挪开。光标另行由全视口透明蒙层（`pointer-events` 默认命中、按轴设置 resize 光标）独占：指针捕获仍归句柄，蒙层只负责让命中目标唯一，避免画幅回流导致光标在面板控件、原生滚动条之间来回切换。
3. 断言：1895 项通过——居中/锚定两种布局、宽/高/角三个句柄、拖到 220 / 1200 / 420 / 1100 边界后的光标锁定与 hover 抑制、每帧「指针命中蒙层 + 蒙层光标正确 + 蒙层覆盖全视口 10 个采样点」、松手后蒙层移除与命中恢复、Esc 取消、方向键 ±8 / Shift ±32 / Home / End、双击重置、URL 同步、预设与场景切换、390px 窄画幅、开启经典滚动条（`--hide-scrollbars` 关闭）复跑；无控制台错误。
4. 产物：`build:preview` 后的 `file://` 单文件中同样拖拽跟手、光标锁定，无控制台错误。
5. 已知边界：舞台已滚到可滚动尽头时，浏览器把滚动位置钳在内容底部；朝缩小方向继续拖时底部边缘会被滚动 clamp 暂时钉在视口，尺寸仍与手势一致，内容不再溢出后恢复跟手。这是滚动容器自身的行为，不是映射误差。

**注意**：以上都是**预览页**验证，不是 DSH 宿主体内验证。后者仍是待补项（P1-08），见 `docs/compatibility.md` §6。

## 6. 测试与门禁

客户端契约测试（`plugins/dsh-plugin/src/client.contract.spec.ts`）保持原有 12 项注册面 / 产物形态 / 释放断言，新增 3 项响应式契约（当前共 15 项）：

- 产物携带 `.dshc-root` 命名容器（`container:dshc-panel / inline-size`）与四个 `@container` 档位块；块内选择器全部以 `.dshc-root ` 开头；
- 产物只用容器查询回答宽度：无带宽度的视口 `@media`（唯一媒体查询是 `prefers-reduced-motion`），无 `:root` 与全局 reset；
- 预览画幅 chrome（含拖拽句柄的 `pv-*` 标记）不进入 `client.js`；mock 数据与预览外壳的既有断言继续成立。

`plugins/dsh-plugin/src/client/layout.spec.ts`（25 项）锁定断点契约：`panelBand` 在 -1 / 0 / 259 / 260 / 359 / 360 / 479 / 480 / 719 / 720 / 1200 / NaN / ±Infinity 上的档位、0–1300px 逐像素档位不回退、每个断点两侧精确翻转、`PANEL_BREAKPOINTS` 严格递增、`PANEL_BANDS` 与 `panelBand` 输出域一致。

`plugins/dsh-plugin/src/client/preview/scenarios.spec.ts`（5 项）锁定画幅拖拽的布局反解：居中档 `(available + size) / 2`、溢出后 1:1、`edge === available` 边界两段一致、以及指针每步位移等于被拖边缘位移（放大与缩小两个方向各走一遍档位区间）。

`plugins/dsh-plugin/src/client/responsive.spec.ts`（7 项）解析容器查询层：四个精确查询（max 259 / 359px、min 480 / 720px）与 compact→mini→wide→expanded 顺序；每条选择器都以 `.dshc-root ` 开头；层内无 `:root` / `@media` / `html{}` / `body{}`；`PANEL_CSS` 顺序为 STRUCTURAL→UNO→RESPONSIVE，且 `.dshc-root` 声明 `container:dshc-panel / inline-size`。

`plugins/dsh-plugin/src/client/api.spec.ts` 另有 3 项响应分类断言：2xx 且 body 带 `error` 视为数据（未配置横幅依赖它）、非 2xx 抛 Host 错误信封、无信封时回退 `HTTP_<status>`。

fake React 补齐了 Radix 在模块求值期使用的 `forwardRef` / `createContext` 等入口：这是让测试替身贴合宿主真实 React，**未放宽任何断言、未跳过用例**。

```bash
pnpm fmt:check
pnpm lint
pnpm build
pnpm test              # 含客户端契约测试与响应式单测
pnpm test:contract
pnpm test:integration
pnpm test:e2e
```

浏览器半 `src/client/**` 仍不计入 node 覆盖率（`vitest.config.ts` 保持排除），其门禁是客户端契约测试（15 项）+ `layout.spec.ts` / `responsive.spec.ts` 的响应式契约 + `preview/scenarios.spec.ts` 的拖拽映射契约 + `api.spec.ts` 的响应分类断言 + 预览页验证 + DSH 活体验证。

## 7. 无障碍与交付前检查表

| 检查项 | 落地方式 |
| --- | --- |
| 不以 emoji 当图标 | 状态用 SVG 几何图形（圆 / 方 / 菱形） |
| 状态不只靠颜色 | 形状 + 文字标签 + `title` 三重表达 |
| 焦点态可见 | `.dshc-root :is(button,input,select,textarea,[role=tab]):focus-visible` 统一描边 |
| 动效可取消 | `prefers-reduced-motion` 下禁用动画与过渡；骨架屏脉冲一并冻结 |
| 骨架屏语义 | 形状 `aria-hidden`；容器 `role="status"` + `sr-only` 文案，进度只朗读一次 |
| 必要文本不截断 | 能力标题 `wrap-anywhere`；摘要截断时 `title` 保留全文；nodeId 的 `title` 保留完整值 |
| Chip 不溢出 | 超过 3 个以 `+n` 披露，完整列表放 `title` |
| 语义化与 ARIA | 行为按钮用 `<button>`，Radix Tabs 提供 `role=tab` / `tabpanel`，列表行有无障碍标签；mini 档底部导航只显示图标，文字视觉隐藏但保留在无障碍树中，Tab 仍有可读名称 |
| 响应式隔离 | 所有响应式选择器限定在 `.dshc-root` 内，只用容器查询；无 `:root` / 视口断点 `@media` 污染 |
| 拖拽可访问 | 画幅句柄有键盘路径（方向键 / Shift / Home / End / 双击重置 / Esc 取消）与 aria 范围语义（`role=separator` + aria-orientation / valuenow / valuemin / valuemax / valuetext） |
| 反模式 | 无自绘主题、无 `:root` 污染、无硬编码主色、无全局 reset |

对比度依赖宿主主题 token；宿主主题需满足 ≥ 4.5:1。预览页的垫片值仅用于视觉核对，不作为产品对比度承诺。

## 8. 风险与未决问题

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| DSH 宿主 React 版本非 18 | Radix 行为可能不同 | `compatibility.md` §5 记录目标版本；P1-08 活体验证时确认 |
| wind4 preset 升级改变主题 key 或生成规则 | 样式漂移 | `build-css.mjs` 对每个 shortcut 做解析自检，失败即构建失败 |
| `client.js` 体积从约 77KB 增至约 165KB | 加载变慢 | 只按包引入 2 个 Radix primitive；后续可评估按需加载 |
| 预览页主题垫片与真实宿主 token 不完全一致 | 预览与实机观感差异 | 明确标注垫片性质；P1-08 以真实宿主为准 |
| mock 与真实 Host 路由形状漂移 | 体验验证失真 | mock 以 `tests/e2e/dsh-plugin.spec.ts` 的响应形状为准；P1-09 用真实路由复验 |
| 容器查询需 Chromium 105+ / Safari 16+ | 旧浏览器上各档规则不生效 | 目标 DSH Web 版本满足；不支持时退回 base（regular）布局，功能不损、仅密度变化 |

**未决**：P1 后续是否分裂出独立 Web 控制台（`dsh-admin`）。`README.zh.md` 的既有结论是「模块职责和契约稳定后再拆独立 Package」，MVP 阶段维持该结论，不新建应用。

## 9. 后续（非 MVP）

P1 其余条目沿用 README 路线图：版本发布与兼容性声明、Peer 管理与密钥轮换、标准化 Provider、可选公共目录、可观测性与备份恢复。这些均涉及后端与协议，不在本次「体验先行」范围内。
