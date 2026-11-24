#!/usr/bin/env node
/**
 * 从 Zod schema 生成环境变量参考。
 *
 *   node scripts/gen-config-reference.mjs          # 写入 docs/reference/configuration.md
 *   node scripts/gen-config-reference.mjs --check  # 只校验生成物是否最新（CI 用）
 *
 * 事实源是 apps/node-server/src/config/env.ts。生成物 front-matter 记录源文件
 * 哈希，check-docs 也会比对，避免"文档与实现不一致"再次发生。
 *
 * 依赖编译产物（apps/node-server/dist/config/env.js）：Zod schema 必须能被
 * 导入才能反射默认值与约束。先 pnpm build，再运行本脚本。
 */
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = 'apps/node-server/src/config/env.ts';
const DIST = 'apps/node-server/dist/config/env.js';
const TARGET = 'docs/reference/configuration.md';
const VERIFIED = '2026-11-23';
const CHECK = process.argv.includes('--check');

/**
 * superRefine 里的跨字段规则无法从 JSON Schema 反射，必须在模板里同步维护。
 * marker 用来断言源码仍包含对应校验，避免规则被删除后文档继续撒谎。
 */
const CROSS_FIELD = [
  {
    marker: 'required when DSH_DB_DRIVER=pg',
    text: '当 `DSH_DB_DRIVER=pg` 时，`DSH_DATABASE_URL` 必填。',
  },
  {
    marker: 'required when DSH_IM_DRIVER=matrix',
    text: '当 `DSH_IM_DRIVER=matrix` 时，`DSH_MATRIX_HOMESERVER` 与 `DSH_MATRIX_ACCESS_TOKEN` 必填。',
  },
  {
    marker: 'the development admin token is not allowed in production',
    text: '生产启用共享令牌鉴权时，`DSH_ADMIN_TOKEN` 需要自定义值。',
  },
  {
    marker: 'IAM issuer, audience and JWKS must be configured together',
    text: 'IAM 需要同时配置 `DSH_IAM_ISSUER`、`DSH_IAM_AUDIENCE` 和 `DSH_IAM_JWKS`。启用后，管理接口使用 IAM access token。',
  },
  {
    marker: 'required when DSH_COMMUNITY_ENABLED=true',
    text: '启用社区时设置 `DSH_PUBLIC_BASE_URL`、`DSH_COMMUNITY_MATRIX_URL`、`DSH_COMMUNITY_MATRIX_SERVER` 和两个不同的 AS 凭证。社区站点地址为规范 HTTPS origin，回环开发环境可用 HTTP。社区在测试外使用 PostgreSQL。',
  },
  {
    marker: 'S3 static access key and secret must be provided together',
    text: 'S3 静态访问密钥 ID 与密钥一起提供，会话令牌只与这一对凭证一起设置。使用自定义端点或静态凭证时设置 `DSH_S3_BUCKET`。',
  },
];

const WRAPPERS = new Set([
  'default',
  'optional',
  'nullable',
  'readonly',
  'prefault',
  'nonoptional',
]);

function fail(message) {
  process.stderr.write(`gen-config-reference: ${message}\n`);
  process.exit(1);
}

function unwrap(schema) {
  let current = schema;
  let viaPipe = false;
  for (;;) {
    const type = current?.def?.type;
    if (WRAPPERS.has(type)) {
      current = current.def.innerType;
      continue;
    }
    if (type === 'pipe') {
      current = current.def.out;
      viaPipe = true;
      continue;
    }
    return { inner: current, viaPipe };
  }
}

function defaultValueOf(schema) {
  const def = schema?.def;
  if (def?.type !== 'default') return undefined;
  return typeof def.defaultValue === 'function' ? def.defaultValue() : def.defaultValue;
}

function typeLabel(schema, property) {
  if (unwrap(schema).viaPipe) return 'boolean';
  if (property.enum) return property.enum.map((value) => `\`${value}\``).join(' / ');
  if (property.type === 'string' && property.format === 'uri') return 'URL';
  return property.type ?? 'unknown';
}

function constraintsOf(property) {
  const parts = [];
  if (property.minLength !== undefined || property.maxLength !== undefined) {
    if (property.minLength === 1 && property.maxLength === undefined) parts.push('非空');
    else if (property.maxLength === undefined) parts.push(`长度 ≥ ${property.minLength}`);
    else if (property.minLength === undefined) parts.push(`长度 ≤ ${property.maxLength}`);
    else parts.push(`长度 ${property.minLength}–${property.maxLength}`);
  }
  if (property.minimum !== undefined || property.maximum !== undefined) {
    const min = property.minimum ?? '−∞';
    const max = property.maximum ?? '+∞';
    parts.push(`范围 ${min}–${max}`);
  }
  return parts.length ? parts.join('；') : '—';
}

