---
title: 文档治理方案（迁移计划）
type: plan
status: archived
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-20
applies_to: 2026-11-20 文档迁移
---

# 文档治理方案

> 本文是**计划**，不是现状。它描述文档该长什么样、怎么迁过去。
>
> **执行状态（2026-11-20）：四步已全部落地。** 目录规则与写文档约束已转写进 [`docs/README.md`](../../README.md)；本文转为归档记录，不再更新。实际产出与下方估算的差异（新增 `getting-started.md`、`configuration.md`、`gaps.md`，插件 `docs/` 目录整体删除）属于执行中的必要调整。 [迁移后复跑记录 §9](../../evidence/p0-verification.md)

## 1. 诊断：问题不在"散"，在"没有时态"

当前 14 份 Markdown、2891 行，形态各异。真正的病灶是三条，不是目录扁平：

| 症状 | 证据 | 后果 |
| --- | --- | --- |
| 同一主题多份副本，已分叉 | `docs/dsh-plugin.md`(241行) / `plugins/dsh-plugin/docs/DETAIL.md`(146行) / `DETAIL.zh.md`(100行)；后者是前者的早期精简版 | 读者与 AI 各读到不同版本，没人知道哪份权威 |
| 计划、现状、证据平级混放 | `p0-plan.md`(计划) · `architecture.md`(现状) · `verification.md`(证据) 同在 `docs/` 下 | 无法判断一句断言"现在还成立吗" |
| 文档内嵌代码快照 | `p0-plan.md` §8 附录 242 行贴了 `tsconfig.base.json`、`package.json`、`vitest.config.ts`、`compose.yml` 全文 | 必然漂移，且有两份事实源 |
| 双语不对等 | `README.md` 208 行 / `README.zh.md` 340 行，中文版独有"仓库结构（规划）""初始技术路线" | 两份 canonical，读者按语言得到不同事实 |
| 无元数据、无门禁 | 全仓库零 front-matter；CI 只跑 fmt/lint/build/test | AI 只能靠猜判断新鲜度；死链可长期存在 |
| ADR 头部两种写法 | 0001/0002 用 `- **状态**`，0003–0005 用 `>` 引用 | 机读困难，模板形同虚设 |

## 2. 调研结论：三层实践，各取所需

| 实践 | 出处/采用者 | 本仓库取什么 | 不取什么 |
| --- | --- | --- | --- |
| **Diátaxis** 四象限（tutorial / how-to / reference / explanation） | Daniele Procida；Cloudflare、Canonical、Gatsby 采用 | 面向"现在的系统"的四类切分 | 它只覆盖产品文档，覆盖不了 ADR / 计划 / 验证记录 |
| **ADR + Spec-Driven Development**（spec 是当前真相，变更走 delta，完成后合并归档） | Nygard ADR；GitHub Spec Kit、OpenSpec | "决定不可变、计划有期限"的时态规则；`specs/` 作为契约层 | 不引入 Spec Kit 的命令与模板（我们已有 `specs/001`） |
| **Docs-as-code 门禁**：链接检查、结构 lint、`last_reviewed` 新鲜度门禁、"改了代码没改文档"告警 | lychee / Vale / Danger 的通行组合 | 用零依赖脚本实现同样四类检查 | Vale（中文为主，Google/Microsoft 风格包不适用） |
| **AGENTS.md**（Linux Foundation / Agentic AI Foundation 托管，6 万+ 仓库） | OpenAI Codex、Cursor、Amp、Jules 共同推动 | "最近的一层胜出"、渐进披露、只写可执行约束 | 不写愿景口号；不让它膨胀成第二份 README |
| **llms.txt** | 2026 实测：约 10% 站点发布，97% 的文件零请求；Google 明确声明不读 | 不采用 | — |

关键判断：**Diátaxis 解决不了本仓库的主要矛盾**。这里的文档一半是工程治理产物（ADR、计划、验证记录），它们的问题不是"读者意图没分对"，而是"时态没标清"。所以最终的分类维度必须是二维的。

## 3. 目标模型：读者意图 × 生命周期

任何新文档先回答三问，答案直接决定路径与 `type`：

1. **谁读？** 新用户 / 运维 / 贡献者 / AI agent
2. **什么时态？** 现在的事实 / 过去的决定 / 过去的证据 / 未来的计划
3. **事实源在哪？** 代码 / `specs/` 契约 / 本文

