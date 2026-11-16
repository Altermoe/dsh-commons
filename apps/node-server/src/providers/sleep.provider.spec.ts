import { describe, expect, it } from 'vitest';
import { SleepProvider } from './sleep.provider.ts';

const provider = new SleepProvider();
const controller = new AbortController();

function request(input: unknown, signal: AbortSignal = controller.signal) {
  return {
    capabilityId: 'sleep.sleep',
    capabilityVersion: '1.0.0',
    subject: 'user:alice',
    scopes: ['sleep.run'],
    input: input as never,
    requestId: 'req-1',
    signal,
  };
}

describe('SleepProvider', () => {
  it('sleeps for the requested duration', async () => {
    const started = Date.now();
    const result = await provider.invoke(request({ ms: 15 }));
    expect(Date.now() - started).toBeGreaterThanOrEqual(10);
    expect(result.output).toEqual({ sleptMs: 15 });
    expect(result.summary).toEqual({ provider: 'sleep', sleptMs: 15 });
  });

  it('requires an explicit duration', async () => {
    await expect(provider.invoke(request({}))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(provider.invoke(request({ ms: 0 }))).resolves.toMatchObject({
      output: { sleptMs: 0 },
    });
  });

  it('rejects invalid durations', async () => {
    for (const input of [{ ms: -1 }, { ms: 120_000 }, { ms: 'soon' }, [], null]) {
      await expect(provider.invoke(request(input))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
  });

  it('is cancelled through the abort signal', async () => {
    const local = new AbortController();
    const running = provider.invoke(request({ ms: 5_000 }, local.signal));
    local.abort();
    await expect(running).rejects.toMatchObject({ code: 'PROVIDER_CANCELLED' });
  });

  it('fails immediately when the signal is already aborted', async () => {
    const local = new AbortController();
    local.abort();
    await expect(provider.invoke(request({ ms: 10 }, local.signal))).rejects.toMatchObject({
      code: 'PROVIDER_CANCELLED',
    });
  });
});
