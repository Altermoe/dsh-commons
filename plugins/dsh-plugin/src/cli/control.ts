#!/usr/bin/env node

import type { Readable, Writable } from 'node:stream';
import {
  callControlIpc,
  controlTransportFailure,
  CONTROL_REQUEST_BYTES,
  isControlFailure,
} from '../control-ipc.js';

async function readRequest(stdin: Readable): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stdin as AsyncIterable<Buffer | string>) {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    size += bytes.length;
    if (size > CONTROL_REQUEST_BYTES) throw new Error('Too much input');
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown;
}

export async function runControlCli(
  args: readonly string[],
  stdin: Readable,
  stdout: Writable,
): Promise<number> {
  let result: unknown;
  const profile = args[1];
  if (args.length !== 2 || args[0] !== '--profile-dir' || !profile) {
    result = controlTransportFailure(
      'BAD_REQUEST',
      'Run commons-control --profile-dir <absolute DSH profile directory> and send one JSON request on stdin.',
    );
  } else {
    try {
      result = await callControlIpc(profile, await readRequest(stdin));
    } catch {
      result = controlTransportFailure(
        'BAD_REQUEST',
        'Could not read the control request. Send one valid JSON request on stdin within the size limit.',
      );
    }
  }
  stdout.write(`${JSON.stringify(result)}\n`);
  return isControlFailure(result) ? 1 : 0;
}

if (import.meta.main) {
  if (process.stdin.isTTY) process.stdin.destroy();
  process.exitCode = await runControlCli(process.argv.slice(2), process.stdin, process.stdout);
}
