import {
  Global,
  Inject,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { AppConfig } from '../config/env.js';
import { APP_CONFIG, DB_HANDLE } from '../common/tokens.js';
import { createPgHandle, createPgliteHandle, DbService, type DbHandle } from './db.service.js';
import { migrateUp } from './migrator.js';

@Global()
@Module({})
export class DbModule implements OnApplicationShutdown {
  static forRoot(pgliteTemplate?: Blob): DynamicModule {
    return {
      module: DbModule,
      providers: [
        {
          provide: DB_HANDLE,
          inject: [APP_CONFIG],
          useFactory: async (config: AppConfig): Promise<DbHandle> => {
            const handle =
              config.db.driver === 'pg'
                ? await createPgHandle(config.db.url as string)
                : await createPgliteHandle(config.db.pgliteDir ?? pgliteTemplate);
            if (config.db.autoMigrate) {
              await migrateUp(handle);
            }
            return handle;
          },
        },
        DbService,
      ],
      exports: [DB_HANDLE, DbService],
    };
  }

  constructor(@Inject(DB_HANDLE) private readonly handle: DbHandle) {}

  async onApplicationShutdown(): Promise<void> {
    await this.handle.close();
  }
}
