---
title: 用 Docker 部署社区服务
type: guide
status: current
audience: [operator, contributor]
owner: cyrene
verified: 2026-12-10
applies_to: P1 社区节点、媒体存储与频道治理
---

# 用 Docker 部署社区服务

部署包含 Commons 节点、PostgreSQL 和数据库迁移。默认再启动 Synapse 和 RustFS，自动配置 Matrix Application Service（AS）并创建私有媒体桶。保留原有能力目录发布的独立配置。镜像标记、摘要和持久卷见部署清单。[Commons 清单](../../deploy/community.compose.yml) · [Synapse 清单](../../deploy/community.synapse.yml) · [RustFS 清单](../../deploy/community.rustfs.yml)

## 本机启动

在仓库根目录用 Node.js 和 Docker Compose 运行，可在 PowerShell、WSL 或 macOS/Linux 的终端执行。在 WSL 中执行时使用 WSL 内的 Docker Engine（`docker context` 指向 `unix:///var/run/docker.sock`），不要切到 Windows 侧的 Docker Desktop；部署脚本和 `docker compose` 都要在 WSL 终端运行。

```sh
node deploy/community.mjs init
node deploy/community.mjs up
curl http://localhost:18090/v1/community/ready
```

Windows PowerShell 可使用 `curl.exe`。预期就绪响应如下。

```json
{"status":"ready","database":"ok","matrix":"ok","media":"ok"}
```

`init` 写入 `.data/community/compose.env` 并保留已有文件。查看启用的容器用 `node deploy/community.mjs config --services`，查看日志用 `node deploy/community.mjs logs --tail 100 node synapse`。`node deploy/community.mjs down` 停止部署并保留卷。同机安装多个站点时，对每个站点使用不同的 `--settings` 文件、`COMMONS_PROJECT`、`COMMONS_PORT` 和 `DSH_PUBLIC_BASE_URL`。[部署命令](../../deploy/community.mjs) · [验证记录](../evidence/p1-community-backend.md)

节点端口默认只发布到本机。对外开放时，在 HTTPS 反向代理配置站点并把 `DSH_PUBLIC_BASE_URL` 设为同一规范 origin，例如 `https://community.example.org`。已开户站点保持域名与 Matrix `server_name` 稳定。PostgreSQL、随包部署的 Synapse 及 RustFS 只连接容器网络。代理允许至少 512 KiB 的上传分片，允许 Range 下载和响应流式传输。限制反向代理日志中的站内凭证、邀请路径和 AS 查询凭证。[站点配置](../reference/configuration.md) · [健康检查](../../apps/node-server/src/community/edge.controller.ts)

`/health` 检查进程，`/ready` 检查节点数据库，`/v1/community/ready` 检查社区数据库、AS 双向连通和媒体桶。外部依赖中断时，已经获得授权的能力调用可继续运行。通过 `DSH_COMMUNITY_ENABLED=false` 可单独部署能力节点。[独立性回归](../../tests/e2e/community-independence.spec.ts)

## 领取节点 root 管理员

启动节点后，在部署终端查看节点日志。

```sh
node deploy/community.mjs logs node
```

