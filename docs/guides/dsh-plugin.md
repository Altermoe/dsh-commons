---
title: DSH Commons 插件
type: guide
status: current
audience: [user, operator, agent]
owner: cyrene
verified: 2026-12-08
applies_to: DSH 0.2.2-rc.5 CLI、DSH Desktop 0.2.2-rc.3 随附的 Web 宿主
---

# DSH Commons 插件

> 关联：[`ADR-0005`](../adr/0005-dsh-native-plugin-bundle.md) · [`兼容性与限制`](../reference/compatibility.md) · [`specs/001`](../../specs/001-cross-node-invocation/spec.md) · [P1 实施计划](../plans/archive/p1.md)

DSH Commons 插件把 Commons 能力平面接进 DSH：一个常驻的只读目录工具、按会话显式启用的能力工具，以及一个右侧栏面板（用户视图 + 管理视图）。

插件由两部分组成：

| 部分 | 文件 | 作用 |
| --- | --- | --- |
| Host 半 | `plugins/dsh-plugin/lib/index.js` | 工具注册、`/api/dsh-commons/*` 路由、密钥/凭证、出站调用 |
| Client 半 | `plugins/dsh-plugin/src/client/` → `client.js` | 右侧栏 Tab、会话头按钮、面板 UI |

Client 半用 React 18 + TSX 编写，由 `plugins/dsh-plugin/scripts/build-client.mjs`（rolldown，oxc 基建）打成 `client.js`：它是 `window.__ModuleLoader__.load` 工厂产物，**不要手改**；React 与 `react/jsx-runtime` 从宿主模块表读取，其余依赖内联。

适配逻辑在 `packages/dsh-adapter`，不依赖任何 `@deepseek-ai/*` 包；DSH 只作为运行时宿主。

## 0. 不装 DSH 也能看 UI（UI 开发者预览页）

独立的 UI 开发者预览页可以离线运行，使用与 DSH 插件相同的面板组件和样式。常用场景按正式社区载荷渲染，预览数据由内存 transport 提供。 [面板入口](../../plugins/dsh-plugin/src/client/components/panel.tsx) · [预览场景](../../plugins/dsh-plugin/src/client/preview/scenarios.ts)

```bash
pnpm --filter @dsh-commons/dsh-plugin dev:ui
# Vite dev server，打开 http://127.0.0.1:4173/
# 改 src/client/** 由 React Refresh 就地更新，面板状态保留；
# 改 dshc-u-* 类或 uno.config.mjs 会自动重跑 build-css 并刷新样式。
# 启动日志里的 Inspect 行是 http://127.0.0.1:4173/__inspect/：
# 按模块（含 src/client/components/*.tsx）列出文件路径与各插件的转换结果，
# 用来核对某个组件实际经过的 transform 链；仅 dev server 提供，构建产物不含它。
# 页面内定位：按住 Alt+Shift 悬停看组件文件:行:列，点击在编辑器打开（同样只在 dev）。

pnpm --filter @dsh-commons/dsh-plugin preview
# 生产形态：先 build:preview 产出单文件 IIFE，再起 127.0.0.1:4173 静态服务。
# 也可直接双击 preview/index.html（需先跑 build:preview）。
```

页面内的源码定位由 `code-inspector-plugin` 提供，只挂在 Vite 的 `serve` 上：

- 按住 `Alt+Shift`（macOS 为 `Option+Shift`）移动指针，组件上会浮出「文件:行:列」，点击即交给编辑器打开并定位光标；不按组合键时面板行为不变。
- 编译期只为 dev 模块的 JSX 元素写入 `data-insp-path`（相对仓库根），`client.js` 与 `preview.js` 都不含该属性，也不含插件客户端。
- 编辑器由 `launch-ide` 按运行中的进程自动识别。**dev server 跑在 WSL 时，Windows 侧 IDE 不出现在 `ps` 里**，需在 `plugins/dsh-plugin/.env.local`（已 gitignore）指定，例如 `CODE_EDITOR=cursor`；也可写 `CODE_EDITOR=/path/to/bin/code` 指向任意编辑器。该文件按需创建，不影响其他成员。
- 插件会另起一个本机 HTTP 辅助服务（默认 `5678`），接收页面发来的"打开文件"请求。只在可信的本机开发环境使用，不要把它暴露到共享网络或容器外。

页面分左右两块：

- **左侧状态面板**（预览页 chrome，不属于产品 UI）：场景、目标节点、会话、面板语言、主题、画幅（宽度预设 + 当前「宽 × 高 · 档位」读数 + 重置画幅）、重置 mock 数据。
- **右侧画幅**：就是真实的 `CommonsPanel` 组件树；只在挂载前把网络边界换成内存 transport（`api.ts` 的 `setTransport`），`client.js` 不含任何 mock 数据。画幅内容盒宽高即面板实际拿到的内容尺寸，可用右 / 下 / 右下角三个句柄拖拽调整，或从预设切换（仅预览 chrome，`client.js` 不含这些标记）。

