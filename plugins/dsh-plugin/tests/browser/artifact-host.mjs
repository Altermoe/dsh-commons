import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const packageUrl = new URL('../../', import.meta.url);
const api = '/api/dsh-commons/';

const browserHost = `
  const options = new URLSearchParams(location.search);
  const lang = options.get("lang") === "zh" ? "zh" : "en";
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.documentElement.dataset.theme = options.get("theme") === "dark" ? "dark" : "light";
  const frame = document.getElementById("fixture");
  frame.style.width = Number(options.get("width") ?? 390) + "px";
  frame.style.height = Number(options.get("height") ?? 720) + "px";
  const jsx = (type, props, key) => React.createElement(type, key === undefined ? props : { ...props, key });
  let Panel;
  let dictionary = {};
  const ctx = {
    effect(run) { return run(); },
    inject(services, run) { run(this); },
    slots: {
      inject(name, run) { return run(); },
      register(slot, component) { if (slot.name === "sidebar.right.pane.tab") Panel = component; },
    },
    sidebarRightTabs: { register() {} },
    sidebarRight: { openTab() {} },
    locale: {
      bind() { return (key, params = {}) => (dictionary[key] ?? key).replace(/\\{(\\w+)\\}/g, (match, name) => params[name] ?? match); },
      register(namespace, code, messages) { if (lang === code) dictionary = messages; },
    },
  };
  window.__ModuleLoader__ = {
    load(record) {
      const plugin = record.factory((name) => {
        if (name === "react") return React;
        if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: React.Fragment };
        throw new Error("Unknown Host module " + name);
      });
      plugin.apply(ctx);
      const target = options.get("target");
      ReactDOM.createRoot(frame).render(React.createElement(Panel, {
        t: ctx.locale.bind(),
        sessionId: options.get("session") ?? undefined,
        useTabInfo: () => ({ tab: target ? { navigation: { params: { target } } } : {} }),
      }));
    },
  };
`;

export async function serveArtifact({ profileDir, config, withHost = true } = {}) {
  const [client, react, reactDom, previewMarkup] = await Promise.all([
    readFile(new URL('client.js', packageUrl)),
    readFile(join(dirname(require.resolve('react/package.json')), 'umd/react.production.min.js')),
    readFile(
      join(dirname(require.resolve('react-dom/package.json')), 'umd/react-dom.production.min.js'),
    ),
    readFile(new URL('preview/index.html', packageUrl), 'utf8'),
  ]);
  const theme = previewMarkup.match(/<style id="dshc-preview-theme">([\s\S]*?)<\/style>/u)?.[1];
  if (theme === undefined) throw new Error('Missing preview host theme tokens');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <link rel="icon" href="data:,"><style>${theme}</style>
    <style>
      html { --dsw-alias-button-primary-fill: #0f1115; color-scheme: light; }
      html[data-theme="dark"] { --dsw-alias-button-primary-fill: #f9fafb; color-scheme: dark; }
    </style></head>
    <body><div id="fixture"></div>
    <script src="/react.js"></script><script src="/react-dom.js"></script>
    <script>${browserHost}</script><script src="/client.js"></script></body></html>`;
  const scripts = new Map([
    ['/react.js', react],
    ['/react-dom.js', reactDom],
    ['/client.js', client],
  ]);
  let host;
  if (withHost) {
    const [{ apply }, { FakeDsh }] = await Promise.all([
      import('../../lib/index.js'),
      import('../../src/testing/fake-dsh.ts'),
    ]);
    host = new FakeDsh({ profileDir });
    await apply(host.ctx, config);
  }
  const calls = [];
  const server = createServer(async (request, response) => {
    try {
      const url = request.url ?? '/';
      if (url.startsWith(api)) {
        if (host === undefined) {
          response.writeHead(404).end();
          return;
        }
        const rawBody =
          request.method === 'POST'
            ? Buffer.concat(await Array.fromAsync(request)).toString()
            : undefined;
        calls.push({ url, method: request.method, rawBody });
        const reply = await host.callRoute(url, {
          method: request.method,
          rawBody,
          headers: request.headers,
        });
        response.writeHead(reply.status, Object.fromEntries(reply.headers));
        response.end(Buffer.from(await reply.arrayBuffer()));
      } else if (scripts.has(url)) {
        response.writeHead(200, { 'content-type': 'text/javascript' });
        response.end(scripts.get(url));
      } else {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(html);
      }
    } catch {
      response.writeHead(500);
      response.end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    host,
    calls,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      host?.dispose();
    },
  };
}
