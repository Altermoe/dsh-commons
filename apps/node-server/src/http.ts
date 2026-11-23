import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { DshExceptionFilter } from './common/dsh-exception.filter.js';
import type { AppConfig } from './config/env.js';

export function configureHttp(app: NestExpressApplication, config: AppConfig) {
  app.useGlobalFilters(new DshExceptionFilter());
  if (!config.community) return;
  app.useBodyParser('json', { limit: '2mb' });
  app.use(
    ['/v1/community', '/community', '/c', '/invite'],
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      );
      next();
    },
  );
}
