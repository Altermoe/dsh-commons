import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '@dsh-commons/dsh-plugin';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../plugins/dsh-plugin/src/community/preferences.ts';
import { initialGuideProgress, type GuideStatus } from '../../plugins/dsh-plugin/src/onboarding.ts';
import { FakeDsh } from '../../plugins/dsh-plugin/src/testing/fake-dsh.ts';

const root = '/api/dsh-commons';
const statusPath = root + '/status?imVersion=1';
const guidePath = root + '/onboarding';
let directory: string;
const hosts: FakeDsh[] = [];

beforeEach(async () => {
  vi.stubEnv('DSH_KEY_FILE', undefined);
  vi.stubEnv('DSH_PRIVATE_KEY_JWK', undefined);
  vi.stubEnv('DSH_COMMONS_ADMIN_TOKEN', undefined);
  directory = await mkdtemp(join(tmpdir(), 'dsh-commons-guide-'));
});

afterEach(async () => {
  for (const host of hosts.splice(0)) host.dispose();
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function start(profile?: string, config?: unknown) {
  const host = new FakeDsh({ profileDir: profile && join(directory, profile) });
  hosts.push(host);
  await apply(host.ctx, config);
  return host;
}

async function status(host: FakeDsh) {
  const reply = await host.callJson<{ onboarding: GuideStatus; configured: boolean }>(statusPath);
  expect(reply.status).toBe(200);
  return reply.body;
}

function update(host: FakeDsh, body: object) {
  return host.callJson(guidePath, { method: 'POST', body });
}

it('stores only versioned progress, merges checkpoints across reloads and isolates profiles', async () => {
  const host = await start('first');
  const other = await start('second');
  const overlapping = await start('first');
  expect((await status(host)).onboarding).toEqual({
    eligible: true,
    persistent: true,
    progress: initialGuideProgress,
  });
  const replies = await Promise.all([
    update(host, { action: 'select', branch: 'practice' }),
    update(overlapping, { action: 'practice', step: 'chat' }),
    update(host, { action: 'practice', step: 'discovery' }),
    update(host, { action: 'demo', step: 'operations' }),
    update(overlapping, { action: 'skip' }),
  ]);
  expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200, 200, 200]);
  expect(
    await update(host, { action: 'practice', step: 'complete', message: 'text' }),
  ).toMatchObject({
    status: 400,
    body: { error: { code: 'BAD_REQUEST' } },
  });
  expect(await update(host, { action: 'hosting', step: 'site-address' })).toMatchObject({
    status: 400,
    body: { error: { code: 'BAD_REQUEST' } },
  });
  const file = join(directory, 'first', 'dsh-commons-onboarding.json');
  const expected = {
    ...initialGuideProgress,
    branch: 'practice',
    practice: 'chat',
    skipped: true,
    demo: 'operations',
  };
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(expected);
  expect(host.credentials?.values.size).toBe(0);
  expect((await status(other)).onboarding.progress).toEqual(initialGuideProgress);
  host.dispose();
  overlapping.dispose();
  const reloaded = await start('first');
  expect((await status(reloaded)).onboarding.progress).toEqual(expected);
  await writeFile(file, JSON.stringify({ ...expected, version: 0 }));
  expect((await status(reloaded)).onboarding.progress).toEqual(initialGuideProgress);
});

it('offers the first-run card for blank or migrated defaults and omits it for used profiles', async () => {
  const host = await start('default');
  const { body: snapshot } = await host.callJson<{ community: { me: { id: string } } }>(statusPath);
  const preferences = {
    drafts: {},
    folders: [],
    recentSearches: [],
    blockedUsers: [],
    settings: DEFAULT_SETTINGS,
  };
  const command = (body: object) => host.callJson(root + '/im/command', { method: 'POST', body });
  expect(
    (
      await command({
        action: 'im.preferences.update',
        principal: snapshot.community.me.id,
        preferences,
      })
    ).status,
  ).toBe(200);
  expect((await status(host)).onboarding.eligible).toBe(true);
  expect(
    (
      await command({
        action: 'im.preferences.update',
        principal: snapshot.community.me.id,
        preferences: {
          ...preferences,
          settings: { ...DEFAULT_SETTINGS, textSize: 110 },
        },
      })
    ).status,
  ).toBe(200);
  expect((await status(host)).onboarding.eligible).toBe(false);

  const connected = await start('connected');
  expect(
    (
      await connected.callJson(root + '/im/command', {
        method: 'POST',
        body: { action: 'im.discovery.import-sites', sites: ['https://community.example'] },
      })
    ).status,
  ).toBe(200);
  expect((await status(connected)).onboarding.eligible).toBe(false);

  const configured = await start('configured', { node: { endpoint: 'http://localhost:18090' } });
  expect(await status(configured)).toMatchObject({
    configured: false,
    onboarding: { eligible: false },
  });
  const hasCredential = await start('has-credential');
  expect(
    (
      await hasCredential.callJson(root + '/secrets', {
        method: 'POST',
        body: { value: 'test-token' },
      })
    ).status,
  ).toBe(200);
  expect((await status(hasCredential)).onboarding.eligible).toBe(false);
  const disabled = await start('disabled', { community: { enabled: false } });
  expect(await status(disabled)).toMatchObject({ onboarding: { eligible: false } });
  expect(await status(disabled)).not.toHaveProperty('community');
  expect((await disabled.callJson(root + '/status')).body).not.toHaveProperty('onboarding');
});

it('keeps community status usable when the guide cannot load or save profile progress', async () => {
  const noProfile = await start();
  expect(await status(noProfile)).toMatchObject({
    onboarding: { eligible: true, persistent: false },
  });
  expect(await update(noProfile, { action: 'skip' })).toMatchObject({
    status: 409,
    body: { error: { code: 'IM_FEATURE_UNAVAILABLE' } },
  });
  const brokenProfile = join(directory, 'broken');
  await writeFile(brokenProfile, 'not a directory');
  const broken = await start('broken', { community: { enabled: false } });
  expect(await status(broken)).toMatchObject({ onboarding: { persistent: false } });
  expect(await update(broken, { action: 'skip' })).toMatchObject({
    status: 503,
    body: { error: { code: 'IM_BACKEND_UNAVAILABLE' } },
  });
});
