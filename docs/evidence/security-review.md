---
title: 安全模型对照（P0-33）
type: evidence
status: current
audience: [contributor, agent]
owner: cyrene
verified: 2026-11-16
applies_to: P0
---

# 安全模型对照（P0-33）

> 关联：[`reference/compatibility.md`](../reference/compatibility.md) · [`gaps.md`](gaps.md)

根 `README.md` 的每条安全声明必须能落到实现、测试或明确的待补项。下表是逐条映射；"证据"列指向真实文件与测试，不是意图描述。

| # | README 声明 | 实现位置 | 证据 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | 默认拒绝、最小权限 scope | `grants/decision.ts` | `decision.spec.ts` 14 条；`single-node.spec.ts` NO_GRANT / SCOPE_INSUFFICIENT | 已实现 |
| 2 | 频道成员身份不自动带来能力授权 | IM 只负责展示目录 | `im-independence.spec.ts`：停掉 IM 后调用仍成功；授权路径不读 IM 状态 | 已实现 |
| 3 | peer 信任、IM 成员、能力授权三者分离 | `peers` 表 + `grants` 表 + 独立判断 | `two-nodes.spec.ts`：catalog-only peer 可读目录、调用被拒 | 已实现 |
| 4 | 消息 / manifest / 工具结果都是不可信输入 | Zod schema + 签名 + 来源校验 | `manifest-contract.spec.ts`、`catalog-contract.spec.ts`、`catalog.spec.ts`（篡改即丢） | 已实现 |
| 5 | 本地文件、环境变量、密钥默认私有 | 密钥文件 `0600`；审计不存载荷 | `identity.service.spec.ts`；`audit.spec.ts` 断言无 input/output 列 | 已实现（Windows 权限见 [`reference/compatibility.md`](../reference/compatibility.md) §4.4） |
| 6 | 发现能力不等于安装或执行本地代码 | P0 不加载插件；目录只是数据 | `catalog.controller.ts` 仅返回 manifest；无动态 import | 已实现（P0 范围内） |
| 7 | 请求需要过期时间、唯一标识、防重放与限流 | 前三项已实现；限流未实现 | `envelope.ts`、`nonce.spec.ts`、`single-node.spec.ts` 重放 409 | 部分实现（限流见 `gaps.md`） |
| 8 | 撤销、密钥轮换、审计留存、失败语义需定义并测试 | 撤销与失败语义已测试；轮换与留存策略未实现 | `two-nodes.spec.ts` 撤销后 401；`audit.spec.ts`；[`reference/compatibility.md`](../reference/compatibility.md) §2.1 | 部分实现（轮换与留存见 `gaps.md`） |
| 9 | 节点可以拒绝 peer、限制入站/出站联邦 | `peers` 撤销 + trust level | `two-nodes.spec.ts` 撤销与恢复 | 已实现（无出站白名单） |
| 10 | 节点签名只证明持钥，不证明用户被授权 | 授权始终在目标节点本地决策 | `invocation.service.ts` 调用 `decide`；跨节点 grant 测试 | 已实现 |

## 未覆盖项（登记为 P1）

完整清单、风险与建议统一维护在 [`gaps.md`](gaps.md) §2：入站限流/配额、密钥轮换、审计留存、出站白名单、请求体加密、Matrix E2EE、管理员鉴权强度、用户级 API、目录分页。本文只做"README 声明 → 实现/测试"的对照，不重复登记缺口。

## 残留风险说明

- **共享 admin token**：P0 只有运维接口使用，且生产环境禁止默认值；但它不能区分操作者，也没有过期时间。属于已知取舍。
- **PGlite 单连接**：不影响安全语义，但并发相关缺陷可能被掩盖（见 ADR-0004）。
- **目录全量拉取**：恶意 peer 可返回大量条目消耗内存；P0 未设条目上限。已在 [`reference/compatibility.md`](../reference/compatibility.md) §3 记录，P1 加分页与上限。

## 2026-11-24 复验

已授权的能力调用共享数据库分钟配额，配额拒绝进入审计。调用审计按月分区清理，并提供游标导出。目录逐页验签，出站连接使用校验后的地址。IAM 模式对管理和本人查询分别核验签发方、audience、期限及 scope。轮换以公钥派生的新身份加入信任，旧身份在规定期限结束时自动失效。 [能力端到端用例](../../tests/e2e/capability-operations.spec.ts) · [出站策略用例](../../packages/sdk/src/outbound.spec.ts) · [IAM 与轮换用例](../../tests/e2e/node-iam-rollover.spec.ts) · [审计分区用例](../../tests/integration/audit.spec.ts)
