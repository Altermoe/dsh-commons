# AGENTS.md

本文件只保留仓库约束和入口，最多 150 行。命令、版本和可从源码或配置查到的信息只给出处。`pnpm docs:check --strict` 检查行数与计划归档。

## 开发入口

- 任何面向用户的报错都须说明发生了什么，并给出用户可执行的解决措施。需要管理员协助时，说明应联系谁、请其检查什么。
- 查根脚本、运行时要求和包管理器版本，按上手指南准备环境。 [根 package.json](package.json) · [上手指南](docs/getting-started.md)
- 插件构建与预览命令见包脚本，预览、调试和宿主安装步骤见插件指南。 [插件 package.json](plugins/dsh-plugin/package.json) · [插件指南](docs/guides/dsh-plugin.md)
- 修改协议前先读跨节点调用契约，语义变更须同步更新契约。模块职责和平台差异见架构与兼容性说明。 [跨节点调用契约](specs/001-cross-node-invocation/spec.md) · [架构说明](docs/explanation/architecture.md) · [兼容性说明](docs/reference/compatibility.md)

## 模块与构建

- 所有包只发 ESM，相对导入带 `.js` 后缀。测试可导入 `.ts` 源码。路径使用 `import.meta.dirname`，需要 `require` 时使用 `createRequire(import.meta.url)`。
- 跨包用 workspace 包名和 `exports`，`types` 排在 `default` 前。Vitest alias 仅用于测试，禁止用 `tsconfig` `paths` 跨包。
- Nest 注入类使用值导入，服务端不打 bundle。`packages/protocol` 不依赖 Nest。
- `packages/dsh-adapter` 和 `plugins/dsh-plugin` 用结构化类型描述 DSH API，禁止导入 `@deepseek-ai/*`。运行时兼容性在 DSH 宿主验证。 [ADR-0005](docs/adr/0005-dsh-native-plugin-bundle.md)

## DSH 面板

- `client.js` 由 rolldown 生成，保留 `window.__ModuleLoader__.load` 和 CJS 工厂。仅 `react` 与 `react/jsx-runtime` 外置，Radix 按包引入，`react-dom` 通过精确 alias 使用本地 shim。 [客户端构建脚本](plugins/dsh-plugin/scripts/build-client.mjs) · [React DOM shim](plugins/dsh-plugin/src/client/shims/react-dom.ts)
- 组件优先使用 `dshc-u-*` 语义类，生成的选择器限定在 `.dshc-root`。提交 UnoCSS 生成的 `src/client/uno.generated.ts`。 [CSS 构建脚本](plugins/dsh-plugin/scripts/build-css.mjs)
- 社区 IM 手写选择器和动画名使用 `dshc-im-*` 前缀。两层样式均用宿主 `--dsw-*` token，载荷中的头像、媒体等内容色除外。禁止 `:root` 变量和全局 reset。 [IM 样式测试](plugins/dsh-plugin/src/client/im/styles/im-css.spec.ts)
- 面板宽度只用容器查询。断点只在 `layout.ts`，`@container` 只在 `responsive.ts`，响应式选择器以 `.dshc-root` 开头。 [断点](plugins/dsh-plugin/src/client/layout.ts) · [响应式样式](plugins/dsh-plugin/src/client/responsive.ts)
- 右侧面板只渲染业务控件。`CommonsPanel` 的目标节点只来自 `target`（缺省本机）。社区 IM 只读取 `StatusPayload.community`，缺省时显示能力平面与社区空态。
- 预览状态和 `pv-*` 调试控件只在预览层。产品入口与组件不得依赖 `mock/`、`preview.tsx` 或 `preview/`。模块巡检和源码定位只在 Vite 开发服务启用，调试标记和插件代码不得进入构建产物。 [预览配置](plugins/dsh-plugin/vite.config.mjs) · [客户端契约测试](plugins/dsh-plugin/src/client.contract.spec.ts)

## 文档与归档

- 写文档前阅读文档地图的「写文档之前」。实现结论须附源码、测试或验证记录。未实现、未验证的事项登记到缺口清单。 [文档地图](docs/README.md) · [缺口清单](docs/evidence/gaps.md)
- `docs/plans/` 中的计划完成时，必须在同一变更中补上验收证据的链接、移入 `docs/plans/archive/`、设置 `status: archived` 并更新引用。

## 验证与提交

- 每次改动服务端设计或代码（`apps/node-server`、`packages/protocol`、`packages/im-adapter`、`packages/sdk` 或 `deploy/`）后，必须用部署脚本重建镜像、重新部署，确认 `/v1/community/ready` 的 database、matrix、media 均为 `ok`，再跑 Docker 冒烟脚本（含重启回归）。本机验证使用 WSL Ubuntu 内的 Docker Engine，不要切到 Windows 侧 Docker Desktop；未通过本地验证不得宣称服务端改动完成。 [部署指南](docs/guides/community-docker.md) · [冒烟脚本](tests/support/community-docker-smoke.ts)
- 完成改动后，按插件包脚本重建 `client.js`，将产物变更与对应改动一并提交。 [插件 package.json](plugins/dsh-plugin/package.json)
- 提交前按 CI 配置运行格式检查、Lint、构建和相关测试。新增行为须有离线可重复的测试。禁止放宽断言、跳过用例或 mock 掉被测边界。 [CI 配置](.github/workflows/ci.yml)
- 覆盖率范围和门槛以 Vitest 配置为准。浏览器客户端通过产物契约测试和 DSH 实机验证。未执行的检查须如实报告，环境造成的缺口登记到缺口清单。 [Vitest 配置](vitest.config.ts) · [缺口清单](docs/evidence/gaps.md)
- 新增错误路径须使用稳定的 `ErrorCode`，补测试并登记到兼容性错误码表。 [错误码表](docs/reference/compatibility.md#2-错误码表)
- 完成本节要求的验证后，自动提交本次任务的改动。
- 一个提交只做一类改动。提交信息用简体中文祈使句说明改动和原因。禁止提交 `.data/`、`dist/`、`coverage/` 和真实密钥。
