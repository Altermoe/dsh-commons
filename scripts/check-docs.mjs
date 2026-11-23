#!/usr/bin/env node
/**
 * 文档门禁：元数据、死链、新鲜度、体量、重复标题、双语文档结构、生成物新鲜度。
 *
 *   node scripts/check-docs.mjs            # 报告模式，永远退出 0
 *   node scripts/check-docs.mjs --strict   # 有 error 时退出 1（接进 CI 用）
 *
 * 零第三方依赖：只用 node: 内置模块，避免为文档检查引入构建链。
 * 规则见 docs/README.md。
 */
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRICT = process.argv.includes('--strict');

const SKIP_DIRS = new Set(['node_modules', '.git', 'coverage', '.data', 'dist', '.workbuddy']);

/** 目录 -> 允许的 type。目录即契约，type 只是把它写进文件里便于机读。 */
const DIR_TYPE = {
  guides: 'guide',
  reference: 'reference',
  explanation: 'explanation',
  adr: 'adr',
  plans: 'plan',
  evidence: 'evidence',
};

const VALID_TYPES = new Set([...Object.values(DIR_TYPE), 'tutorial', 'index']);
const VALID_STATUS = new Set(['draft', 'current', 'deprecated', 'archived']);
const REQUIRED_KEYS = ['title', 'type', 'status', 'owner', 'verified'];
const STALE_DAYS = 120;
const AGENTS_MAX_LINES = 150;
const PLANS_DIR = 'docs/plans/';
const PLAN_ARCHIVE_DIR = `${PLANS_DIR}archive/`;

/** 译文与原文不是两份 canonical，但标题结构必须一一对应。 */
const BILINGUAL_PAIRS = [['README.md', 'README.zh.md']];

/** 生成物 -> 事实源。生成物 front-matter 记录源文件哈希，源变了就报错。 */
const GENERATED = [
  { generated: 'docs/reference/configuration.md', source: 'apps/node-server/src/config/env.ts' },
];

const errors = [];
const warnings = [];
const err = (file, msg) => errors.push({ file, msg });
const warn = (file, msg) => warnings.push({ file, msg });

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');

async function walk(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(abs, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(abs);
    }
  }
  return out;
}

