# AGENTS.md

面向在本仓库工作的工程师与 AI 代理。规则优先于个人偏好；改动协议前先读 `specs/001-cross-node-invocation/spec.md`。

## 1. 项目概况

DSH Commons 是一个联邦能力平面：独立部署的节点各自持有密钥、数据库和策略，节点之间直接签名调用，不依赖中心服务。P0 交付三类能力：单节点受控调用（P0-A）、双节点互操作（P0-B）、IM 单向发现（P0-C）。

技术基线（见 [`docs/plans/p0.md`](docs/plans/p0.md) §2）：Node.js 26、TypeScript 6.0.x、NestJS 12.5.x（全 ESM）、Zod 4、Drizzle ORM、PostgreSQL 18（生产）/ PGlite（测试）、Vitest 4、oxlint + oxfmt、pnpm 10。

## 2. 真实命令

```bash
corepack enable && corepack prepare pnpm@10.34.9 --activate
pnpm install

pnpm build                 # 全部包与应用（tsc / nest build / rolldown 客户端 bundle）
pnpm dev                   # packages 的 tsc --watch 与 apps 的 nest start --watch

pnpm test                  # 单元测试
pnpm test:contract         # 协议契约测试
pnpm test:integration      # 真库语义（PGlite）集成测试
pnpm test:e2e              # 单节点 + 双节点 + IM 独立性
pnpm test:coverage         # 覆盖率与阈值

pnpm fmt                   # oxfmt 全量格式化
pnpm fmt:check             # CI 门禁
pnpm docs:check            # 文档元数据/死链/新鲜度（CI 用 --strict）
pnpm docs:config           # 从 Zod schema 重新生成 reference/configuration.md
pnpm lint                  # oxlint --type-aware

pnpm db:up                 # docker compose 起 postgres（需要 Docker）
pnpm build                 # 迁移/密钥/种子 CLI 走 dist，先构建
pnpm db:migrate            # 应用迁移（读 DSH_* 环境变量）
pnpm db:rollback           # 回滚最后一个迁移
pnpm node:keygen           # 生成节点密钥（0600）
pnpm seed:two-nodes        # 起两个进程内节点并打印可达地址（Ctrl+C 停止）
```

`pnpm verify` 串联全部门禁。

## 3. 模块格式硬约束

