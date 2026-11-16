import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { DshExceptionFilter } from './common/dsh-exception.filter.js';
import { loadConfig } from './config/env.js';
import { loadDotEnvFile } from './config/load-env.js';
import { IdentityService } from './identity/identity.service.js';

loadDotEnvFile();
const config = loadConfig();
const app = await NestFactory.create(AppModule.forRoot(config));
app.useGlobalFilters(new DshExceptionFilter());
app.enableShutdownHooks();

await app.listen(config.port, config.host);

const identity = app.get(IdentityService);
console.log(
  `[dsh-commons] node ${identity.nodeId} listening on http://${config.host}:${config.port}`,
);
