import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

const prefix = '/v1/community';
const base64 = (buffer: Buffer) => buffer.toString('base64url');
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest();
export const digest = (value: string) => hash(value).toString('hex');
export const inviteCode = () => base64(randomBytes(32));

type Options = {
  challenge: string;
  rp?: { id: string };
  user?: { id: string };
  rpId?: string;
};
type Ceremony = {
  ceremony: 'register' | 'authenticate';
  options: Options;
};
type Cbor = string | number | Buffer | Map<Cbor, Cbor>;

function cborHeader(major: number, size: number) {
  if (size < 24) return Buffer.from([(major << 5) | size]);
  if (size <= 255) return Buffer.from([(major << 5) | 24, size]);
  const data = Buffer.from([(major << 5) | 25, 0, 0]);
  data.writeUInt16BE(size, 1);
  return data;
}

function cbor(value: Cbor): Buffer {
  if (typeof value === 'number')
    return value >= 0 ? cborHeader(0, value) : cborHeader(1, -1 - value);
  if (typeof value === 'string')
    return Buffer.concat([cborHeader(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([cborHeader(2, value.length), value]);
  return Buffer.concat([
    cborHeader(5, value.size),
    ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)]),
  ]);
}

/** Discovers a resident ES256 passkey and signs a real WebAuthn assertion. */
export class VirtualPasskey {
  private readonly keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  private readonly bytes = randomBytes(32);
  readonly id = base64(this.bytes);
  private handle?: string;
  private counter = 0;

  reply(
    ceremony: Ceremony,
    origin: string,
    {
      rpId,
      challenge,
      userVerified = true,
    }: { rpId?: string; challenge?: string; userVerified?: boolean } = {},
  ) {
    const { options } = ceremony;
    const registration = ceremony.ceremony === 'register';
    const client = Buffer.from(
      JSON.stringify({
        type: registration ? 'webauthn.create' : 'webauthn.get',
        origin,
        crossOrigin: false,
        challenge: challenge ?? options.challenge,
      }),
    );
    const count = Buffer.alloc(4);
    if (!registration) this.counter++;
    count.writeUInt32BE(this.counter);
    const flags = (registration ? 0x40 : 0) | (userVerified ? 0x04 : 0) | 0x01;
    const auth = Buffer.concat([
      hash(rpId ?? options.rpId ?? options.rp?.id ?? new URL(origin).hostname),
      Buffer.from([flags]),
      count,
    ]);
    const common = { id: this.id, rawId: this.id, type: 'public-key', clientExtensionResults: {} };
    if (registration) {
      this.handle = options.user!.id;
      const key = this.keys.publicKey.export({ format: 'jwk' });
      const cose = cbor(
        new Map<Cbor, Cbor>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(key.x!, 'base64url')],
          [-3, Buffer.from(key.y!, 'base64url')],
        ]),
      );
      const payload = Buffer.concat([
        auth,
        Buffer.alloc(16),
        Buffer.from([0, this.bytes.length]),
        this.bytes,
        cose,
      ]);
      const attestation = cbor(
        new Map<Cbor, Cbor>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', payload],
        ]),
      );
      return {
        ...common,
        response: { clientDataJSON: base64(client), attestationObject: base64(attestation) },
      };
    }
    const signature = sign('sha256', Buffer.concat([auth, hash(client)]), this.keys.privateKey);
    return {
      ...common,
      response: {
        clientDataJSON: base64(client),
        authenticatorData: base64(auth),
        signature: base64(signature),
        userHandle: this.handle,
      },
    };
  }
}

export type DeviceMode = 'create' | 'existing' | 'operate' | 'recover' | 'add-passkey';
type Exchange = {
  accountId: string;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  operatorToken?: string;
};
export type CommandResponse = {
  ok?: boolean;
  id?: string;
  state?: 'pending';
  operationId?: string;
};
type Device = { deviceCode: string; userCode: string; verificationUri: string; interval: number };

export class SiteClient {
  readonly base: string;
  readonly origin: string;
  access?: string;
  operator?: string;
  session?: Exchange;

  constructor(base: string, origin = base) {
    this.base = base;
    this.origin = origin;
  }

