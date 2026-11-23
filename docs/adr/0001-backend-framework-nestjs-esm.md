---
title: ADR-0001：后端采用 NestJS 12（ESM 项目布局）
type: adr
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: 当前 main
---

# ADR-0001：后端采用 NestJS 12（ESM 项目布局）

> 状态：已接受 · 日期：2026-11-16
> 决策者：项目维护者
> 关联：ADR-0002（测试与构建工具链）、[`plans/archive/p0.md`](../plans/archive/p0.md)

## 背景

DSH Commons 的 P0 需要一个可自托管、模块化单体的 Commons Node：HTTP 入口承担节点身份验证、能力目录、授权决策、调用路由和审计。README 的初始技术路线已确定 Node.js + TypeScript、PostgreSQL、pnpm workspace，框架层未定。

调研时点（2026-11）的事实：

- NestJS 12.0 于 2026-08-27 发布，当前 12.5.x。所有核心包（`core`/`common`/`platform-*`/`swagger`/`config`/`terminus`/`cqrs`）均已 `"type": "module"`，exports 只暴露 ESM，**不存在 CJS 构建的 v12**。
- 因此 CommonJS 应用在 v12 上是靠 Node 的 `require(esm)` 运行，而不是靠框架提供双格式产物。
- 官方脚手架 `nest new` 已支持直接生成 ESM 项目（`ts-esm` 模板），ESM 项目默认 Vitest + oxlint；本项目在此基础上把格式化也统一到 oxc（见 ADR-0002）。

## 决策

1. **采用 NestJS 12.x，项目布局选 ESM**：`"type": "module"`、`module`/`moduleResolution` 均为 `nodenext`、相对导入带 `.js` 后缀。
2. **运行时固定 Node 26 LTS**（`engines` + `.nvmrc`）；脚手架命令要求 Node ≥ 22.22.3 / 24.15 / 26，本机现有 22.22.2 不满足，需升级。
3. **TypeScript 固定 6.0.x**。TS 7.0 尚未提供 Nest CLI 依赖的 programmatic compiler API（预计 7.1），`nest build` 会直接失败；在 CLI 支持前不接受 TS 7 的自动升级。
4. **HTTP 适配器先用 `@nestjs/platform-express`（Express 5）**。业务代码不得触碰适配器特有 API，保持后续切换 Fastify 的可能。
5. **跨包解析只用 pnpm workspace 包名 + `exports` map**，禁止用 `tsconfig` `paths` 跨包；不使用 Nest CLI 的 `apps/libs` monorepo 模式，也不使用 `nest g library`。
6. **服务端用 tsc 编译，不做 bundle**（`nest build` 默认 builder）。原因是 `createRequire`、原生模块、按路径动态加载在打包后容易失效。
7. **协议契约用 Standard Schema（Zod 4）承载**，通过 `@Body({ schema })` + `StandardSchemaValidationPipe` 校验，同一份 schema 供 OpenAPI 生成与 SDK 复用。

## 理由

- v12 已把 ESM 作为一等路径，继续用 CJS 反而是"依赖 `require(esm)` 的兼容模式"，在 greenfield 上没有收益。
- `Guard` / `Interceptor` / `Pipe` 与"认证 → 授权 → 调用 → 审计"的管道一一对应，安全边界能落在框架强制点上，而不是散落在 service 里。
- v12 的 Standard Schema 支持直接匹配本项目"协议契约 = TS 类型 + 运行时 Schema + OpenAPI"的诉求，避免 class-validator DTO 与 JSON Schema 双写。
- 关键依赖已经 ESM 化：`jose` 6、`matrix-js-sdk` 45 均为纯 ESM；ESM 布局下无需 `createRequire` 兜底。

## 后果

**接受以下约束（写进 AGENTS.md 与 CI）：**

- 所有相对导入必须带 `.js`；`__dirname` / `__filename` 改用 `import.meta.dirname`；`require` 改用 `createRequire(import.meta.url)`。
- 注入的服务**禁止**写成 `import type`：`emitDecoratorMetadata` 会退化为 `Function`，运行时抛 "Nest can't resolve dependencies"，且编译期不报错。暂不启用 `verbatimModuleSyntax`，避免放大该风险。
- 从 CJS 包做命名空间导入（`import * as X`）在 ESM 下可能拿到错误的形状，需改默认导入；此类问题 TypeScript 不报，必须在启动后冒烟。
- 不得使用 `tsconfig` `paths` 跨包。历史上 ESM + nodenext 下 Nest monorepo 的别名完全不可用（issue #17706，修复见 nest-cli#3545 / schematics#2444，2026-09-14 合入）；用包名 + `exports` 可绕开整类问题。
- Node 下限提高到 26，部署镜像、CI、开发机必须一致；若未来要部署到 AWS Lambda 这类禁用 `require(esm)` 的环境，必须走真正的 ESM 产物或显式开启该特性。

**放弃的能力：**

- 不再有 Jest + ts-jest 这条默认路径（见 ADR-0002）。
- 服务端不再有"单文件 bundle 部署"的选项；如需，另行评估。

## 备选方案

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| Nest 12 + CJS 布局 | 可行但未采用 | 依赖 `require(esm)` 兼容路径；greenfield 无历史包袱，没必要先背 CJS |
| Fastify + TypeBox 手工分层 | 未采用 | 更轻，但授权/审计管道要自建，P0 的负面用例成本更高 |
| Hono + Zod | 未采用 | 边缘运行时友好，但本项目的 DI 与模块边界需求偏重 |
| 继续观望 Nest 11（CJS） | 未采用 | 11.x 已转 legacy，安全与生态更新会落后 |

## 复审触发条件

- DSH 插件宿主被证实只能加载 CJS 且无法通过 `require(esm)` 消费本仓库产物（影响 `packages/*` 的发布格式，不影响服务端）。
- Nest CLI 对 TS 7 的支持落地，且升级不引入装饰器元数据回归。
- 单节点吞吐成为瓶颈，需要评估 Fastify 适配器或替换框架（以基准测试为准，不以直觉为准）。

## 参考

- NestJS v12 发布说明与迁移指南（ESM 包、Node 版本要求、脚手架默认值）
- `@nestjs/schematics` `ts-esm` 模板（tsconfig、vitest 配置、package.json）
- nestjs/nest#17706、nestjs/nest-cli#3545、nestjs/schematics#2444
