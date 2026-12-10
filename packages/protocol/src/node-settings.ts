import { z } from 'zod';
import { nodeIdSchema } from './signing.js';

export const nodeSettingsPath = '/v1/admin/settings';

export const nodeSettingsSchema = z.object({
  nodeName: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((name) => !/\p{Surrogate}/u.test(name) && !name.includes('\u0000')),
  logMaxSizeMb: z.number().int().min(0).max(102_400),
  logRetentionDays: z.number().int().min(0).max(3_650),
  uploadMaxSizeMb: z.number().int().min(0).max(64),
  chatRetentionDays: z.number().int().min(0).max(3_650),
});

export const nodeSettingsPayloadSchema = z.object({
  nodeId: nodeIdSchema,
  revision: z.number().int().nonnegative(),
  settings: nodeSettingsSchema,
});

export const nodeSettingsResponseSchema = nodeSettingsPayloadSchema.extend({
  uploadLimitBytes: z.number().int().positive().optional(),
});

export type NodeSettings = z.infer<typeof nodeSettingsSchema>;
export type NodeSettingsPayload = z.infer<typeof nodeSettingsPayloadSchema>;
export type NodeSettingsResponse = z.infer<typeof nodeSettingsResponseSchema>;
