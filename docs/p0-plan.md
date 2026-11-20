---
title: P0 实施计划
type: plan
status: archived
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: P0（已完成）
---

# P0 实施计划

> 状态：草案 v0.1 · 2026-11-16
> 范围：README 路线图的 P0-A / P0-B / P0-C
> 关联：`docs/adr/0001-backend-framework-nestjs-esm.md`、`docs/adr/0002-test-runner-vitest.md`
> 前置：NestJS 12 ESM 路线已定（ADR-0001），测试框架 Vitest 已定（ADR-0002）

## 1. 目标与验收

P0 要证明的不是"能跑起来"，而是三件事：

1. 一个独立部署的节点可以安全地发布并调用本地能力；
2. 两个各自持有密钥与数据库的节点，在没有中央服务的前提下完成一次受授权的远端调用；
3. 用户能从 IM 频道发现能力，但能力授权与调用不依赖 IM。

| 阶段 | 可执行的验收标准 |
| --- | --- |
| **P0-A** | 注册 1 个 provider → 发布 1 个 capability → 持 grant 调用成功；无 grant / 过期 / 重放 / 已撤销 / scope 不足全部被拒；provider 超时返回 504 且落审计记录 |
| **P0-B** | A 读取 B 的目录且来源校验通过；A 使用 B 签发的 grant 调用 B 的能力成功；伪造 issuer、错误签名、跨节点重放、撤销后调用全部被拒 |
| **P0-C** | 用户在 Matrix 房间看到 B 节点的能力条目；停掉 Synapse 后 A→B 调用仍成功 |

**不在 P0 范围**：公共目录服务、自动化节点发现、能力市场 UI、多 IM 适配、Workflow、密钥轮换自动化、配额计费、水平扩展、`dsh-admin` 插件。

## 2. 技术基线

| 组件 | 选型 | 版本 | 备注 |
| --- | --- | --- | --- |
| 运行时 | Node.js | 26.x LTS | `engines` + `.nvmrc` 固定；本机 22.22.2 不满足脚手架下限 |
| 语言 | TypeScript | 6.0.x | 禁用 7.x，直到 Nest CLI 支持其 compiler API |
| 框架 | `@nestjs/*` | 12.5.x | 全 ESM |
| HTTP | `@nestjs/platform-express` | 12.5.x | Express 5；业务代码不绑定适配器 API |
| 校验 | Zod 4 + `StandardSchemaValidationPipe` | 4.6.x | 同一份 schema 供校验 / OpenAPI / SDK |
| 文档 | `@nestjs/swagger` | 12.x | P0 只导出 OpenAPI，不建 UI |
| 数据库 | PostgreSQL | 18 | Docker Compose 与 testcontainers 同镜像 |
| ORM | Drizzle ORM + drizzle-kit | 0.45.x / 0.31.x | ESM 友好，SQL 可控，迁移可重放 |
| 加密 | `jose`（EdDSA）+ `canonicalize` | 6.x | 签名基于 RFC 8785 规范化 JSON |
| 测试 | Vitest + Vite | 4.x / 8.x | 跟随官方 `ts-esm` 模板 |
| 容器测试 | `@testcontainers/postgresql` | 12.x | 集成测试不 mock 数据库 |
| 构建 | tsc（`nest build`） | — | 不打包、不上 Rspack |
| 包管理 | pnpm + workspace | 10.x | `packageManager` 精确锁定 |
| Lint / 格式 | oxc 全家桶：`oxlint`（type-aware，配 `oxlint-tsgolint`）+ `oxfmt` | 1.93.x / 7.0.x / 0.78.x | 不引入 ESLint 与 Prettier |

### 2.1 模块格式硬约束

1. 所有包 `"type": "module"`，只发 ESM；对外 SDK 是否 dual 发布另议（见 §7）。
2. 相对导入带 `.js` 后缀；`__dirname` → `import.meta.dirname`；`require` → `createRequire(import.meta.url)`。
3. 跨包只用 workspace 包名 + `exports` map，**禁止 `tsconfig` `paths` 跨包**。
4. 不使用 `nest g library`、不使用 Nest CLI 的 `apps/libs` monorepo 模式。
5. 注入类只写值导入，**禁止 `import type`**（会破坏 `emitDecoratorMetadata`）。
6. 服务端不 bundle。

