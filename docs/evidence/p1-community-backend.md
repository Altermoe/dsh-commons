---
title: P1 社区节点与 Docker 验证
type: evidence
status: current
audience: [operator, contributor, agent]
owner: cyrene
verified: 2026-12-09
applies_to: P1 社区后端、Synapse 和 S3 部署
---

# P1 社区节点与 Docker 验证

## 2026-11-23

### 离线测试

Windows 上用 Node 26.13.1、pnpm 10.34.9 执行 `pnpm verify`，格式、Lint、构建以及 411 个单元、19 个契约、37 个集成和 90 个端到端测试通过。`pnpm test:coverage` 的总体行覆盖率为 91.49%，社区节点目录为 90.75%。文档和生成配置校验均通过。集成测试通过真实 Nest HTTP 路由、PGlite、虚拟 ES256 认证器及本地 Matrix、S3 HTTP 测试端。

| 验收项 | 实际检查与证据 |
| --- | --- |
| C1 数据迁移与站内身份 | 空库迁移、P0 升级保留数据、回滚重跑。用真实签名验证 challenge、origin、RP ID 和用户验证标记。检查刷新令牌轮换、备用凭证、恢复码单次使用、恢复后撤销旧会话。[迁移用例](../../tests/integration/migrations.spec.ts) · [身份用例](../../tests/integration/community.spec.ts) |
| C2 与 C3 房间、公告和授权 | Matrix 已建房或已收公告后断开 HTTP 回包，用原操作键确认只有一个房间或事件。核对角色隔离、跨包移动、频道署名与真实操作者审计、慢速模式、个人清空、共享清空、封禁撤销排队写入。Matrix AS 入站鉴权与重复批次也经过检查。[社区 HTTP 用例](../../tests/integration/community.spec.ts) |
| C4 名片、邀请与多安装 | 核验原文签名及站点身份，拒绝伪造字段和跨站令牌。并发兑换只放行一个成员，预览不消耗名额。第二安装用同一通行密钥读回账号，撤销后第一安装仍可读。[名片契约](../../packages/protocol/src/community.spec.ts) · [发现与设备用例](../../tests/integration/community.spec.ts) |
| 媒体与存储失败 | 分片乱序和重传、私有下载、按关联消息校验、范围请求、媒体转发、内容类型校验、存储失败后重试及过期回收。[媒体用例](../../tests/integration/community.spec.ts) |
| P0 独立性 | Matrix 离线时用既有 Ed25519 签名信封与 grant 成功执行 echo，`/ready` 持续返回数据库健康。旧节点省略社区发现入口，旧目录发布回归仍运行。[社区故障用例](../../tests/e2e/community-independence.spec.ts) · [目录发布用例](../../tests/e2e/im-independence.spec.ts) |

### 本机 Docker

Docker Desktop 4.89.0、Engine 29.7.2、Compose 5.5.0，Linux amd64 容器。节点镜像经冻结依赖构建，同一脚本分别使用默认 RustFS 和独立 S3 兼容端点执行。镜像摘要由部署清单固定。[节点与 PostgreSQL](../../deploy/community.compose.yml) · [Synapse](../../deploy/community.synapse.yml) · [RustFS](../../deploy/community.rustfs.yml)

| 场景 | 实测结果 |
| --- | --- |
| 默认部署 | 全新 PostgreSQL 18.4、Synapse 1.165.0、RustFS 1.0.6 起栈并建桶，社区探针确认 AS 双向工作。并发邀请与慢速模式各只允许一笔写入，独立设备可以读公告并单独撤销。群和频道图片、群内 WAV 音频可由获权成员下载。 |
| 外部 S3 | 给第二个 Compose 项目配置独立启动的 RustFS S3 端点和私有桶。`config --services` 只列节点、PostgreSQL、迁移和 Synapse 相关容器。媒体传到独立端点，鉴权下载和 Range 请求通过。 |
| 持久化与恢复 | 先重启节点、Synapse 和 RustFS，重读原 `nodeId`、会话、公告、审计和媒体。再备份两套 PostgreSQL 数据库与三个持久卷，到隔离项目恢复。原账号与审计仍可读，恢复站可下载原对象并发布新公告。 |
| Synapse 停机 | 在 Docker 停止 Synapse，观测社区探针降级。对已签发 grant 的调用方发送签名 echo 请求，调用成功。重新启动 Synapse 后社区探针恢复。 |

复跑命令和接入配置见[部署指南](../guides/community-docker.md)。[Docker 验收脚本](../../tests/support/community-docker-smoke.ts) · [隔离恢复演练](../../tests/support/community-backup.ts)

真实 DSH Host 的生产桥接、推荐来源、面板发媒体和宿主验收，以及云厂商 S3 与托管 Matrix 的实测继续在[缺口清单](gaps.md)跟踪。首发服务包计划保留在[现行计划](../plans/p1-service-package.md)。

## 2026-11-24

