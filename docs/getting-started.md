---
title: 从零跑通一个节点
type: tutorial
status: current
audience: [user, contributor, agent]
owner: cyrene
verified: 2026-11-20
applies_to: 当前 main
---

# 从零跑通一个节点

本文覆盖：在一台干净的机器上构建仓库、起一个 PGlite 节点、检查健康、发布一个能力、读取目录，再用一条命令看两个节点完成一次受授权的跨节点调用。

本文不覆盖：生产部署与 PostgreSQL 配置（见 [configuration.md](reference/configuration.md)、[compatibility.md](reference/compatibility.md)）、DSH 插件安装与面板开发（见 [guides/dsh-plugin.md](guides/dsh-plugin.md)）、协议字段语义（见 [spec.md](../specs/001-cross-node-invocation/spec.md)）。

不需要 Docker，也不需要预先准备数据库；首次 `pnpm install` 仍需拉取依赖。PGlite 是编译为 WASM 的真实 PostgreSQL 引擎（[ADR-0004](adr/0004-pglite-for-integration-tests.md)）。

## 1. 前置

- Node.js ≥ 26（`package.json` 的 `engines`；`node -v` 确认）；
- pnpm 10（由 `packageManager` 固定，用 corepack 安装）；
- 一个 Git 工作副本。

## 2. 安装与构建

```bash
corepack enable && corepack prepare pnpm@10.34.9 --activate
pnpm install
pnpm build
```

`pnpm build` 会编译 packages、node-server 与插件客户端产物。后续所有 CLI 都读 `dist/`，所以先构建。

## 3. 生成节点密钥

```bash
DSH_KEY_FILE=./.data/getting-started/key.json pnpm node:keygen
```

输出形如：

```text
wrote a new node key to /path/to/dsh-commons/.data/getting-started/key.json
nodeId: dsh:_nPbrx3F2OCcqeqjEgmg-SeVwl4KIPbG_II67_n5pEo
```

密钥文件在 POSIX 下以 `0600` 写入；重复执行会复用已有密钥并打印同一个 `nodeId`。`nodeId` 是公钥指纹，节点身份由它标识，不随进程重启变化。

## 4. 起节点（PGlite）

```bash
DSH_DB_DRIVER=pglite \
DSH_AUTO_MIGRATE=true \
DSH_ADMIN_TOKEN=dev-admin-token \
DSH_KEY_FILE=./.data/getting-started/key.json \
DSH_PUBLIC_BASE_URL=http://127.0.0.1:18090 \
PORT=18090 \
node apps/node-server/dist/main.js
```

- 没有 `DSH_PGLITE_DIR` 时使用进程内内存库：进程退出即丢数据，适合上手与测试；要保留数据就加 `DSH_PGLITE_DIR=./.data/getting-started/pglite`。
- `DSH_AUTO_MIGRATE=true` 在启动时应用迁移。生产建议关掉它，单独跑 `pnpm db:migrate`。
- 进程启动时会从工作目录向上加载最近的 `.env`，但显式环境变量优先。注意仓库里若已有 `.env`，上面的变量会覆盖它，不会被它覆盖。

## 5. 检查健康与身份

另开一个终端：

```bash
curl -sS http://127.0.0.1:18090/health
curl -sS http://127.0.0.1:18090/ready
curl -sS http://127.0.0.1:18090/.well-known/dsh-commons
```

应依次看到：

```json
{"status":"ok","nodeId":"dsh:…","uptimeSeconds":6}
{"status":"ready","database":"ok"}
{"protocolVersion":"dsh.envelope/1","nodeId":"dsh:…","name":"dsh-node","publicKey":{…},"supportedProtocolVersions":["dsh.envelope/1"],"endpoints":{…},"generatedAt":"…"}
```

`/health` 只说明进程活着；`/ready` 会探数据库。`nodeId` 必须与第 3 步打印的一致。

## 6. 发布一个能力

`echo` 与 `sleep` 是内置 provider（`apps/node-server/src/providers/`），发布 manifest 时用它们的 `provider.id`，调用才有人接。

管理接口都要求 `x-dsh-admin-token`：

```bash
curl -sS -X POST http://127.0.0.1:18090/v1/catalog/capabilities \
  -H 'content-type: application/json' \
  -H 'x-dsh-admin-token: dev-admin-token' \
  -d '{
    "schemaVersion": "dsh.manifest/1",
    "id": "echo.echo",
    "version": "1.0.0",
    "title": "Echo",
    "description": "Returns its input.",
    "provider": { "id": "echo", "kind": "local" },
    "requiredScopes": ["echo.read"],
    "input": { "mediaType": "application/json" },
    "output": { "mediaType": "application/json" },
    "tags": ["reference"],
    "publishedAt": "2026-11-20T00:00:00.000Z"
  }'
```

返回 `201`：

```json
{"capability":{"id":"echo.echo","version":"1.0.0","status":"published"}}
```

漏掉 token 会得到 `401 UNAUTHENTICATED`。能力版本一经发布不可变更内容；重复版本要提升版本号。

读取目录：

```bash
curl -sS http://127.0.0.1:18090/v1/catalog/capabilities
curl -sS http://127.0.0.1:18090/v1/catalog/capabilities/echo.echo/1.0.0
```

目录里的每个条目都带 `signer` 与 `signature`；读取方必须校验签名与来源，校验失败的条目应丢弃而不是渲染。字段格式见 [spec.md](../specs/001-cross-node-invocation/spec.md) §5.3。

## 7. 看一次跨节点调用

一个节点不能调用自己的能力：协议要求 `issuer` 是已登记且信任级别为 `invoke` 的 peer。仓库自带一条命令，起两个互不共享数据库与密钥的节点、登记 peer、签发 grant、完成一次跨节点调用：

```bash
pnpm seed:two-nodes
```

输出形如：

```text
DSH Commons two-node environment
--------------------------------
node-a  http://127.0.0.1:18081  dsh:E1uGE05F…
node-b  http://127.0.0.1:18082  dsh:Okq84j-o…
admin   x-dsh-admin-token: seed-admin-token
grant   node:dsh:E1uGE05F… -> echo.echo@1.0.0
probe   A -> B invocation succeeded

Both nodes use in-memory PGlite: state is lost when the process exits.
Press Ctrl+C to stop.
```

两个节点都是进程内 PGlite，退出即清空；脚本固定占用 18081 / 18082，用于观察链路，不是部署模板。Ctrl+C 停止。

## 8. 清理

```bash
rm -rf .data/getting-started
```

（`pnpm seed:two-nodes` 的数据只在内存里，无需清理。）

## 9. 下一步

- 装 DSH 插件、开发右侧面板：[guides/dsh-plugin.md](guides/dsh-plugin.md)
- 查所有环境变量与默认值：[reference/configuration.md](reference/configuration.md)
- 查错误码与平台边界：[reference/compatibility.md](reference/compatibility.md)
- 看本次验证实际跑过什么：[evidence/p0-verification.md](evidence/p0-verification.md)
- 还缺什么、哪些没验证：[evidence/gaps.md](evidence/gaps.md)
