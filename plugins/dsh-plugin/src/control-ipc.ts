import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod } from 'node:fs/promises';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import type { ErrorCode } from '@dsh-commons/protocol';
import {
  allocateControlEndpoint,
  canonicalControlProfile,
  publishControlEndpoint,
  readControlEndpoint,
  type ControlEndpoint,
} from './control-ipc-discovery.js';

export const CONTROL_REQUEST_BYTES = 256 * 1024;
const CONTROL_RESPONSE_BYTES = 1024 * 1024;
const CONNECT_TIMEOUT_MS = 10_000;
const OPERATION_TIMEOUT_MS = 180_000;
const RELOAD_GRACE_MS = 500;
const CHALLENGE = /^[\w-]{43}$/;

type Dispatch = (request: unknown, signal: AbortSignal) => Promise<unknown>;

export function controlTransportFailure(code: ErrorCode, message: string) {
  return { state: 'failed' as const, error: { code, message } };
}

function unavailable() {
  return controlTransportFailure(
    'IM_BACKEND_UNAVAILABLE',
    'Cannot reach the local Commons control handle. Check the DSH profile directory and restart its host, then retry.',
  );
}

function invalidRequest() {
  return controlTransportFailure(
    'BAD_REQUEST',
    'Invalid local control request. Send one JSON object within the size limit.',
  );
}

export function isControlFailure(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && 'state' in value && value.state === 'failed'
  );
}

function frame(value: unknown): string {
  return JSON.stringify(value) + '\n';
}

function readFrame(socket: Socket, limit: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const cleanup = () => {
      socket.off('data', data);
      socket.off('close', failed);
      socket.off('error', failed);
    };
    const failed = () => {
      cleanup();
      reject(new Error('Incomplete local control message'));
    };
    const data = (chunk: Buffer) => {
      const end = chunk.indexOf(10);
      if ((end !== -1 && end !== chunk.length - 1) || (total += chunk.length) > limit) {
        failed();
        return;
      }
      chunks.push(chunk);
      if (end === -1) return;
      cleanup();
      try {
        resolve(JSON.parse(Buffer.concat(chunks, total).toString('utf8')) as unknown);
      } catch {
        reject(new Error('Invalid local control message'));
      }
    };
    socket.on('data', data);
    socket.once('close', failed);
    socket.once('error', failed);
  });
}

function proof(secret: string, sender: 'server' | 'client', challenge: string): string {
  return createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update(`dsh-commons-control/1:${sender}:${challenge}`)
    .digest('base64url');
}

function validProof(received: unknown, expected: string): boolean {
  return (
    typeof received === 'string' &&
    CHALLENGE.test(received) &&
    timingSafeEqual(Buffer.from(received), Buffer.from(expected))
  );
}

