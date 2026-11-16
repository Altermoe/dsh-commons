import 'reflect-metadata';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { generateNodeKeyPair, nodeIdFromPublicKey } from '@dsh-commons/protocol';
import { loadConfig } from '../config/env.js';
import { loadDotEnvFile } from '../config/load-env.js';

async function main(): Promise<void> {
  loadDotEnvFile();
  const config = loadConfig();
  const file = resolve(config.keyFile);

  try {
    const existing = JSON.parse(await readFile(file, 'utf8')) as {
      privateKeyJwk: Parameters<typeof nodeIdFromPublicKey>[0];
      nodeId?: string;
    };
    console.log(`key already exists at ${file}`);
    console.log(`nodeId: ${existing.nodeId ?? nodeIdFromPublicKey(existing.privateKeyJwk)}`);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const keyPair = await generateNodeKeyPair();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(
    file,
    `${JSON.stringify(
      {
        nodeId: keyPair.nodeId,
        privateKeyJwk: keyPair.privateKeyJwk,
        publicKeyJwk: keyPair.publicKeyJwk,
      },
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o600 },
  );
  if (process.platform !== 'win32') await chmod(file, 0o600);
  console.log(`wrote a new node key to ${file}`);
  console.log(`nodeId: ${keyPair.nodeId}`);
}

await main();