## 3. 目标仓库结构

```text
dsh-commons/
├── .nvmrc                         # 26
├── package.json                   # private, type: module, 根脚本
├── pnpm-workspace.yaml
├── tsconfig.base.json             # nodenext + 装饰器 + strict
├── vitest.config.ts               # 四个 project：unit/contract/integration/e2e
├── AGENTS.md                      # 工程约束、真实命令、DoD
├── apps/
│   └── node-server/
│       ├── nest-cli.json
│       ├── tsconfig.json / tsconfig.build.json
│       ├── src/
│       │   ├── main.ts
│       │   ├── app.module.ts
│       │   ├── config/            # Zod 校验的环境配置
│       │   ├── identity/          # Ed25519 密钥、nodeId、/.well-known
│       │   ├── catalog/           # capability 注册与查询
│       │   ├── grants/            # 授权决策（纯函数 + 仓储）
│       │   ├── invocations/       # 信封校验、签名验证、路由、审计
│       │   ├── providers/         # Provider 抽象 + echo provider
│       │   └── audit/
│       └── test/                  # 应用级 e2e（进程内）
├── packages/
│   ├── protocol/                  # Manifest / Envelope / Grant 的 Zod schema 与类型
│   ├── sdk/                       # 出站调用客户端（P0-B 引入）
│   └── im-adapter/                # IM 端口 + 内存实现（P0-C）
├── tests/
│   ├── contract/                  # 协议兼容性
│   ├── integration/               # 真库 + 迁移 + 并发/唯一约束
│   └── e2e/                       # 双节点编排
├── deploy/
│   ├── docker-compose.yml         # postgres（+ synapse 于 P0-C）
│   └── matrix/
├── docs/
│   ├── adr/
│   └── p0-plan.md
└── specs/001-cross-node-invocation/spec.md
```

`plugins/` 在 P0 不落地为包，只做加载格式探针（见 P0-07）。P1 已落地为 `plugins/dsh-plugin` 原生 bundle（ADR-0005）。

## 4. 里程碑与任务

规模口径：**S ≈ 0.5 人日，M ≈ 1–2 人日，L ≈ 3–5 人日**。总量约 55–65 人日；单人 11–13 周，两人并行可压到 6–8 周（M4 的 spike 可从第 2 周起并行）。

关键路径：`M0 → M1 → M2 → M3 → M5`，M4 与 M2/M3 并行。

### M0 工具链与骨架（阻塞后续全部任务）

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-01 | 固定运行时与包管理器 | `.nvmrc`=26、`engines`、`packageManager`；`node -v`、`pnpm -v` 与 CI 一致 | — | S |
| P0-02 | 建立 workspace 骨架 | `pnpm-workspace.yaml`、根 `package.json`、`tsconfig.base.json`、`.oxlintrc.json` / `.oxfmtrc.json`；`pnpm install` 通过 | 01 | S |
| P0-03 | 生成 ESM 应用骨架 | 以官方 `ts-esm` 模板生成 `apps/node-server`；删除 `@nestjs/mau`、示例 controller/service 与模板自带的 `.prettierrc`；`pnpm build && node dist/main.js` 起得来；`/health` 返回 200 | 02 | M |
| P0-04 | 建立 `packages/protocol` | 独立 tsconfig + `exports` map + workspace 依赖；`import { ... } from '@dsh-commons/protocol'` 在应用中可用 | 03 | M |
| P0-05 | CI 流水线 | lint / build / unit 三 job 全绿；pnpm 缓存生效；Node 26 | 03 | M |
| P0-06 | 本地开发环 | `deploy/docker-compose.yml`（postgres:18）+ `.env.example`；`pnpm dev` 同时跑 libs watch 与 `nest start --watch` | 03 | M |
| P0-07 | DSH 插件加载格式探针 | 最小 ESM/CJS 双版本探针，结论写入 `docs/compatibility.md`；不阻塞主线 | — | S |
| P0-08 | `AGENTS.md` | 记录模块格式约束、真实命令、DoD、"不得削弱测试" | 02 | S |