/** front-matter 只支持 `key: value` 单行，够用就好；不引 YAML 解析器。 */
function parseFrontMatter(text) {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) return null;
  const end = text.indexOf('\n---', 3);
  if (end === -1) return null;
  const block = text.slice(text.indexOf('\n') + 1, end);
  const data = {};
  for (const line of block.split(/\r?\n/)) {
    const match = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    data[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return data;
}

/** 代码围栏内的内容不是 Markdown：链接、标题都不该在这里被解析。 */
function codeFenceLines(text) {
  const fenced = new Set();
  let open = null;
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = /^\s*(```+|~~~+)/.exec(line);
    if (match) {
      if (open === null) {
        open = match[1][0];
        fenced.add(index + 1);
        continue;
      }
      if (match[1][0] === open) {
        open = null;
        fenced.add(index + 1);
        continue;
      }
    }
    if (open !== null) fenced.add(index + 1);
  }
  return fenced;
}

function headingLevels(text, fenced) {
  const levels = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (fenced.has(index + 1)) continue;
    const match = /^(#{1,6})\s+\S/.exec(lines[index]);
    if (match) levels.push(match[1].length);
  }
  return levels;
}

function firstHeading(text, fenced) {
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (fenced.has(index + 1)) continue;
    const match = /^#\s+(.+)$/.exec(lines[index]);
    if (match) return match[1].trim();
  }
  return null;
}

function lineOf(text, index) {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) if (text[cursor] === '\n') line += 1;
  return line;
}

function daysSince(dateStr) {
  const then = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  return Math.floor((Date.now() - then) / 86_400_000);
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

/** 相对链接必须落地到真实文件；外链不在这里查（会按外站时钟失效，误伤无关 PR）。 */
function checkLinks(abs, text, fenced) {
  const dir = path.dirname(abs);
  const seen = new Set();
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const line = lineOf(text, match.index);
    if (fenced.has(line)) continue;
    let target = match[1].trim().replace(/^<|>$/g, '');
    if (!target || target.startsWith('#')) continue;
    if (/^(https?:|mailto:|tel:)/i.test(target)) continue;
    if (seen.has(target)) continue;
    seen.add(target);

    target = target.split('#')[0].split('?')[0];
    if (!target) continue;
    let decoded = target;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      /* 非法百分号编码，按原样查 */
    }
    const candidates = [path.resolve(dir, decoded)];
    if (!path.extname(decoded)) {
      candidates.push(path.resolve(dir, `${decoded}.md`), path.resolve(dir, decoded, 'README.md'));
    }
    // 目录链接（如 docs/adr/）是合法目标，只要落地即可。
    if (!candidates.some((p) => existsSync(p))) {
      err(rel(abs), `死链 ${match[1]}（第 ${line} 行）`);
    }
  }
}

/** 中英 README 只对齐标题结构：文案是翻译，章节增删必须同步。 */
async function checkBilingualStructure(texts) {
  for (const [source, translation] of BILINGUAL_PAIRS) {
    const left = texts.get(source);
    const right = texts.get(translation);
    if (!left || !right) {
      if (left || right) err(source, `双语对照缺失：${left ? translation : source} 不存在`);
      continue;
    }
    const a = headingLevels(left.text, left.fenced);
    const b = headingLevels(right.text, right.fenced);
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      if (a[index] !== b[index]) {
        err(
          translation,
          `标题结构与 ${source} 不一致：第 ${index + 1} 个标题层级为 ${b[index] ?? '无'}，原文为 ${a[index] ?? '无'}；章节增删必须同步`,
        );
        break;
      }
    }
  }
}

/** 生成物与事实源必须同步：源文件哈希写在生成物 front-matter 里。 */
async function checkGenerated(sources) {
  for (const { generated, source } of GENERATED) {
    let sourceText;
    try {
      sourceText = await readFile(path.join(ROOT, source), 'utf8');
    } catch {
      err(generated, `事实源不存在：${source}`);
      continue;
    }
    if (!sources.has(generated)) continue; // 生成物尚未落地，由 pnpm docs:config 负责
    const fm = parseFrontMatter(sources.get(generated)?.text ?? '');
    if (!fm) continue; // 缺 front-matter 已单独报错
    if (fm.source_sha256 !== sha256(sourceText)) {
      err(generated, `${source} 已变动，请运行 pnpm docs:config 重新生成`);
    }
  }
}

const files = (await walk(ROOT)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const headings = new Map();
const texts = new Map();

for (const abs of files) {
  const name = rel(abs);
  let text;
  try {
    text = await readFile(abs, 'utf8');
  } catch (e) {
    err(name, `读取失败：${e.message}`);
    continue;
  }
  const fenced = codeFenceLines(text);
  texts.set(name, { text, fenced });

  const heading = firstHeading(text, fenced);
  if (heading) {
    const key = heading.replace(/\s+/g, ' ').toLowerCase();
    const translated = BILINGUAL_PAIRS.some((pair) => pair.includes(name));
    if (headings.has(key) && !translated) {
      warn(name, `标题与 ${headings.get(key)} 重复：${heading}`);
    } else if (!headings.has(key)) {
      headings.set(key, name);
    }
  }

  if (name.startsWith('docs/') || name.startsWith('specs/')) {
    const fm = parseFrontMatter(text);
    if (!fm) {
      err(name, '缺少 front-matter');
    } else {
      for (const key of REQUIRED_KEYS) {
        if (!fm[key]) err(name, `front-matter 缺字段 ${key}`);
      }
      if (fm.type && !VALID_TYPES.has(fm.type)) err(name, `非法 type: ${fm.type}`);
      if (fm.status && !VALID_STATUS.has(fm.status)) err(name, `非法 status: ${fm.status}`);

      const parts = name.split('/');
      const dir = parts[parts.length - 2];
      const inPlans = name.startsWith(PLANS_DIR);
      const expected = name === 'docs/README.md' ? 'index' : DIR_TYPE[inPlans ? 'plans' : dir];
      if (expected && fm.type && fm.type !== expected) {
        err(name, `type 与目录不符：目录要求 ${expected}，文件写 ${fm.type}`);
      }

      const inArchive = name.startsWith(PLAN_ARCHIVE_DIR);
      if (inArchive && fm.status !== 'archived') {
        err(name, '归档计划必须标记 status: archived');
      }
      if (inPlans && !inArchive && fm.status === 'archived') {
        err(name, `已归档的计划必须移入 ${PLAN_ARCHIVE_DIR}`);
      }

      if (fm.verified) {
        const age = daysSince(fm.verified);
        if (age === null) err(name, `verified 不是合法日期：${fm.verified}`);
        else if (fm.status === 'current' && age > STALE_DAYS) {
          warn(name, `verified 已 ${age} 天未核对（>${STALE_DAYS}）`);
        }
      }
    }
  }

  if (name === 'AGENTS.md') {
    const lines = text.split('\n').length - Number(text.endsWith('\n'));
    if (lines > AGENTS_MAX_LINES) {
      err(
        name,
        `${lines} 行，超过 ${AGENTS_MAX_LINES} 行上限，请把可从代码或配置查到的内容改为链接`,
      );
    }
  }

  checkLinks(abs, text, fenced);
}

await checkBilingualStructure(texts);
await checkGenerated(texts);

const print = (rows, label) => {
  if (!rows.length) return;
  process.stdout.write(`\n${label}（${rows.length}）\n`);
  for (const row of rows) process.stdout.write(`  ${row.file}\n    ${row.msg}\n`);
};

process.stdout.write(
  `文档检查：${files.length} 个 Markdown 文件${STRICT ? '（strict）' : '（报告模式）'}\n`,
);
print(errors, 'ERROR');
print(warnings, 'WARN');
process.stdout.write(`\n合计：${errors.length} error · ${warnings.length} warn\n`);

if (!errors.length && !warnings.length) process.stdout.write('全部通过。\n');
if (STRICT && errors.length) process.exit(1);