场景（`scene`）覆盖各种 UI 状态：

| 场景 | 复现的状态 |
| --- | --- |
| `ready` | 社区、会话和成员，含本地目录与能力频道，按正式社区载荷渲染 |
| `mvp` | 早期 MVP 的贴纸、位置卡等富内容示例 |
| `discovery` | 无创建权的新人可通过域名、邀请和多源索引发现社区，并在另一份 DSH 登录后读回成员关系 |
| `nocommunity` | Host 省略社区载荷时，能力频道和 Commons 节点入口可用 |
| `operator` | 可新建会话，对综合讨论有运营权限，在求助答疑是普通成员 |
| `nonoperator` | 普通成员可参与会话，并管理自己的视图 |
| `skeleton` | 所有路由挂起，骨架屏（app bar、搜索胶囊、列表行）常驻 |
| `slow` | 2.4 秒后才返回，先看到骨架再看到数据 |
| `empty` | 没有社区数据、没有能力目录 |
| `error` | `status` 返回 500，面板顶部提示可打开通知面板查看解决办法并重试 |
| `offline` | peer 全部离线，调用返回 `PEER_UNREACHABLE` |
| `unconfigured` | 未设置签名身份，显示社区发现和插件设置入口 |

底栏有「成员」「聊天」「我的」。成员资料用共同群组和频道进入会话。聊天页可展开社区并按群组、频道或未读筛选。选 `operator` 后，从「聊天 → 社区详情 → 频道运营」查看该社区可管理的会话和授权审计。会话信息页可进入该会话的「运营管理」。已加入的成员可在社区详情底部退出。个人会话菜单和运营确认框会标明影响范围。 [社区 IM 验证记录](../evidence/p1-im-ui.md)

「我的 → 插件设置」始终可打开。配置签名身份后，Commons 分组会显示对应的能力入口。「我的 → 编辑资料」显示主要资料及其来源。在「社区资料」中搜索或选择已登录的站点，即可修改该站点的显示名称和头像。「我的 → 账号」提供站点登录、通行密钥和会话管理。 [资料编辑](../../plugins/dsh-plugin/src/client/im/settings/edit-profile.tsx) · [社区账号](../../plugins/dsh-plugin/src/client/im/community-accounts.tsx)

预览把当前身份可见的数据放在 `GET api/dsh-commons/status` 的 `community` 字段中，消息历史、成员和资料按需读取。共享写入、审计和个人会话操作保留在同一份内存状态中，切换场景或使用「重置 mock 数据」可重新加载种子。 [预览 transport 测试](../../plugins/dsh-plugin/src/client/mock/im-transport.spec.ts)

打开 `?scene=discovery`，从聊天页点「发现与加入」。左侧可复制站点地址、一次性邀请和索引地址。用邀请创建站内账号并确认加入，再从左侧切换「公司 DSH」，按域名浏览并登录已有账号，点「查看我加入的社区」回到聊天页。在「社区来源」预览并订阅两份索引，切换左侧的校友会索引响应后刷新该来源，即可查看缓存提示或空清单撤回。 [发现与加入验证](../evidence/p1-im-ui.md)

- 预览控制台的 `target` 选择面板展示的节点目录（`local` / `peer-b` / `archive`）。产品入口由 DSH 右栏导航将目标别名传给 `CommonsPanel`，缺省时使用本机目录。 [右栏接线](../../plugins/dsh-plugin/src/client/index.tsx)
- `session` 开关控制是否传入 `sessionId`，用于验证会话级操作被禁用的形态。
- 画幅可拖拽：右句柄改宽、下句柄改高、右下角句柄同时改两轴（指针便利，不参与键盘）；右/下句柄可聚焦，方向键 ±8、Shift ±32、Home/End 到边界、双击重置、拖拽中 Esc 取消，拖拽时显示实时尺寸/档位徽标。宽 220–1200（默认 390）、高 420–1100（默认 844），预设 220 / 300 / 390 / 480 / 720 / 1000。
- 拖拽时被拖边缘始终贴着指针：画幅居中对称增长，被拖边缘移动 1px 时宽高变化 2px；画幅超过舞台可用宽高后改为 1:1（锚定在内容起点）。拖拽期间覆盖一层全视口透明蒙层接管光标，面板内容退出命中测试，控件与原生滚动条在指针下方扫过也不会让光标闪烁。
- 档位读数（迷你 / 窄 / 常规 / 宽 / 扩展）只在预览层出现，对应宿主右栏：浮动分栏最窄 220px、右侧栏拖拽底线 300px、默认约 45% 视口、最大 70%。
- 状态同步进 URL，可直接交付复现链接：`?scene=skeleton&theme=dark&lang=en&frame=320&height=844&session=off&target=peer-b`；`frame` 为宽、`height` 为高、`target` 为节点别名，非法值回退默认、越界值 clamp（`file://` 下 `replaceState` 失败时忽略）。
- mock 有状态：启用/停用工具、发起调用写入审计、创建/撤销 grant 都会影响后续响应；错误路径也可复现（离线节点 `PEER_UNREACHABLE`、无授权 `NO_GRANT`、签名校验丢弃条目）。
- 面板从 `--dsw-*` 宿主 token 取色，并统一映射卡片层次、蓝色强调色和控件文字。浏览器回归将相同载荷分别送入独立预览和正式插件产物，比对关键界面在明暗主题下的布局和计算样式。 [面板样式](../../plugins/dsh-plugin/src/client/styles.ts) · [产物比对用例](../../plugins/dsh-plugin/tests/browser/panel-parity.spec.mjs)