### M1 协议契约与节点身份

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-09 | 冻结 v0 场景规格 | `specs/001-cross-node-invocation/spec.md`：正常流、拒绝行为、边界、错误码；评审通过后才写实现 | 02 | M |
| P0-10 | Capability Manifest schema | Zod schema + 3 个 fixture（合法 / 缺字段 / 版本不兼容）；`z.infer` 导出类型 | 09 | M |
| P0-11 | 节点身份 | Ed25519 密钥生成与加载（JWK，权限 600）；`nodeId` = 公钥 SHA-256 指纹；`GET /.well-known/dsh-commons` 返回元数据 | 09 | M |
| P0-12 | 信封签名与验签 | 规范化（RFC 8785）→ 签名 → 验签的纯模块 + 已知向量单测；篡改任一字段验签失败 | 11 | L |
| P0-13 | 契约测试骨架 | `tests/contract` 跑通：schema 正向 + 反向用例；`pnpm test:contract` 进 CI | 10 | S |

### M2 单节点闭环（P0-A）

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-14 | 数据库 schema 与迁移 | `capabilities` / `capability_releases` / `providers` / `grants` / `invocations` / `seen_nonces` / `peers`；迁移可重放（up→down→up） | 04 | M |
| P0-15 | 能力注册与查询 | 本地 provider 注册、按 `id@version` 查询、下架；未知能力返回稳定错误码 | 14 | M |
| P0-16 | 授权决策 | 纯函数 `decide(grant, request, now)` + 仓储；默认拒绝、scope 子集、过期、撤销；单测覆盖全部否定分支 | 14 | L |
| P0-17 | 调用入口 | `POST /v1/invocations`：Pipe 校验信封 → Guard 认证 + 授权 → Service 路由 → 统一错误模型；签名错误返回 401，授权失败 403 | 12,16 | L |
| P0-18 | Provider 抽象 | 接口 + 超时 + 取消 + 幂等键；内置 `echo` 与 `sleep` 两个 provider 供负面用例使用 | 15 | M |
| P0-19 | 防重放与审计 | `seen_nonces` 唯一约束 + 时间窗（±60s）；`invocations` 记录请求哈希、决策、耗时、结果摘要（不存完整载荷） | 17 | M |
| P0-20 | 安全负面用例 | §5.2 的 10 条矩阵各自有测试；全部断言具体错误码，不断言文案 | 17,19 | M |
| P0-21 | 单节点 e2e | 正常 / 拒绝 / 超时 / 撤销后四条链路；走真实 HTTP + 真实数据库 | 18,20 | M |

### M3 双节点互操作（P0-B）

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-22 | Peer 配置与信任范围 | peer 记录（节点地址、公钥、信任级别 `catalog` / `invoke`）；仅 `catalog` 的 peer 调用被拒 | 14 | M |
| P0-23 | 远端目录读取 | 拉取 peer 的 manifest 列表并校验来源（公钥指纹 + 签名）；篡改条目被丢弃并记日志 | 22 | M |
| P0-24 | 出站 SDK | `packages/sdk`：签名、超时、重试（仅幂等）、请求 ID 生成；单元测试用本地 mock 服务 | 12 | L |
| P0-25 | 双节点编排 | compose profile：两套 server + 两个库 + 两套密钥；一条命令起停；种子脚本发放跨节点 grant | 21,23,24 | M |
| P0-26 | 跨节点负面测试 | 伪造 issuer、错误签名、时钟偏移超窗、跨节点重放、peer 撤销后调用；全部被拒且审计可查 | 25 | M |
| P0-27 | 兼容性测试套件 | 协议版本协商 + 未知字段容忍 + 不兼容版本显式拒绝；进 CI | 23 | M |

### M4 联邦 IM 接入（P0-C，可与 M2/M3 并行）

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-28 | IM Adapter 端口 | 用户 / 频道 / 成员 / 事件的映射接口 + 内存实现；能力平面不 import 任何 IM SDK 类型 | 09 | M |
| P0-29 | Matrix spike | Synapse 容器部署成本、bot 注册、房间权限映射、加密房间限制的实测记录；产出 ADR（含是否采用 `matrix-js-sdk` 的结论） | 28 | L |
| P0-30 | Matrix adapter MVP | 只做"频道内展示某节点能力目录"单向发现；不做调用 | 29 | L |
| P0-31 | 独立性验收 | 停掉 Synapse 后 A→B 调用仍成功；该场景进 e2e | 30 | S |