```text
README.md  README.zh.md  AGENTS.md        入口层：介绍、导航、硬约束（≤150 行）
docs/
  README.md            路由表：3 分钟读完，唯一入口
  getting-started.md   学  tutorial    从零跑通单节点
  guides/              做  guide       完成某件事（装插件、接 Matrix、双节点互联）
  reference/           查  reference   精确事实（配置、错误码、HTTP、协议字段映射）
  explanation/         懂  explanation 为什么这样设计（架构、信任模型）
  adr/                 定  adr         决定，一次写定不再改
  plans/               谋  plan        计划，有期限，完成即 archived
  evidence/            证  evidence    某日验证快照，只追加不改写
specs/<NNN>-<slug>/spec.md   契约：跨实现、带版本、可冻结（不并入 docs/）
deploy/<component>/README.md 三行指针，正文指向 docs/guides/
```

`docs/` 与 `specs/` 的分工必须写死，否则又会造出第三份重复：

- `specs/` = 协议对外承诺（字段、错误码语义、兼容规则），可冻结、可被别的实现引用；
- `docs/reference/` = **本仓库实现**怎么落地这些字段（文件路径、表名、函数名），只做映射，不复述字段定义。

## 4. 四条硬规则

**R1 一个事实只有一个家。** README 只写"是什么/为什么/怎么开始"，细节一律链接。禁止在文档里贴代码文件全文——写路径与用途，代码本身是唯一源。

**R2 时态写进路径与 `status`。** `plans/` 完成即改 `archived`；`evidence/` 只追加新日期小节，不修改历史结论；`adr/` 写定后只允许追加"何时重新评估"。

**R3 每份文档带 front-matter。** 机读字段是给 AI 与 CI 用的：

```yaml
---
title: 跨节点调用规格
type: reference        # tutorial|guide|reference|explanation|adr|plan|evidence
status: current        # draft|current|deprecated|archived
audience: [operator, contributor, agent]
owner: cyrene
verified: 2026-11-20   # 最后一次与代码核对
applies_to: 当前 main
---
```

**R4 每条"已实现"必须带证据指针。** 指向测试文件、源码路径或 `docs/evidence/` 的具体小节；拿不出证据就写"未实现"，并登记进 `docs/evidence/gaps.md`。这条已在 `security-review.md` 里这么做了，现在把它升级为全仓库规则。

## 5. 面向 AI 的三条设计

AGENTS.md 生态的通行经验是"最近的一层胜出 + 渐进披露"：agent 先读根文件，再按需下钻。据此：

**A1 `AGENTS.md` 是导航层，不是百科。** 控制在 150 行内，只放四类内容：可执行命令、硬约束（模块格式、构建链）、目录地图、禁区。愿景、架构叙事留给 README——重复的内容迟早互相矛盾。

**A2 三级渐进披露。** `AGENTS.md`（~100 行）→ `docs/README.md` 路由表（"我要 X → 读 Y"）→ 单篇文档开头写清"本文覆盖什么 / 不覆盖什么，去别处看什么"。每篇自包含，agent 不必读整个仓库。

**A3 断言要可机检。** AI 会照抄文档里的错误。能自动校验的断言就别靠人盯：front-matter 一致性、相对链接可达、`verified` 新鲜度、代码改动是否伴随文档改动。

明确不做：**不建文档站**（14 份文档、读者是开发者，GitHub 渲染已足够，建站会多一套构建与预览成本）；**不写 `llms.txt`**（仓库内的 Markdown 本身就是 agent 的最佳接口，`llms.txt` 只对"通过网页抓取"的消费方有意义）；**不强求中英逐句同步**（成本高、必然漂移）。双语规则改为：`README.md` 英文为对外 canonical，`docs/` 中文为对内 canonical；`README.zh.md` 顶部标注"译文，滞后以英文为准"，CI 只校验两者**标题结构对齐**（章节增删必须同步，文案不强制）。

## 6. 门禁：四类检查，零新依赖

新增 `scripts/check-docs.mjs`（Node 内置模块，无第三方依赖），挂 `pnpm docs:check`：

