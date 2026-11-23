---
title: P0 验证记录
type: evidence
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: P0 + DSH 插件（P1）
---

# P0 验证记录

> 本文件只记录**实际执行过**的命令与结果，按日期追加小节，不改写历史结论。今天仍缺什么见 [`gaps.md`](gaps.md)；P0 当时未执行的项单列在 §5。

## 1. 环境

| 项 | 实际值 | 说明 |
| --- | --- | --- |
| 操作系统 | Windows 11（win32 x64） | Git Bash |
| Node.js | v26.13.1 | 系统自带 v22.22.2 不满足 `engines>=26`，使用 `C:\Users\Administrator\.local\node26` 本地安装 |
| pnpm | 10.34.9 | `packageManager` 固定 |
| TypeScript | 6.0.3 | 禁用 7.x |
| NestJS | 12.5.0 | 全 ESM |
| 数据库 | PGlite 0.5.16（嵌入式 PostgreSQL） | 无 Docker；生产路径为 `pg` + PostgreSQL 18 |
| Docker | 未安装 | 影响见 §5 |
| Matrix / Synapse | 未部署 | 用本地 stub HTTP 服务验证 |

## 2. 门禁结果

```text
pnpm fmt:check    All matched files use the correct format. (116 files)
pnpm lint         Found 0 warnings and 0 errors. (96 files, 111 rules, type-aware)
pnpm build        4 packages: protocol / sdk / im-adapter / node-server 全部成功
pnpm test         13 files, 128 tests passed
pnpm test:contract    4 files, 19 tests passed
pnpm test:integration 5 files, 30 tests passed (PGlite, 文件串行)
pnpm test:e2e         3 files, 38 tests passed
```

合计 **215 个测试**全部通过，无跳过（`it.skip` / `describe.skip` 未使用）。

### 2.1 覆盖率（`pnpm test:coverage`）

| 指标 | 结果 | 门槛 | 结论 |
| --- | --- | --- | --- |
| 行覆盖 | 87.00%（756/869） | ≥ 75% | 通过 |
| 函数覆盖 | 85.65%（203/237） | — | — |
| 分支覆盖 | 73.72%（418/567） | — | — |
| `packages/protocol/src` 行覆盖 | 95.65% | ≥ 90% | 通过 |
| `grants/decision.ts` 行覆盖 | 100% | ≥ 90% | 通过 |

## 3. 手动链路验证

### 3.1 构建产物启动

```bash
DSH_DB_DRIVER=pglite DSH_AUTO_MIGRATE=true DSH_ADMIN_TOKEN=test-admin-token \
PORT=18080 DSH_KEY_FILE=./.data/smoke-key.json node apps/node-server/dist/main.js
```

- `GET /health` → `200 {"status":"ok","nodeId":"dsh:…"}`
- `GET /.well-known/dsh-commons` → 含 nodeId、公钥、端点
- `GET /ready` → `200 {"status":"ready","database":"ok"}`
- 发布 `echo.echo` / `sleep.sleep` → 201
- 注册 peer、签发 grant → 201
- 持 grant 调用 → `200`，输出回显正确
- 无 grant → `403 NO_GRANT`
- 同一信封重放 → 第二次 `409 REPLAY_DETECTED`
- `sleep` 超过 provider 预算 → `504 PROVIDER_TIMEOUT`
- 审计记录依次为 `allowed/succeeded`、`denied/rejected`、`allowed/timed_out`

### 3.2 迁移 CLI（dist）

```bash
DSH_DB_DRIVER=pglite DSH_PGLITE_DIR=./.data/migrate-check pnpm db:migrate
node apps/node-server/dist/cli/migrate.js status
pnpm db:rollback
pnpm db:migrate
```

输出依次为：`applied: 0001_init` → `applied: ["0001_init"], pending: []` → `rolled back: 0001_init` → `applied: 0001_init`。**up → down → up 可重放**。

### 3.3 密钥 CLI

`pnpm node:keygen`（`DSH_KEY_FILE=./.data/cli-key.json`）写出 JWK 并打印 `dsh:` 指纹；重复执行会复用已有密钥。

### 3.4 双节点种子环境

```bash
pnpm build && pnpm seed:two-nodes
```