### M5 收口

| ID | 任务 | 交付物 / 验收 | 依赖 | 规模 |
| --- | --- | --- | --- | --- |
| P0-32 | 健康检查与错误码 | `/health`、`/ready`（含 DB 探活）；错误码表进 `docs/compatibility.md` | 21 | S |
| P0-33 | 安全复查 | README 安全模型逐条映射到测试或文档；缺口登记为 P1 | 26 | M |
| P0-34 | 文档 | `docs/architecture.md`（只写已实现部分）、`compatibility.md`、ADR 补齐 | 33 | M |
| P0-35 | P0 演练 | 全新机器按文档从零跑通：装 Node → `pnpm i` → `pnpm db:up` → 迁移 → 双节点 e2e | 34 | S |

## 5. 测试策略与门禁

### 5.1 分层

| 层 | 位置 | 测什么 | 外部依赖 | 命令 |
| --- | --- | --- | --- | --- |
| 单元 | `packages/*/src/**/*.spec.ts`、`apps/*/src/**/*.spec.ts` | 授权决策、签名/规范化、schema 边界 | 无 | `pnpm test` |
| 契约 | `tests/contract` | Manifest / Envelope 兼容性、错误码、版本协商 | 无 | `pnpm test:contract` |
| 集成 | `tests/integration` | 迁移、唯一约束、nonce 去重、事务、并发 | Postgres（testcontainers） | `pnpm test:integration` |
| 端到端 | `tests/e2e` | 单节点四条链路、双节点互操作、IM 独立性 | 两套进程内 app + 两套库 | `pnpm test:e2e` |

集成测试串行执行（共享容器），`fileParallelism: false` 是刻意设置。

### 5.2 安全负面用例矩阵（P0 必过）

| # | 场景 | 期望 | 断言点 |
| --- | --- | --- | --- |
| 1 | 无签名 / 签名不匹配 | 401 | 不入审计为"成功"，记为认证失败 |
| 2 | 未知 issuer（未登记 peer） | 401 | 不泄漏能力是否存在 |
| 3 | 请求超过 `expiresAt`（含 ±60s 容差外） | 401 | 时钟偏移边界各一条 |
| 4 | 同一 nonce 重放 | 409 | 唯一约束触发，审计可见 |
| 5 | 无 grant | 403 | 不返回能力详情 |
| 6 | scope 不足 | 403 | 部分 scope 也不放行 |
| 7 | grant 已撤销 / 已过期 | 403 | 撤销后立即生效（单节点） |
| 8 | 能力下架 / 版本不匹配 | 404 / 409 | 与"不存在"区分 |
| 9 | provider 超时 | 504 | 审计记录 `timed_out` |
| 10 | peer 仅 `catalog` 信任级别 | 403 | 目录可读、调用被拒 |

### 5.3 门禁

CI 必须全绿才可合入：

```text
pnpm fmt:check     # oxfmt --check，无格式差异
pnpm lint          # oxlint --type-aware，0 error
pnpm build         # tsc，全部包与 app
pnpm test          # unit
pnpm test:contract
pnpm test:integration   # 需要 Docker
pnpm test:e2e
```

覆盖率：全局行覆盖 ≥ 75%；`packages/protocol` 与授权决策模块 ≥ 90%（P0-21 之后转硬门槛）。

### 5.4 Definition of Done

- 任务有对应测试，且测试在无网络、无手工准备的环境下可重复通过；
- 新增错误路径有稳定错误码，并登记到 `docs/compatibility.md`；
- 未实际执行的测试不得声称通过；不得通过放宽断言让实现通过（README 开发原则）；
- 涉及协议的改动同步更新 `specs/001-cross-node-invocation/spec.md`。

## 6. 风险与 Spike

