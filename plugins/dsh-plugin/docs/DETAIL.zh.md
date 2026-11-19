# DSH Commons

把 DSH 接入 Commons 能力平面：给模型的只有一个只读目录工具，给用户的是右侧栏面板，peer 能力工具按会话显式启用。面板展示的所有数据都来自 Host 半的 `/api/dsh-commons/*` 路由。

## 安装

前置条件：

- DSH 0.2.2-rc.2（已活体验证的宿主版本，见仓库内 `docs/compatibility.md`）；
- 仓库已执行 `pnpm install && pnpm build`；
- 一个 Commons 节点身份：node-server 使用的格式的 Ed25519 密钥文件（`pnpm node:keygen` 生成），或已有节点密钥文件。

在 DSH 中安装本地 bundle：

- Web：**Plugins** → **Add plugin** → 选择 `plugins/dsh-plugin` 目录；
- CLI：`dsh plugin --profile <profile> add link:/path/to/dsh-commons/plugins/dsh-plugin`。

首次安装时插件处于未配置状态：面板会说明缺什么，在配置有效之前模型看不到任何 Commons 工具。

## 配置

在 profile 的 `cordis.patch.yml` 中覆盖插入的行：

```yaml
- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
  config:
    identity:
      # 推荐绝对路径；省略时回退 DSH_KEY_FILE 或 DSH_PRIVATE_KEY_JWK。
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
      autoEnable: []
    limits:
      timeoutMs: 15000
      envelopeTtlSeconds: 60
      maxOutputChars: 6000
```

修改配置后重新加载 DSH（或依赖 HMR 重新加载该行）。面板与工具使用同一份配置。

管理 token 的解析顺序：DSH 凭证中 `admin.tokenKey` 对应的值，其次 `process.env[tokenKey]`。配置里从不出现 token 值。

## 工具暴露策略

- `commons_catalog` 是默认唯一的模型工具：只读列出已配置节点及其通过校验的能力，不能调用任何东西。
- peer 能力只有在面板中由用户为当前会话显式启用后才会变成工具；停用会立即移除该工具。
- 能力工具名由节点 alias 与能力 id 派生，净化到 `[A-Za-z0-9_-]`，长度不超过 64 个字符。
- 工具参数来自 manifest 的输入 schema，会投影到 DSH 支持的 JSON Schema 子集；无法投影时退化为一个 `input` 对象参数。
- 不提供通用调用工具，也不提供管理工具。管理操作只存在于面板，并且需要管理 token。
- subject 与 scopes 来自配置和 manifest，模型不能选择。默认不重试；只有带幂等键的调用允许重试。

## 面板区域

入口：右侧栏指南页的 **Commons**，或会话标题旁的 **Commons** 按钮。面板按会话工作。

- **状态栏**：identity node id、subject、本机节点健康、peer 数量、管理开关徽标、刷新。
- **目标**：本机节点与每个已固定 peer 及其在线状态。
- **频道**：搜索所选节点的已验证目录；点击频道行进入该频道的 IM 消息界面。点击会话顶部进入频道详情，其中「功能」tab 展示 manifest 详情（提供方、scopes、输入 schema、生成的工具名），并可在本会话启用或停用能力工具；展示签名或 manifest 校验失败而被丢弃的条目提示。
- **调用 peer 能力**：选择 peer 与其能力，编辑 JSON 输入，可选幂等键，查看结果状态、requestId、尝试次数、耗时与输出。
- **本会话已启用的工具**：只读目录工具与所有已启用的能力工具，均可停用。
- **管理**（仅 `admin.enabled` 时显示）：授权、节点、审计，以及发布请求控制台，全部经由 Host 的 owner-only 管理路由。
- **管理 token**：展示已配置/未配置状态和只写表单；token 值永远不会被读回或显示。

错误会展示稳定错误码、消息与可选详情；加载与空状态都有明确提示。

## 安全边界

- 浏览器只调用 DSH 同源的相对路径 `/api/dsh-commons/*`，不直连 Commons 节点；节点地址、私钥和管理 token 都不会进入页面。
- Host 半只在内存中持有节点私钥，不写日志、不返回、不渲染。
- 目录条目只有通过签名与 manifest 校验后才会展示；被拒绝的条目只计入 dropped，不会作为能力渲染。
- 远程 manifest 与调用文本按纯文本渲染；唯一的原始 HTML 插入是面板自带的静态样式表。
- 本机节点不能调用自己的能力：协议要求 issuer 是已登记 peer，因此面板只允许启用和调用 peer。
- 失败安全：节点不可达、token 缺失、配置非法都返回稳定错误码，不影响其它插件。

## 已知限制

- 启用状态保存在进程内存中。DSH 重启后回到“只有目录工具”的状态；会话结束后工具也会消失。
- 授权与审计列表需要节点管理 token；没有 token 的用户看不到这些数据，用户级 API 不在本版本范围内。
- 节点不能调用自己的能力。把本节点登记为自己的 peer 可绕过协议限制，但不推荐。
- 不自动生成密钥：identity 必须指向已有 key 文件或内联 JWK。
- 超出支持子集的 manifest schema 会退化为单个 `input` 对象参数，而不是类型化参数列表。

## 验证状态

适配器与 Host 路由由自动化测试覆盖（fake DSH context + 真实进程内节点）。面板视觉效果与装进真实 DSH profile 的安装由用户在实际 profile 中确认；本文档不声称这些已验证。
