import { mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { createPgliteTemplate } from '../../apps/node-server/src/testing/pglite-template.ts';

declare module 'vitest' {
  interface ProvidedContext {
    pgliteTemplatePath: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const directory = await mkdtempDisposable(join(tmpdir(), 'dsh-e2e-pglite-'));
  try {
    const path = join(directory.path, 'pglite.tar');
    const template = await createPgliteTemplate();
    await writeFile(path, template.stream());
    project.provide('pgliteTemplatePath', path);
    return () => directory.remove();
  } catch (error) {
    await directory.remove();
    throw error;
  }
}
