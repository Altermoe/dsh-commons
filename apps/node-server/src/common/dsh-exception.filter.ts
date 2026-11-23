import { DshError, type ErrorCode } from '@dsh-commons/protocol';
import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';

/**
 * Single error model for every endpoint: `{ error: { code, message, details? } }`.
 * Unknown failures never leak internals; they become INTERNAL_ERROR.
 */
@Catch()
export class DshExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DshExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) return;

    if (exception instanceof DshError) {
      const details = exception.details as
        | { seconds?: number; retryAfterSeconds?: number }
        | undefined;
      const retry = details?.seconds ?? details?.retryAfterSeconds;
      if (exception.httpStatus === 429 && typeof retry === 'number') {
        response.setHeader('Retry-After', String(retry));
      }
      response.status(exception.httpStatus).json(exception.toBody());
      return;
    }

    if (exception instanceof ZodError) {
      const body = new DshError('BAD_REQUEST', 'request failed schema validation', {
        issues: exception.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      }).toBody();
      response.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = statusToCode(status);
      response.status(status).json({
        error: {
          code,
          message: status === HttpStatus.NOT_FOUND ? 'route not found' : exception.message,
        },
      });
      return;
    }

    const path = host.switchToHttp().getRequest<Request>().path;
    if (/^\/(?:v1\/community|_matrix\/app\/v1|community|c\/|invite\/)/.test(path)) {
      this.logger.error('unhandled community exception');
    } else {
      this.logger.error(
        'unhandled exception',
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: { code: 'INTERNAL_ERROR', message: 'internal server error' },
    });
  }
}

function statusToCode(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'BAD_REQUEST';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'REPLAY_DETECTED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}