| ID | 风险 | 影响 | 应对 / 退出条件 |
| --- | --- | --- | --- |
| R1 | 本机 Node 22.22.2 低于脚手架下限 22.22.3 | M0 卡住 | P0-01 直接升 26 LTS；CI 与文档同版本 |
| R2 | TypeScript 7 被自动升级 | `nest build` 全挂 | 锁 6.0.x；renovate 忽略 TS major |
| R3 | ESM 下装饰器元数据在 Vitest 中失效 | DI 报错，测试不可用 | 官方模板已可用；若复现，加 `unplugin-swc`（`decoratorMetadata: true`），不退回 Jest |
| R4 | DSH 插件宿主只支持 CJS | `plugins/*` 需 CJS 产物 | P0-07 探针提前验证；必要时插件侧单独 dual 构建，不影响服务端 |
| R5 | Matrix 部署/加密房间成本超预期 | P0-C 延期 | P0-29 先 spike 出 ADR；失败则只保留 adapter 端口 + 内存实现，P0-C 降级 |
| R6 | 协议字段反复变动 | 返工 | `spec.md` 冻结 v0；P0 内只加字段不改语义，兼容性测试兜底 |
| R7 | monorepo 构建顺序/开发环摩擦 | 迭代变慢 | libs 用 `tsc --watch`、app 用 `nest start --watch`；不用 paths、不用 references |
| R8 | 迁移漂移 | 集成测试不可信 | 迁移文件入库，CI 每次从空库重放 |

早期 Spike（各限时半天，结论写进 ADR 或 `compatibility.md`）：

1. P0-07 插件加载格式；
2. Standard Schema → OpenAPI 的字段保真度（`@nestjs/swagger` 12 对 Zod 的覆盖范围）；
3. 双节点签名链路的时钟容差取值（±60s 是否够）。

## 7. 未决问题

| # | 问题 | 决定的时点 | 影响面 |
| --- | --- | --- | --- |
| Q1 | `packages/sdk` 是否对外 dual 发布（esm + cjs） | P0-B 结束前 | 外部节点的 Node 下限 |
| Q2 | Matrix 客户端库：`matrix-js-sdk`（ESM）vs `matrix-bot-sdk`（CJS） | P0-29 | P0-C 实现成本 |
| Q3 | `/.well-known/dsh-commons` 是否签名 | P0-A 内 | 目录来源验证强度（P0 先 TLS + 指纹比对） |
| Q4 | 限流是否进 P0 | P0-21 后评估 | 建议只做单节点固定窗口，配额留 P1 |
| Q5 | Drizzle 是否满足后续审计查询 | P1 前 | 可在 P1 换 Kysely，不影响 schema |

## 8. 附录：配置基线

以下片段对齐 `@nestjs/schematics` 的 `ts-esm` 模板，落地时以 `nest new` 生成结果为准，仅补充 workspace 相关部分。

### 8.1 根 `tsconfig.base.json`

```json
{
  "compilerOptions": {
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "resolvePackageJsonExports": true,
    "target": "ES2023",
    "lib": ["ES2023"],
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "isolatedModules": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "declaration": true,
    "sourceMap": true,
    "removeComments": true,
    "incremental": true,
    "skipLibCheck": true,
    "strict": true,
    "strictPropertyInitialization": false,
    "noUncheckedIndexedAccess": true,
    "types": ["node"]
  }
}
```

刻意不启用 `verbatimModuleSyntax`：它与 `emitDecoratorMetadata` 组合时容易把注入类变成类型导入（见 ADR-0001）。

### 8.2 `apps/node-server/tsconfig.json` 与 `tsconfig.build.json`

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": ".",
    "outDir": "./dist",
    "types": ["vitest/globals", "node"]
  },
  "include": ["src/**/*", "test/**/*"]
}
```

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "rootDir": "./src" },
  "include": ["src"],
  "exclude": ["node_modules", "test", "dist", "**/*.spec.ts"]
}
```

`nest-cli.json` 保持默认（`sourceRoot: "src"`、`deleteOutDir: true`），不配置 webpack/rspack。

### 8.3 `packages/protocol/package.json`

```json
{
  "name": "@dsh-commons/protocol",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "dev": "tsc -p tsconfig.json --watch"
  }
}
```

`types` 条件必须排在 `default` 之前。

