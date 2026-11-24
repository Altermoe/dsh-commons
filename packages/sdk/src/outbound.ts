import { lookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { DshError, type ErrorCode } from '@dsh-commons/protocol';

const nonPublic = new BlockList();
for (const [subnet, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  nonPublic.addSubnet(subnet, prefix);
for (const [subnet, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  nonPublic.addSubnet(subnet, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

const LIMIT = 1024 * 1024;
const REDIRECTS = [301, 302, 303, 307, 308];

export function publicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !nonPublic.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !nonPublic.check(address, 'ipv6');
}

export function outboundUrl(value: string): URL {
  if (value.length > 4096 || value.includes('\\')) throw new Error('Invalid outbound URL');
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 32 || code === 127) throw new Error('Invalid outbound URL');
  }
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('Invalid outbound URL');
  }
  return url;
}

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8);
loopback.addAddress('::1', 'ipv6');
const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];

export type OutboundPolicy = {
  allowPrivate?: readonly string[];
  allowOrigins?: readonly string[];
  developmentLoopback?: boolean;
  deniedCode: ErrorCode;
  failureCode: ErrorCode;
  timeoutMs?: number;
};

type NetworkOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: Buffer;
  anonymousRedirects?: boolean;
  failureCode?: ErrorCode;
  limit?: number;
};

export interface NetworkResult {
  status: number;
  headers: IncomingMessage['headers'];
  body: Buffer;
}

/** Performs a bounded request against an address checked at the point of connection. */
export class OutboundHttp {
  constructor(private readonly policy: OutboundPolicy) {}

  async request(url: URL, options: NetworkOptions = {}): Promise<NetworkResult> {
    const signal = AbortSignal.timeout(this.policy.timeoutMs ?? 5_000);
    try {
      for (let count = 0; ; count++) {
        const response = await this.connect(outboundUrl(url.href), options, signal);
        const status = response.statusCode ?? 502;
        const location = response.headers.location;
        if (options.anonymousRedirects && location && REDIRECTS.includes(status)) {
          response.destroy();
          if (count >= 3 || options.method || options.headers || options.body) {
            throw new Error('Redirect refused');
          }
          url = outboundUrl(new URL(location, url).href);
        } else {
          const body = await this.read(response, options.limit ?? LIMIT);
          return { status, headers: response.headers, body };
        }
      }
    } catch (error) {
      if (error instanceof DshError) throw error;
      throw new DshError(options.failureCode ?? this.policy.failureCode, 'Outbound request failed');
    }
  }

  private async connect(url: URL, options: NetworkOptions, signal: AbortSignal) {
    signal.throwIfAborted();
    const privateOrigin = this.policy.allowPrivate?.includes(url.origin) === true;
    const localDevelopment =
      this.policy.developmentLoopback === true && loopbackHosts.includes(url.hostname);
    const allowed =
      privateOrigin ||
      localDevelopment ||
      this.policy.allowOrigins === undefined ||
      this.policy.allowOrigins.includes(url.origin);
    if (!allowed || (url.protocol !== 'https:' && !privateOrigin && !localDevelopment)) {
      throw new DshError(this.policy.deniedCode, 'The origin is outside the outbound policy');
    }
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const family = isIP(hostname);
    const candidates = family
      ? [{ address: hostname, family }]
      : await this.resolve(hostname, signal);
    const permits = ({ address, family }: { address: string; family: number }) =>
      privateOrigin ||
      (localDevelopment
        ? loopback.check(address, family === 4 ? 'ipv4' : 'ipv6')
        : publicAddress(address));
    if (!candidates.length || !candidates.every(permits)) {
      throw new DshError(this.policy.deniedCode, 'The address is outside the outbound policy');
    }
    signal.throwIfAborted();
    return new Promise<IncomingMessage>((resolve, reject) => {
      const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
      const req = request(
        url,
        {
          agent: false,
          method: options.method ?? 'GET',
          signal,
          headers: {
            accept: 'application/json',
            'accept-encoding': 'identity',
            ...options.headers,
            ...(options.body ? { 'content-length': String(options.body.length) } : {}),
          },
          lookup: (_name, settings, callback) => {
            if (settings.all) return callback(null, candidates);
            const entry = candidates[0]!;
            callback(null, entry.address, entry.family);
          },
        },
        resolve,
      );
      req.on('error', reject);
      req.end(options.body);
    });
  }

  private async resolve(hostname: string, signal: AbortSignal) {
    const pending = lookup(hostname, { all: true });
    return new Promise<Awaited<typeof pending>>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }

  private async read(response: IncomingMessage, limit: number): Promise<Buffer> {
    const encoding = response.headers['content-encoding'];
    const decompressor =
      encoding === 'gzip'
        ? createGunzip()
        : encoding === 'br'
          ? createBrotliDecompress()
          : encoding === 'deflate'
            ? createInflate()
            : undefined;
    if (encoding && encoding !== 'identity' && !decompressor) {
      response.destroy();
      throw new Error('Unsupported response encoding');
    }
    let encodedBytes = 0;
    if (decompressor) {
      response.on('error', (error) => decompressor.destroy(error));
      response.on('data', (chunk: Buffer) => {
        encodedBytes += chunk.length;
        if (encodedBytes > limit) response.destroy(new Error('Response is too large'));
      });
    }
    const stream = decompressor ? response.pipe(decompressor) : response;
    const chunks: Buffer[] = [];
    let length = 0;
    try {
      for await (const value of stream) {
        const chunk = Buffer.from(value as Uint8Array);
        length += chunk.length;
        if (length > limit) throw new Error('Response is too large');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, length);
    } finally {
      response.destroy();
    }
  }
}