function formatDefault(value) {
  if (value === undefined) return '—';
  if (typeof value === 'string') return `\`${value}\``;
  if (typeof value === 'boolean') return String(value);
  return `\`${JSON.stringify(value)}\``;
}

function render(rows, sourceHash) {
  const table = [
    '| 变量 | 类型 | 默认 | 约束 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| \`${row.name}\` | ${row.type} | ${row.default} | ${row.constraints} | ${row.description} |`,
    ),
  ].join('\n');

  const crossField = CROSS_FIELD.map((rule) => `- ${rule.text}`).join('\n');

  return `---
title: 环境变量参考
type: reference
status: current
audience: [operator, contributor, agent]
owner: cyrene
verified: ${VERIFIED}
applies_to: 当前 main
generated_by: scripts/gen-config-reference.mjs
source: ${SOURCE}
source_sha256: ${sourceHash}
---

# 环境变量参考

> 本文件由 [\`scripts/gen-config-reference.mjs\`](../../scripts/gen-config-reference.mjs) 从
> [\`${SOURCE}\`](../../${SOURCE}) 的 Zod schema 生成，**不要手改**。
> 改 schema 后运行 \`pnpm docs:config\`；CI 用 \`pnpm docs:config:check\` 校验生成物是否最新。

\`loadConfig(env)\` 是唯一配置入口：解析失败抛 \`ConfigError\` 并拒绝启动，不做部分降级。进程启动时会从工作目录向上查找并加载最近的 \`.env\`，已存在的环境变量优先。

## 1. 变量（共 ${rows.length} 个）

${table}

## 2. 跨字段约束

> 这些规则由 \`superRefine\` 实现，JSON Schema 表达不了，因此由生成脚本的模板维护。schema 改动后重跑生成时必须人工核对本节；脚本会断言每条校验仍存在于源码。

${crossField}

## 3. 相关事实

- 时间窗、provider 超时与目录容量的语义见 [compatibility.md](compatibility.md) §3。
- Matrix 部署步骤见 [guides/matrix.md](../guides/matrix.md)。
- 社区节点、Synapse 与媒体存储见 [社区 Docker 部署](../guides/community-docker.md)。
- 从零跑通单节点见 [getting-started.md](../getting-started.md)。
`;
}

const sourcePath = path.join(ROOT, SOURCE);
const distPath = path.join(ROOT, DIST);

const sourceText = await readFile(sourcePath, 'utf8').catch(() => fail(`读不到事实源 ${SOURCE}`));
const sourceHash = createHash('sha256').update(sourceText).digest('hex');

let distStat;
let sourceStat;
try {
  [distStat, sourceStat] = await Promise.all([stat(distPath), stat(sourcePath)]);
} catch {
  fail(`缺少 ${DIST}：先运行 pnpm build，再生成配置参考`);
}
if (distStat.mtimeMs < sourceStat.mtimeMs) {
  fail(`${DIST} 早于 ${SOURCE}：先运行 pnpm build，避免用旧 schema 生成文档`);
}

for (const rule of CROSS_FIELD) {
  if (!sourceText.includes(rule.marker)) {
    fail(`源码中找不到跨字段校验 "${rule.marker}"：更新 scripts/gen-config-reference.mjs 的模板`);
  }
}

const require = createRequire(path.join(ROOT, 'apps/node-server/package.json'));
const { z } = await import(pathToFileURL(require.resolve('zod')).href);
const { envSchema } = await import(pathToFileURL(distPath).href);

const jsonSchema = z.toJSONSchema(envSchema, { io: 'input' });
const shape = envSchema.shape;

const rows = Object.keys(shape).map((name) => {
  const schema = shape[name];
  const property = jsonSchema.properties?.[name] ?? {};
  return {
    name,
    type: typeLabel(schema, property),
    default: formatDefault(defaultValueOf(schema)),
    constraints: constraintsOf(property),
    description: property.description ?? '—',
  };
});

const rendered = render(rows, sourceHash);
const targetPath = path.join(ROOT, TARGET);

if (CHECK) {
  const current = await readFile(targetPath, 'utf8').catch(() => '');
  if (current !== rendered) {
    fail(`${TARGET} 与 schema 不一致：运行 pnpm docs:config 重新生成`);
  }
  process.stdout.write(`配置参考已是最新：${TARGET}（${rows.length} 个变量）\n`);
} else {
  await writeFile(targetPath, rendered, 'utf8');
  process.stdout.write(`wrote ${TARGET}（${rows.length} 个变量）\n`);
}
