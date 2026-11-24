import { Global, Module, type DynamicModule } from '@nestjs/common';
import type { AppConfig } from './env.js';
import { APP_CONFIG } from '../common/tokens.js';
import { NodeIam } from '../common/node-iam.js';

@Global()
@Module({})
export class AppConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      global: true,
      module: AppConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }, NodeIam],
      exports: [APP_CONFIG, NodeIam],
    };
  }
}
