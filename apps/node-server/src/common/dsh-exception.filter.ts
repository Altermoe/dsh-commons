import { DshError, type ErrorCode } from '@dsh-commons/protocol';
import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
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

    this.logger.error(
      'unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );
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
