import { communityIdSchema, communityNameSchema } from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { initializeBucket } from '../community/media.js';
import { bootstrapPackage } from '../community/spaces.js';
import { change } from '../community/store.js';
import { loadConfig } from '../config/env.js';
import { loadDotEnvFile } from '../config/load-env.js';
import { createPgHandle } from '../db/db.service.js';

loadDotEnvFile();
try {
  const config = loadConfig();
  if (!config.community) throw new Error('enable the community service first');
  const [verb, key, title, owner] = process.argv.slice(2);
  if (verb === 'init-bucket' && !key && config.s3) {
    await initializeBucket(config.s3);
    console.log('media bucket is ready');
  } else if (verb === 'bootstrap' && config.db.url) {
    const args = z
      .tuple([z.string().min(1).max(120), communityNameSchema, communityIdSchema])
      .parse([key, title, owner]);
    const db = await createPgHandle(config.db.url);
    try {
      const packageId = await change(db.db, (tx) => bootstrapPackage(tx, ...args));
      console.log(JSON.stringify({ packageId }));
    } finally {
      await db.close();
    }
  } else throw new Error('usage: community.js bootstrap <key> <title> <owner-account-id>');
} catch (error) {
  const safe = error instanceof Error && ['DshError', 'ConfigError'].includes(error.name);
  console.error(
    safe
      ? error.message
      : 'community command failed; verify the arguments, migrations and service configuration',
  );
  process.exitCode = 1;
}
