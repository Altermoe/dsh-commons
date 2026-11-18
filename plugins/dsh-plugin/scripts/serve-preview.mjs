/**
 * Serve the standalone preview on 127.0.0.1 only. Use `127.0.0.1`, not
 * `localhost`: on this machine localhost resolves to ::1 first and can stall.
 * @module
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const previewDir = fileURLToPath(new URL('../preview/', import.meta.url));
const port = Number(process.env.DSHC_PREVIEW_PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const server = createServer(async (request, response) => {
  const path = (request.url ?? '/').split('?')[0];
  const name = path === '/' ? 'index.html' : path.replace(/^\//, '');
  if (!/^(index\.html|preview\.js)$/.test(name)) {
    response.writeHead(404).end('not found');
    return;
  }
  try {
    const body = await readFile(previewDir + name);
    const ext = name.slice(name.lastIndexOf('.'));
    response.writeHead(200, { 'content-type': types[ext] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(500).end('run `pnpm build:preview` first');
  }
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Commons preview: http://127.0.0.1:${port}/\n`);
});