1. 所有包 `"type": "module"`，只发 ESM。
2. 相对导入必须带 `.js` 后缀（`import { x } from './x.js'`）；测试文件可导入 `.ts` 源码，因为它们不参与 `tsc` 构建。
3. `__dirname` → `import.meta.dirname`；`require` → `createRequire(import.meta.url)`。
4. 跨包只用 workspace 包名 + `exports` map，**禁止 `tsconfig` `paths` 跨包**。Vitest 的 alias 只服务测试运行，不改变 `tsc` 解析。
5. 注入类只写值导入，禁止 `import type`（会破坏 `emitDecoratorMetadata`）。
6. 服务端不 bundle；`nest-cli.json` 不配 webpack/rspack。
7. `packages/*` 的 `exports.types` 必须排在 `default` 之前。
8. `packages/dsh-adapter` 与 `plugins/dsh-plugin` **不 import 任何 `@deepseek-ai/*`**：DSH API 用结构化类型声明，运行时兼容性靠活体验证（ADR-0005）。插件 Client 半是 `plugins/dsh-plugin/src/client/` 下的 TSX 源码，由 `scripts/build-client.mjs`（rolldown，oxc 基建）打成 `client.js`：这是构建产物，不参与 `tsc`，`lib/` 里也没有它。产物必须是经典脚本（`window.__ModuleLoader__.load` + CJS 工厂），React、`react/jsx-runtime` 保持 external，其余依赖内联。
9. **UI 构建链**：`scripts/build-css.mjs` 用 UnoCSS wind4 生成 `src/client/uno.generated.ts`（需提交，`tsc` 依赖它），组件优先用 `dshc-u-*` 前缀语义类；脚本会断言所有选择器限定在 `.dshc-root` 且每个 shortcut 可解析。社区 IM 面（`src/client/im/`）另有手写结构层 `src/client/im/styles/*`，类前缀 `dshc-im-`，选择器一律 `.dshc-im-*` 且由 `im-css.spec.ts` 断言作用域、无 `:root`/全局 reset/视口媒体查询、动画名带前缀；该层宽度适配仍只写进 `responsive.ts` 的四个容器查询块。两层的样式一律映射宿主 `--dsw-*` token，禁止自绘主题色、全局 reset 或 `:root` 变量；唯一例外是载荷里的内容色（头像、媒体渐变）。Radix 按包引入，`react-dom` 必须走 `src/client/shims/react-dom.ts` 精确 alias（宿主模块表没有它），产物不得出现 `require("react-dom")`。
10. **体验先行预览**：`pnpm --filter @dsh-commons/dsh-plugin dev:ui` 起独立 UI 开发者预览页的 Vite dev server（左侧状态面板选场景，右侧真实面板；无后端、无 DSH 宿主、mock 数据）。组件改动由 React Refresh 就地更新并保留面板状态；`dshc-u-*` 类或 `uno.config.mjs` 变化会自动重跑 `build-css`；`vite-plugin-inspect` 在该 dev server 上暴露 `/__inspect/`（按模块看组件路径与各插件 transform 结果，仅 serve 生效，不得进入 `client.js`/`preview.js`）；`code-inspector-plugin` 同样只挂 serve：Alt+Shift 悬停/点击在 `文件:行:列` 与编辑器之间跳转，编译期写入的 `data-insp-path` 与插件客户端同样不得进入 `client.js`/`preview.js`，WSL 下用 `plugins/dsh-plugin/.env.local`（不入库）的 `CODE_EDITOR` 指定 Windows 侧编辑器。`dev:ui` 只服务开发；`preview` 是构建后再静态服务，用于预览构建产物（含可 `file://` 打开的单文件 IIFE），`build:preview` 只产出产物。`src/client/mock/`、`src/client/preview.tsx` 与 `src/client/preview/` 不得出现在 `index.tsx` 的依赖图上；`client.js` 里不能含 mock 数据。`client.js` 本身仍由 rolldown 产出，不要改成 Vite 的模块产物。
11. **响应式只用容器查询**：面板宽度由可拖拽的宿主右栏决定，断点只在 `plugins/dsh-plugin/src/client/layout.ts`，`@container` 规则只在 `plugins/dsh-plugin/src/client/responsive.ts`（`.dshc-root` 的命名容器声明在 `styles.ts`），每条响应式选择器必须以 `.dshc-root` 开头；禁止用视口 `@media`、`:root` 或全局 reset 做布局。预览画幅的尺寸/拖拽状态属于预览页 chrome，只能留在 `src/client/preview/` 与 `preview/index.html`，不得进入 `client.js`。
12. **右侧视口只放业务控件**：`CommonsPanel` 在宿主右栏渲染的每个控件都必须是真实业务会出现的控件。场景、会话、语言、主题、画幅、目标节点、mock 重置等调试入口只能留在预览页左侧控制台（`src/client/preview/`、`preview/index.html`），不得渲染进 `src/client/components/`、`src/client/im/`，也不得进入 `client.js`；面板的目标节点只来自 `target` 属性（缺省本机；Host 半尚未接线），面板内不提供节点切换，也不得用调试控件补位。社区 IM 的数据（会话、消息、社区、故事、通话）只来自 `StatusPayload.community`；MVP 只有预览 mock transport 生产它，真实 Host 缺省时界面退化为能力平面 + 空态。新增预览开关一律用 `pv-*` 命名，由客户端契约测试保证不进入产物；产品组件禁止 import `preview/` 或 `mock/`。

## 4. 目录职责

