import { DshError, type JsonValue } from '@dsh-commons/protocol';
import { Injectable } from '@nestjs/common';
import type { CapabilityProvider, ProviderInvocation, ProviderResult } from './provider.js';

export const SLEEP_MAX_MS = 60_000;

/**
 * Deliberately slow provider. Negative tests use it to prove that the gateway
 * aborts the provider and returns 504 instead of hanging the caller.
 */
@Injectable()
export class SleepProvider implements CapabilityProvider {
  readonly id = 'sleep';

  async invoke(request: ProviderInvocation): Promise<ProviderResult> {
    const ms = readSleepMillis(request.input);
    await sleep(ms, request.signal);
    return { output: { sleptMs: ms }, summary: { provider: this.id, sleptMs: ms } };
  }
}

function readSleepMillis(input: JsonValue): number {
  const raw =
    typeof input === 'object' && input !== null && !Array.isArray(input) ? input['ms'] : undefined;
  const ms = typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(ms) || ms < 0 || ms > SLEEP_MAX_MS) {
    throw new DshError(
      'BAD_REQUEST',
      `sleep input.ms must be a number between 0 and ${SLEEP_MAX_MS}`,
    );
  }
  return Math.floor(ms);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DshError('PROVIDER_CANCELLED', 'provider cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(new DshError('PROVIDER_CANCELLED', 'provider cancelled'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
