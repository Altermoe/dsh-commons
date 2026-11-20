---
title: ADR-0002：测试、构建与格式化工具链（Vitest / tsc / oxc）
type: adr
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: 当前 main
---

# ADR-0002：测试、构建与格式化工具链（Vitest / tsc / oxc）

- **状态**：已接受
- **日期**：2026-11-16
- **决策者**：项目维护者
- **关联**：ADR-0001（NestJS 12 ESM）

## 背景

ADR-0001 确定服务端为 ESM 布局。测试框架的约束随之变化：

- Nest 12 的核心包是 ESM-only。若沿用 Jest，需要 Node ≥ 24.9 才能加载这些包，且仍需 `--experimental-vm-modules`；`ts-jest` 在 ESM 下还需要额外的 transform 配置。
- Nest 12 的官方 ESM 模板已默认 Vitest（`vitest.config.ts` + `vitest.config.e2e.ts`），不再附带 SWC 插件，模板中装饰器元数据（DI）在 e2e 中可用。
- 模板的 lint 用 oxlint、格式化仍用 Prettier，两者分属不同工具链。项目希望 lint 与 format 收敛到同一套实现（oxc），减少依赖数量、配置分叉和 CI 里的两套缓存与忽略规则。
- 本项目测试分层比普通 CRUD 服务更重：需要契约测试、真库集成测试、双节点端到端测试，且负面安全用例是一等公民。

## 决策

1. **测试框架：Vitest 4.x + Vite 8**（与官方 `ts-esm` 模板对齐）。暂不跟进 Vitest 5，待模板升级后再评估。
2. **测试分层用 Vitest projects 表达**：`unit` / `contract` / `integration` / `e2e` 四个 project，各自独立 `include`、超时与 setup，共用一份覆盖率配置。
3. **集成测试用真实 PostgreSQL**：`@testcontainers/postgresql` 起容器，连接串注入 `DATABASE_URL`，不 mock 数据库；迁移在每个测试文件前重放。
4. **构建用 tsc**：应用侧 `nest build`（tsconfig.build.json，排除 `test`/`**/*.spec.ts`），包侧各自 `tsc -p tsconfig.json`；不使用 SWC/Rspack/esbuild 打包服务端。
5. **Lint 与格式化统一走 oxc 生态**：`oxlint --type-aware`（配 `oxlint-tsgolint`）负责 lint，`oxfmt` 负责格式化；不引入 ESLint，也不引入 Prettier。模板自带的 `.prettierrc` 在骨架落地时删除。
6. **覆盖率**：全局行覆盖门槛 75%，`packages/protocol` 与授权决策模块目标 ≥ 90%（先在 CI 报警，P0 结束前转为硬门槛）。

## 理由

- ESM 原生：Vitest 不需要 `--experimental-vm-modules`，也不需要 ts-jest 的 ESM preset。
- 单一配置表达分层：`projects` 让"单元测试不碰数据库、集成测试不 mock 数据库"这条纪律变成配置事实，而不是口头约定。
- 与官方模板同构：升级 Nest 12 小版本时，测试配置不会成为需要自维护的分叉。
- testcontainers 让"迁移可重放"与"nonce 唯一约束"这类只在真库上成立的约束进入测试范围。
- 单一工具链：`oxlint` 与 `oxfmt` 共享同一套 parser 与配置语汇（`.oxlintrc.json` / `.oxfmtrc.json`），CI 只需装一组 oxc 二进制；`oxfmt` 以 Prettier 输出为基线并覆盖其测试套件，迁移不会带来大规模重排，且吞吐约为 Prettier 的 30 倍。

## 后果

- 本地与 CI 都需要 Docker（集成测试）。CI 使用 `ubuntu-latest` 自带 Docker，无需额外服务声明。
- 不使用 `ts-jest`、`jest.config.*`；文档与脚本中不再出现 `pnpm test:e2e -- --runInBand` 这类 Jest 参数。
- 快照与覆盖率使用 `@vitest/coverage-v8`；覆盖率目录 `coverage/` 加入 `.gitignore`。
- 若某天装饰器元数据在测试中失效（DI 报 "can't resolve dependencies"），首选修复是加 `unplugin-swc` 并开启 `decoratorMetadata`，而不是回退到 Jest；该降级路径写入 AGENTS.md。
- 集成测试共享容器，`fileParallelism: false` 是刻意设置；不要为了提速改成并行而引入跨文件状态污染。
- `oxfmt` 仍处于 0.x（当前 0.78），在根 `devDependencies` 固定版本；升级必须单独 PR，并附全量格式化的 diff 评审。
- `printWidth` 取 oxfmt 默认的 100（Prettier 默认 80），`singleQuote` / `trailingComma` 沿用模板的 `.prettierrc` 取值。接入时用一次独立的全量格式化提交建立基线，不与业务改动混在同一 diff。
- `sortPackageJson` 默认开启，会重排 `package.json` 字段；首次格式化的 diff 包含这部分，属预期。
- `**/*.md` 不纳入自动格式化：中文正文与表格重排会产生大量无意义 diff，文档格式在 P1 单独评估。
- 不再有 `.prettierrc` / `.prettierignore`；忽略规则写在 `.oxfmtrc.json` 的 `ignorePatterns`。

## 备选方案

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| Jest 30 + ts-jest | 未采用 | ESM-only 依赖需要 Node ≥ 24.9 且要 `--experimental-vm-modules`；配置复杂度换不到收益 |
| `node:test` + tsx | 未采用 | 原生但缺少 projects/覆盖率/快照等现成能力，分层测试要自建脚手架 |
| Vitest + 内存数据库（pg-mem） | 未采用 | 无法验证唯一约束、事务隔离与迁移，安全用例会失真 |
| Vitest 5 | 暂缓 | 官方模板仍在 4.x，P0 不承担升级验证成本 |
| Prettier 3 保留为格式化器 | 未采用 | 与 oxlint 分属两套工具链，需要维护两套忽略规则；oxfmt 以 Prettier 输出为基线且吞吐更高 |
| Biome（lint + format 一体） | 未采用 | 能力重叠但生态不同，需重写现有 oxlint 规则集与 Nest 模板约定，迁移成本更高 |

## 参考

- `@nestjs/schematics` `ts-esm` 模板的 `vitest.config.ts` / `vitest.config.e2e.ts`
- NestJS v12 迁移指南「Testing stack」一节（Jest 的 Node 24.9 限制）
- Oxfmt 官方文档：CLI 约定（`oxfmt` / `oxfmt --check`）、`.oxfmtrc.json` 配置项、与 Prettier 的兼容性与已知差异