新增端到端用例使用独立节点密钥与 PGlite 数据库，从一台 DSH profile 发现并加入另一站。两个 profile 共享同一模拟宿主凭证服务，仍分别持有独立会话。用例复核规范地址的签名回源、邀请重试、坏索引缓存、公告丢回包、媒体上传和按消息下载、头像读写、私有收藏，以及换机读回和单设备撤销。 [社区 Host 端到端用例](../../tests/e2e/community-host.spec.ts)

能力端升级保留已有调用审计。HTTP 用例覆盖共享分钟配额、审计导出、目录分页及出站策略。PGlite 用例验证月分区与默认分区留存。IAM 用例覆盖短期凭证、操作者 scope 与本人数据隔离，Ed25519 轮换用例覆盖信任重叠和旧身份到期。 [迁移回归](../../tests/integration/migrations.spec.ts) · [审计留存用例](../../tests/integration/audit.spec.ts) · [能力 HTTP 用例](../../tests/e2e/capability-operations.spec.ts) · [IAM 与轮换用例](../../tests/e2e/node-iam-rollover.spec.ts)

本机用 Node 26.12.0、pnpm 10.34.9 执行 `pnpm verify`、`pnpm docs:check --strict`、`pnpm docs:config:check` 与 `pnpm test:coverage`。569 项测试通过，整仓行覆盖率为 90.04%。 [本机门禁对应的 CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

本轮真实 DSH Web 会话使用本机 Matrix、S3 HTTP 测试端。最新迁移的多副本 PostgreSQL、生产 Synapse 联合走查、云厂商存储和托管 Matrix 留在缺口清单。 [DSH 验收](p1-dsh-cli.md#2026-11-24-社区运行时复验) · [缺口清单](gaps.md)

### 首次开站向导回归

端到端用例用两个独立站点验证新旧站内账号、邀请、公告和群发言。Host 回读当前账号所属的服务包 ID，验证通行密钥后该包标为可运营。用社区运营令牌请求节点管理、用节点令牌请求社区运营时均被拒绝。[社区 Host 回归](../../tests/e2e/community-host.spec.ts)

通过 Host 的 `peers.list` 验证空信任列表。继续检查缺少、错误、过期 IAM 令牌和移除凭证后的错误响应。[IAM 管理回归](../../tests/e2e/node-iam-rollover.spec.ts)

WSL 内用临时设置运行 `init` 和 `config --services`，Compose 列出节点、迁移、PostgreSQL、Synapse 与 RustFS。独立项目的 `up` 在拉取固定摘要的镜像时失败，daemon 配置的本机代理拒绝连接。复跑需要 Docker daemon 能访问镜像仓库，并使用独立设置与项目名执行部署走查。[部署走查脚本](../../tests/support/community-docker-smoke.ts) · [缺口清单](gaps.md)

## 2026-12-07

### WSL 原生 Docker 部署样板服务包

在 WSL2（内核 6.18.58.1-microsoft-standard-WSL2）的 Ubuntu 26.04 内使用原生 Docker Engine 29.7.2、Compose 5.5.0、Node 26.13.1 与 pnpm 10.34.9 部署。`docker context` 为 `default`，socket 为 `unix:///var/run/docker.sock`；本轮未使用 Windows 侧 Docker Desktop，也未改动 daemon 配置。`node deploy/community.mjs init` 生成独立设置，`up` 构建 `dsh-commons-community:local` 并拉取固定摘要的 PostgreSQL 18.4、Synapse 1.165.0 与 RustFS 1.0.6。

| 检查 | 实际结果 |
| --- | --- |
| 容器状态 | node、postgres、synapse、rustfs 均 healthy；migrate 与 media-init 一次性任务退出码 0 |
| 就绪探针 | `/health` 返回 ok；`/ready` 为 `{"status":"ready","database":"ok"}`；`/v1/community/ready` 为 `{"status":"ready","database":"ok","matrix":"ok","media":"ok"}` |
| 节点身份与名片 | `/.well-known/dsh-commons` 返回 `nodeId` 与 Ed25519 公钥；重启后节点身份不变 |
| 节点管理读取 | 带 `DSH_ADMIN_TOKEN` 的 `GET /v1/peers` 返回 200 与空列表；缺少令牌返回 401 `UNAUTHENTICATED` |
| Docker 冒烟 | `node tests/support/community-docker-smoke.ts .data/community/compose.env --restart` 通过：开包重试返回同一 `packageId`、并发兑换邀请只放行一名成员、Synapse 频道公告与成员身份、WebAuthn 设备撤销、私有 S3 媒体上传/下载/Range 请求，以及重启后节点身份、会话、Matrix 映射、审计和媒体保留 |

复跑顺序为 `node deploy/community.mjs up`、确认三项就绪、再执行上述冒烟脚本；部署设置保存在 `.data/community/compose.env`，不提交。此前记录的 Docker 实操缺口（三项就绪、开包、节点管理读取）由本轮覆盖；面板端按开站向导实际执行与 Host 回读仍由其他缺口跟踪。 [部署指南](../guides/community-docker.md) · [冒烟脚本](../../tests/support/community-docker-smoke.ts) · [部署清单](../../deploy/community.compose.yml)

## 2026-12-09 · 管理员开包 API

在 WSL Ubuntu 24.04.5 的原生 Docker Engine 29.1.3 和 Compose 2.40.3 中用社区部署脚本重建镜像，启动隔离项目。节点、PostgreSQL、Synapse 和 RustFS 就绪。社区就绪接口的 `database`、`matrix`、`media` 均为 `ok`。 [部署脚本](../../deploy/community.mjs) · [开包契约](../../specs/002-community-service/spec.md)

执行社区 Docker 冒烟脚本并开启 `--restart`。管理员 API 与部署 CLI 使用同一个键、标题和所属人，返回同一服务包 ID。匿名请求收到 401。邀请竞争、慢速模式、真实 Synapse 发信、设备撤销和私有媒体读写通过。容器重启后重新核对节点身份、会话、房间映射、审计、媒体及三项就绪状态。 [Docker 冒烟脚本](../../tests/support/community-docker-smoke.ts) · [HTTP 回归](../../tests/integration/community.spec.ts)

## 2026-12-10 · 节点 root 管理员领取

在 WSL2 Ubuntu 的原生 Docker Engine 29.7.2 上用新编译的运行产物启动独立项目。节点容器日志显示中文领取位置与凭证。并发提交分别收到 200 与 409，胜出一方可凭登记的凭证读管理接口。节点重启后权限仍有效且日志未再次输出领取凭证。离线用例还覆盖目标不匹配、IAM 优先、凭证摘要落库以及 DSH profile 隔离。 [HTTP 回归](../../tests/e2e/node-root-admin.spec.ts) · [DSH Host 回归](../../tests/e2e/managed-nodes.spec.ts)

用同一镜像运行隔离的完整社区栈。`/v1/community/ready` 在冒烟前后均报告 `database`、`matrix`、`media` 为 `ok`。社区冒烟脚本开启 `--restart`，覆盖邀请与慢速模式、Synapse 频道和用户、WebAuthn 设备撤销、私有 S3 媒体读写，以及重启后的节点身份、会话、映射和审计。 [部署脚本](../../deploy/community.mjs) · [Docker 冒烟脚本](../../tests/support/community-docker-smoke.ts)

本机常用社区节点用部署脚本和本地 pnpm 缓存重建镜像。构建继续按锁文件安装依赖，并在镜像中编译服务端。重新部署后，三项就绪检查与 `--restart` 冒烟通过。重启后该节点仍可首次领取，容器日志包含领取位置和凭证。 [镜像构建](../../deploy/Community.Dockerfile) · [部署步骤](../guides/community-docker.md#本机启动)

`pnpm test:coverage --maxWorkers=2` 的 666 项用例通过，整仓行覆盖率为 90.51%。 [CI 配置](../../.github/workflows/ci.yml) · [覆盖率配置](../../vitest.config.ts)

## 2026-12-10 · 按成员授予社区运营权限

用 WSL Ubuntu 的 Docker Engine 和本地 pnpm 缓存重建服务端镜像，在隔离项目中重新部署。社区就绪接口的数据库、Matrix 和媒体均返回 `ok`。冒烟脚本检查节点管理员搜索在册成员并授权，成员完成 Passkey 运营验证后取得管理权限，重启容器后仍能从成员列表读回该授权。 [Docker 冒烟脚本](../../tests/support/community-docker-smoke.ts)

HTTP 回归还覆盖访客拒绝、同一服务包内的社区隔离、离开后重加及角色降级、无效成员、暂停的服务包和并发重试。 [HTTP 回归](../../tests/integration/community.spec.ts) · [授权契约](../../specs/002-community-service/spec.md#节点管理员授予社区运营权限)

用同一镜像更新本机 `localhost:18090`，确认节点身份、已领取 root 状态及原有社区仍可读回，数据库、Matrix 和媒体均为 `ok`。 [升级步骤](../guides/community-docker.md#备份升级与恢复)

## 2026-12-10 · root 管理员自动取得社区运营权限

用 WSL Ubuntu 原生 Docker Engine 和本地 pnpm 缓存，经部署脚本重建镜像并重新部署到隔离项目。`/v1/community/ready` 的数据库、Matrix 和媒体在重启前后均为 `ok`，Docker 冒烟脚本的 `--restart` 回归通过。使用实际领取的 root 凭证与 Passkey 运营凭证为已加入的社区签发邀请，容器重启后仍可读回该权限与邀请。普通成员角色保留，房间管理仍单独鉴权。仅带 root 凭证或改用部署管理令牌的请求均被拒绝。 [Docker 冒烟脚本](../../tests/support/community-docker-smoke.ts) · [HTTP 回归](../../tests/integration/community.spec.ts) · [权限契约](../../specs/002-community-service/spec.md#root-管理员的社区运营权限)
