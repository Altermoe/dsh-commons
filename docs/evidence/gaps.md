---
title: 未实现与未验证清单
type: evidence
status: current
audience: [contributor, agent, operator]
owner: cyrene
verified: 2026-11-24
applies_to: 当前 main
---

# 未实现与未验证清单

R4 的落点：文档里每条"已实现"都要有证据指针；拿不出证据的写"未实现"，并登记到这里。这是活清单——关闭一项就删行，把关闭证据追加到对应的验证文档，本表不留历史（历史见 git）。

历史快照仍在 [evidence/p0-verification.md](p0-verification.md) §5（P0 未执行项）与 §8（P1 MVP 执行边界）；本表是"今天还缺什么"的唯一入口。

## 1. 验证缺口（代码有，环境没跑）

| 项 | 原因 | 当前证据 |
| --- | --- | --- |
| 旧能力目录发布到真实 Synapse | P0 目录发布由 Matrix HTTP 测试端覆盖 | P1 社区 AS 另有真实 Synapse 验证。[兼容性说明](../reference/compatibility.md) · [P1 社区后端验证](p1-community-backend.md) |
| 多副本 worker 运行与 PostgreSQL 集群负载 | 验收用单个节点进程和池内多连接，覆盖邀请名额和慢速间隔 | [P1 社区后端验证](p1-community-backend.md) |
| `pnpm db:up` 的旧单服务清单启动 | 本机 5432 已有 PostgreSQL，旧清单通过 Compose 配置校验 | 社区部署单独启动了 PostgreSQL 18。[P1 社区后端验证](p1-community-backend.md) |
| GitHub Actions CI 实跑 | 无远端仓库与 runner | `.github/workflows/ci.yml` 已就绪，未触发 |
| 其他非 DeepSeek 模型协议的会话内工具变更 | 本轮已验证本机 OpenAI Chat Completions | [P1 DSH CLI 验收](p1-dsh-cli.md) |
| DSH Desktop 中按 `params.target` 打开 peer 目标面板 | 桌面内置入口只开本机目录；该入口需页面内调用右栏导航 API，本轮未在 Desktop 重驱 | CLI 已验该 API 行为。[P1 DSH CLI 验收](p1-dsh-cli.md) · [P1 DSH Desktop 验收](p1-dsh-desktop.md) |
| DSH Desktop 重启后的插件冷启动 | 本轮为不重启应用的热安装与热重载，配置已落盘但未复测重启加载 | [P1 DSH Desktop 验收](p1-dsh-desktop.md) |
| 预览页点击后在真实编辑器窗口打开并定位光标（WSL → Windows IDE） | 无头环境无法观察 GUI；只验证到 `launch-ide` 的 spawn 参数与 `CODE_EDITOR` 解析 | [p0-verification.md](p0-verification.md) §10 |
| 带真实社区载荷的 DSH 面板交互 | 真实 Host 已验缺省 `community` 的空态（CLI 与 Desktop）；带房间数据的验证依赖社区接线 | [P1 DSH CLI 验收](p1-dsh-cli.md) · [P1 DSH Desktop 验收](p1-dsh-desktop.md) · [服务包设计](../plans/p1-service-package.md) |
| 云厂商 S3 与托管 Matrix 验收 | 本地验收使用 Synapse 和独立 S3 兼容端点，云账号环境待补 | [S3 和 Matrix 外接方式](../guides/community-docker.md) |

## 2. 功能缺口（P0 明确排除，P1 再评估）

| 项 | 风险 | 建议 / 去向 |
| --- | --- | --- |
| 真实 Host 社区读写 | 真实 Host 缺省社区载荷，生产桥接、站内身份隔离、操作查询和房间媒体接线待完成 | [社区节点契约](../../specs/002-community-service/spec.md) · [服务包设计](../plans/p1-service-package.md) C1–C3 |
| 入站限流与配额 | 单节点可被高频调用拖垮 provider | 固定窗口限流，按 issuer + capability 维度；P1 |
| 密钥轮换 | 私钥泄漏后只能手工替换并重新分发 peer 配置 | 多 kid 并存 + 旧 key 过期窗口；P1 |
| 审计留存、导出与分区 | 表无限增长，且无归档 | 保留期 + 分区 + 导出接口；P1 |
| 出站联邦白名单 | 节点可主动连接任意地址（SSRF 面） | 允许列表 + 私网地址默认拒绝；见 [security-review.md](security-review.md) 残留风险 |
| 请求体加密 | 载荷在 TLS 之外对节点可见 | P1 评估；P0 依赖 TLS |
| Matrix E2EE、原生客户端与已有房间接管 | 社区端口支持 AS 创建的受管明文房间 | [站内身份与房间映射](../adr/0006-community-service-identity-and-rooms.md) |
| 管理员鉴权强度（单一共享 token） | 不区分操作者、无过期时间 | P1 接真实 IAM / mTLS |
| 用户级节点 API（grant/audit 按 subject 查询） | 需要用户鉴权模型 | P1 |
| 目录分页与条目上限 | 恶意 peer 可返回大量条目消耗内存 | 分页 + 条目上限；见 [compatibility.md](../reference/compatibility.md) §3 |
| 能力市场 UI、自动节点发现、多 IM 适配、Workflow | 非 P0/P1 MVP 范围 | 路线图见根 `README.md` |
| 共享反应、投票、富内容与 Host 私有数据 | 首版节点支持文字、附件和站内个人房间视图。客户端草稿、收藏和跨安装偏好仍待接线 | [服务包设计](../plans/p1-service-package.md) §7 |
| 社区发现与加入的 Host 接线 | Host 来源订阅、回源核验和出站限制、已用站点清单导入导出、同源站内会话存储待接入 | [P1.1 改进计划](../plans/p1.1-community-discovery-and-join.md) · [服务包设计](../plans/p1-service-package.md) C4 |
| 公开头像存取与 DSH 通行密钥配置 | 头像存取与裁剪、账号设置页接线待验收 | [账号页](../../plugins/dsh-plugin/src/client/im/settings/account.tsx) · [站内身份 API](../../specs/002-community-service/spec.md) |

## 3. 口径

- 本表里的项**不得**在别处写成"已实现"或"已验证"；需要提及时就写"未验证"并链回这里。
- 环境缺失导致的缺口（Docker / Synapse / DSH 宿主）必须在验证文档里同时留下执行条件，便于换机器复跑。
- 关闭一项时，先补测试或验证记录，再删本表行；顺序反了就等于用文档冒充证据。
