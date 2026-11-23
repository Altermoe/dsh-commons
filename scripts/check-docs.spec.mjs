import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

async function runDocsCheck(files, ...args) {
  const fixture = await mkdtempDisposable(path.join(tmpdir(), 'dsh-docs-check-'));
  try {
    const script = path.join(fixture.path, 'scripts/check-docs.mjs');
    await mkdir(path.dirname(script));
    await copyFile(new URL('./check-docs.mjs', import.meta.url), script);
    const fixtureFiles = { 'apps/node-server/src/config/env.ts': '', ...files };
    for (const [name, content] of Object.entries(fixtureFiles)) {
      const target = path.join(fixture.path, name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }

    return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 10_000 });
  } finally {
    await fixture.remove();
  }
}

const agents = (lines, eol = '\n') => 'Repository rule'.concat(eol).repeat(lines);

const plan = (status, type = 'plan') => `---
title: Plan
type: ${type}
status: ${status}
owner: test
verified: 2026-11-23
---
`;

describe('docs:check', () => {
  it.each([
    { label: 'LF', eol: '\n' },
    { label: 'CRLF', eol: '\r\n' },
  ])('accepts 150 lines with $label endings and a final newline', async ({ eol }) => {
    const result = await runDocsCheck({ 'AGENTS.md': agents(150, eol) }, '--strict');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('0 error');
  });

  it.each([
    { mode: 'strict', args: ['--strict'], exitCode: 1 },
    { mode: 'report', args: [], exitCode: 0 },
  ])('reports 151 lines as an error in $mode mode', async ({ args, exitCode }) => {
    const result = await runDocsCheck({ 'AGENTS.md': agents(151) }, ...args);
    expect(result.status).toBe(exitCode);
    expect(result.stdout).toContain('ERROR（1）');
    expect(result.stdout).toContain('151 行，超过 150 行上限');
  });

  it('accepts correctly filed active and archived plans', async () => {
    const result = await runDocsCheck(
      { 'docs/plans/draft.md': plan('draft'), 'docs/plans/archive/archived.md': plan('archived') },
      '--strict',
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('0 error');
  });

  it('requires plans to match their archive location and type', async () => {
    const result = await runDocsCheck(
      {
        'docs/plans/archived.md': plan('archived'),
        'docs/plans/archive/draft.md': plan('draft'),
        'docs/plans/archive/guide.md': plan('archived', 'guide'),
      },
      '--strict',
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('ERROR（3）');
    expect(result.stdout).toContain('已归档的计划必须移入 docs/plans/archive/');
    expect(result.stdout).toContain('归档计划必须标记 status: archived');
    expect(result.stdout).toContain('type 与目录不符');
  });
});
