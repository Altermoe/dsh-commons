---
title: P1 DSH Desktop 客户端验收记录
type: evidence
status: current
audience: [contributor, operator, agent]
owner: cyrene
verified: 2026-11-24
applies_to: DSH Desktop 0.2.2-rc.3，Windows
---

# P1 DSH Desktop 客户端验收记录（2026-11-24）

在**正在运行的 DSH Desktop 客户端**里安装仓库构建的 bundle，用两台真实 Commons 节点验收右侧面板、Host 路由、会话工具和跨节点调用。与 [P1 DSH CLI 验收](p1-dsh-cli.md) 互补：那次宿主是 PowerShell 启动的独立 `web`/`headless` profile（DSH 0.2.2-rc.5），本次是随桌面应用打包的 `desktop` profile（DSH 0.2.2-rc.3），全程不重启应用。

页面侧用 Windows UI Automation 读取元素树并驱动点击，关键状态截图留档；节点侧用管理 HTTP 交叉核对，确认面板显示与真实后端状态一致。

## 1. 环境与数据

| 项 | 实际值 |
| --- | --- |
| 宿主 | DSH Desktop `0.2.2-rc.3`（Electron 打包，`app.asar/package.json` 版本一致） |
| profile | `desktop`（`C:\Users\Administrator\.dsh\profiles\desktop`），验收期间客户端持续运行 |
| 系统 / 运行时 | Windows Server 2025 `10.0.26100`，Node 26.12.0，pnpm 10.34.9 |
| 构建 | 仓库 `pnpm install --frozen-lockfile && pnpm build` 通过，`client.js` 与 `lib/` 无源码外改动 |
| 节点 A（`local`） | `http://127.0.0.1:18081`，独立 Ed25519 密钥、内存 PGlite，发布 `echo.echo` |
| 节点 B（`b`） | `http://127.0.0.1:18082`，独立 Ed25519 密钥、内存 PGlite，发布 `echo.echo`、`sleep.sleep` |
| 信任 | A 把 B 登记为 `catalog` 信任；B 把 A 登记为 `invoke` 信任并签发 `node:<A>` 的 echo/sleep grant |

两台节点由测试脚手架在仓库 `.data/desktop-verify/` 下生成密钥并常驻（脚本与截图属于本机验证材料，已 gitignore，不入库）。目录、签名、调用、审计均走真实 HTTP 与真实签名协议；数据库是内存 PGlite，进程退出即丢。

## 2. 安装与运行时重载

- 用 `plugin_manager` 的 `install_bundle`（目标为本地目录 `plugins/dsh-plugin`）安装，返回 `application: applied`。profile 的 `package.json` 增加 `link:` 依赖与 `dsh.profile.bundles` 条目，Loader 行 `include:dsh-commons` 为 `enabled: true`、`fiberPhase: active`。等价 CLI 安装见[插件指南](../guides/dsh-plugin.md) §1。
- 客户端半同时生效，未重启客户端：会话头出现「Commons」按钮（`打开 Commons 面板`），右栏「新标签页」指南页列出「Commons」条目，右栏出现 `Commons` 标签页，与原有「文件」标签页并列。
- 未配置时面板显示 `COMMONS_PLUGIN_KEY_UNAVAILABLE`、缺失说明和可直接复制的配置块，并提供「重试」。
- 在 profile 的 `cordis.patch.yml` 为目标行写入配置后保存，插件行在运行中重载：`commons_catalog` 立即注册到**当前正在进行的会话**并出现在模型工具列表，面板「重试」后进入已配置状态。实测配置块：

```yaml
- id: dsh-commons
  name: "@dsh-commons/dsh-plugin"
  config:
    identity: { keyFile: <repo>/.data/desktop-verify/keys/node-a.json }
    node: { alias: local, endpoint: 'http://127.0.0.1:18081' }
    peers:
      - alias: b
        endpoint: 'http://127.0.0.1:18082'
        nodeId: 'dsh:JavsWFop0V-CC_6JgRekMllz-enTYEQ96Kjj7o1UJ18'
        publicKeyJwk: { kty: OKP, crv: Ed25519, x: 'MXu074gCa78Ujun3Qeqro0I0NVQF_TiWkpZN2i_eC14' }
    admin: { enabled: true, tokenKey: DSH_COMMONS_ADMIN_TOKEN }
```

结论：**desktop profile 支持 bundle 行与行配置的运行时重载**；安装、配置、降级都不需要重启客户端。

## 3. 验收结果

### 3.1 面板注册面与空态