找到「等待领取 root 管理员」，复制下一段指引中以 `dsh-setup-` 开头的完整凭证。打开 Commons 的「我的 → 节点管理」，添加并选中日志里对应的节点。把凭证粘贴到「领取凭证」，点击「领取 root 管理员」。日志中的领取凭证只能登记一份 root 管理凭证，成功领取后旧日志里的凭证无法再次授予权限。请将包含领取凭证的日志留在部署人员可访问的范围内。 [领取服务](../../apps/node-server/src/root-admin/root-admin.service.ts) · [插件面板](dsh-plugin.md#2-配置)

没有领取提示时，确认节点是否已被领取或使用外部 IAM，并检查 `DSH_ROOT_ADMIN_CLAIM_ENABLED`。Docker 部署默认启用。已领取后，在原 DSH profile 中使用权限。原 profile 的凭证不可用时，部署人员可继续使用部署设置中的 `DSH_ADMIN_TOKEN` 管理节点。 [环境变量](../reference/configuration.md) · [管理鉴权](../../apps/node-server/src/common/admin-token.guard.ts)

## 调整节点运维设置

在「我的 → 节点管理」打开具有管理员权限的节点，保存后可立即读回。节点名称和审计保留时间在首次保存前分别采用 `DSH_NODE_NAME` 与 `DSH_AUDIT_RETENTION_DAYS`，上传设置为 0 时跟随 `DSH_S3_MAX_BYTES`。审计体积和聊天记录默认不限。通过 API 管理时，先读取当前节点标识和设置，再提交完整设置。 [接口与字段范围](../../specs/001-cross-node-invocation/spec.md#9-节点运维设置)

审计清理按记录年龄和体积上限保留较新的能力调用记录。容器进程日志通过 Docker 日志配置管理。聊天留存适用于该节点所有社区房间，过期后由维护任务清理站内历史，并按 Matrix 同步队列撤回消息。已有备份按部署方的备份策略管理。 [审计维护](../../apps/node-server/src/audit/maintenance.ts) · [社区维护](../../apps/node-server/src/community/worker.ts)

## 开包并验证

客户端调用 `POST /v1/community/auth/device`，以 `{"mode":"create","label":"我的 DSH"}` 开始开户。在返回的 `verificationUri` 打开站点页面，输入 `userCode`，填写显示名并登记 Passkey。客户端用 `deviceCode` 请求 `POST /v1/community/auth/token`，回包包含 `accountId` 和站内会话凭证。

```sh
node deploy/community.mjs exec -T node node dist/cli/community.js bootstrap first-package "我的社区服务" <account-id>
```

将 `<account-id>` 换为开户所得账号 ID。开包键和所属账号一致时重跑返回原 `packageId`。所属人通过 `mode=operate` 再次验证 Passkey 后，可向站内账号委派创建、社区管理或房间运营权限。开包后社区与房间均为空。[本地开包命令](../../apps/node-server/src/cli/community.ts) · [社区 API 契约](../../specs/002-community-service/spec.md)

在测试站运行以下命令可创建独立测试账号、包、社区、群和频道，并验证邀请、公告、媒体和重启后的回读。

```sh
node tests/support/community-docker-smoke.ts .data/community/compose.env --restart
```

在随包部署的测试站加 `--restore` 会短暂停止写入，将备份恢复到独立的 Compose 项目，并验证原身份、房间、审计、媒体及恢复后的公告。演练文件保存在 `.data/community/`，恢复站默认使用 18092。[恢复演练脚本](../../tests/support/community-backup.ts)

## 运行频道 Agent

频道主在频道运营页保存围栏并签发频道 Agent 凭证。将凭证交给运行 Agent 的站点管理员，由管理员注入独立 DSH Web 进程的环境变量 `COMMONS_CHANNEL_AGENT_TOKEN`。每个频道使用本频道的 ID 和单独签发的凭证。轮换时在频道中签发新凭证，更新进程环境后重启。 [治理契约](../../specs/002-community-service/spec.md) · [Agent 实现](../../plugins/dsh-plugin/src/governance-agent.ts)

若频道要求在当地午夜恢复头像，在规则里写明时区，例如「按 Asia/Shanghai 时间，在发布日结束时恢复」。成员按表单标出的设备时区填写投票截止和恢复时间。站点保存绝对时刻，Agent 审核时也能看到提案约定的恢复时间。 [提案表单](../../plugins/dsh-plugin/src/client/im/governance-forms.tsx)

在独立 DSH Web profile 中配置一个同时支持图片和工具调用的模型。Agent 会将候选图、提案正文和频道规则交给该模型，DSH 会在该 profile 的附件库保存候选图。按频道的资料处理要求选择本地模型或获准的模型服务，限制 profile 目录的访问，并区分模型凭证与频道凭证。 [DSH 插件指南](dsh-plugin.md)

将下面的配置保存为 DSH profile 的独立 patch。`name` 使用已构建 Commons 插件的入口，可替换为工作目录中 `plugins/dsh-plugin/lib/governance-agent.js` 的绝对 `file:` URL。将 `siteOrigin`、`roomId`、`provider` 和 `model` 换成该频道与 DSH profile 的实际值。对外站点用 HTTPS，本机联调可用回环 HTTP。

```yaml
- insert:
    - id: commons-channel-agent
      name: '@dsh-commons/dsh-plugin/governance-agent'
      config:
        siteOrigin: https://community.example.org
        roomId: 00000000-0000-4000-8000-000000000000
        credentialEnv: COMMONS_CHANNEL_AGENT_TOKEN
        provider: your-vision-provider
        model: your-vision-model
```

```sh
dsh --profile web --patch /absolute/path/channel-agent.yml --no-open
```

让该 DSH 进程随站运行。频道成员退出会话后，所属站仍会封票，Agent 继续领取待审核的提案。如果模型不可用或未返回有效工具调用，Agent 会重试，提案保持待处理至使用期限。站点已经记下批准时，进程重启后可继续提交该提案的应用请求。头像到期恢复由所属站处理。 [Agent 回归](../../plugins/dsh-plugin/src/governance-agent.spec.ts)

## 接入外部 S3

在外部服务创建私有桶，在部署环境文件设置 `DSH_S3_BUCKET`。启动命令据此省去 RustFS 和建桶容器。自定义 S3 端点同时设置 `DSH_S3_ENDPOINT`，AWS S3 可使用 SDK 默认端点。桶和对象的最小权限覆盖桶 HEAD 以及本节点对象前缀下的 GET、PUT、DELETE。外部桶由其所属服务管理。

```dotenv
DSH_S3_BUCKET=commons-media
DSH_S3_ENDPOINT=https://s3.example.org
DSH_S3_REGION=us-east-1
DSH_S3_FORCE_PATH_STYLE=true
```

使用静态密钥时填写 `DSH_S3_ACCESS_KEY_ID` 和 `DSH_S3_SECRET_ACCESS_KEY`，有临时凭证时再填 `DSH_S3_SESSION_TOKEN`。AWS 环境凭证可由 SDK 读取。在带自定义端点的部署里，路径寻址默认为 `true`，使用虚拟主机寻址的供应商可覆盖该值。[环境变量](../reference/configuration.md) · [S3 适配代码](../../apps/node-server/src/community/media.ts)

已有 RustFS 数据迁至外部桶时，先停止节点写入并复制 `dsh-commons/` 下的原对象键，保留节点私钥与数据库。使用原配置执行 `down` 后更新 S3 配置，再执行 `up`。恢复服务前取一个已有媒体 ID 实测读取，并用新消息完成一次上传和下载。

## 接入现有 Matrix homeserver

设置 `DSH_COMMUNITY_MATRIX_URL`、`DSH_COMMUNITY_MATRIX_SERVER` 和独占的 `DSH_COMMUNITY_MATRIX_NAMESPACE`。设置 `COMMONS_AS_URL` 为 homeserver 可访问的 Commons 基地址，并生成 AS 注册文件。将生成文件作为凭证文件存放。

```sh
node deploy/community.mjs matrix-registration .data/community/commons-as.yaml
```

在 homeserver 的 `app_service_config_files` 中登记该文件并重载配置。确认 `/v1/community/ready` 中 `matrix` 为 `ok`。外部 homeserver 需支持 AS 代用户注册、房间版本 11 和 AS ping。存量独立 P0 bot 仍由 `DSH_IM_DRIVER` 与 `DSH_MATRIX_*` 配置。[Synapse AS 注册](https://element-hq.github.io/synapse/latest/application_services.html) · [房间适配器](../../packages/im-adapter/src/matrix-community.ts)

## 备份、升级与恢复

1. 记录代码提交、AS 配置、已应用迁移和存储桶。暂停外部入口，停下 Commons 节点和 Synapse。部署环境文件包含 AS、数据库及存储凭证，作为私密文件备份。
2. 使用 `pg_dump -Fc` 分别备份 `commons` 和 `synapse`。随包的 PostgreSQL 可通过 `node deploy/community.mjs exec -T postgres pg_dump -U commons -d commons -Fc -f /tmp/commons.dump` 生成数据库文件，再用 `node deploy/community.mjs cp postgres:/tmp/commons.dump <备份目录>` 取回。备份 `node-data` 的节点密钥、`synapse-data` 的签名密钥和媒体目录，以及 RustFS 的 `media-data` 或外部桶对象。复制本地对象卷前停止 RustFS。
3. 升级执行 `node deploy/community.mjs up`。迁移容器成功退出后节点启动。检查三个健康入口和站内读写。代码回退前核对迁移状态与旧版兼容性，保留同一时间点的备份。
4. 恢复时先在隔离部署准备 PostgreSQL 角色、数据库和卷。用 `pg_restore` 恢复两库，将节点私钥与 Synapse 文件恢复到原路径并保留读写权限，恢复媒体桶的原对象键。使用原规范 origin 和 AS 配置启动，并核对 `nodeId`、房间、媒体和审计。在旧实例关停后恢复对外流量。如果备份时间点无法确认凭证或邀请的消费状态，先撤销相应会话、恢复码和邀请，再开放相关入口。

Node 维护能力调用配额和审计月分区。默认保留 90 天。运营方可按 `/v1/audit/invocations/export` 的游标导出记录，并在[节点运维设置](#调整节点运维设置)调整留存期限。生产对端目录访问使用 `DSH_PEER_ALLOWED_ORIGINS`，私网站点另有明确的 origin 配置。 [环境变量](../reference/configuration.md) · [配额与审计验收](../../tests/e2e/capability-operations.spec.ts)

节点换钥时，先核验新公钥和新节点标识。在接收侧使用 `POST /v1/peers/{oldNodeId}/rollover` 同时登记 `replacement` 并为旧身份设置 `oldValidUntil`。期限内可验证两份凭证。用 `node:<id>` 作为授权主体的部署还需给新主体签发 grant。各客户端切换到新身份后，旧 peer 到期自动退出信任。 [轮换与 IAM 用例](../../tests/e2e/node-iam-rollover.spec.ts)

真实 DSH Web 宿主连接步骤与复验条件见 [插件指南](dsh-plugin.md#2-配置) 和 [DSH 验收](../evidence/p1-dsh-cli.md#2026-11-24-社区运行时复验)。第三方存储及多副本验证记录在 [缺口清单](../evidence/gaps.md)。
