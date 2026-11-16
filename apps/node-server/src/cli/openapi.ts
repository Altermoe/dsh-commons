import 'reflect-metadata';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../app.module.js';
import { loadConfig } from '../config/env.js';

process.env['DSH_DB_DRIVER'] ??= 'pglite';
process.env['DSH_AUTO_MIGRATE'] ??= 'true';

/** Exports OpenAPI only; no UI is served in P0. */
async function main(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config), { logger: false });
  await app.init();

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('DSH Commons Node API')
      .setDescription('Federated capability plane - invocation, catalog, grants, peers, audit')
      .setVersion('0.1.0')
      .addApiKey({ type: 'apiKey', name: 'x-dsh-admin-token', in: 'header' }, 'admin-token')
      .build(),
  );

  document.components = {
    ...document.components,
    schemas: {
      ...document.components?.schemas,
      ErrorBody: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: {},
            },
          },
        },
      },
    },
  };

  const out = resolve('docs/openapi.json');
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  console.log(`wrote ${out} (${Object.keys(document.paths).length} paths)`);
  await app.close();
}

await main();
