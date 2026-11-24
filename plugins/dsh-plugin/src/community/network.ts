import { DshError, isErrorCode, jsonValueSchema, type ErrorCode } from '@dsh-commons/protocol';
import { isCommunityOrigin } from '@dsh-commons/protocol/community';
import { OutboundHttp, outboundUrl, type NetworkResult } from '@dsh-commons/sdk/outbound';
import { z } from 'zod';

const failure = z.object({
  error: z.object({
    code: z.string(),
    details: jsonValueSchema.optional(),
  }),
});

export function address(value: string): URL {
  try {
    if (value.length > 2048) throw new Error();
    const url = outboundUrl(value);
    if (!isCommunityOrigin(url.origin) || url.username || url.password || url.hash)
      throw new Error();
    return url;
  } catch {
    throw new DshError('IM_INVALID_INPUT', 'Invalid community URL');
  }
}

export function siteOrigin(value: string): string {
  const url = address(value.includes('://') ? value : `https://${value}`);
  if (url.pathname !== '/' || url.search) {
    throw new DshError('IM_INVALID_INPUT', 'A community site address must be an origin');
  }
  return url.origin;
}

export class CommunityNetwork extends OutboundHttp {
  constructor(allowPrivate: readonly string[]) {
    super({
      allowPrivate,
      deniedCode: 'IM_COMMUNITY_UNVERIFIED',
      failureCode: 'IM_COMMUNITY_OFFLINE',
    });
  }
}

export function responseJson<T>(
  response: NetworkResult,
  schema: z.ZodType<T>,
  invalid: ErrorCode = 'IM_BACKEND_UNAVAILABLE',
): T {
  let value: unknown;
  try {
    value = JSON.parse(response.body.toString('utf8')) as unknown;
  } catch {
    throw new DshError(invalid, 'Community response is not valid JSON');
  }
  if (response.status < 200 || response.status >= 300) {
    const parsed = failure.safeParse(value);
    const code =
      parsed.success && isErrorCode(parsed.data.error.code) ? parsed.data.error.code : invalid;
    const details = parsed.success ? parsed.data.error.details : undefined;
    // Relay only the stable error code and the bounded retry hint.
    const seconds =
      details &&
      typeof details === 'object' &&
      'seconds' in details &&
      typeof details.seconds === 'number'
        ? details.seconds
        : undefined;
    throw new DshError(code, code, seconds === undefined ? undefined : { seconds });
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new DshError(invalid, 'Unexpected community response');
  return result.data;
}
