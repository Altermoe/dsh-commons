import { createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runControlCli } from './cli/control.js';
import { readControlEndpoint } from './control-ipc-discovery.js';
import { callControlIpc, CONTROL_REQUEST_BYTES, mountControlIpc } from './control-ipc.js';

const dirs: string[] = [];
const stops: Array<() => void> = [];
const locatorName = '.dsh-commons-control';

async function fixture(
  dispatch = vi.fn(async (request: unknown, _signal: AbortSignal) => request),
) {
  const dir = await mkdtemp(join(tmpdir(), 'commons-control-profile-'));
  dirs.push(dir);
  const onUnavailable = vi.fn();
  const stop = mountControlIpc({ dir }, dispatch, onUnavailable);
  stops.push(stop);
  const locator = join(dir, locatorName);
  await vi.waitFor(() => stat(locator), { timeout: 5000 });
  expect(onUnavailable).not.toHaveBeenCalled();
  return { dir, dispatch, locator, stop };
}

afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('local Commons control transport', () => {
  it('routes JSON through the supplied profile from stdin and sets the CLI failure exit code', async () => {
    const { dir, dispatch, locator } = await fixture();
    const result = {
      state: 'failed',
      error: { code: 'IM_FORBIDDEN', message: 'Check permission' },
    };
    dispatch.mockResolvedValueOnce(result);
    const stdout = new PassThrough();
    const output: string[] = [];
    stdout.on('data', (chunk: Buffer) => output.push(chunk.toString()));
    const input = { action: 'sample', token: 'stdin-only' };
    await expect(
      runControlCli(['--profile-dir', dir], Readable.from([JSON.stringify(input)]), stdout),
    ).resolves.toBe(1);
    expect(dispatch).toHaveBeenCalledWith(input, expect.any(AbortSignal));
    expect(output).toEqual([JSON.stringify(result) + '\n']);
    const endpoint = await readControlEndpoint(dir);
    if (process.platform === 'win32') {
      expect(await readFile(locator, 'utf8')).not.toContain(endpoint.secret);
    } else {
      expect((await stat(locator)).mode & 0o777).toBe(0o600);
      expect((await stat(endpoint.address)).mode & 0o777).toBe(0o600);
    }
  });

  it('rejects an unauthenticated local client before dispatching and bounds oversized requests', async () => {
    const { dir, dispatch } = await fixture();
    await expect(
      callControlIpc(dir, { data: 'x'.repeat(CONTROL_REQUEST_BYTES) }),
    ).resolves.toMatchObject({
      state: 'failed',
      error: { code: 'BAD_REQUEST' },
    });
    const endpoint = await readControlEndpoint(dir);
    const socket = createConnection(endpoint.address);
    const reader = createInterface({ input: socket })[Symbol.asyncIterator]();
    try {
      const hello = await reader.next();
      expect(hello.done).toBe(false);
      socket.write(JSON.stringify({ proof: 'A'.repeat(43), request: { action: 'unsafe' } }) + '\n');
      const response = await reader.next();
      expect(response.done).toBe(false);
      expect(JSON.parse(response.value as string)).toMatchObject({
        error: { code: 'UNAUTHENTICATED' },
      });
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      socket.destroy();
    }
  });

  it('keeps an in-flight write on the old host while sending new requests to the reloaded host', async () => {
    const pending = Promise.withResolvers<unknown>();
    const first = vi.fn(async (_request: unknown, _signal: AbortSignal) => pending.promise);
    const { dir, locator, stop } = await fixture(first);
    const initialLocator = await readFile(locator, 'utf8');
    const response = callControlIpc(dir, { action: 'write' });
    await vi.waitFor(() => expect(first).toHaveBeenCalledTimes(1), { timeout: 5000 });
    stop();
    const second = vi.fn(async () => ({ result: 'new host' }));
    const onUnavailable = vi.fn();
    stops.push(mountControlIpc({ dir }, second, onUnavailable));
    await expect(callControlIpc(dir, { action: 'read' })).resolves.toEqual({ result: 'new host' });
    expect(await readFile(locator, 'utf8')).toBe(initialLocator);
    pending.resolve({ result: 'old host' });
    await expect(response).resolves.toEqual({ result: 'old host' });
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it('cancels a dispatched operation when its authenticated client disconnects', async () => {
    const disconnected = vi.fn();
    const dispatch = vi.fn(async (_request: unknown, signal: AbortSignal) => {
      await new Promise<void>((resolve) =>
        signal.addEventListener(
          'abort',
          () => {
            disconnected();
            resolve();
          },
          { once: true },
        ),
      );
      return { result: 'cancelled' };
    });
    const { dir } = await fixture(dispatch);
    const endpoint = await readControlEndpoint(dir);
    const socket = createConnection(endpoint.address);
    const reader = createInterface({ input: socket })[Symbol.asyncIterator]();
    try {
      const hello = await reader.next();
      const { challenge } = JSON.parse(hello.value as string) as { challenge: string };
      const proof = createHmac('sha256', Buffer.from(endpoint.secret, 'base64url'))
        .update(`dsh-commons-control/1:client:${challenge}`)
        .digest('base64url');
      socket.write(JSON.stringify({ proof, request: { action: 'wait' } }) + '\n');
      await vi.waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1));
    } finally {
      socket.destroy();
    }
    await vi.waitFor(() => expect(disconnected).toHaveBeenCalledTimes(1));
  });
});