### 8.4 `vitest.config.ts`（四个 project）

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          root: './apps/node-server',
          include: ['src/**/*.spec.ts'],
          globals: true,
          environment: 'node',
        },
      },
      {
        test: {
          name: 'contract',
          root: './tests/contract',
          include: ['**/*.spec.ts'],
          globals: true,
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          root: './tests/integration',
          include: ['**/*.spec.ts'],
          globals: true,
          environment: 'node',
          globalSetup: ['./setup/global-setup.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          fileParallelism: false,
        },
      },
      {
        test: {
          name: 'e2e',
          root: './tests/e2e',
          include: ['**/*.spec.ts'],
          globals: true,
          environment: 'node',
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**', 'apps/node-server/src/**'],
      exclude: ['**/*.spec.ts', '**/index.ts'],
    },
  },
});
```

包内单元测试由各包的 `pnpm --filter` 脚本单独执行，或在 `unit` project 里追加 `./packages/*` 的 root。落地时以实际目录验证一次 `vitest run --project unit` 能收集到两个来源。

### 8.5 `.oxfmtrc.json` 与 `.oxlintrc.json`

```json
{
  "$schema": "./node_modules/oxfmt/configuration_schema.json",
  "printWidth": 100,
  "singleQuote": true,
  "trailingComma": "all",
  "ignorePatterns": ["dist/**", "coverage/**", "node_modules/**", "pnpm-lock.yaml", "**/*.md"]
}
```

- `printWidth` 取 oxfmt 默认的 100（Prettier 默认 80）；`singleQuote` 与 `trailingComma` 沿用 Nest 模板 `.prettierrc` 的取值，迁移时不引入引号风格改动。
- `sortPackageJson` 默认开启，会重排 `package.json` 字段；首次格式化的 diff 里包含这部分，属预期。
- `**/*.md` 暂不纳入：中文正文与表格重排会产生大量无意义 diff。文档格式在 P1 单独评估，不混在代码 PR 里。

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "env": { "node": true },
  "rules": {
    "typescript/no-explicit-any": "off",
    "typescript/no-floating-promises": "error"
  }
}
```

type-aware 规则依赖 `oxlint-tsgolint`，与 `oxlint`、`oxfmt` 一起在根 `devDependencies` 固定版本，保证本地与 CI 行为一致。

### 8.6 根 `package.json` 脚本

```json
{
  "name": "dsh-commons",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@<10 最新 patch>",
  "engines": { "node": ">=26.0.0", "pnpm": ">=10" },
  "scripts": {
    "build": "pnpm -r run build",
    "dev": "pnpm -r --parallel run dev",
    "lint": "oxlint --type-aware .",
    "fmt": "oxfmt",
    "fmt:check": "oxfmt --check",
    "test": "vitest run --project unit",
    "test:contract": "vitest run --project contract",
    "test:integration": "vitest run --project integration",
    "test:e2e": "vitest run --project e2e",
    "db:up": "docker compose -f deploy/docker-compose.yml up -d postgres",
    "db:down": "docker compose -f deploy/docker-compose.yml down"
  }
}
```

`packageManager` 用 `corepack use pnpm@10` 写入精确版本，不要手写占位符。首次接入 oxfmt 时单独提交一次全量格式化，避免与业务改动混在同一个 diff 里。

### 8.7 `deploy/docker-compose.yml`（P0-A 最小集）

```yaml
services:
  postgres:
    image: postgres:18-alpine
    environment:
      POSTGRES_USER: commons
      POSTGRES_PASSWORD: commons
      POSTGRES_DB: commons
    ports:
      - "5432:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U commons"]
      interval: 3s
      timeout: 3s
      retries: 20
    volumes:
      - pgdata:/var/lib/postgresql/data

volumes:
  pgdata:
```

### 8.8 脚手架命令

```bash
corepack enable
corepack use pnpm@10

# 交互式选择 ESM（无 TTY 时默认 ESM，务必核对生成结果里的 "type": "module"）
pnpm dlx @nestjs/cli@12 new node-server --package-manager pnpm --strict

# 移入 workspace 后清理
# - 删除 package-lock.json / pnpm-lock.yaml（使用根锁文件）
# - 删除 @nestjs/mau 及 deploy 脚本
# - 删除模板自带的 .prettierrc（统一由 .oxfmtrc.json 接管）
# - 去掉示例 controller/service
```

### 8.9 首个 PR 的建议范围

只做 P0-01 到 P0-04：能 `pnpm build`、能起服务、`/health` 通、`packages/protocol` 可被应用导入。CI 与 Docker 拆到第二个 PR，避免首个 PR 同时引入工具链与业务结构两类风险。