输出：

```text
node-a  http://127.0.0.1:18081  dsh:At69g4q…
node-b  http://127.0.0.1:18082  dsh:O9-iIoD…
grant   node:dsh:At69g4q… -> echo.echo@1.0.0
probe   A -> B invocation succeeded
```

并对 B 的 `/v1/audit/invocations` 验证到 `issuer=node-a`、`audience=node-b`、`decision=allowed` 的审计行。

### 3.5 干净克隆演练（P0-35 替代）

```bash
git clone <repo> dsh-commons-verify
cd dsh-commons-verify
pnpm install --frozen-lockfile   # 25.7s，无任何本地缓存产物
pnpm verify                      # fmt + lint + build + 四层测试，全部通过（1m44s）
```

克隆目录不含 `node_modules`、`dist`、`.data`、`.workbuddy`，验证了仓库内文件本身足以从零构建并跑通全部测试。

## 4. 安全矩阵覆盖位置

| # | 场景 | 测试 |
| --- | --- | --- |
| 1 | 无签名 / 签名不匹配 | `single-node.spec.ts` 篡改签名；`two-nodes.spec.ts` 伪造 issuer |
| 2 | 未知 issuer | `single-node.spec.ts`、`two-nodes.spec.ts` |
| 3 | 超过 expiresAt / issuedAt 超前 | 两处 e2e + `envelope-contract.spec.ts` 边界 |
| 4 | 同一 nonce 重放 | `single-node.spec.ts`、`two-nodes.spec.ts`、`nonce.spec.ts` |
| 5 | 无 grant | `single-node.spec.ts` |
| 6 | scope 不足 | `single-node.spec.ts`、`decision.spec.ts` |
| 7 | grant 撤销 / 过期 | `single-node.spec.ts`、`grants.spec.ts` |
| 8 | 能力不存在 / 版本不匹配 / 下架 | `single-node.spec.ts` |
| 9 | provider 超时 | `single-node.spec.ts` + 审计 `timed_out` |
| 10 | peer 仅 catalog | `single-node.spec.ts`、`two-nodes.spec.ts` |

## 5. 未执行项（不声称通过）

| 项 | 原因 | 登记位置 |
| --- | --- | --- |
| `pnpm db:up` / `deploy/docker-compose.yml` | 本机无 Docker | `docs/reference/compatibility.md` §4.1 |
| testcontainers 多连接并发 | 同上 | ADR-0004 |
| 真实 Synapse 部署与端到端 | 同上；只用了 stub HTTP | ADR-0003、§4.3 |
| GitHub Actions CI 实跑 | 无远端仓库与 runner；workflow 文件已就绪 | `.github/workflows/ci.yml` |
| DSH 插件加载格式探针（P0-07） | 需要 DSH 宿主环境 | `docs/reference/compatibility.md` §5 |
| 全新机器从零演练（P0-35） | 没有第二台机器；已用干净克隆（无 node_modules/dist/.data）完成 install + verify，见 §3.5 | 本文件 §3.5 |

## 6. 复现步骤

```bash
corepack enable
corepack prepare pnpm@10.34.9 --activate
node -v                       # 需要 >= 26
pnpm install --frozen-lockfile
pnpm verify                   # fmt:check + lint + build + 四层测试
```

单节点手工验证：

```bash
cp .env.example .env          # 按需修改
pnpm build
DSH_DB_DRIVER=pglite DSH_AUTO_MIGRATE=true DSH_ADMIN_TOKEN=dev-admin-token \
  PORT=8080 node apps/node-server/dist/main.js
```

双节点：

```bash
pnpm build && pnpm seed:two-nodes
```

## 7. DSH 插件（P1，2026-11-16）

> 自动测试在无 DSH 宿主的条件下运行：真实节点 HTTP + fake DSH context。bundle 已安装到 web profile（§7.3）；配置追加、面板视觉与真实 bridge 尚未验证（§7.4）。

### 7.1 门禁（实际执行）

```text
pnpm build           6 个 workspace 包全部成功
pnpm test            23 files, 279 tests passed（新增 dsh-adapter 144）
pnpm test:contract   4 files, 19 tests passed
pnpm test:integration 5 files, 30 tests passed
pnpm test:e2e        5 files, 89 tests passed（新增 dsh-gateway 19、dsh-plugin 32）
pnpm test:coverage   37 files, 417 tests passed；全仓行覆盖 89.31%，全部阈值通过
```