  raw(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    if (this.access) headers.set('Authorization', `Bearer ${this.access}`);
    if (this.operator) headers.set('x-dsh-operator-token', this.operator);
    return fetch(this.base + path, {
      ...options,
      headers,
      signal: options.signal ?? AbortSignal.timeout(6_000),
    });
  }

  async request<T = any>(
    path: string,
    options: { method?: string; body?: unknown; key?: string } = {},
  ) {
    const headers = new Headers();
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.key) headers.set('Idempotency-Key', options.key);
    const res = await this.raw(path, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    return { status: res.status, headers: res.headers, body: (await res.json()) as T };
  }

  async good<T = any>(
    path: string,
    options: { method?: string; body?: unknown; key?: string } = {},
  ) {
    const result = await this.request<T>(path, options);
    assert.ok(
      result.status >= 200 && result.status < 300,
      `${path.split('?')[0]} returned ${result.status} ${JSON.stringify(result.body)}`,
    );
    return result.body;
  }

  async post<T = any>(path: string, body: unknown) {
    return this.good<T>(prefix + path, { method: 'POST', body });
  }

  device(mode: DeviceMode, label: string) {
    return this.post<Device>('/auth/device', { mode, label });
  }

  options(code: string, displayName?: string, recoveryCode?: string) {
    return this.post<Ceremony>('/auth/options', { code, displayName, recoveryCode });
  }

  proof(code: string, challenge: string, response: unknown) {
    return this.request(prefix + '/auth/approve', {
      method: 'POST',
      body: { code, challenge, response },
    });
  }

  async login(
    key: VirtualPasskey,
    mode: DeviceMode,
    label: string,
    displayName?: string,
    recoveryCode?: string,
  ) {
    const device = await this.device(mode, label);
    const ceremony = await this.options(device.userCode, displayName, recoveryCode);
    const approval = await this.proof(
      device.userCode,
      ceremony.options.challenge,
      key.reply(ceremony, this.origin),
    );
    assert.equal(approval.status, 200, JSON.stringify(approval.body));
    const exchange = await this.post<Exchange>('/auth/token', { deviceCode: device.deviceCode });
    if (mode === 'operate') this.operator = exchange.operatorToken;
    else if (mode !== 'add-passkey') {
      this.session = exchange;
      this.access = exchange.accessToken;
      this.operator = undefined;
    }
    return exchange;
  }

  command(body: unknown, key: string = randomUUID()) {
    return this.request<CommandResponse>(prefix + '/commands', { method: 'POST', body, key });
  }

  async run(body: unknown, key: string = randomUUID()) {
    const result = await this.command(body, key);
    assert.ok([200, 202].includes(result.status), JSON.stringify(result.body));
    if (result.status === 200) return result.body.id!;
    return this.waitOperation(key);
  }

  async waitOperation(key: string, timeoutMs = 20_000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const result = await this.request<CommandResponse>(`${prefix}/operations/${key}`);
      if (result.status !== 202) {
        assert.equal(result.status, 200, JSON.stringify(result.body));
        return result.body.id!;
      }
      await setTimeout(160);
    }
    throw new Error(`operation ${key} timed out`);
  }

  me() {
    return this.good(prefix + '/me');
  }
  room(chatId: string) {
    return this.good(`${prefix}/rooms/${chatId}`);
  }
  messages(chatId: string, query = '') {
    return this.good(`${prefix}/rooms/${chatId}/messages${query}`);
  }

  async upload(roomId: string, bytes: Buffer, kind: string, name: string) {
    const mediaId = randomUUID();
    const result = await this.post<{ partSize: number }>(`/rooms/${roomId}/media`, {
      uploadId: mediaId,
      kind,
      name,
      size: bytes.length,
    });
    for (let offset = 0, index = 0; offset < bytes.length; offset += result.partSize, index++) {
      const res = await this.raw(`${prefix}/rooms/${roomId}/media/${mediaId}/parts/${index}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes.subarray(offset, offset + result.partSize),
      });
      assert.equal(res.status, 200, await res.text());
    }
    await this.post(`/rooms/${roomId}/media/${mediaId}/finish`, {});
    return mediaId;
  }
}

export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2x0AAAAASUVORK5CYII=',
  'base64',
);

export const wav = Buffer.from(
  '524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000',
  'hex',
);
