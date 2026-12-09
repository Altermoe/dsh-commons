import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { constants, realpathSync, statSync } from 'node:fs';
import { mkdtemp, open, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, posix } from 'node:path';

const locatorName = '.dsh-commons-control';
const maxLocatorBytes = 4096;
const windowsPipePrefix = '\\\\.\\pipe\\dsh-commons-control-';

export interface ControlEndpoint {
  readonly address: string;
  readonly secret: string;
}

/** DSH supplies this directory from profileContext, independent of the current working directory. */
export function canonicalControlProfile(dir: unknown): string {
  if (typeof dir !== 'string' || !isAbsolute(dir)) throw new Error('Invalid profile directory');
  const path = realpathSync(dir);
  const info = statSync(path);
  const uid = process.getuid?.();
  if (
    !info.isDirectory() ||
    (uid !== undefined && (info.uid !== uid || (info.mode & 0o022) !== 0))
  ) {
    throw new Error('The profile directory must be owned and writable only by its user');
  }
  return path;
}

export async function allocateControlEndpoint(): Promise<
  ControlEndpoint & { release(): Promise<void> }
> {
  const secret = randomBytes(32).toString('base64url');
  if (process.platform === 'win32') {
    return { address: windowsPipePrefix + randomUUID(), secret, release: () => Promise.resolve() };
  }
  // Avoid Unix's short sockaddr path limit even for deeply nested DSH profiles.
  const root = tmpdir();
  const dir = await mkdtemp(join(Buffer.byteLength(root) < 65 ? root : '/tmp', 'dshc-'));
  return {
    address: join(dir, 'control.sock'),
    secret,
    release: () => rmdir(dir).catch(() => undefined),
  };
}

// Node's named-pipe API does not expose a Windows access-control list. Encrypt the
// locator with DPAPI CurrentUser so even a shared profile directory cannot disclose
// the pipe's authentication secret. The helper communicates only over process stdio.
function windowsLocator(action: 'Protect' | 'Unprotect', value: string): Promise<string> {
  const powershell = join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$inputBytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())',
    `$outputBytes = [Security.Cryptography.ProtectedData]::${action}($inputBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($outputBytes))',
  ].join('\n');
  return new Promise((resolve, reject) => {
    const child = execFile(
      powershell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      { windowsHide: true, timeout: 10_000, maxBuffer: maxLocatorBytes },
      (error, stdout) => {
        if (error || !stdout)
          reject(new Error('Could not access the Windows user protection service'));
        else resolve(stdout);
      },
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(value);
  });
}

export async function publishControlEndpoint(
  dir: string,
  endpoint: ControlEndpoint,
): Promise<void> {
  const locator = join(dir, locatorName);
  const temp = `${locator}.${randomUUID()}.tmp`;
  const serialized = JSON.stringify({ address: endpoint.address, secret: endpoint.secret });
  const contents =
    process.platform === 'win32'
      ? await windowsLocator('Protect', Buffer.from(serialized).toString('base64'))
      : serialized;
  try {
    await writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
    await rename(temp, locator);
  } finally {
    await unlink(temp).catch(() => undefined);
  }
}

export async function readControlEndpoint(dir: string): Promise<ControlEndpoint> {
  const file = await open(
    join(dir, locatorName),
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  let contents: string;
  try {
    const info = await file.stat();
    const uid = process.getuid?.();
    if (
      !info.isFile() ||
      info.size > maxLocatorBytes ||
      (uid !== undefined && (info.uid !== uid || (info.mode & 0o077) !== 0))
    ) {
      throw new Error('Unsafe control endpoint metadata');
    }
    const buffer = Buffer.alloc(maxLocatorBytes + 1);
    const { bytesRead } = await file.read(buffer);
    if (bytesRead > maxLocatorBytes)
      throw new Error('Control endpoint metadata exceeds its size limit');
    contents = buffer.toString('utf8', 0, bytesRead);
  } finally {
    await file.close();
  }
  const serialized =
    process.platform === 'win32'
      ? Buffer.from(await windowsLocator('Unprotect', contents), 'base64').toString('utf8')
      : contents;
  const endpoint = JSON.parse(serialized) as Partial<ControlEndpoint> | null;
  if (
    typeof endpoint?.address !== 'string' ||
    typeof endpoint.secret !== 'string' ||
    !/^[\w-]{43}$/.test(endpoint.secret) ||
    (process.platform === 'win32'
      ? !endpoint.address.startsWith(windowsPipePrefix) ||
        !/^[\da-f-]{36}$/.test(endpoint.address.slice(windowsPipePrefix.length))
      : !posix.isAbsolute(endpoint.address) || posix.basename(endpoint.address) !== 'control.sock')
  ) {
    throw new Error('Invalid control endpoint metadata');
  }
  return { address: endpoint.address, secret: endpoint.secret };
}
