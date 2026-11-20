---
title: ADR-0005：DSH 侧使用原生插件 bundle，而不是 MCP 桥
type: adr
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-20
applies_to: DSH 0.2.2-rc.2
---

# ADR-0005：DSH 侧使用原生插件 bundle，而不是 MCP 桥

> 状态：已接受 · 日期：2026-11-16
> 关联：[`README.md`](../../README.md) 路线图 P1、[`guides/dsh-plugin.md`](../guides/dsh-plugin.md)、[`reference/compatibility.md`](../reference/compatibility.md) §5

## 背景

P0 收口时，为了验证"DSH 能否调用远端 Commons 能力"，在 `.data/live` 下写了一个一次性 MCP 桥：

- `commons-mcp.mjs` 用本机节点私钥签名，把 `list_capabilities` / `invoke` 暴露为 MCP 工具；
- profile 安装一个纯配置 bundle `@local/dsh-commons-mcp`，由 `@deepseek-ai/dsh-mcp-client` 连接本地 HTTP MCP 服务。

它证明了端到端可行，但不适合作为交付形态：

1. 多一个需要自行启动、自签证书/端口/健康检查的进程；
2. 没有用户界面，能力发现、授权、审计只能靠对话或 curl；
3. 工具是静态的两个，无法按会话或能力动态注册，也无法利用 manifest 的输入 schema；
4. MCP 客户端生命周期、重连与错误映射是额外的维护面，且不属于 Commons 协议。

同时，上游 DSH 0.2.2-rc.2 已提供足够的原生扩展点：

- `dsh.bundle.patch` + `cordis.patch.yml` 安装 Host 插件行；
- `dsh.client` + `window.__ModuleLoader__.load` 加载浏览器半；
- `ctx.tools.register` / `agent.ctx.tools.register` 按作用域注册工具；
- 右侧栏 `ctx.sidebarRightTabs` + `sidebar.right.pane.tab` + `ctx.sidebarRight.openTab`；
- `ctx.connection.fetch.register` 提供 owner-only 的 `/api` exact route；
- `ctx.credentials` 保存管理 token，配置只写名字。

第三方插件 `dsh-better-sidebar@0.32.1` 已在同一版本上使用右侧栏与自定义 `/api` 路由，说明路径可用。

## 决策

1. **交付一个原生 bundle**：`plugins/dsh-plugin`，包含 Host 半（`lib/index.js`）和 Client 半（`src/client/` 的 TSX 构建成 `client.js`），通过 `cordis.patch.yml` 插入一行 `dsh-commons`。
2. **适配逻辑独立成包**：`packages/dsh-adapter` 只做 Commons ↔ DSH 的映射（命名、schema 投影、描述、渲染、启用状态、出站网关），不 import 任何 `@deepseek-ai/*`；DSH API 用本地结构化类型声明，运行时兼容性靠活体验证。
3. **工具暴露策略**：
   - 默认只注册一个只读工具 `commons_catalog`；
   - 能力工具在用户通过面板显式启用后，注册到当前会话的 `agent.ctx`，关闭即释放；
   - 不提供通用 `invoke` 工具，管理员操作不进入模型工具面。
   - 不使用 `deferLoading` 作为 MVP 机制：当前公开 API 只为"工具集合变化"写入 `tool-addition` 记录，无法为已声明的 deferred 工具补写激活记录。
4. **面板数据只走 Host 路由**：浏览器半 `fetch('api/dsh-commons/...')` → `ctx.connection.fetch` 路由 → `CommonsGateway` → 节点 HTTP / `DshClient`。私钥与管理 token 永不进入浏览器。
5. **一个 bundle，管理能力由配置门控**：`admin.enabled` 与 token 决定是否注册管理路由；普通用户不需要、也不应持有节点管理 token。
6. **身份复用节点密钥**：`identity.keyFile` 指向 node-server 的 key 文件（或 `DSH_KEY_FILE` / `DSH_PRIVATE_KEY_JWK`），默认 subject 为 `node:<nodeId>`。插件不自动生成新身份。
7. **容忍式启动**：配置缺失或 key 不可读时插件仍激活，只注册状态/错误路由，由面板解释如何配置；不静默失败，也不阻塞其它插件。

## 后果

正面：

- 没有额外进程与端口；工具、面板、配置、凭证在同一 Host 进程内；
- 能力工具按会话显式启用，默认上下文成本只有 `commons_catalog`；
- 远程 manifest 的输入 schema 可以直接变成工具参数（投影到 DSH 支持的 JSON Schema 子集）；
- 管理 token 通过 credentials 保存，配置可安全分享；
- 浏览器半是普通的 bundle 客户端模块，可继续使用 DSH 的槽位、主题与 locale。

负面/限制：

- 绑定 DSH 0.2.x 的 bundle 与槽位格式；上游变更需要跟随（版本记录在 `docs/reference/compatibility.md`）；
- Host 半零 `@deepseek-ai/*` 依赖意味着没有编译期 API 校验，只能靠活体验证与结构化测试兜底；
- 启用状态是进程内内存态，DSH 重启后能力工具回到默认关闭；
- 本地节点不能自己调用自己（协议要求 issuer 是已登记 peer），面板只允许调用 peer；
- 用户态看不到 grants/audit 汇总，除非同时有该节点的 admin token；用户级 API 留待 P1。

## 何时重新评估

- DSH 插件 API 出现破坏性变更，或结构化类型维护成本超过引入 `@deepseek-ai/*` devDependency 的成本；
- 需要把插件发布到 npm（届时 Host 半需自包含打包或发布 workspace 依赖）；
- 服务侧需要把 DSH Agent 发布为 Commons 能力（`provider.kind: 'dsh'`），这是另一条适配方向，不在本 ADR 范围。
