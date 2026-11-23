import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { loadConfig } from './config/env.js';
import { loadDotEnvFile } from './config/load-env.js';
import { configureHttp } from './http.js';
import { IdentityService } from './identity/identity.service.js';

loadDotEnvFile();
const config = loadConfig();
const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config));
configureHttp(app, config);
app.enableShutdownHooks();

await app.listen(config.port, config.host);

const identity = app.get(IdentityService);
console.log(
  `[dsh-commons] node ${identity.nodeId} listening on http://${config.host}:${config.port}`,
);