实施范围与验收见 [P1 MVP 界面修改计划](../plans/archive/p1-mvp-ui-revision.md) 和 [验证记录](../evidence/p1-im-ui.md)。

## 1. 安装

前置：

- DSH 0.2.2-rc.5（PowerShell CLI 验收版本，见 [兼容性说明](../reference/compatibility.md#5-dsh-插件集成)）；
- 本仓库已 `pnpm install && pnpm build`；
- 只使用社区时，安装即可。能力调用需要 Commons 节点身份，可用 `pnpm node:keygen` 生成，或复用已运行节点的密钥文件。[身份配置](../../packages/dsh-adapter/src/config.ts)

先构建本仓库（Host 半走 tsc，Client 半走 rolldown）：

```bash
pnpm build
```

在 DSH 中安装本地 bundle：

- Web / Desktop：**Plugins / 插件** → **Add plugin** → 选择 `plugins/dsh-plugin` 目录；
- 或 CLI：`dsh plugin --profile <profile> add link:/path/to/dsh-commons/plugins/dsh-plugin`。

在 Windows PowerShell 中可用隔离的 profile 复验。启动命令会输出本机 Web 登录地址。

```powershell
$env:DSH_HOME = Join-Path (Get-Location).Path '.data/dsh-cli-verification'
$bundle = (Resolve-Path -LiteralPath 'plugins/dsh-plugin').Path.Replace('\', '/')
dsh plugin --profile web add "link:$bundle" --offline
dsh --profile web --no-open --host 127.0.0.1 --port 0
```

若 profile 里还装着 P0 时期的验证桥 `@local/dsh-commons-mcp`，先停用或移除它，避免两套 Commons 工具同时出现在模型工具列表里。

安装后 `cordis.patch.yml` 出现：

```yaml
- insert:
    - id: dsh-commons
      name: '@dsh-commons/dsh-plugin'
```

首次安装后，在本机 Commons 的聊天首页可以练习加入社区、查看开站演示，或直接打开「发现与加入」。首次引导的检查点随当前 DSH profile 保存。「我的 → 帮助 → 新手引导」可以随时从头运行，退出后清理本次运行的临时数据。[我的页面](../../plugins/dsh-plugin/src/client/im/profile-screen.tsx) · [引导回归](../../plugins/dsh-plugin/tests/browser/onboarding.spec.mjs)

「在我的电脑上操作」提供部署命令和回读步骤。[开站向导](../../plugins/dsh-plugin/src/client/onboarding/hosting.tsx) · [Docker 部署指南](community-docker.md)

社区发现与聊天默认开启，首次启动无需设置环境变量。要使用能力工具，在「插件 → DSH Commons」或「Commons → 我的 → 插件设置」填写节点签名密钥文件路径并保存。[设置表单](../../plugins/dsh-plugin/src/client/components/plugin-settings.tsx) · [启动回归](../../tests/e2e/dsh-plugin.spec.ts)

本地 `link:` 安装直接引用仓库文件；改动 Host/Client 代码后需要重新 `pnpm build`，并重启 DSH 或重新加载该行。只改面板时可以跑 `pnpm --filter @dsh-commons/dsh-plugin build:client`（类型检查 + 打包），比全量构建快。

DSH 客户端扩展可用 `sidebarRight.openTab('commons', { params: { target: 'b' } })` 打开配置中别名为 `b` 的 peer 目录。会话头和指引页打开本机目录。 [右栏接线](../../plugins/dsh-plugin/src/client/index.tsx) · [实测记录](../evidence/p1-dsh-cli.md)

## 2. 配置

打开插件设置可启停社区、填写宿主上的密钥文件路径、本机节点地址并管理能力对端。「高级设置」包含推荐社区索引、允许访问的私网来源、签名主体、管理认证、自动启用的工具和请求限额。管理令牌在下方的「管理令牌」中单独保存到 DSH 凭证服务。[设置表单](../../plugins/dsh-plugin/src/client/components/plugin-settings.tsx)

「保存设置」通过 DSH 配置编辑器写入当前 profile 并立即重载插件。换用密钥文件前会验证新文件，同时打开的旧表单需重新读取最新设置。配置编辑器不可用的 profile 会显示只读状态，可使用下文的 Loader 配置。[Host 设置实现](../../plugins/dsh-plugin/src/settings.ts) · [Host 回归](../../tests/e2e/dsh-plugin.spec.ts)

从「聊天 → 更多 → 发现与加入」打开社区域名或邀请。尚未加入任何社区时，也可点击聊天列表中央的「发现与加入」。选好已有账号或开户后，在所属站验证页输入面板短码。开包后，所属人可从「我的 → 账号」再次验证 Passkey、委派运营，以及管理设备、通行密钥和恢复码。会话凭证保存到宿主的凭证服务，站点地址清单用于换机导入。常规站点和索引使用 HTTPS。在隔离的本机验收中可把规范回环 origin 加到 `community.allowPrivateOrigins`。 [聊天列表](../../plugins/dsh-plugin/src/client/im/chats-screen.tsx) · [真实 Host 验收](../evidence/p1-dsh-cli.md#2026-11-24-社区运行时复验) · [开包与部署](community-docker.md#开包并验证)

「成员」按站点浏览已加入房间里的成员，打开资料可进入共同群组或频道。「搜索会话和近期消息」查面板摘要，进入房间后可按正文或附件名搜索获权历史。房间信息页可播放音频或下载附件，收藏中的附件仍受原房间可见性约束。可上传媒体、且宿主授予麦克风权限时，群组可录制语音。服务包所属人可从「我的 → 账号 → 服务包 → 运营审计」回查已删除房间的记录。 [Host 回归](../../tests/e2e/community-host.spec.ts) · [面板录音](../../plugins/dsh-plugin/src/client/im/composer/recording.ts) · [包审计入口](../../plugins/dsh-plugin/src/client/im/community-accounts.tsx)

主导航第三项「收藏」可按消息、社区、频道、群组、用户查看。打开社区、房间详情或用户资料后，点击星标即可收藏或取消收藏。消息操作菜单提供「收藏消息」，已有收藏消息可在「收藏 → 消息」打开。收藏保存在当前 DSH profile，社区相关条目随对应站点账号读取。 [浏览器回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs) · [Host 回归](../../tests/e2e/community-host.spec.ts)

打开「我的 → 节点管理 → 添加节点」，填写名称和地址。DSH 检查节点身份并保存连接。列表中的本机连接来自插件设置。节点可访问时，列表会根据当前 DSH profile 在该节点的权限显示「访客」或「管理员」。选择可领取的访客节点，将部署日志里的代码粘贴到「领取凭证」，再点击「领取 root 管理员」。管理凭证由 DSH 凭证服务保存。远端节点使用 HTTPS，本机回环地址可以用 HTTP。 [部署日志指引](community-docker.md#领取节点-root-管理员) · [面板回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs)

在节点详情以管理员身份修改节点名称、能力调用审计上限、审计留存天数、社区媒体单文件上传上限和聊天记录留存天数，再保存。设置保存在所选节点，客户端可在重新打开详情后读回。 [节点设置契约](../../specs/001-cross-node-invocation/spec.md#9-节点运维设置) · [留存范围与部署默认值](community-docker.md#调整节点运维设置)

root 管理员使用同一 DSH profile 登录对应站点后，在「我的 → 账号」完成「验证运营权限」，即可管理本站已加入且服务包启用的社区。节点管理中的节点地址使用该社区的站点地址。 [自动授权契约](../../specs/002-community-service/spec.md#root-管理员的社区运营权限) · [Host 回归](../../tests/e2e/community-host.spec.ts)

在同一节点详情打开「社区运营授权」，选择社区，按站内显示名搜索并选择已加入的成员，再点击「授予权限」。遇到同名成员时，可以核对账号尾号。获授权成员在「我的 → 账号」选中本站并完成「验证运营权限」，就能从社区控制面板打开「邀请」来管理发现策略和邀请。授权限于所选社区。 [授权契约](../../specs/002-community-service/spec.md#节点管理员授予社区运营权限)

如果保存节点设置时节点拒绝了管理凭证，点「返回节点列表」。在标记「凭证校验失败」的节点下，可点「重试校验」重新检查现有凭证，或点「更换凭证」录入新凭证。DSH 会先向所选节点验证管理权限，再保存凭证。远端节点可选择管理令牌或 IAM。本机使用插件设置中的管理认证方式，如需切换方式或启用节点管理，请先打开「插件设置 → 高级设置」。验证通过后重新打开节点提交设置。 [恢复操作](../../plugins/dsh-plugin/src/client/im/admin-screen.tsx) · [浏览器回归](../../plugins/dsh-plugin/tests/browser/managed-nodes.spec.mjs)

节点详情会先检查服务端版本和支持的功能。若领取 root 或节点运维设置置灰，请联系节点管理员按面板显示的最低版本升级服务器，然后重新检查。旧服务器上的已实现功能可通过只读检查继续使用。 [版本声明契约](../../specs/001-cross-node-invocation/spec.md#10-节点服务端版本与功能声明) · [部署升级步骤](community-docker.md#备份升级与恢复)

批量部署也可在 profile 的 `cordis.patch.yml` 覆盖该行。

```yaml
- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
  config:
    identity:
      # 与 node-server 共用同一把 Ed25519 私钥；绝对路径推荐。
      # 也可省略，改用环境变量 DSH_KEY_FILE 或 DSH_PRIVATE_KEY_JWK。
      keyFile: /srv/dsh-commons/.data/node-key.json
    node:
      alias: local
      endpoint: 'http://127.0.0.1:8080'
    peers:
      - alias: b
        endpoint: 'http://127.0.0.1:18082'
        nodeId: 'dsh:...'
        publicKeyJwk:
          kty: OKP
          crv: Ed25519
          x: '...'
    subject: 'node:dsh:...' # 可选；默认 node:<identity nodeId>
    admin:
      enabled: false
      tokenKey: DSH_COMMONS_ADMIN_TOKEN
    tools:
      autoEnable: [] # 例如 ['b/echo.echo@1.0.0']
    limits:
      timeoutMs: 15000
      envelopeTtlSeconds: 60
      maxOutputChars: 6000
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `community` | 否 | 社区默认开启。`recommendedSources` 保存推荐索引，`allowPrivateOrigins` 保存允许访问的私网来源。 |
| `identity.keyFile` | 能力工具需要身份 | 优先使用设置中填写的 node-server 密钥文件。留空时先取 `DSH_PRIVATE_KEY_JWK`，再取 `DSH_KEY_FILE`。[解析与校验](../../packages/dsh-adapter/src/config.ts) |
| `node` | 否 | 本机节点：本地目录、管理接口、健康检查。`alias` 默认 `local` |
| `peers` | 否 | 可直接浏览/调用的目标节点；必须同时给出 `nodeId` 与 `publicKeyJwk`，二者指纹必须一致 |
| `subject` | 否 | 信封 subject；默认 `node:<identity nodeId>`。用户级授权需显式设置 `user:<id>` |
| `admin.enabled` | 否 | 是否注册管理路由；默认 `false` |
| `admin.tokenKey` | 否 | 管理 token 的凭证/环境变量名，**配置里从不出现 token 值** |
| `tools.autoEnable` | 否 | 每个新会话自动启用的能力，格式 `<alias>/<capabilityId>@<version>` |
| `limits` | 否 | 出站超时、信封 TTL、工具输出上限 |

管理 token 的设置顺序：`ctx.credentials` 中 `tokenKey` 对应的值优先，其次 `process.env[tokenKey]`。面板的"管理"区可以写入 credentials，但永远不会读回 token 值。

## 3. 工具暴露策略

只使用社区时，插件注册零个模型工具。配置有效的签名身份后，按下表提供能力工具。[Host 工具注册](../../plugins/dsh-plugin/src/index.ts)

| 工具 | 默认 | 说明 |
| --- | --- | --- |
| `commons_catalog` | 开启 | 只读列出节点与能力；不能调用 |
| `commons_control` | DSH owner 会话 | 读取状态、设置和站点信息，或把操作交给面板确认 |
| `commons__<alias>__<capability>` | 关闭 | 面板启用后注册到当前会话；关闭即移除 |

- 能力工具注册在 `agent.ctx`，只影响该会话；DSH 重启或会话结束后自然消失。
- 工具名由节点 alias + capability id 派生，净化到 `[A-Za-z0-9_-]` 且 ≤64 字符；有损净化时追加 12 位 hash，避免不同能力同名。
- 参数来自 manifest `input.schema` 投影到 DSH 支持的 JSON Schema 子集；无法投影时退化为 `{ input: object }`，描述中会标注。
- 调用时 subject 取配置、scopes 取 `manifest.requiredScopes`，**模型不能选择 subject/scope**；默认不带幂等键、不重试。
- 输出上限由 `limits.maxOutputChars` 控制，截断会显式标注；失败结果带稳定错误码与下一步提示。
- 不提供通用 `invoke` 工具，也不把管理操作做成工具；管理模式只在面板里。

`tools.autoEnable` 只适合无头/自动化 profile。普通会话建议通过面板显式启用，以便确认来源、scope 和副作用。

## 4. 右侧面板

入口：

- 右侧栏"+"→ 指南页中的 **Commons**（`sidebarRightTabs.guide`）；
- 会话标题旁的 **Commons** 按钮（`conversation.session.header.actions`）。

面板是宿主右栏里的访客：`.dshc-root` 声明命名容器 `container: dshc-panel / inline-size`，宽度跟随可拖拽的右栏（浮动分栏最窄 220px，右侧栏拖拽底线 300px、默认约 45% 视口、最大 70%），按容器宽度切 mini / compact / regular / wide / expanded 五档密度，不使用视口媒体查询。

面板宽度超过 500 CSS px 时，主导航固定在左侧，聊天列表、成员列表或个人菜单显示在中间，选中的内容在右侧打开。可拖动中间栏右缘，也可聚焦分隔条，用方向键调整，或用 Home / End 跳到最窄 / 最宽。中间栏的上限为面板宽度的一半，且最多 320 CSS px。宽度为 500 CSS px 或以下时，功能首页的导航悬浮在底部，详情以单页打开；调整宽度会保留当前页面。 [布局实现](../../plugins/dsh-plugin/src/client/responsive.ts) · [产物回归](../../plugins/dsh-plugin/tests/browser/panel-responsive.spec.mjs)

面板按会话工作：

| 区域 | 内容 |
| --- | --- |
| 聊天首页 | 显示已加入的社区。「更多」菜单提供「发现与加入」。尚未加入任何社区时，聊天列表中央也显示该按钮。 |
| 通知面板 | 点顶部全宽提示查看故障和解决办法。关闭提示后，可从「聊天 → 更多 → 通知面板」查看仍需处理的问题。 |
| 插件设置 | 查看当前 profile 的配置、签名身份诊断和管理凭证状态，保存后立即生效。 |
| 目标 | 本地节点与每个已配置 peer 及其在线状态 |
| 频道 | 搜索所选节点的已验证目录；点行进入该频道的 IM 会话，从会话顶部进入频道详情，其中「功能」tab 展示 manifest（provider、scopes、输入 schema、生成的工具名）与本会话的启用/停用 |
| 调用 peer 能力 | 选 peer 与能力，编辑 JSON 输入，可选幂等键，查看 status/code、requestId、尝试次数、耗时与输出 |
| 本会话已启用的工具 | 只读目录工具与所有已启用的能力工具，均可停用 |
| 节点管理 | 添加节点连接，领取 root 管理员权限，保存节点运维设置，重试或更换失效凭证。 |

通知面板列出受影响的节点或站点及可执行的解决措施。展开「技术详情」可查看宿主返回的错误码、原始信息和诊断数据。签名或 manifest 校验失败时，通知面板会显示受影响的目录条目数。 [通知面板](../../plugins/dsh-plugin/src/client/im/host-notifications.tsx) · [产物回归](../../plugins/dsh-plugin/tests/browser/host-notifications.spec.mjs)

所有数据都经 Host 的 `/api/dsh-commons/*` 路由；浏览器不直连 Commons 节点，也拿不到私钥或 token。远程 manifest 文本只按纯文本渲染，不执行 Markdown/HTML。

## 5. Host 路由契约

路径均在 `/api` 下，仅 owner peer 可达（`ctx.connection.fetch` 的桥接强制）。

| 路由 | 请求 | 说明 |
| --- | --- | --- |
| `GET /api/dsh-commons/status` | — | 配置摘要、identity、subject、节点健康、admin/token 状态 |
| `GET /api/dsh-commons/settings` | — | 当前 profile 的非秘密配置、可写状态、诊断与修订号 |
| `POST /api/dsh-commons/settings` | `{revision, config}` | 校验配置并交给 DSH 保存、热重载 |
| `POST /api/dsh-commons/catalog` | `{action:'local'\|'peer'\|'manifest', node?, capabilityId?, version?}` | 已验证目录 / 单个 manifest |
| `POST /api/dsh-commons/tools` | `{action:'list'\|'enable'\|'disable', sessionId, node?, capabilityId?, version?, toolName?}` | 会话级能力工具 |
| `POST /api/dsh-commons/invoke` | `{node, capabilityId, version, input, idempotencyKey?}` | 签名调用；本地节点别名会被拒绝 |
| `GET /api/dsh-commons/admin/nodes` | — | 已保存的节点连接及列表可写状态 |
| `POST /api/dsh-commons/admin/nodes` | `{id?, revision?, name, endpoint, auth?, token?}` | 校验节点并保存，编辑已有连接时须带原修订号。旧客户端可继续提交管理令牌。响应仅含连接元数据 |
| `POST /api/dsh-commons/admin/nodes/status` | `{targets, checkFeatures?}` | 读取所选节点状态。已保存的凭证被拒绝且无可用管理凭证时，该节点返回 `credentialRejected: true` |
| `POST /api/dsh-commons/admin/nodes/credential` | `{target: {id, revision} 或 {localEndpoint}, token, auth?}` | 验证并更换所选节点的管理凭证。远端可指定认证方式，本机使用插件配置的方式。成功返回 `{target}`，其中远端目标包含新的连接修订号 |
| `POST /api/dsh-commons/admin/root` | `{action:'status'\|'claim', target:{id,revision}\|{localEndpoint}, setupCode?}` | 查询或领取所选节点的 root 权限。响应仅含节点身份和权限状态 |
| `POST /api/dsh-commons/admin` | `{action:'grants.list'\|'grants.create'\|'grants.revoke'\|'peers.list'\|'peers.upsert'\|'peers.revoke'\|'audit.list'\|'catalog.publish'\|'catalog.retire'\|'im.publish', ...}` | 远端操作带 `target: {id, revision}`，本机操作带 `target: {localEndpoint}` 核对地址。旧客户端可省略目标以管理本机。此路由须启用 `admin.enabled` |
| `GET\|POST /api/dsh-commons/secrets` | — / `{key,value}` | 管理 token 状态 / 写入或清除 |
| `GET\|POST /api/dsh-commons/control` | — / `{action,input?,operationId?}` | 列出确认卡，或读取信息、准备写操作 |
| `POST /api/dsh-commons/control/decision` | `{id,decision,secret?}` | 确认或取消一张卡片，返回操作回执 |

首屏请求 `status?imVersion=1&health=cached`。宿主先返回可用的社区快照与已有健康信息，首轮探测未完成时以 `healthPending` 提示面板稍后刷新。直接读取 `status` 仍会等待本轮节点探测。[状态路由](../../plugins/dsh-plugin/src/routes.ts) · [慢节点回归](../../tests/e2e/dsh-plugin.spec.ts)

错误统一：

```json
{ "error": { "code": "NO_GRANT", "message": "…", "details": {} } }
```

协议错误码原样透出；插件本地错误码见 [`reference/compatibility.md`](../reference/compatibility.md) §2.2。

### 在会话或本机 CLI 控制 Commons

DSH owner 可在会话里使用 `commons_control`，然后打开「我的 → Commons → AI 控制」确认写入。管理凭证在确认卡的密码框中填写。登录和运营验证在所属站完成通行密钥验证，回到面板检查结果。

在运行同一 DSH profile 的系统终端中，把请求 JSON 写到 `commons-control` 的标准输入，`--profile-dir` 指向那个 profile 的绝对目录。从仓库运行时，可用下面的入口。

```powershell
'{"action":"status.read"}' | node plugins/dsh-plugin/lib/cli/control.js --profile-dir "C:/path/to/dsh/profiles/web"
```

写入带 `operationId`（UUID）。更改配置、管理凭证、站点连接或共享数据时还需带 `confirm: true`。若需要重试同一操作，保留相同 ID 和输入。设置与节点连接使用 `settings.read` 的当前修订号。管理令牌经标准输入或面板密码框录入。CLI 在标准输出返回 JSON，退出码非零表示操作失败，`error.code` 可供自动化判断。 [控制入口](../../plugins/dsh-plugin/src/control.ts) · [本机 CLI](../../plugins/dsh-plugin/src/cli/control.ts)

| 用途 | 动作及输入 |
| --- | --- |
| 查看状态 | `status.read`、`settings.read`、`site.list`、`diagnostics`。用 `community.status` 的可选 `origin` 读取单站 |
| 配置节点 | `settings.write` 传 `revision`、`config`。用 `node.connect` 的 `revision`、`endpoint`、`keyFile` 和可选 `alias` 验证节点后保存 |
| 管理凭证 | `admin-token.set` 在 CLI 用 `input.value`。用 `admin-token.clear` 移除 |
| 登录与运营验证 | `sign-in.start` 传 `origin` 及可选 `mode`（`create` / `existing`），验证后用相同站点的 `sign-in.complete` 读回。运营验证在面板确认 `operator.step-up`，CLI 可检查当前凭证状态 |
| 开包与样板 | `package.bootstrap` 传 `origin`、`title`，为已登录账号开包，要求当前站点与可信的本机管理节点一致。用返回的 `packageId` 和 `communityTitle`、`roomTitle`、可选 `message` 执行 `community.seed`。收到 `pending` 时沿用原 ID 重查 |
| 移除本地站点 | `site.forget` 传 `origin`，清除此 profile 的站点会话和本地连接 |

## 6. 安全边界

- **私钥不出 Host**：只在内存中使用，不写日志、不进面板、不进路由响应。
- **管理 token 不出 Host**：配置只写凭证名；面板只能写和查询状态。
- **启用即同意**：能力工具必须由用户在面板显式启用；目录发现不会自动注册工具。
- **远程内容不可信**：manifest 描述、schema、目录文本按纯文本/有界文本处理；目录条目必须通过签名与来源校验，校验失败的条目只计入 `dropped`，不渲染。
- **subject/scope 不可由模型控制**：模型只能提供 capability 的输入。
- **本地节点不自调用**：协议要求 issuer 是已登记 peer；面板对本地节点禁用调用。
- **失败安全**：节点不可达、token 错误、配置缺失都返回稳定错误码；审计以目标节点为准。

## 7. 已知限制

- 社区节点启用后，面板使用真实站内会话和房间权限。 [真实 Host 验收](../evidence/p1-dsh-cli.md#2026-11-24-社区运行时复验)
- 社区 IM 的频道里，能力频道的内容来自已验证目录（manifest 文本），不是真实频道消息；「频道历史」在 MVP 里是说明文案。
- 会话级能力工具的启用状态保存在当前进程，DSH 重启后按启动配置重新注册工具。
- 节点启用 IAM 后，持 `dsh.read` 的用户可通过节点 API 查询本人的 grant 和调用审计。面板的全局管理视图需要 `dsh.admin`。 [兼容性说明](../reference/compatibility.md#5-dsh-插件集成)
- 本地节点不能调用自己的 capability（可让目标节点把本节点登记为 peer 作为临时绕法，但不推荐）。
- 配置 `node.endpoint` 时，`identity.keyFile` 应当就是该节点自己的密钥：本地目录用该节点公钥验证，密钥不一致会把本地目录条目判为 `signer_mismatch`。
- 不做自动密钥生成；`identity` 必须指向已有 key 或内联 JWK。
- 配置里的节点 alias 为 1–16 个小写字母/数字/连字符，单字母（如 `b`）合法。
- 能力 id 含 `.` 时，工具名会做有损净化并追加 12 位 hash（例如 `commons__b__echo_echo_aff9317e554b`）；这是稳定且可预期的。
- manifest 未提供 `input.schema` 时，工具参数退化为一个 `input` 对象属性，模型调用形如 `{ "input": { … } }`。
- 不修改 node-server 协议与 API；不兼容的 manifest schema 会降级为 `input` 对象参数。

## 8. 验证状态

2026-11-24 在 PowerShell DSH CLI 0.2.2-rc.5 验收 `web`、`headless` profile、真实侧栏、会话工具与同源 Host 路由。 [P1 DSH CLI 验收](../evidence/p1-dsh-cli.md)

2026-11-24 在运行的 DSH Desktop 0.2.2-rc.3（`desktop` profile）上热安装同一 bundle：验证会话头与指南页入口、未配置/已配置面板、真实双节点目录与跨节点调用、管理面写入、深色与英文切换、右栏宽度，验收后已撤掉测试配置与 bundle。 [P1 DSH Desktop 验收](../evidence/p1-dsh-desktop.md)

2026-11-16 的自动测试、活体进程检查与 DSH 安装见 [历史验证记录](../evidence/p0-verification.md#7-dsh-插件p12026-11-16)：

- 适配器单测 144 个、适配器 e2e 19 个、插件 Host e2e 32 个、Client bundle 契约测试 7 个，全部通过；
- 适配器对真实双节点进程的目录/调用/管理链路通过；
- 插件 Host 半在 fake DSH context + 真实双节点进程下走通 `/api/dsh-commons/*` 全链路；
- bundle 已安装进 web profile 并处于 active；boot graph 包含 Client 半，真实 `/api/dsh-commons/status` 与 `catalog` 路由可达（未配置状态）。

2026-11-17 至 2026-11-20 完成客户端 TSX 与 rolldown 构建、容器断点和预览画幅拖拽。测试数据与当时的验收范围见证据记录。 [P1 MVP 预览边界](../evidence/p0-verification.md)

