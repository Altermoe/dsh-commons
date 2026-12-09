import { randomUUID } from 'node:crypto';
import { dshCommonsConfigSchema } from '@dsh-commons/dsh-adapter';
import { DshError } from '@dsh-commons/protocol';
import { expect, it, vi } from 'vitest';
import { CommonsControl, type ControlHost } from './control.ts';

function fixture(overrides: Partial<ControlHost> = {}) {
  const settings = {
    revision: 'a'.repeat(64),
    config: dshCommonsConfigSchema.parse({
      community: {
        recommendedSources: [
          'https://example.test/index.json?access=fixture',
          'https://example.test/index.json?access=second',
        ],
      },
    }),
    writable: true,
  };
  const host: ControlHost = {
    settings: () => settings,
    saveSettings: async ({ config }) => {
      settings.config = config;
    },
    connect: async () => ({}),
    status: async () => ({}),
    credentialStatus: async () => ({ writable: true }),
    setCredential: async () => ({ configured: true }),
    bootstrapTarget: async () => ({ id: 'account', name: 'Test owner' }),
    bootstrap: async () => ({}),
    diagnostics: () => ({}),
    community: async () => ({}),
    ...overrides,
  };
  return { control: new CommonsControl(undefined, host), settings };
}

it('keeps the saved URL when a redacted settings read is edited and written back', async () => {
  const { control, settings } = fixture();
  const read = await control.dispatchHeadless({ action: 'settings.read' });
  expect(JSON.stringify(read)).not.toContain('access=fixture');
  if (read.state !== 'succeeded') throw new Error('Settings read failed');
  const { config } = read.result as typeof settings;
  const write = await control.dispatchHeadless({
    action: 'settings.write',
    operationId: randomUUID(),
    confirm: true,
    input: { revision: settings.revision, config: { ...config, admin: { enabled: true } } },
  });
  expect(write.state).toBe('succeeded');
  expect(settings.config.admin.enabled).toBe(true);
  expect(settings.config.community.recommendedSources).toEqual([
    'https://example.test/index.json?access=fixture',
    'https://example.test/index.json?access=second',
  ]);
  expect(JSON.stringify(write)).not.toContain('access=fixture');
});

it('deduplicates confirmed writes and keeps the supplied token outside results and audit', async () => {
  const setCredential = vi.fn(async () => ({ configured: true }));
  const { control } = fixture({ setCredential });
  const value = 'sensitive-test-credential';
  const request = { action: 'admin-token.set', operationId: randomUUID(), input: { value } };
  expect(await control.dispatchUi(request, 'agent')).toMatchObject({
    state: 'failed',
    error: { code: 'BAD_REQUEST' },
  });
  expect(await control.dispatchHeadless(request)).toMatchObject({
    state: 'failed',
    error: { code: 'BAD_REQUEST' },
  });
  const replies = await Promise.all(
    [1, 2].map(() => control.dispatchHeadless({ ...request, confirm: true })),
  );
  expect(setCredential).toHaveBeenCalledExactlyOnceWith({ value });
  expect(replies).toEqual(Array(2).fill({ state: 'succeeded', result: { configured: true } }));
  expect(
    await control.dispatchHeadless({ ...request, confirm: true, input: { value: 'other' } }),
  ).toMatchObject({ state: 'failed', error: { code: 'IDEMPOTENCY_CONFLICT' } });
  expect(JSON.stringify(await control.dispatchHeadless({ action: 'diagnostics' }))).not.toContain(
    value,
  );
});

it('gives a stable error for read-only credentials and rechecks the approved account on package confirmation', async () => {
  const bootstrap = vi.fn<ControlHost['bootstrap']>(async (_input, _id, _signal, expectedOwner) => {
    expect(expectedOwner).toBe('account');
    throw new DshError('IM_CONFLICT', 'changed account');
  });
  const { control } = fixture({ credentialStatus: async () => ({ writable: false }), bootstrap });
  expect(
    await control.dispatchHeadless({
      action: 'admin-token.clear',
      confirm: true,
      operationId: randomUUID(),
    }),
  ).toMatchObject({ state: 'failed', error: { code: 'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE' } });
  const { id } = (await control.dispatchUi(
    {
      action: 'package.bootstrap',
      input: { origin: 'https://example.test', title: 'Test package' },
    },
    'panel',
  )) as { id: string };
  expect(control.list().operations[0]?.current).toEqual({
    account: { id: 'account', name: 'Test owner' },
  });
  expect(await control.decide({ id, decision: 'confirm' })).toMatchObject({
    operation: { state: 'failed', error: { code: 'IM_CONFLICT' } },
  });
  expect(bootstrap).toHaveBeenCalledTimes(1);
});

it('checks a site again when the same confirmed sign-in has not reached its next polling interval', async () => {
  const community = vi
    .fn<ControlHost['community']>()
    .mockResolvedValueOnce({ state: 'verification-required' })
    .mockResolvedValueOnce({ state: 'signed-in' });
  const { control } = fixture({ community });
  const request = {
    action: 'sign-in.complete',
    confirm: true,
    operationId: randomUUID(),
    input: { origin: 'https://example.test' },
  };
  expect(await control.dispatchHeadless(request)).toEqual({
    state: 'succeeded',
    result: { state: 'verification-required' },
  });
  expect(
    await control.dispatchHeadless({ ...request, input: { origin: 'https://other.test' } }),
  ).toMatchObject({
    state: 'failed',
    error: { code: 'IDEMPOTENCY_CONFLICT' },
  });
  const completed = { state: 'succeeded', result: { state: 'signed-in' } };
  expect(await control.dispatchHeadless(request)).toEqual(completed);
  expect(await control.dispatchHeadless(request)).toEqual(completed);
  expect(community).toHaveBeenCalledTimes(2);
});

it('reads an approved panel result from the CLI without repeating the write', async () => {
  const bootstrap = vi.fn(async () => ({ packageId: 'package-reference' }));
  const { control } = fixture({ bootstrap });
  const operationId = randomUUID();
  const request = {
    action: 'package.bootstrap',
    operationId,
    input: { origin: 'https://example.test', title: 'Test package' },
  };
  await control.dispatchUi(request, 'panel');
  expect(await control.dispatchHeadless({ ...request, confirm: true })).toMatchObject({
    state: 'failed',
    error: { code: 'IDEMPOTENCY_CONFLICT' },
  });
  expect(await control.decide({ id: operationId, decision: 'confirm' })).toMatchObject({
    operation: { state: 'succeeded', result: { packageId: 'package-reference' } },
  });
  expect(await control.dispatchHeadless({ ...request, confirm: true })).toEqual({
    state: 'succeeded',
    result: { packageId: 'package-reference' },
  });
  expect(bootstrap).toHaveBeenCalledTimes(1);
});
