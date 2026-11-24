import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { OutboundHttp, outboundUrl, publicAddress } from './outbound.js';

it('recognizes globally routable IPv4 and IPv6 and excludes local and reserved blocks', () => {
  for (const address of ['1.1.1.1', '2606:4700:4700::1111'])
    expect(publicAddress(address)).toBe(true);
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '192.0.2.1',
    '::1',
    '::ffff:127.0.0.1',
    'fd00::2',
    '2001:db8::1',
    '',
  ]) {
    expect(publicAddress(address)).toBe(false);
  }
  for (const invalid of [
    'file:///index.json',
    'https://user:pass@example.test/',
    'https://example.test/#path',
  ]) {
    expect(() => outboundUrl(invalid)).toThrow();
  }
});

it('checks exact origins and every anonymous redirect and bounds decompressed responses', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/index' }).end();
    } else if (req.url === '/outside') {
      res
        .writeHead(302, {
          location: `http://localhost:${(server.address() as AddressInfo).port}/index`,
        })
        .end();
    } else if (req.url === '/encoded') {
      res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(2_048)));
    } else {
      res.end('{}');
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const base = { deniedCode: 'PEER_OUTBOUND_DENIED', failureCode: 'PEER_UNREACHABLE' } as const;
  try {
    const restricted = new OutboundHttp(base);
    expect(
      await restricted.request(outboundUrl(origin)).catch((error: unknown) => error),
    ).toMatchObject({ code: 'PEER_OUTBOUND_DENIED' });
    const allowed = new OutboundHttp({ ...base, allowPrivate: [origin] });
    const target = (path: string) => outboundUrl(origin + path);
    expect((await allowed.request(target('/redirect'))).status).toBe(302);
    expect(
      (await allowed.request(target('/redirect'), { anonymousRedirects: true })).body.toString(),
    ).toBe('{}');
    await expect(
      allowed.request(target('/outside'), { anonymousRedirects: true }),
    ).rejects.toMatchObject({ code: 'PEER_OUTBOUND_DENIED' });
    await expect(allowed.request(target('/encoded'), { limit: 512 })).rejects.toMatchObject({
      code: 'PEER_UNREACHABLE',
    });
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