适配器覆盖率（scoped include）：

```text
packages/dsh-adapter/src  lines 94.38%  statements 93.1%  branches 84.9%  functions 99.16%  (144 tests)
```

新增测试文件：

| 文件 | 覆盖 |
| --- | --- |
| `packages/dsh-adapter/src/*.spec.ts` | 配置/命名/schema 投影/描述/渲染/错误/策略/网关/工具构建 |
| `tests/e2e/dsh-gateway.spec.ts` | 真实双节点：目录验证与丢弃、签名调用、无 grant、管理往返 |
| `tests/e2e/dsh-plugin.spec.ts` | fake DSH context + 真实节点：默认工具、启用/停用、生命周期、路由、管理、secrets、未配置启动 |
| `plugins/dsh-plugin/src/client.contract.spec.ts` | bundle 加载格式、Tab/guide/header 注册、dispose |

### 7.2 活体进程检查（不是 DSH 安装）

两个真实 node 进程（A `127.0.0.1:18181`、B `127.0.0.1:18182`，A 的 key 在 `.data/live/a-key.json`）已运行。用 `.data/live/verify-adapter.mjs`（一次性脚本，未提交）直接调用适配器：

```text
status             A/B 均 online
peer catalog       ["echo.echo@1.0.0"]，dropped 0
invoke             200 succeeded，返回 echo 输入
local invoke       被拒：COMMONS_PLUGIN_LOCAL_NOT_INVOCABLE
tool name          commons__b__echo_echo_aff9317e554b
catalog tool       "2 nodes, 1 capability matching \"echo\""
admin grants/peers 通过（B 的 peer 记录含 publicKey，未进入模型输出）
```

用 `.data/live/verify-plugin.mjs`（一次性脚本）加载构建后的 `plugins/dsh-plugin/lib/index.js`，配 fake DSH ctx，走真实 `/api` 路由：

```text
global tools       ["commons_catalog"]
routes             admin/catalog/invoke/secrets/status/tools
status             configured=true, peer b, admin token from environment
enable             200，注册 commons__b__echo_echo_aff9317e554b 到会话 agent
tool execute       200 succeeded（真实 A→B 调用，subject=node:A）
disable            200，agent 工具移除
admin peers        200（trustLevel=invoke）
secrets            200 configured=true, source=environment
```

该检查同时发现并修复了一个真实缺陷：节点 alias 正则要求至少 2 字符，导致常见的单字母 alias `b` 配置无效；现在允许 1–16 字符，并有单测覆盖。

### 7.3 DSH profile 安装（已执行）

```text
plugin_manager install_bundle
  target: /home/cyrene/codes/dsh-commons/plugins/dsh-plugin
  result: stage=enable, enabled=true, changed=true, application=applied
```

`~/.dsh/profiles/web/package.json` 记录了 `"@dsh-commons/dsh-plugin": "link:/home/cyrene/codes/dsh-commons/plugins/dsh-plugin"`，bundle 选择已加入；`dsh --profile web --dump-config` 可看到：

```yaml
# == @dsh-commons/dsh-plugin
- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
```

运行中的 Host 上确认：

```text
plugin_manager list_plugins   include:dsh-commons  moduleName=@dsh-commons/dsh-plugin  enabled=true  fiberPhase=active
index boot graph              包含 @dsh-commons/dsh-plugin/client.js，immediately=true，inject 四项
GET /plugins/??@dsh-commons/dsh-plugin/client.js&rev=…   200，61,791 bytes，含 __ModuleLoader__.load
GET  /api/dsh-commons/status                             200 {"configured":false,"error":{"code":"COMMONS_PLUGIN_KEY_UNAVAILABLE",…}}
POST /api/dsh-commons/catalog                            500 同一错误信封（未配置时路由仍可达）
```

安装时未追加配置，因此插件以"未配置"状态运行：不注册工具，只注册面板状态路由；右侧面板应显示配置缺失提示。