function listen(server: Server, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(address, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function answer(socket: Socket, value: unknown): void {
  if (socket.destroyed) return;
  const response = frame(value);
  socket.end(
    Buffer.byteLength(response) <= CONTROL_RESPONSE_BYTES
      ? response
      : frame(
          controlTransportFailure(
            'IM_BACKEND_UNAVAILABLE',
            'Local control response exceeds its size limit. Request a narrower result and retry.',
          ),
        ),
  );
}

async function handleConnection(
  socket: Socket,
  endpoint: ControlEndpoint,
  active: () => Dispatch | undefined,
): Promise<void> {
  const controller = new AbortController();
  socket.on('error', () => undefined);
  socket.once('close', () => controller.abort());
  socket.on('timeout', () => socket.destroy());
  socket.setTimeout(CONNECT_TIMEOUT_MS);
  const challenge = randomBytes(32).toString('base64url');
  const input = readFrame(socket, CONTROL_REQUEST_BYTES);
  socket.write(frame({ challenge, proof: proof(endpoint.secret, 'server', challenge) }));
  let message: unknown;
  try {
    message = await input;
  } catch {
    answer(socket, invalidRequest());
    return;
  }
  if (
    typeof message !== 'object' ||
    message === null ||
    !('proof' in message) ||
    !validProof(message.proof, proof(endpoint.secret, 'client', challenge)) ||
    !('request' in message)
  ) {
    answer(
      socket,
      controlTransportFailure(
        'UNAUTHENTICATED',
        'Local control owner authentication failed. Use the active DSH profile under the same user account.',
      ),
    );
    return;
  }
  const dispatch = active();
  if (!dispatch || socket.destroyed) {
    answer(socket, unavailable());
    return;
  }
  socket.setTimeout(OPERATION_TIMEOUT_MS);
  try {
    answer(socket, await dispatch(message.request, controller.signal));
  } catch {
    answer(socket, unavailable());
  }
}

interface Mount {
  readonly dispatch: Dispatch;
}

interface ProfileListener {
  readonly ready: Promise<() => void>;
  readonly mounts: Mount[];
  closeTimer?: NodeJS.Timeout;
}

// Loader can assemble a replacement scope before disposing or after disposing the
// current scope. Accepted requests keep their original callback until completion.
const listeners = new Map<string, ProfileListener>();

async function startControlListener(dir: string, mounts: Mount[]): Promise<() => void> {
  const endpoint = await allocateControlEndpoint();
  const server = createServer((socket) => {
    void handleConnection(socket, endpoint, () => mounts.at(-1)?.dispatch).catch(() =>
      socket.destroy(),
    );
  });
  const close = () => server.close(() => void endpoint.release());
  server.maxConnections = 32;
  server.on('error', () => undefined);
  try {
    await listen(server, endpoint.address);
    server.unref();
    if (process.platform !== 'win32') await chmod(endpoint.address, 0o600);
    await publishControlEndpoint(dir, endpoint);
    return close;
  } catch (error) {
    close();
    throw error;
  }
}

/** Start one OS-local control listener per DSH profile, without binding a TCP port. */
export function mountControlIpc(
  profile: unknown,
  dispatch: Dispatch,
  onUnavailable: () => void,
): () => void {
  let dir: string;
  try {
    dir = canonicalControlProfile(
      typeof profile === 'object' && profile !== null && 'dir' in profile ? profile.dir : undefined,
    );
  } catch {
    onUnavailable();
    return () => undefined;
  }
  const mount = { dispatch };
  let listener = listeners.get(dir);
  if (listener) {
    clearTimeout(listener.closeTimer);
    listener.mounts.push(mount);
  } else {
    const mounts = [mount];
    listener = { ready: startControlListener(dir, mounts), mounts };
    listeners.set(dir, listener);
  }
  const current = listener;
  void current.ready.catch(() => {
    if (listeners.get(dir) === current) listeners.delete(dir);
    if (current.mounts.includes(mount)) onUnavailable();
  });
  return () => {
    const index = current.mounts.indexOf(mount);
    if (index === -1) return;
    current.mounts.splice(index, 1);
    if (current.mounts.length !== 0) return;
    current.closeTimer = setTimeout(() => {
      if (listeners.get(dir) === current) listeners.delete(dir);
      void current.ready.then(
        (close) => close(),
        () => undefined,
      );
    }, RELOAD_GRACE_MS);
    current.closeTimer.unref();
  };
}

/** Shared by the shipped CLI and integration checks of the actual IPC boundary. */
export async function callControlIpc(profileDir: string, request: unknown): Promise<unknown> {
  let socket: Socket | undefined;
  try {
    const dir = canonicalControlProfile(profileDir);
    const endpoint = await readControlEndpoint(dir);
    socket = createConnection(endpoint.address);
    const connection = socket;
    connection.on('error', () => undefined);
    connection.on('timeout', () => connection.destroy());
    connection.setTimeout(CONNECT_TIMEOUT_MS);
    const hello = await readFrame(connection, 1024);
    if (
      typeof hello !== 'object' ||
      hello === null ||
      !('challenge' in hello) ||
      typeof hello.challenge !== 'string' ||
      !CHALLENGE.test(hello.challenge) ||
      !('proof' in hello) ||
      !validProof(hello.proof, proof(endpoint.secret, 'server', hello.challenge))
    ) {
      return controlTransportFailure(
        'UNAUTHENTICATED',
        'The local control handle could not prove its identity. Restart the DSH profile and retry.',
      );
    }
    const input = frame({ proof: proof(endpoint.secret, 'client', hello.challenge), request });
    if (Buffer.byteLength(input) > CONTROL_REQUEST_BYTES) return invalidRequest();
    connection.setTimeout(OPERATION_TIMEOUT_MS);
    const output = readFrame(connection, CONTROL_RESPONSE_BYTES);
    connection.write(input);
    return await output;
  } catch {
    return unavailable();
  } finally {
    socket?.destroy();
  }
}
