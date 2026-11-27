/**
 * Response classification for the Host route boundary.
 *
 * No DOM and no React rendering: `request` is plain async logic. These cases pin
 * the difference between "a body that mentions an error" and "a failed call",
 * which decides whether the panel shows data or an error block.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPanelStatus, request, setTransport } from './api.ts';
import type { TransportResponse } from './types.ts';

/** Structural response, matching what both `fetch` and the mock transport return. */
function respond(body: unknown, status = 200): TransportResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
  };
}

afterEach(() => {
  setTransport(null);
  vi.unstubAllGlobals();
});

describe('request', () => {
  it('requests a fresh health probe on retry while routine refreshes use cached health', async () => {
    const fetch = vi.fn(async (_url: string) => respond({ configured: true }));
    vi.stubGlobal('fetch', fetch);
    await readPanelStatus();
    await readPanelStatus(undefined, 'fresh');
    expect(fetch.mock.calls.map(([url]) => url.split('?')[1])).toEqual([
      'imVersion=1&health=cached',
      'imVersion=1',
    ]);
  });
  it('keeps capability status available when a community snapshot is incomplete', async () => {
    setTransport(async () => respond({ configured: true, subject: 'user:alice', community: {} }));
    const status = await readPanelStatus();
    expect(status).toMatchObject({
      configured: true,
      subject: 'user:alice',
      communityError: { code: 'IM_BACKEND_UNAVAILABLE' },
    });
    expect(status.community).toBeUndefined();
  });
  it('lets the panel retry an incomplete or non-JSON status response', async () => {
    for (const data of [null, {}, '<html>loading</html>']) {
      setTransport(async () => respond(data));
      await expect(readPanelStatus()).rejects.toThrow('invalid Commons status');
    }
  });
  it('treats a 2xx body that carries an error block as data', async () => {
    // `GET status` answers 200 with `configured: false` plus the reason. That is
    // the setup banner, not a transport failure.
    setTransport(async () =>
      respond({
        configured: false,
        error: { code: 'COMMONS_PLUGIN_NOT_CONFIGURED', message: 'identity is required' },
      }),
    );
    await expect(request('status')).resolves.toMatchObject({ configured: false });
  });

  it('throws the Host envelope for a non-2xx response', async () => {
    setTransport(async () =>
      respond(
        { error: { code: 'PEER_UNREACHABLE', message: 'offline', details: { alias: 'b' } } },
        502,
      ),
    );
    await expect(request('catalog')).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
      status: 502,
      details: { alias: 'b' },
    });
  });

  it('falls back to the HTTP status when the body has no envelope', async () => {
    setTransport(async () => respond(null, 500));
    await expect(request('status')).rejects.toMatchObject({ code: 'HTTP_500', status: 500 });
  });
});
