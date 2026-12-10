import { z } from 'zod';
import { nodeIdSchema } from './signing.js';

export const nodeRootAdminPath = '/v1/admin/root';

export const nodeRootSetupCodeSchema = z.string().regex(/^dsh-setup-[A-Za-z0-9_-]{43}$/);
export const nodeRootCredentialSchema = z.string().regex(/^dsh-root-[A-Za-z0-9_-]{43}$/);

export const nodeRootAdminClaimSchema = z.strictObject({
  nodeId: nodeIdSchema,
  setupCode: nodeRootSetupCodeSchema,
  credential: nodeRootCredentialSchema,
});

export const nodeRootAdminStatusSchema = z
  .object({
    nodeId: nodeIdSchema,
    state: z.enum(['available', 'claimed', 'unavailable']),
    administrator: z.boolean(),
  })
  .refine(({ state, administrator }) => state === 'claimed' || !administrator);

export type NodeRootAdminClaim = z.infer<typeof nodeRootAdminClaimSchema>;
export type NodeRootAdminStatus = z.infer<typeof nodeRootAdminStatusSchema>;
