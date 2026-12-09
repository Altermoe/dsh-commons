---
title: 频道临时头像治理验收
type: evidence
status: current
audience: [user, operator, contributor, agent]
owner: cyrene
verified: 2026-12-10
applies_to: 频道临时头像提案、DSH Web Agent 与社区 Docker 部署
---

# 频道临时头像治理验收

## 2026-12-10

### 离线回归

`pnpm test:coverage --maxWorkers=2` 通过 73 个文件、658 个测试，整仓行覆盖率为 90.54%。Playwright 通过 51 项面板预览用例和 6 项引导用例，包含服务包暂停或频道归档后仍可查看提案回执的回归。

| 验收项 | 实际检查 |
| --- | --- |
| 表决与资格 | 通过 Nest HTTP 路由以五个独立站内账号走查 3/5 和 2/5。同账号用两台设备改单、撤票，截止前保持旧头像。截止后改票被拒绝。新加入者不能参与当前议题，截止前离开的票不计入，封存口径保留截止后离开的票。 |
| 结算、恢复和并发 | 离线用例在数据库中直接将提案的截止和恢复时刻调整至当前时间，站点按真实 SQL 时钟结算。关停节点后在持久化 PGlite 中推进截止时间，重新启动完整应用并读回多数结果。同一已批准提案并发提交两次，只推进一次头像版本。验证恢复原图，以及手动换图后保留新图。 |
| 授权及输入 | 校验候选 PNG 字节、日期顺序和头像版本。成员读详情、频道所属人用运营凭证写规则，Agent 待审任务与执行限定在委派的频道。规则改动、委派撤销或未经批准时拒绝应用。 |

站点用例通过真实 HTTP、Nest 与嵌入式 PostgreSQL 运行。DSH Host 回归覆盖两个安装的站内会话、治理同源桥、图片及结果读回。Agent 回归检查实际图片作为模型输入、批准中断后继续和跨频道拒绝。浏览器预览从构建后的面板走查提交、投票、回执以及中文频道主操作。 [站点回归](../../tests/integration/community-governance.spec.ts) · [Host 回归](../../tests/e2e/community-host.spec.ts) · [Agent 回归](../../plugins/dsh-plugin/src/governance-agent.spec.ts) · [界面回归](../../plugins/dsh-plugin/tests/browser/governance.spec.mjs)

### WSL 社区 Docker 部署

在 WSL Ubuntu 的原生 Docker Engine 29.1.3 中，用社区部署脚本重建镜像并部署隔离站点。PostgreSQL、Synapse 与 RustFS 就绪，`GET /v1/community/ready` 返回 `database: ok`、`matrix: ok` 与 `media: ok`。社区冒烟脚本开启 `--restart` 后通过。先核对 PostgreSQL 邀请竞争与慢速模式、Synapse 频道和成员身份、WebAuthn 设备撤销、私有 S3 附件，再检查容器重启后节点身份、会话、Matrix 映射、审计和附件保留。 [部署脚本](../../deploy/community.mjs) · [Docker 冒烟脚本](../../tests/support/community-docker-smoke.ts) · [部署及就绪检查](../guides/community-docker.md#本机启动)

### 真实 DSH Web 与频道 Agent

在 Windows 上使用 DSH `v0.2.3-alpha.4`（源码提交 `da0d984253`）。两个独立 DSH Web 成员 profile 访问真实的隔离 Docker 站点，五个站内测试账号各用独立虚拟通行密钥完成验证。频道 Agent 运行在单独的 DSH Web 进程，通过本地视觉模型 `commons-governance-vision` 查看站点下发的实际候选图。 [Agent 部署步骤](../guides/community-docker.md#运行频道-agent) · [频道治理服务契约](../../specs/002-community-service/spec.md#频道临时头像治理)

| 提案 | 实际结果 |
| --- | --- |
| 纪念头像 | 发起人的 DSH 面板显示原图、候选图及 3/5。撤回第三票后回到 2/5，再投恢复 3/5，频道仍用原头像。截止前发起人退出 DSH Web，隔离 Docker 节点也停机。截止后节点重启，所属站封存 3/5，独立 Agent 发出审核与应用请求。第二位成员从自己的账号读到应用回执和新头像，新头像与提案候选 PNG 逐字节一致。验收使用分钟级恢复期限。到期后，第二位成员读到恢复回执，并核对头像 PNG 与原图逐字节一致。 |
| 自称官方频道的头像 | 同样取得 3/5。Agent 在回执中指出图片宣称为官方频道，且缺少圈子的花形与社名。站点保留原头像。 |
| 未过半提案 | 2/5 的提案由站点封存为未通过，频道头像保持原样。 |

在同一 Docker 栈上重放已应用提案的请求，头像版本保持原值。截止后改票返回 409，跨频道的 Agent 请求被拒绝。保存新规则和撤销委派后，相应的已批准决议均变为失效。

最终构建重新部署后，在 DSH Web 中打开已恢复的提案，核对回执及原图。暂停所属服务包后刷新，面板说明暂停原因、保留历史回执并禁用新建提案。恢复服务包后再次刷新，即可重新发起提案。

### 项目介绍短片

短片由五段真实 DSH Web 画面组成，长 34.63 秒，分辨率 1280 × 960，采用 H.264 编码。逐段核对了提交时的双图、3/5 仍待截止的旧头像、批准与写入回执、另一账号的新头像、以及多数通过但被 Agent 驳回的提案。用 FFmpeg 完整解码并检查五段的代表帧。 [项目介绍短片](../assets/channel-governance.mp4)
