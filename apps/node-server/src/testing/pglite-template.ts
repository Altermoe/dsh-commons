import { PGlite } from '@electric-sql/pglite';

export async function createPgliteTemplate(): Promise<Blob> {
  const pglite = new PGlite();
  await pglite.waitReady;
  try {
    return await pglite.dumpDataDir('none');
  } finally {
    await pglite.close();
  }
}
