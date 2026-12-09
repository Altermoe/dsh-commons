import { DshError } from '@dsh-commons/protocol';
import {
  communityIdSchema,
  communityNameSchema,
  isCommunityText,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { type CommunityBridge, parse } from './community/bridge.js';
import { siteOrigin } from './community/network.js';

const origin = z.string().trim().min(1).max(2_048).transform(siteOrigin);
const site = z.strictObject({ origin });

export const communityControlSchemas = {
  'site.list': z.strictObject({}),
  'community.status': z.strictObject({ origin: origin.optional() }),
  'site.forget': site,
  'sign-in.start': site.extend({ mode: z.enum(['create', 'existing']).default('existing') }),
  'sign-in.complete': site,
  'operator.step-up': site,
  'community.seed': z.strictObject({
    packageId: z.string().regex(/^[a-f0-9]{64}$/),
    communityTitle: communityNameSchema,
    roomTitle: communityNameSchema,
    message: z.string().trim().min(1).max(8_000).refine(isCommunityText).optional(),
  }),
};

export type CommunityControlAction = keyof typeof communityControlSchemas;
export type CommunitySeed = z.output<(typeof communityControlSchemas)['community.seed']>;

export function executeCommunityControl(
  bridge: CommunityBridge | undefined,
  action: CommunityControlAction,
  input: unknown,
  context: { mode: 'ui' | 'headless'; operationId?: string; signal?: AbortSignal },
) {
  if (!bridge) {
    throw new DshError(
      'IM_FEATURE_UNAVAILABLE',
      'Community features are disabled. Enable them in the Commons plugin settings and try again.',
    );
  }
  const { mode, signal } = context;
  signal?.throwIfAborted();
  switch (action) {
    case 'site.list':
      parse(communityControlSchemas[action], input);
      return bridge.controlStatus(undefined, signal).then(({ sites }) => ({ sites }));
    case 'community.status':
      return bridge.controlStatus(parse(communityControlSchemas[action], input).origin, signal);
    case 'site.forget':
      return bridge.controlForget(parse(communityControlSchemas[action], input).origin, signal);
    case 'sign-in.start': {
      const { origin, mode: deviceMode } = parse(communityControlSchemas[action], input);
      return bridge.controlSignIn(origin, deviceMode, signal);
    }
    case 'sign-in.complete':
      return bridge.controlSignIn(
        parse(communityControlSchemas[action], input).origin,
        undefined,
        signal,
      );
    case 'operator.step-up':
      return bridge.controlOperator(
        parse(communityControlSchemas[action], input).origin,
        mode,
        signal,
      );
    case 'community.seed':
      return bridge.controlSeed(
        parse(communityControlSchemas[action], input),
        parse(communityIdSchema, context.operationId),
        signal,
      );
  }
}