| 检查 | 规则 | 失败级别 |
| --- | --- | --- |
| 元数据 | `docs/**` 必须有 front-matter；`type` 与所在目录一致；`status` 取值合法 | error |
| 链接 | 相对链接必须能解析到文件（允许 `#anchor`、目录 → `README.md`） | error |
| 新鲜度 | `status: current` 且 `verified` 超过 120 天 | warn |
| 体量 | `AGENTS.md` > 150 行 | warn |
| 重复 | 两个文件 H1 标题相同 | warn |

默认报告模式（退出码 0），迁移完成后接进 CI 改为 `--strict`。外部链接不进 PR 门禁（外站按自己的节奏失效，会误伤无关合并），改由每周定时任务跑。

**代码-文档联动**（Danger 式，第二期）：改动 `apps/node-server/src/grants/` 而未改 `docs/reference/grants.md` 时，在 PR 上留一条提醒评论，不阻塞。这类提醒的价值在于"让人知道该看一眼"，不在于强制。

## 7. 迁移表

`git mv` 保历史，不复制。每一行都可在提交信息里追溯。

| 现状 | 行数 | 去向 | 处置 |
| --- | --- | --- | --- |
| `README.md` | 208 | 原位 | 删 Roadmap 明细（移入 `plans/`），只留 3 行摘要 + 链接 |
| `README.zh.md` | 340 | 原位 | 保留为译文；删英文版没有的两节，或补进英文版后对齐 |
| `AGENTS.md` | 99 | 原位 | 加「文档地图」一节，指向 `docs/README.md`；其余不动 |
| `docs/architecture.md` | 119 | `explanation/architecture.md` | 补 front-matter |
| `docs/dsh-plugin.md` | 241 | `guides/dsh-plugin.md` | 作为唯一版本，吸收 DETAIL.md 中仍有效的内容 |
| `plugins/dsh-plugin/docs/DETAIL.md` | 146 | 删除 | 内容并入上者；该目录不留文档 |
| `plugins/dsh-plugin/docs/DETAIL.zh.md` | 100 | 删除 | 旧快照，已被覆盖 |
| `docs/compatibility.md` | 173 | `reference/compatibility.md` | "待补项"一节拆到 `evidence/gaps.md` |
| `docs/security-review.md` | 34 | `evidence/security-review.md` | 保留证据表，加 front-matter 与核对日期 |
| `docs/verification.md` | 252 | `evidence/p0-verification.md` | 改为 append-only，新记录加日期小节 |
| `docs/p0-plan.md` | 488 | `plans/p0.md` | `status: archived`；**删除 §8 附录全部代码快照（242 行）** |
| `docs/p1-plan.md` | 223 | `plans/p1.md` | `status: active`，完成后归档 |
| `specs/001-…/spec.md` | 136 | 原位 | 补 front-matter，写明"契约，非计划" |
| `docs/adr/*.md` | 5 份 | 原位 | 统一为 `> 状态：… · 日期：…` 一种头部 |
| `deploy/matrix/README.md` | 47 | `guides/matrix.md` | 原位留三行指针 |

净效果：文件数 16 → 13，行数约 −450，重复主题 3 → 1。

## 8. 落地顺序

按仓库"一个提交只做一类事"的约定拆四步，每步可独立回滚：

1. **门禁先行**（不改路径）：加 `scripts/check-docs.mjs` + `pnpm docs:check`，给 `docs/` 补 front-matter。此时它只是报告，不拦人。
2. **目录重组**：`git mv` 到 `guides/ reference/ explanation/ evidence/ plans/`，新建 `docs/README.md` 路由表。链接一次性改完。
3. **去重瘦身**：删 `DETAIL*.md`、删 `p0-plan` 附录、README 收敛、ADR 头部统一。这一步减行数最多。
4. **补缺**：`getting-started.md`；`reference/configuration.md` 由 `apps/node-server/src/config/env.ts` 的 Zod schema **生成**（`scripts/gen-config-reference.mjs`），不再手抄。

第 4 步是唯一需要写新代码的部分，也是长期收益最大的一步：配置项从 schema 生成之后，"文档与实现不一致"这类问题在结构上消失。

## 9. 本文自身的位置

本文按目标规范书写（front-matter + `plans/` + 带证据），作为格式样例。执行第 2 步时它不需要移动——已经在 `docs/plans/` 里。迁移完成后改为 `status: archived`，把 §3–§6 的规则转写进 `docs/README.md` 的「写文档之前」小节，本文即可删。
