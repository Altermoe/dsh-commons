import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { apply } from './governance-agent.ts';

const prefix = '/v1/community/governance/agent';
const credentialName = 'DSH_TEST_COMMONS_GOVERNANCE_CREDENTIAL';
const credential = randomBytes(32).toString('base64url');
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+TmK0AAAAASUVORK5CYII=';
const cleanup: (() => void | Promise<void>)[] = [];

afterEach(async () => {
  for (const release of cleanup.splice(0).reverse()) await release();
  vi.unstubAllEnvs();
});

function newTask() {
  return {
    proposalId: randomUUID(),
    roomId: randomUUID(),
    status: 'pending',
    rule: { version: 2, text: '保留社区花朵标志。' },
    text: '请使用我提供的纪念头像。',
    candidateImage: png,
    closesAt: '2026-12-09T08:00:00.000Z',
    restoreAt: '2026-12-09T12:00:00.000Z',
  };
}

async function startSite(
  handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>,
) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function send(response: ServerResponse, value: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

function worker(siteOrigin: string, roomId: string, calls: { name: string; arguments: string }[]) {
  vi.stubEnv(credentialName, credential);
  const saveImage = vi.fn(async () => ({ id: 'attachment-ref' }));
  const warn = vi.fn();
  const stream = vi.fn(async function* (_input: unknown) {
    for (const call of calls) yield { type: 'block-end', block: { type: 'tool-call', ...call } };
    yield { type: 'finish', reason: { kind: 'tool-calls' } };
  });
  const prepareCall = vi.fn(async (config: unknown) => ({
    config,
    inputModalities: ['text', 'image'],
    stream,
  }));
  apply(
    {
      get(name) {
        if (name === 'llm') return { prepareCall };
        if (name === 'attachments') return { saveImage };
      },
      effect(start) {
        const stop = start();
        if (stop) cleanup.push(stop);
        return () => stop?.();
      },
      logger: { warn },
    },
    {
      siteOrigin,
      roomId,
      credentialEnv: credentialName,
      provider: 'model-gateway',
      model: 'vision-model',
    },
  );
  return { warn, prepareCall, saveImage, stream };
}

it.each([
  { tool: 'apply_proposal_avatar', decision: 'approve', status: 'approved', applies: true },
  { tool: 'deny_proposal_avatar', decision: 'deny', status: 'denied', applies: false },
  { tool: 'apply_proposal_avatar', decision: 'approve', status: 'invalidated', applies: false },
])(
  'uses a $tool model call and honors the site receipt $status',
  async ({ tool, decision, status, applies }) => {
    const task = newTask();
    const requests: { method?: string; path?: string; auth?: string; body: string }[] = [];
    const reason = '图片与规则的比对结果。';
    const origin = await startSite(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += String(chunk);
      requests.push({
        method: request.method,
        path: request.url,
        auth: request.headers.authorization,
        body,
      });
      send(
        response,
        request.method === 'GET'
          ? { task: requests.length === 1 ? task : null }
          : {
              proposal: {
                id: task.proposalId,
                status: request.method === 'PUT' ? status : 'applied',
              },
            },
      );
    });
    const model = worker(origin, task.roomId, [
      { name: tool, arguments: JSON.stringify({ reason }) },
    ]);
    await vi.waitFor(() => expect(requests.length).toBe(applies ? 3 : 2), { timeout: 1000 });
    expect(model.saveImage).toHaveBeenCalledWith({
      data: Buffer.from(png, 'base64'),
      mediaType: 'image/png',
    });
    expect(model.prepareCall).toHaveBeenCalledWith(
      { provider: 'model-gateway', model: 'vision-model', maxTokens: 4096 },
      expect.any(AbortSignal),
    );
    expect(model.stream).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  ownerFence: task.rule,
                  memberProposal: task.text,
                  avatarRestoresAt: task.restoreAt,
                }),
              },
              { type: 'image', attachment: { id: 'attachment-ref' } },
            ],
          },
        ],
        tools: [
          expect.objectContaining({ name: 'apply_proposal_avatar' }),
          expect.objectContaining({ name: 'deny_proposal_avatar' }),
        ],
      }),
    );
    expect(JSON.stringify(model.stream.mock.calls)).not.toContain(credential);
    expect(requests).toEqual([
      { method: 'GET', path: `${prefix}/tasks`, auth: `Bearer ${credential}`, body: '' },
      {
        method: 'PUT',
        path: `${prefix}/proposals/${task.proposalId}/decision`,
        auth: `Bearer ${credential}`,
        body: JSON.stringify({ decision, reason }),
      },
      ...(applies
        ? [
            {
              method: 'POST',
              path: `${prefix}/proposals/${task.proposalId}/apply`,
              auth: `Bearer ${credential}`,
              body: '',
            },
          ]
        : []),
    ]);
  },
);

it('continues an approved decision after startup without another model call', async () => {
  const task = { ...newTask(), status: 'approved' };
  const paths: string[] = [];
  const origin = await startSite((request, response) => {
    paths.push(`${request.method} ${request.url}`);
    send(
      response,
      request.method === 'GET'
        ? { task }
        : { proposal: { id: task.proposalId, status: 'applied' } },
    );
  });
  const model = worker(origin, task.roomId, []);
  await vi.waitFor(() =>
    expect(paths).toEqual([
      `GET ${prefix}/tasks`,
      `POST ${prefix}/proposals/${task.proposalId}/apply`,
    ]),
  );
  expect(model.prepareCall).not.toHaveBeenCalled();
});

it('stops before a task from another channel enters the model', async () => {
  const task = newTask();
  const origin = await startSite((_request, response) => send(response, { task }));
  const model = worker(origin, randomUUID(), []);
  await vi.waitFor(() =>
    expect(model.warn).toHaveBeenCalledWith(expect.stringContaining('verify the channel ID')),
  );
  expect(model.prepareCall).not.toHaveBeenCalled();
});

it.each([
  {
    fault: 'extra arguments',
    calls: [
      { name: 'apply_proposal_avatar', arguments: '{"reason":"可用", "roomId":"elsewhere"}' },
    ],
  },
  {
    fault: 'multiple tools',
    calls: [
      { name: 'apply_proposal_avatar', arguments: '{"reason":"可用"}' },
      { name: 'deny_proposal_avatar', arguments: '{"reason":"驳回"}' },
    ],
  },
])('keeps the site unchanged when the model returns $fault', async ({ calls }) => {
  const task = newTask();
  const methods: string[] = [];
  const origin = await startSite((request, response) => {
    methods.push(request.method ?? '');
    send(response, { task });
  });
  const model = worker(origin, task.roomId, calls);
  await vi.waitFor(() => expect(model.warn).toHaveBeenCalled());
  expect(methods).toEqual(['GET']);
});
