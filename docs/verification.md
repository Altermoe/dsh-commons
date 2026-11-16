# P0 验证记录

> 2026-11-16 · 本文件只记录**实际执行过**的命令与结果。未执行的项单独列在 §5。

## 1. 环境

| 项 | 实际值 | 说明 |
| --- | --- | --- |
| 操作系统 | Windows 11（win32 x64） | Git Bash |
| Node.js | v26.13.1 | 系统自带 v22.22.2 不满足 `engines>=26`，使用 `C:\Users\Administrator\.local\node26` 本地安装 |
| pnpm | 10.34.9 | `packageManager` 固定 |
| TypeScript | 6.0.3 | 禁用 7.x |
| NestJS | 12.5.0 | 全 ESM |
| 数据库 | PGlite 0.5.16（嵌入式 PostgreSQL） | 无 Docker；生产路径为 `pg` + PostgreSQL 18 |
| Docker | 未安装 | 影响见 §5 |
| Matrix / Synapse | 未部署 | 用本地 stub HTTP 服务验证 |

## 2. 门禁结果

```text
pnpm fmt:check    All matched files use the correct format. (116 files)
pnpm lint         Found 0 warnings and 0 errors. (96 files, 111 rules, type-aware)
pnpm build        4 packages: protocol / sdk / im-adapter / node-server 全部成功
pnpm test         13 files, 128 tests passed
pnpm test:contract    4 files, 19 tests passed
pnpm test:integration 5 files, 30 tests passed (PGlite, 文件串行)
pnpm test:e2e         3 files, 38 tests passed
```

合计 **215 个测试**全部通过，无跳过（`it.skip` / `describe.skip` 未使用）。

### 2.1 覆盖率（`pnpm test:coverage`）

| 指标 | 结果 | 门槛 | 结论 |
| --- | --- | --- | --- |
| 行覆盖 | 87.00%（756/869） | ≥ 75% | 通过 |
| 函数覆盖 | 85.65%（203/237） | — | — |
| 分支覆盖 | 73.72%（418/567） | — | — |
| `packages/protocol/src` 行覆盖 | 95.65% | ≥ 90% | 通过 |
| `grants/decision.ts` 行覆盖 | 100% | ≥ 90% | 通过 |

## 3. 手动链路验证

### 3.1 构建产物启动

```bash
DSH_DB_DRIVER=pglite DSH_AUTO_MIGRATE=true DSH_ADMIN_TOKEN=test-admin-token \
PORT=18080 DSH_KEY_FILE=./.data/smoke-key.json node apps/node-server/dist/main.js
```

- `GET /health` → `200 {"status":"ok","nodeId":"dsh:…"}`
- `GET /.well-known/dsh-commons` → 含 nodeId、公钥、端点
- `GET /ready` → `200 {"status":"ready","database":"ok"}`
- 发布 `echo.echo` / `sleep.sleep` → 201
- 注册 peer、签发 grant → 201
- 持 grant 调用 → `200`，输出回显正确
- 无 grant → `403 NO_GRANT`
- 同一信封重放 → 第二次 `409 REPLAY_DETECTED`
- `sleep` 超过 provider 预算 → `504 PROVIDER_TIMEOUT`
- 审计记录依次为 `allowed/succeeded`、`denied/rejected`、`allowed/timed_out`

### 3.2 迁移 CLI（dist）

```bash
DSH_DB_DRIVER=pglite DSH_PGLITE_DIR=./.data/migrate-check pnpm db:migrate
node apps/node-server/dist/cli/migrate.js status
pnpm db:rollback
pnpm db:migrate
```

输出依次为：`applied: 0001_init` → `applied: ["0001_init"], pending: []` → `rolled back: 0001_init` → `applied: 0001_init`。**up → down → up 可重放**。

### 3.3 密钥 CLI

`pnpm node:keygen`（`DSH_KEY_FILE=./.data/cli-key.json`）写出 JWK 并打印 `dsh:` 指纹；重复执行会复用已有密钥。

### 3.4 双节点种子环境

```bash
pnpm build && pnpm seed:two-nodes
```

输出：

```text
node-a  http://127.0.0.1:18081  dsh:At69g4q…
node-b  http://127.0.0.1:18082  dsh:O9-iIoD…
grant   node:dsh:At69g4q… -> echo.echo@1.0.0
probe   A -> B invocation succeeded
```

并对 B 的 `/v1/audit/invocations` 验证到 `issuer=node-a`、`audience=node-b`、`decision=allowed` 的审计行。

### 3.5 干净克隆演练（P0-35 替代）

```bash
git clone <repo> dsh-commons-verify
cd dsh-commons-verify
pnpm install --frozen-lockfile   # 25.7s，无任何本地缓存产物
pnpm verify                      # fmt + lint + build + 四层测试，全部通过（1m44s）
```

克隆目录不含 `node_modules`、`dist`、`.data`、`.workbuddy`，验证了仓库内文件本身足以从零构建并跑通全部测试。

## 4. 安全矩阵覆盖位置

| # | 场景 | 测试 |
| --- | --- | --- |
| 1 | 无签名 / 签名不匹配 | `single-node.spec.ts` 篡改签名；`two-nodes.spec.ts` 伪造 issuer |
| 2 | 未知 issuer | `single-node.spec.ts`、`two-nodes.spec.ts` |
| 3 | 超过 expiresAt / issuedAt 超前 | 两处 e2e + `envelope-contract.spec.ts` 边界 |
| 4 | 同一 nonce 重放 | `single-node.spec.ts`、`two-nodes.spec.ts`、`nonce.spec.ts` |
| 5 | 无 grant | `single-node.spec.ts` |
| 6 | scope 不足 | `single-node.spec.ts`、`decision.spec.ts` |
| 7 | grant 撤销 / 过期 | `single-node.spec.ts`、`grants.spec.ts` |
| 8 | 能力不存在 / 版本不匹配 / 下架 | `single-node.spec.ts` |
| 9 | provider 超时 | `single-node.spec.ts` + 审计 `timed_out` |
| 10 | peer 仅 catalog | `single-node.spec.ts`、`two-nodes.spec.ts` |

## 5. 未执行项（不声称通过）

| 项 | 原因 | 登记位置 |
| --- | --- | --- |
| `pnpm db:up` / `deploy/docker-compose.yml` | 本机无 Docker | `docs/compatibility.md` §4.1 |
| testcontainers 多连接并发 | 同上 | ADR-0004 |
| 真实 Synapse 部署与端到端 | 同上；只用了 stub HTTP | ADR-0003、§4.3 |
| GitHub Actions CI 实跑 | 无远端仓库与 runner；workflow 文件已就绪 | `.github/workflows/ci.yml` |
| DSH 插件加载格式探针（P0-07） | 需要 DSH 宿主环境 | `docs/compatibility.md` §5 |
| 全新机器从零演练（P0-35） | 没有第二台机器；已用干净克隆（无 node_modules/dist/.data）完成 install + verify，见 §3.5 | 本文件 §3.5 |

## 6. 复现步骤

```bash
corepack enable
corepack prepare pnpm@10.34.9 --activate
node -v                       # 需要 >= 26
pnpm install --frozen-lockfile
pnpm verify                   # fmt:check + lint + build + 四层测试
```

单节点手工验证：

```bash
cp .env.example .env          # 按需修改
pnpm build
DSH_DB_DRIVER=pglite DSH_AUTO_MIGRATE=true DSH_ADMIN_TOKEN=dev-admin-token \
  PORT=8080 node apps/node-server/dist/main.js
```

双节点：

```bash
pnpm build && pnpm seed:two-nodes
```
