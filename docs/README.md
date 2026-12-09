---
title: 文档地图
type: index
status: current
audience: [user, operator, contributor, agent]
owner: cyrene
verified: 2026-12-10
applies_to: 当前 main
---

# 文档地图

三分钟读完。根目录 [`README.md`](../README.md) 回答"这是什么"，[`AGENTS.md`](../AGENTS.md) 是可执行约束；本文回答"我要做的事该读哪一篇"，以及写文档前必须遵守的规则。

## 1. 按意图选路径

| 我要…… | 读 | `type` |
| --- | --- | --- |
| 查看频道临时头像的表决、审核与恢复，或部署频道 Agent | [频道治理验收与短片](evidence/channel-governance.md) · [运行频道 Agent](guides/community-docker.md#运行频道-agent) | evidence / guide |
| 从零跑通一个节点（无 Docker） | [getting-started.md](getting-started.md) | tutorial |
| 安装 DSH 插件、开发右侧面板 | [guides/dsh-plugin.md](guides/dsh-plugin.md) | guide |
| 把能力目录发到 Matrix 房间 | [guides/matrix.md](guides/matrix.md) | guide |
| 部署社区节点、Synapse 与媒体存储 | [社区 Docker 部署](guides/community-docker.md) | guide |
| 查环境变量、默认值与跨字段约束 | [reference/configuration.md](reference/configuration.md)（由 schema 生成） | reference |
| 查错误码、协议版本、时间与平台边界 | [reference/compatibility.md](reference/compatibility.md) | reference |
| 理解调用链、授权与签名怎么落地 | [explanation/architecture.md](explanation/architecture.md) | explanation |
| 看某个技术决定和它的代价 | [adr/](adr/) | adr |
| 跟踪社区服务包的首发联测 | [服务包放行条件](plans/p1-service-package.md#8-实施顺序与放行条件)、[站内身份与房间映射决策](adr/0006-community-service-identity-and-rooms.md) | plan / adr |
| 用 DSH 内的 AI 或本地 CLI 控制 Commons 节点、设置和社区连接 | [AI 控制使用指南](guides/dsh-plugin.md#在会话或本机-cli-控制-commons) | guide |
| 继续优化面板表单、导航和可访问性 | [DSH 面板 UI 优化方案](plans/panel-ux-accessibility.md)、[P0 复验结果](evidence/p1-im-ui.md#13-面板-p0-交互复验) | plan / evidence |
| 使用首次安装引导，或查真实宿主和新手试用的验收要求 | [安装与首次引导](guides/dsh-plugin.md#1-安装)、[引导验收条件](plans/first-run-onboarding.md#排期与验收) | guide / plan |
| 查已完成的计划 | [频道共同治理](plans/archive/channel-governance.md)、[统一 AI 控制句柄](plans/archive/ai-control-handle.md)、[P0](plans/archive/p0.md)、[P1 实施计划](plans/archive/p1.md)、[P1 MVP 界面修订](plans/archive/p1-mvp-ui-revision.md)、[P1.1 社区发现与加入](plans/archive/p1.1-community-discovery-and-join.md)、[文档治理迁移](plans/archive/docs-governance.md) | plan |
| 看某次验证实际跑了什么命令 | [evidence/p0-verification.md](evidence/p0-verification.md) | evidence |
| 看社区 IM 面板做了什么、怎么验证 | [evidence/p1-im-ui.md](evidence/p1-im-ui.md) | evidence |
| 看 PowerShell DSH CLI 宿主面板与工具验收 | [P1 DSH CLI 验收记录](evidence/p1-dsh-cli.md) | evidence |
| 看 DSH Desktop 打包客户端的面板、管理与跨节点调用验收 | [P1 DSH Desktop 验收记录](evidence/p1-dsh-desktop.md) | evidence |
| 看社区节点和 Docker 验证结果 | [P1 社区后端验证](evidence/p1-community-backend.md) | evidence |
| 看安全声明逐条对应的实现与测试 | [evidence/security-review.md](evidence/security-review.md) | evidence |
| 看还有哪些没做、没验证 | [evidence/gaps.md](evidence/gaps.md) | evidence |
| 改协议字段、错误码或兼容规则 | [spec.md](../specs/001-cross-node-invocation/spec.md) | 契约（`specs/`） |
| 对接社区站点身份、命令或媒体 | [社区服务接口](../specs/002-community-service/spec.md) | 契约（`specs/`） |

`specs/` 是协议对外承诺（字段、错误码语义、兼容规则），可冻结、可被别的实现引用；`docs/reference/` 只写**本仓库**怎么落地这些字段（路径、表名、函数名、默认值），不复述定义。

## 2. 目录即类型

| 目录 | 读者 | `type` | 写作要求 |
| --- | --- | --- | --- |
| `getting-started.md` | 新用户 | `tutorial` | 从零到跑通，每条命令可复制 |
| `guides/` | 运维、贡献者 | `guide` | 完成一件事；步骤与验收写全 |
| `reference/` | 所有人 | `reference` | 精确事实；只做映射，不叙事 |
| `explanation/` | 贡献者 | `explanation` | 为什么这样设计，以及代价 |
| `adr/` | 贡献者 | `adr` | 一次写定；只追加"何时重新评估" |
| `plans/` | 贡献者 | `plan` | 有期限，写明范围和验收条件，进行中用 `current` |
| `plans/archive/` | 贡献者 | `plan` | 保存已完成计划的历史记录，使用 `archived` |
| `evidence/` | 贡献者 | `evidence` | 某日快照；按日期追加小节，不改写历史结论 |

例外：`evidence/gaps.md` 是活清单，关闭一项就删行并把证据写进对应的验证文档，不在表里留历史。

## 3. 写文档之前

**R1 一个事实只有一个家。** 根 README 只写"是什么 / 为什么 / 怎么开始"，细节一律链接。禁止在文档里贴代码文件全文——写路径与用途，代码本身是唯一源。

**R2 时态写进路径与 `status`。** 计划完成后，在同一变更中附上验收证据、移入 `plans/archive/`、设为 `status: archived` 并更新引用。`evidence/` 只追加新日期小节。`adr/` 写定后只追加「何时重新评估」。`status` 只取 `draft` / `current` / `deprecated` / `archived`。

**R3 每份 `docs/**` 与 `specs/**` 文档带 front-matter。** 机读字段给 AI 与 CI 用：

```yaml
---
title: 兼容性与限制
type: reference        # tutorial|guide|reference|explanation|adr|plan|evidence|index
status: current        # draft|current|deprecated|archived
audience: [operator, contributor, agent]
owner: cyrene
verified: 2026-11-20   # 最后一次与代码核对
applies_to: 当前 main
---
```

**R4 每条"已实现"必须带证据指针。** 指向测试文件、源码路径或 `evidence/` 的具体小节；拿不出证据就写"未实现"，并登记进 [`evidence/gaps.md`](evidence/gaps.md)。

## 4. 双语规则

根 `README.md` 是对外 canonical，`docs/` 中文是对内 canonical；`README.zh.md` 是译文，章节增删必须与英文同步（CI 只校验标题结构，不校验逐句对应）。中文译文顶部标注"滞后以英文为准"。

## 5. 门禁

```bash
pnpm docs:check          # 报告模式
pnpm docs:check --strict # CI：有 error 即失败
```

`docs/**` 与 `specs/**` 须有 front-matter，且 `type` 须符合目录。归档路径与状态不一致、根目录 `AGENTS.md` 超过 150 行、相对链接失效或中英 README 标题结构不一致均报错。`status: current` 且 `verified` 超过 120 天，以及不同文件的 H1 重复，均告警。

`reference/configuration.md` 由 `apps/node-server/src/config/env.ts` 的 Zod schema 生成：改 schema 后运行 `pnpm docs:config`，CI 用 `pnpm docs:config:check` 校验；不要手改生成物。

**不采用**：独立文档站（GitHub 渲染已足够）、`llms.txt`（仓库内 Markdown 本身就是 agent 的接口）、中英逐句同步（成本高于收益）。