| 项 | 结果 |
| --- | --- |
| 会话头入口 | 「Commons」按钮存在，点击在右栏打开 `Commons` 标签页 |
| 指南页入口 | 右栏「+」的指南页列出「Commons」，点击打开 `Commons` 标签页 |
| 未配置态 | `COMMONS_PLUGIN_KEY_UNAVAILABLE` + 配置块 + 「重试」，无崩溃 |
| 已配置身份 | 「我的」页显示 subject `node:dsh:Fcaol...` 与身份 `dsh:Fcaol...`，与节点 A 的 nodeId 一致 |
| 社区空态 | 真实 Host 未返回 `community` 载荷时显示「当前 Host 尚未提供社区服务。」，能力频道与导航仍可用 |
| 能力频道 | 已验证目录渲染为频道行；发布 `text.greet` 后频道计数从 1 变为 2（`Echo A`、`Greet`），各自显示来源节点与权限数 |

### 3.2 会话工具

「我的 → 会话工具」显示「查找能力/内置的目录查询工具」和「当前没有额外工具」。面板通过 `tools` 路由读取会话工具列表；默认的 `commons_catalog` 也实际注册进了当前会话，直接调用返回：

```
2 nodes, 3 capabilities.
node local ... dsh:FcaolqU0ORzdlv1M39gIrg2RuHrj30rioZy9WxXH3dY at http://127.0.0.1:18081
  - echo.echo@1.0.0 — Echo A
node b (peer) ... dsh:JavsWFop0V-CC_6JgRekMllz-enTYEQ96Kjj7o1UJ18 at http://127.0.0.1:18082
  - echo.echo@1.0.0 — Echo B
  - sleep.sleep@1.0.0 — Sleep B
```

### 3.3 运行能力（真实跨节点调用）

「我的 → 运行能力」的远程节点下拉来自已配置 peer，能力下拉来自 B 的**已验签目录**（`Echo B · 1.0.0`、`Sleep B · 1.0.0`）。选择 `node-b` / `Echo B`，用 JSON 输入 `{"from":"dsh-desktop","round":1}` 发送：

- 面板显示「请求成功」，输出回显 `from/round`、`subject`、`capability`、`scopes`。
- 「技术详情」显示 `succeeded`、请求 ID `65a43149-bad0-4a1d-8b80-284cb87c6937`、尝试 1 次、8 毫秒。
- 节点 B 的管理审计按同一 requestId 查到一条 `allowed/succeeded/200/8ms` 记录，issuer 为 A、audience 为 B、subject 为 `node:<A>`，与面板一致。

### 3.4 错误路径

| 触发 | 面板结果 |
| --- | --- |
| 撤销 B 上的 sleep grant 后调用 `Sleep B` | 「请求失败」+ `GRANT_REVOKED`（403，可重试：否，`details.missingScopes: ["sleep.execute"]`） |
| JSON 输入为 `{` | 本地校验错误 `INVALID_JSON`「输入不是合法 JSON。」，不发出请求 |
| 未配置管理令牌时打开「节点管理」 | 「节点管理需要令牌」+「设置管理令牌」入口 |

### 3.5 管理面

| 动作 | 结果 |
| --- | --- |
| 写入管理令牌 | 显示「令牌已保存」，来源 `file`，出现「移除令牌」；令牌值未出现在可访问性树的任何文本中（0 处匹配） |
| 移除管理令牌 | 二次确认「移除已保存的管理令牌？」→「令牌已移除。」 |
| 访问授权 | 空态 → 表单创建 `node:<B>` / `echo.echo` / `echo.read` / 到期 `2027-12-31` → 列表出现 `echo.echo`、授权对象与到期时间，提示 `已保存授权：1e42f9dc-…`；节点 A 的 `GET /v1/grants` 返回同一 grantId、subject、scopes、expiresAt |
| 信任节点 | 列出 `node-b` 与 `http://127.0.0.1:18082`，含「撤销信任」与「技术详情」 |
| 发布 | 发布 `text.greet@1.0.0` → 「能力 text.greet@1.0.0：published」；节点 A 的签名目录出现 `text.greet@1.0.0`，signer 为 A |
| 调用记录 | 本地节点没有入站调用时显示「还没有请求记录。」，与 `GET /v1/audit/invocations` 的空结果一致 |

### 3.6 主题、语言与容器宽度

- 主题：宿主切到深色后整个面板即时转为深色（底栏、频道行、错误块、管理表单均用宿主 `--dsw-*` token）；切回浅色后恢复。改动前 profile 为浅色、简体中文，验收后已复原。
- 语言：宿主切到英文后，面板主页、空态、个人页、运行能力、节点管理、错误提示全部为英文；切回中文后恢复。
- 宽度：右栏默认 520 px；拖到约 299 px 时（compact 档）频道行、标签页与底栏仍完整可读；拖到约 900 px 时（expanded 档）列表横向铺开、底栏成为居中胶囊。截图未发现横向裁切；验收后拖回原宽度。