> 2026-11-17：Client 半改写为 TSX 源码 + rolldown 构建，产物 `client.js` 从 61,791 bytes 增至约 77 KB，工厂包装与注册面不变（契约测试增至 8 个并通过）。上表的活体字节数与 `/plugins` 响应来自改写前的包；改写后尚未在运行中的 DSH 里重新安装确认。

### 7.4 未执行（不声称通过）

| 项 | 原因 |
| --- | --- |
| 追加配置后的完整工具/面板验证 | 需要把 §7.3 的 config 写入 profile patch 并刷新 DSH；本会话未改用户 profile 配置 |
| 右侧面板视觉/交互 | 无浏览器自动化；需用户确认布局、主题、窄栏与浮动面板 |
| 客户端经真实 `ctx.connection.fetch` 桥 | 自动测试用 fake context 记录路由；活体 bridge 未经过 |
| Desktop profile | 未在 Desktop 中安装验证 |

## 8. P1 MVP 验证边界（2026-11-18）

> 由 `docs/reference/compatibility.md` §6.1 迁入的当日快照。新增验证追加新小节，不改写本表。

P1 的 MVP 采用体验先行，实现范围与验收见 [P1 实施计划](../plans/archive/p1.md)。已实际执行与未执行的边界如下：

| 已执行 | 未执行 |
| --- | --- |
| Windows Chrome 157（CDP）下独立预览页的真实渲染与交互：面板挂载、生成 CSS 生效、宿主 token 解析、mock 状态加载、目录/详情下钻、四个 Tab 的真实鼠标切换、明暗主题切换，无控制台错误 | DSH 宿主体内加载新版 `client.js` 的视觉与工具链验收 |
| Playwright/Chromium 复跑：左侧状态面板切换 7 个 UI 场景（完整 / 骨架屏 / 慢网络 / 空数据 / 状态错误 / 节点离线 / 未配置）、画幅 320–430、URL 状态同步、重置闭环，无控制台错误 | 真实 Commons 节点 + 真实 Host 路由下的面板端到端操作 |
| 画幅拖拽跟手与光标锁定（2026-11-20）：居中/锚定两段布局的边缘-指针 1:1、全视口蒙层的命中/光标/移除、经典滚动条复跑、边界 clamp、键盘/双击/Esc/URL 回归，1895 项断言通过，`file://` 产物冒烟通过 | DSH 宿主体内右栏拖拽与面板视觉验收（P1-08） |
| 客户端契约测试 12 项（产物形态、注册面、释放、CSS 作用域、骨架屏、无 `react-dom` 依赖、mock 与预览壳不进产物）+ `api.spec.ts` 3 项响应分类断言 | Synapse 与 DSH Desktop 的活体验证 |
| `fmt:check` / `lint` / `build` / 单元 / 契约 / 集成 / e2e 门禁 | |

预览页中的 `--dsw-*` 变量是**宿主主题垫片**，仅用于脱离 DSH 时模拟宿主环境；真实主题值以 DSH 宿主题包为准，因此预览观感不等于实机观感。预览页不发起任何网络请求，`api/dsh-commons/*` 由内存 transport 应答，故本节不把它计入 Host 路由验证。

新增的构建期约束（不改变宿主契约）：产物外部依赖仍只有 `react` 与 `react/jsx-runtime`；Radix 的 `react-dom` 需求由本地 shim 内联；生成 CSS 只作用于 `.dshc-root`，不含全局 reset 或 `:root` 变量。

## 9. 文档迁移后的上手流程复跑（2026-11-20）

按 [getting-started.md](../getting-started.md) 的步骤实际执行（Node 26.7.0 / pnpm 10.34.9）：

- 单节点：`DSH_DB_DRIVER=pglite DSH_AUTO_MIGRATE=true DSH_ADMIN_TOKEN=dev-admin-token DSH_KEY_FILE=./.data/getting-started/key.json DSH_PUBLIC_BASE_URL=http://127.0.0.1:18090 PORT=18090 node apps/node-server/dist/main.js`
  - `/health` 200、`/ready` 200 `{"database":"ok"}`、`/.well-known/dsh-commons` 返回 nodeId 与端点；
  - 发布 `echo.echo@1.0.0`：无 token → `401 UNAUTHENTICATED`，带 token → 201；`GET /v1/catalog/capabilities` 返回带 `signer` / `signature` 的条目。