| 路径 | 职责 |
| --- | --- |
| `packages/protocol` | Manifest / Envelope / 错误码 / 规范化 / 签名。无 Nest 依赖 |
| `packages/sdk` | 出站客户端：签名、超时、仅幂等重试、目录校验 |
| `packages/im-adapter` | IM 端口 + 内存实现 + Matrix CS API 适配器 |
| `packages/dsh-adapter` | DSH 侧适配：工具命名、schema 投影、描述/渲染、出站网关、启用状态 |
| `plugins/dsh-plugin` | DSH 原生 bundle：Host 半工具与 `/api` 路由，Client 半右侧面板（`src/client/` TSX → `client.js`）；社区 IM 面在 `src/client/im/`，数据契约是 `StatusPayload.community` |
| `apps/node-server/src/identity` | Ed25519 密钥、nodeId、`/.well-known` |
| `apps/node-server/src/catalog` | 能力发布、查询、下架、签名目录 |
| `apps/node-server/src/grants` | 纯函数授权决策 + 仓储 |
| `apps/node-server/src/invocations` | 信封认证、防重放、路由、审计 |
| `apps/node-server/src/peers` | peer 信任与远端目录验证 |
| `tests/*` | 契约 / 集成 / e2e；不得 mock 掉被测边界 |

## 5. 文档地图

- 入口是 [`docs/README.md`](docs/README.md)：按意图选路径；写文档前读「写文档之前」。
- `specs/` 是协议契约；`docs/reference/` 只做本仓库的实现映射，不复述字段定义。
- 现状在 `docs/explanation/`，证据在 `docs/evidence/`，未做/未验在 `docs/evidence/gaps.md`，计划在 `docs/plans/`。
- 文档带 front-matter（`title/type/status/owner/verified`）；`pnpm docs:check` 机检，CI 用 `--strict`；`pnpm docs:config` 重新生成配置参考。
- "已实现"必须带证据指针（测试、源码或 evidence 小节）；拿不出证据就写未实现并登记 gaps。

## 6. 测试与门禁

- CI 门禁：`fmt:check` → `lint` → `docs:check --strict`；`build` → `docs:config:check`；然后 `test` → `test:contract` → `test:integration` → `test:e2e`。
- 覆盖率硬门槛：全局行覆盖 ≥ 75%；`packages/protocol/src/**` 与 `apps/node-server/src/grants/decision.ts` ≥ 90%。
- 浏览器半 `plugins/dsh-plugin/src/client/**` 不计入 node 覆盖率（render 需要 DOM 与真实 React，本仓库的 unit 项目没有）。它的门禁是客户端契约测试——产物形态、注册面、释放——加 DSH 活体验证；不要为了覆盖率把 UI 断言写进 node 测试。
- **不得削弱测试**：不能通过放宽断言、跳过用例、mock 掉待验证行为来让实现通过。做不到就如实报告失败。
- 未实际执行的测试不得声称通过。环境缺失（Docker / Synapse / DSH 宿主）必须登记到 [`docs/evidence/gaps.md`](docs/evidence/gaps.md)。
- 新增错误路径必须：有稳定 `ErrorCode`、进 [`docs/reference/compatibility.md`](docs/reference/compatibility.md) 错误码表、有对应测试。

## 7. Definition of Done

- 有对应测试，且在无网络、无手工准备的条件下可重复通过；
- 错误码稳定且已登记；
- 协议语义变化同步更新 `specs/001-cross-node-invocation/spec.md`；
- `pnpm fmt:check && pnpm lint && pnpm build` 与相关测试全部通过；
- 文档只写已实现的部分。

## 8. 本地环境差异（重要）

- 本机 Node 22.22.2 不满足 `engines`。项目使用本地安装的 Node 26.13.1；CI 使用 Node 26。
- 本机没有 Docker，因此集成测试使用 PGlite（真实 PostgreSQL 引擎的 WASM 版本），`deploy/docker-compose.yml` 未被实际执行。
- Synapse 未部署；Matrix 适配器用本地 stub HTTP 服务验证。
- Windows 不强制 POSIX 权限位，密钥文件 0600 只在 POSIX 上断言。
- 以上差异的完整清单见 [`docs/reference/compatibility.md`](docs/reference/compatibility.md) §4。

## 9. 提交约定

- 一个提交只做一类事：工具链 / 协议 / 业务 / 文档分开。
- 提交信息必须用简体中文描述改动，用祈使句，说明"为什么"，不写"update files"。
- 不提交 `.data/`、`dist/`、`coverage/`、真实密钥。
