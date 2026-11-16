import { DshError, type JsonValue } from '@dsh-commons/protocol';
import { Injectable, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';

/** Maps a Zod schema failure onto the stable BAD_REQUEST error code. */
@Injectable()
export class ZodValidationPipe<TSchema extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): z.output<TSchema> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new DshError(
        'BAD_REQUEST',
        'request failed schema validation',
        result.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })) as JsonValue,
      );
    }
    return result.data;
  }
}

export const requestIdParamSchema = z.object({
  requestId: z.uuid(),
});

export const nodeIdParamSchema = z.object({
  nodeId: z.string().min(4).max(80),
});

export const channelIdParamSchema = z.object({
  channelId: z.string().min(1).max(255),
});

export const capabilityPathSchema = z.object({
  id: z.string().min(3).max(128),
  version: z.string().min(5).max(48),
});