- 双节点：`pnpm seed:two-nodes` 输出 `probe   A -> B invocation succeeded`（进程随后 Ctrl+C）。
- 文档门禁：`pnpm docs:check --strict`、`pnpm docs:config:check` 通过；`pnpm verify`（fmt / lint / build / unit 328 / contract 19 / integration 30 / e2e 89）通过。

这些是**本机**执行结果；Docker、真实 Synapse 与 DSH 实机仍未验证，登记在 [gaps.md](gaps.md)。

## 10. 预览页源码定位（code-inspector，2026-11-20）

`dev:ui` 接入 `code-inspector-plugin` 后的实际执行（WSL2 / Ubuntu-26.04，Node 26.7.0，headless Chrome 154 + CDP，端口 4175 避开 4173 上的旧 server）：

- `/preview/?scene=ready` 加载后 `<code-inspector-component>` 已挂载：`lang=zh`、`hotKeys=shiftKey,altKey`、`port=5678`；DOM 中 204 个节点带 `data-insp-path`，值为相对仓库根的 `插件路径:行:列:组件名`。
- 按住 Alt+Shift 移动指针，overlay 显示 `plugins/dsh-plugin/src/client/components/status.tsx:156:13`；在同一位置按下鼠标，辅助服务收到请求，`launch-ide` 以 `-g -r /home/cyrene/codes/dsh-commons/plugins/dsh-plugin/src/client/components/catalog.tsx:242:13` 拉起编辑器命令（用记录参数的 stub 代替真实编辑器断言）。
- 插件只在 `serve` 生效：`build:client` 与 `build:preview` 重跑后 `client.js`（228,615 B）与 `preview/preview.js`（472,597 B）与接入前逐字节一致，二者都不含 `code-inspector` / `data-insp-path`。
- 已知上游行为：Vite 插件仍会往 `<head>` 插入一个空的 module 脚本（`transformIndexHtml` 对固定的 `main.js` 走 `existsSync` 提前返回）；真正的客户端代码随入口模块注入，功能不受影响。
- 未执行：Windows 侧真实编辑器窗口的打开与光标定位（headless 无法观察 GUI）。本机用 `plugins/dsh-plugin/.env.local` 的 `CODE_EDITOR=cursor` 指向带 Remote-WSL 的 Cursor，登记在 [gaps.md](gaps.md)。

## 11. 右侧视口只放业务控件：目标节点迁到预览控制台（2026-11-20）

`TargetPicker` 从 `components/status.tsx` 和面板目录头移除：`CommonsPanel` 只接收 `target` 输入（缺省本机；Host 半尚未接线），预览页左侧控制台负责演示切换，节点选择不再出现在产品面板里。

实际执行（WSL2 / Ubuntu-26.04，Node 26.7.0，headless Chrome 154 + CDP，4173 dev server，1400×1000）：

- 左侧控制台出现「目标节点」分段控件（本机 / `peer-b` / `archive`）；右侧 `.dshc-root` 内没有 `.dshc-u-targetbar`，也没有任何 `dshc-u-target*` 按钮。
- 真实指针点击切换：本机目录 2 行 → peer 目录 4 行 → `archive` 的 `PEER_UNREACHABLE` 错误块 → 切回本机恢复正常；URL 同步为 `?scene=ready&target=peer-b&theme=light&lang=zh&frame=390&height=844&session=on`；无控制台错误。
- `build:preview` 后的单文件 IIFE 以 `file://` 打开复跑：目标控件、目录切换与无控制台错误均通过（`file://` 下 URL 不跟踪状态属既有行为）。
- 门禁：`pnpm test`（unit 328 → 334，含新增 3 项面板表面契约与 3 项目标解析断言）、`pnpm fmt:check`、`pnpm lint`、`pnpm build` 通过。
- 产物：`client.js` 221,954 B（移除节点 rail 及其各档响应式规则）；`preview/preview.js` 469,160 B。
- 未执行：真实 DSH 宿主传入 `target` 的绑定与视觉验收，仍归 P1-08，见 [gaps.md](gaps.md) §1。