## 4. 仓库门禁

本轮没有改源码，重新安装依赖后复跑了构建与测试：

| 门禁 | 实际结果 |
| --- | --- |
| `pnpm install --frozen-lockfile`、`pnpm build` | 通过；`client.js` 与 `lib/` 无 diff |
| `pnpm fmt:check`、`pnpm lint` | 通过，0 warning / 0 error |
| `pnpm test:all` | 52 个测试文件、559 项测试通过 |
| `pnpm docs:check --strict`、`pnpm docs:config:check` | 通过，0 error / 0 warn |

## 5. 与计划条款的对应

- [服务包设计](../plans/p1-service-package.md) §2「插件 Host 与面板」：在真实 desktop profile 复核面板、同源 `/api` 桥、凭证不读回和缺省 `community` 载荷。
- 同一计划 §8「自动与实机验证」：把 DSH Host 校验从 CLI profile 扩展到桌面打包应用；同时确认生产 `client.js` 在此宿主下正常工作。
- [P1.1 改进计划](../plans/archive/p1.1-community-discovery-and-join.md)「真实 Host 与双节点」：两台真实节点的目录、签名与跨节点调用已在桌面面板走通；社区发现、站内会话和成员读回仍依赖 Host 社区接线。

## 6. 截图与原始输出

截图和 UI Automation 元素树转储在本机 `.data/desktop-verify/`（gitignore，不入库）。主要文件：

- 安装与入口：`app-after-install.png`、`guide-page-01.png`、`guide-open-commons-01.png`
- 未配置 / 已配置：`panel-unconfigured-01.png`、`panel-configured-01.png`、`panel-unconfigured-after-reload.png`
- 运行能力：`panel-invoke-03.png`、`panel-invoke-result-01.png`、`panel-invoke-result-details.png`
- 错误路径：`panel-invoke-nogrant-details.png`、`panel-invoke-invalid-json.png`
- 管理面：`panel-admin-notoken-01.png`、`panel-secrets-saved-01.png`、`panel-grant-created-01.png`、`panel-admin-published-01.png`
- 主题 / 语言 / 宽度：`theme-dark-01.png`、`lang-en-dark-chat.png`、`layout-narrow-01.png`、`layout-expanded-01.png`

## 7. 边界（未验证）

- **真实社区载荷**：真实 Host 仍未返回 `StatusPayload.community`，本次只验证能力平面与社区空态；房间、成员、消息的实机交互依赖服务包 C1–C3 的 Host 接线，见[缺口清单](gaps.md)。
- **右栏 `params.target`**：桌面内置入口只打开本机目标；以 `params.target = 'b'` 打开 peer 目录需要在页面内调用右栏导航 API，本次未在 Desktop 重驱（CLI 验收已覆盖该 API 行为）。
- **冷启动**：本次为不重启应用的热安装与热重载，未复测重启后从磁盘配置加载插件。
- **mini 档（<260 px）**：跟踪右栏有 300 px 拖拽底线，本次用拖拽覆盖 compact/wide/expanded，未构造浮动分栏取得 220 px 面板。
- **渲染进程 console**：打包 Desktop 应用未提供本轮可用的 console 采集渠道，只按可见错误块、面板状态和后端交叉核对判断；未声称 console error 为 0。

## 8. 复跑

1. 仓库执行 `pnpm install --frozen-lockfile && pnpm build`。
2. 用测试脚手架起两台节点（独立密钥、PGlite、固定端口 18081/18082），B 发布 echo/sleep 并给 `node:<A>` 签发 grant，A 把 B 登记为 catalog peer；密钥与节点信息落在 `.data/desktop-verify/`。
3. 在 DSH Desktop 的 `desktop` profile 安装 `plugins/dsh-plugin`（`plugin_manager` 本地目录安装，或插件指南 §1 的 `dsh plugin add link:`）。
4. 把 §2 的配置块写入 profile 的 `cordis.patch.yml`，保存后确认 `commons_catalog` 出现在会话工具列表、面板显示已配置状态。
5. 用 UI Automation 或人工按 §3 逐项点击；管理类写入可用节点 `x-dsh-admin-token` 的管理 HTTP 交叉核对。
6. 验收后撤掉配置与 bundle、移除测试令牌并停止节点；本次实测已按此清理，profile 的 `package.json` 与 `cordis.patch.yml` 恢复为安装前内容。
