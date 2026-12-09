import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  CommonsPluginError,
  dshCommonsConfigSchema,
  normalizePluginError,
  type PluginErrorBody,
  type ToolDefinitionLike,
} from '@dsh-commons/dsh-adapter';
import { DshError } from '@dsh-commons/protocol';
import { communityNameSchema } from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { communityControlSchemas, type CommunityControlAction } from './control-community.js';

const empty = z.strictObject({});
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const token = z.string().min(1).max(16_384);
const nodeEndpoint = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash;
  });
const inputs = {
  ...communityControlSchemas,
  'status.read': empty,
  'settings.read': empty,
  'settings.write': z.strictObject({ revision, config: dshCommonsConfigSchema }),
  'node.connect': z.strictObject({
    revision,
    endpoint: nodeEndpoint,
    keyFile: z.string().max(4096).refine(isAbsolute),
    alias: z
      .string()
      .regex(/^[a-z][a-z0-9-]{0,15}$/)
      .default('local'),
  }),
  'admin-token.set': z.strictObject({ value: token.optional() }),
  'admin-token.clear': empty,
  'package.bootstrap': communityControlSchemas['site.forget'].extend({
    title: communityNameSchema,
  }),
  diagnostics: empty,
};

type Action = keyof typeof inputs;
type Caller = 'agent' | 'panel' | 'local';
type Input<A extends Action> = z.output<(typeof inputs)[A]>;
type Failure = { state: 'failed'; error: PluginErrorBody['error'] };
type Result = { state: 'succeeded'; result: unknown } | Failure;
type Operation = {
  id: string;
  action: Action;
  state: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  createdAt: string;
  expiresAt: string;
  target?: string;
  revision?: string;
  current?: unknown;
  proposed?: unknown;
  requiresSecret?: boolean;
  result?: unknown;
  error?: Failure['error'];
};

const actions = Object.keys(inputs) as [Action, ...Action[]];
const readActions = new Set<Action>([
  'status.read',
  'settings.read',
  'site.list',
  'community.status',
  'diagnostics',
]);
const header = {
  action: z.enum(actions),
  input: z.unknown().optional(),
  operationId: z.uuid().optional(),
};
const uiRequest = z.strictObject(header);
const localRequest = z.strictObject({ ...header, confirm: z.boolean().optional() });
const decisionSchema = z.strictObject({
  id: z.uuid(),
  decision: z.enum(['confirm', 'cancel']),
  secret: token.optional(),
});
type Request = z.output<typeof localRequest>;
type Settings = {
  config: Input<'settings.write'>['config'];
  revision: string;
  writable: boolean;
  invalid?: boolean;
};

export interface ControlHost {
  settings(): Settings;
  saveSettings(input: Input<'settings.write'>): Promise<unknown>;
  connect(input: Input<'node.connect'>, signal?: AbortSignal): Promise<unknown>;
  status(): Promise<unknown>;
  credentialStatus(): Promise<unknown>;
  setCredential(input: { value: string } | { clear: true }): Promise<unknown>;
  bootstrapTarget(origin: string, signal?: AbortSignal): Promise<{ id: string; name: string }>;
  bootstrap(
    input: Input<'package.bootstrap'>,
    id: string,
    signal?: AbortSignal,
    expectedOwner?: string,
  ): Promise<unknown>;
  diagnostics(): unknown;
  community(
    action: CommunityControlAction,
    input: unknown,
    context: { mode: 'ui' | 'headless'; operationId?: string; signal?: AbortSignal },
  ): Promise<unknown>;
}

type AuditEntry = {
  at: string;
  caller: Caller;
  action?: Action;
  id?: string;
  target?: string;
  revision?: string;
  state: Operation['state'];
  code?: string;
};
type Queued = { card: Operation; fingerprint: string; request?: Request; expectedOwner?: string };
type Replay = { fingerprint: string; promise?: Promise<Result> };
const LIMIT = 64;
const TTL = 10 * 60_000;

const auditSchema = z
  .array(
    z.strictObject({
      at: z.iso.datetime(),
      caller: z.enum(['agent', 'panel', 'local']),
      action: z.enum(actions).optional(),
      id: z.uuid().optional(),
      target: z.string().max(2048).optional(),
      revision: revision.optional(),
      state: z.enum(['pending', 'running', 'succeeded', 'failed', 'cancelled']),
      code: z.string().max(100).optional(),
    }),
  )
  .max(LIMIT);

class ProfileControl {
  readonly secret = randomBytes(32);
  readonly queue = new Map<string, Queued>();
  readonly replays = new Map<string, Replay>();
  readonly running = new Set<string>();
  private audit: AuditEntry[] = [];
  private journal: Promise<void>;
  private durable = false;

  constructor(private readonly file?: string) {
    this.journal = this.load();
  }

  private async load(): Promise<void> {
    if (!this.file) return;
    try {
      const raw = await readFile(this.file, 'utf8');
      if (raw.length <= 512_000) this.audit = auditSchema.parse(JSON.parse(raw));
      this.durable = true;
    } catch (error) {
      this.durable = (error as NodeJS.ErrnoException).code === 'ENOENT';
    }
  }

  record(entry: Omit<AuditEntry, 'at'>): Promise<void> {
    this.journal = this.journal.then(async () => {
      this.audit = [...this.audit.slice(1 - LIMIT), { ...entry, at: new Date().toISOString() }];
      if (!this.file) return;
      const temp = `${this.file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, JSON.stringify(this.audit), { flag: 'wx', mode: 0o600 });
        await rename(temp, this.file);
        this.durable = true;
      } catch {
        this.durable = false;
      } finally {
        await unlink(temp).catch(() => undefined);
      }
    });
    return this.journal;
  }

  async recent() {
    await this.journal;
    return { persistent: this.durable, entries: [...this.audit].reverse() };
  }

  cards(): Operation[] {
    const now = Date.now();
    for (const [id, item] of this.queue) {
      if (item.card.state !== 'running' && Date.parse(item.card.expiresAt) <= now)
        this.queue.delete(id);
    }
    return Array.from(this.queue.values(), (item) => item.card).reverse();
  }
}

// A Loader edit can replace the plugin fiber before the original call returns.
// Keep only profile-scoped control metadata so the replacement can read its receipt.
const profiles = new Map<string, ProfileControl>();
function profileControl(profile: unknown): ProfileControl {
  const dir = z.object({ dir: z.string() }).safeParse(profile).data?.dir;
  if (!dir || !isAbsolute(dir)) return new ProfileControl();
  const file = join(dir, 'dsh-commons-control-audit.json');
  let state = profiles.get(file);
  if (!state) {
    state = new ProfileControl(file);
    profiles.set(file, state);
  }
  return state;
}

const notices = {
  BAD_REQUEST:
    'The Commons control request is invalid. Check the action and its input and submit it again.',
  CATALOG_SIGNATURE_INVALID:
    'The responding node does not match the selected key. Check the node address and signing key with its administrator.',
  COMMONS_PLUGIN_KEY_UNAVAILABLE:
    'Commons could not load the node signing key. Check that the selected file is readable and contains the node’s Ed25519 key.',
  COMMONS_PLUGIN_SETTINGS_CONFLICT:
    'Commons settings changed after this request was prepared. Read the current settings and submit a new request.',
  COMMONS_PLUGIN_SETTINGS_UNAVAILABLE:
    'This profile could not save Commons settings. Ask its DSH administrator to check the configuration entry and permissions.',
  COMMONS_PLUGIN_CONFIG_INVALID:
    'Commons could not use this configuration. Check the node, identity and credential settings in the plugin panel.',
  COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE:
    'DSH could not update its credential store. Ask the profile administrator to check whether the store is writable.',
  COMMONS_PLUGIN_ADMIN_DISABLED:
    'Node management is unavailable. Enable node management and configure its credential in Commons settings.',
  COMMONS_PLUGIN_NOT_CONFIGURED:
    'The local node has no working configuration. Set its address and signing key in Commons settings.',
  FORBIDDEN:
    'This operation needs the DSH owner. Open the Commons control panel in your owner session.',
  UNAUTHENTICATED:
    'The node did not accept its management credential. Ask the node administrator to check the credential and save it again.',
  IDEMPOTENCY_CONFLICT:
    'This operation ID is already bound to different input. Reuse the original input or choose a new operation ID.',
  PEER_UNREACHABLE:
    'The node did not respond. Check its address and ask its administrator to check that it is running.',
  IM_COMMUNITY_OFFLINE:
    'The community site did not respond. Check its address and ask the site owner to check that it is running.',
  IM_COMMUNITY_SIGN_IN_REQUIRED:
    'There is no valid session for this community site. Sign in again from the Commons accounts page.',
  IM_COMMUNITY_UNVERIFIED:
    'Commons could not verify the community site. Confirm its address with the site owner.',
  IM_OPERATOR_REQUIRED:
    'This action needs community operator access. Verify it with your passkey and ask the package owner to check your permissions.',
  IM_FORBIDDEN:
    'The community site denied this action. Ask the package owner to check your assigned permissions.',
  IM_AUTH_PENDING:
    'Site verification is pending. Finish it on the site’s verification page and check again.',
  IM_AUTH_EXPIRED: 'The site verification request expired. Start a new request from Commons.',
  IM_NOT_FOUND:
    'The community resource is unavailable. Refresh its site and check the selected resource.',
  IM_CONFLICT:
    'The community action conflicts with its current state. Refresh the site and review the target before retrying.',
  IM_FEATURE_UNAVAILABLE:
    'This Commons profile or site does not support the operation. Check the site connection and plugin configuration.',
  IM_BACKEND_UNAVAILABLE:
    'A Commons dependency did not respond. Check the node and site status before retrying with the same operation ID.',
  NOT_FOUND:
    'The Commons operation expired or was removed. Prepare a new operation in the control panel.',
  INVOCATION_RATE_LIMITED:
    'Too many Commons control operations are active. Resolve pending operations before starting another.',
  PROVIDER_CANCELLED:
    'The Commons control call ended before completion. Check its receipt before retrying.',
} satisfies Record<string, string>;

function safeFailure(error: unknown): Failure {
  if (error instanceof z.ZodError)
    return {
      state: 'failed',
      error: {
        code: 'BAD_REQUEST',
        message: notices.BAD_REQUEST,
        details: {
          issues: error.issues.map(({ code, path }) => ({
            code,
            path: path
              .filter(
                (part) =>
                  typeof part === 'number' ||
                  (typeof part === 'string' && /^[a-z][\w-]{0,48}$/i.test(part)),
              )
              .join('.'),
          })),
        },
      },
    };
  const { code } = normalizePluginError(error).body.error;
  return {
    state: 'failed',
    error: {
      code,
      message:
        (notices as Record<string, string>)[code] ??
        'Commons could not complete the operation. Check its configuration and diagnostic status before retrying.',
    },
  };
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function safeUrl(value: string): string {
  const url = URL.parse(value);
  return url ? url.origin + url.pathname : '';
}

function safeSettings(settings: Settings): Settings {
  const { config } = settings;
  return {
    ...settings,
    config: {
      ...config,
      ...(config.node ? { node: { ...config.node, endpoint: safeUrl(config.node.endpoint) } } : {}),
      peers: config.peers.map((peer) => ({ ...peer, endpoint: safeUrl(peer.endpoint) })),
      community: {
        ...config.community,
        recommendedSources: config.community.recommendedSources.map(safeUrl),
      },
    },
  };
}

function preserveUrl(proposed: string, current?: string): string {
  return current && proposed === safeUrl(current) ? current : proposed;
}

function preserveSettingsUrls(
  config: Settings['config'],
  previous: Settings['config'],
): Settings['config'] {
  const result = {
    ...config,
    peers: config.peers.map((peer) => ({
      ...peer,
      endpoint: preserveUrl(
        peer.endpoint,
        previous.peers.find((entry) => entry.alias === peer.alias)?.endpoint,
      ),
    })),
    community: {
      ...config.community,
      recommendedSources: config.community.recommendedSources.map((source, index) => {
        const atIndex = previous.community.recommendedSources[index];
        if (atIndex && safeUrl(atIndex) === source) return atIndex;
        const matching = previous.community.recommendedSources.filter(
          (entry) => safeUrl(entry) === source,
        );
        return matching.length === 1 ? (matching[0] ?? source) : source;
      }),
    },
  };
  if (config.node)
    result.node = {
      ...config.node,
      endpoint: preserveUrl(config.node.endpoint, previous.node?.endpoint),
    };
  return result;
}

function targetFor(action: Action, input: unknown, settings: Settings): string | undefined {
  const { origin, endpoint, config } = object(input);
  for (const candidate of [origin, endpoint, object(object(config).node).endpoint])
    if (typeof candidate === 'string') return URL.parse(candidate)?.origin;
  if (action.startsWith('admin-token.') && settings.config.node)
    return URL.parse(settings.config.node.endpoint)?.origin;
  return undefined;
}

function retryable(request: Request, result: Result): boolean {
  const state = result.state === 'succeeded' ? object(result.result).state : undefined;
  return (
    state === 'pending' ||
    (state === 'verification-required' &&
      ['sign-in.complete', 'operator.step-up'].includes(request.action)) ||
    (result.state === 'failed' &&
      [
        'IM_AUTH_PENDING',
        'IM_BACKEND_UNAVAILABLE',
        'PEER_UNREACHABLE',
        'IM_COMMUNITY_OFFLINE',
      ].includes(result.error.code) &&
      ['community.seed', 'package.bootstrap', 'sign-in.complete'].includes(request.action))
  );
}

export class CommonsControl {
  private readonly state: ProfileControl;

  constructor(
    profile: unknown,
    private readonly host: ControlHost,
  ) {
    this.state = profileControl(profile);
  }

  list() {
    return { operations: this.state.cards() };
  }

  private key(request: Request): string {
    return createHmac('sha256', this.state.secret)
      .update(JSON.stringify([request.action, request.input]))
      .digest('hex');
  }

  private readRequest(raw: unknown, caller: Caller): Request {
    const body = (caller === 'local' ? localRequest : uiRequest).parse(raw);
    const input = inputs[body.action].parse(body.input ?? {});
    if (body.action === 'admin-token.set') {
      const { value } = inputs['admin-token.set'].parse(input);
      if ((caller === 'local') !== (value !== undefined))
        throw new DshError(
          'BAD_REQUEST',
          'The token must be provided through the appropriate owner input.',
        );
    }
    return { ...body, input };
  }

  async dispatchUi(raw: unknown, caller: 'agent' | 'panel', signal?: AbortSignal) {
    let request: Request | undefined;
    try {
      request = this.readRequest(raw, caller);
      if (readActions.has(request.action)) return this.run(request, caller, 'ui', signal);
      if (signal?.aborted) throw new DshError('PROVIDER_CANCELLED', 'Control request cancelled.');
      const account =
        request.action === 'package.bootstrap'
          ? await this.host.bootstrapTarget(
              (request.input as Input<'package.bootstrap'>).origin,
              signal,
            )
          : undefined;
      const id = request.operationId ?? randomUUID();
      this.state.cards();
      const fingerprint = this.key(request);
      if (this.state.replays.has(id))
        throw new DshError(
          'IDEMPOTENCY_CONFLICT',
          'This operation ID already belongs to a local request.',
        );
      const existing = this.state.queue.get(id);
      if (existing && existing.fingerprint !== fingerprint)
        throw new DshError('IDEMPOTENCY_CONFLICT', 'The operation ID is already in use.');
      if (existing) return { state: 'pending-confirmation', id };
      if (this.state.queue.size >= LIMIT)
        throw new DshError('INVOCATION_RATE_LIMITED', 'The control queue is full.');
      const settings = this.host.settings();
      const card: Operation = {
        id,
        action: request.action,
        state: 'pending',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + TTL).toISOString(),
        target: targetFor(request.action, request.input, settings),
        revision: settings.revision,
        ...this.preview(request, settings),
        ...(account ? { current: { account } } : {}),
      };
      this.state.queue.set(id, {
        card,
        request: { ...request, operationId: id },
        fingerprint,
        expectedOwner: account?.id,
      });
      await this.state.record({
        caller,
        action: card.action,
        id,
        target: card.target,
        revision: card.revision,
        state: 'pending',
      });
      return { state: 'pending-confirmation', id };
    } catch (error) {
      return this.reject(caller, request, error);
    }
  }

  private preview(request: Request, settings: Settings): Partial<Operation> {
    switch (request.action) {
      case 'settings.write': {
        const { config } = request.input as Input<'settings.write'>;
        const current = safeSettings(settings).config;
        const proposed = safeSettings({ ...settings, config }).config;
        const keys = [
          ...new Set([...Object.keys(current), ...Object.keys(proposed)]),
        ] as (keyof typeof proposed)[];
        const changed = keys.filter(
          (key) => !Object.is(JSON.stringify(current[key]), JSON.stringify(proposed[key])),
        );
        return {
          current: Object.fromEntries(changed.map((key) => [key, current[key]])),
          proposed: Object.fromEntries(changed.map((key) => [key, proposed[key]])),
        };
      }
      case 'node.connect': {
        const { endpoint, alias, keyFile } = request.input as Input<'node.connect'>;
        return {
          current: safeSettings(settings).config.node,
          proposed: { endpoint, alias, keyFile },
        };
      }
      case 'admin-token.set':
        return { requiresSecret: true };
      default: {
        // The card identifies resources and titles without copying message text or credentials.
        const { packageId, communityTitle, roomTitle, title } = object(request.input);
        const fields = Object.entries({ packageId, communityTitle, roomTitle, title }).filter(
          ([, value]) => value !== undefined,
        );
        return fields.length ? { proposed: Object.fromEntries(fields) } : {};
      }
    }
  }

  async decide(raw: unknown, signal?: AbortSignal) {
    const parsed = decisionSchema.safeParse(raw);
    if (!parsed.success) return this.reject('panel', undefined, parsed.error);
    const { id, decision, secret } = parsed.data;
    this.state.cards();
    const item = this.state.queue.get(id);
    if (!item)
      return this.reject(
        'panel',
        undefined,
        new DshError('NOT_FOUND', 'Unknown control operation.'),
      );
    const { card, request } = item;
    if (!request || card.state !== 'pending') return { operation: card };
    if (decision === 'cancel') {
      item.request = undefined;
      card.state = 'cancelled';
      await this.state.record({
        caller: 'panel',
        id,
        action: card.action,
        target: card.target,
        revision: card.revision,
        state: 'cancelled',
      });
      return { operation: card };
    }
    if ((secret !== undefined) !== (card.requiresSecret === true))
      return this.reject(
        'panel',
        request,
        new DshError('BAD_REQUEST', 'The operation has an unexpected credential input.'),
      );
    if (signal?.aborted)
      return this.reject(
        'panel',
        request,
        new DshError('PROVIDER_CANCELLED', 'Control request cancelled.'),
      );
    card.state = 'running';
    item.request = undefined;
    const prepared = secret === undefined ? request : { ...request, input: { value: secret } };
    const outcome =
      this.host.settings().revision !== card.revision
        ? await this.reject(
            'panel',
            request,
            new CommonsPluginError(
              'COMMONS_PLUGIN_SETTINGS_CONFLICT',
              notices.COMMONS_PLUGIN_SETTINGS_CONFLICT,
            ),
          )
        : await this.run(prepared, 'panel', 'ui', undefined, item.expectedOwner);
    delete card.error;
    delete card.result;
    Object.assign(card, outcome);
    if (retryable(request, outcome)) {
      card.state = 'pending';
      item.request = request;
    }
    return { operation: card };
  }

  async dispatchHeadless(raw: unknown, signal?: AbortSignal): Promise<Result> {
    let request: Request | undefined;
    try {
      request = this.readRequest(raw, 'local');
      if (readActions.has(request.action)) return this.run(request, 'local', 'headless', signal);
      if (request.action === 'operator.step-up')
        return this.run(request, 'local', 'headless', signal);
      const id = request.operationId;
      const signIn = request.action === 'sign-in.start' || request.action === 'sign-in.complete';
      if (!id || (!signIn && request.confirm !== true))
        throw new DshError('BAD_REQUEST', 'Supply a UUID operation ID and explicit confirmation.');
      const fingerprint = this.key(request);
      this.state.cards();
      const panel = this.state.queue.get(id);
      if (panel?.fingerprint === fingerprint && panel.card.state === 'succeeded')
        return { state: 'succeeded', result: panel.card.result };
      if (panel)
        throw new DshError(
          'IDEMPOTENCY_CONFLICT',
          'This operation ID already belongs to a panel request.',
        );
      const current = this.state.replays.get(id);
      if (current) {
        if (current.fingerprint !== fingerprint)
          throw new DshError('IDEMPOTENCY_CONFLICT', 'The operation ID is already in use.');
        if (current.promise) return current.promise;
      }
      if (this.state.running.size >= LIMIT)
        throw new DshError('INVOCATION_RATE_LIMITED', 'The control queue is full.');
      for (const key of this.state.replays.keys()) {
        if (this.state.replays.size < LIMIT) break;
        if (!this.state.running.has(key)) this.state.replays.delete(key);
      }
      const operation = request;
      this.state.running.add(id);
      const promise = this.run(operation, 'local', 'headless', signal).then((result) => {
        this.state.running.delete(id);
        if (retryable(operation, result)) this.state.replays.set(id, { fingerprint });
        return result;
      });
      this.state.replays.set(id, { fingerprint, promise });
      return promise;
    } catch (error) {
      return this.reject('local', request, error);
    }
  }

  private async reject(
    caller: Caller,
    request: Request | undefined,
    error: unknown,
  ): Promise<Failure> {
    const result = safeFailure(error);
    await this.state.record({
      caller,
      action: request?.action,
      id: request?.operationId,
      state: 'failed',
      code: result.error.code,
    });
    return result;
  }

  private async run(
    request: Request,
    caller: Caller,
    mode: 'ui' | 'headless',
    signal?: AbortSignal,
    expectedOwner?: string,
  ): Promise<Result> {
    const settings = this.host.settings();
    let result: Result;
    try {
      if (signal?.aborted) throw new DshError('PROVIDER_CANCELLED', 'Control request cancelled.');
      const value = await this.execute(request, mode, signal, expectedOwner);
      result = { state: 'succeeded', result: value };
    } catch (error) {
      result = safeFailure(error);
    }
    await this.state.record({
      caller,
      action: request.action,
      id: request.operationId,
      target: targetFor(request.action, request.input, settings),
      revision: settings.revision,
      state: result.state,
      ...(result.state === 'failed' ? { code: result.error.code } : {}),
    });
    return result;
  }

  private async execute(
    request: Request,
    mode: 'ui' | 'headless',
    signal?: AbortSignal,
    expectedOwner?: string,
  ): Promise<unknown> {
    const { action, input, operationId } = request;
    switch (action) {
      case 'status.read':
        return {
          node: await this.host.status(),
          credential: await this.host.credentialStatus(),
          community: await this.host
            .community('site.list', {}, { mode, signal })
            .catch(() => undefined),
        };
      case 'settings.read':
        return safeSettings(this.host.settings());
      case 'settings.write': {
        const write = input as Input<'settings.write'>;
        await this.host.saveSettings({
          ...write,
          config: preserveSettingsUrls(write.config, this.host.settings().config),
        });
        return safeSettings(this.host.settings());
      }
      case 'node.connect':
        return this.host.connect(input as Input<'node.connect'>, signal);
      case 'admin-token.set':
        await this.requireWritableCredentialStore();
        return this.host.setCredential({ value: (input as { value: string }).value });
      case 'admin-token.clear':
        await this.requireWritableCredentialStore();
        return this.host.setCredential({ clear: true });
      case 'package.bootstrap':
        if (!operationId) throw new DshError('BAD_REQUEST', 'An operation ID is required.');
        return this.host.bootstrap(
          input as Input<'package.bootstrap'>,
          operationId,
          signal,
          expectedOwner,
        );
      case 'diagnostics':
        return { host: this.host.diagnostics(), audit: await this.state.recent() };
      default:
        return this.host.community(action, input, { mode, operationId, signal });
    }
  }

  private async requireWritableCredentialStore() {
    if (object(await this.host.credentialStatus()).writable !== true) {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        notices.COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE,
      );
    }
  }
}

type SessionLog = { seq: number; eventAt(seq: number): unknown };

/** DSH puts the authenticated RPC principal on durable user messages in the active turn. */
export function isOwnerControlTurn(execution: unknown): boolean {
  const session = object(object(object(execution).agent).session) as Partial<SessionLog>;
  const end = session.seq;
  if (
    typeof end !== 'number' ||
    !Number.isSafeInteger(end) ||
    typeof session.eventAt !== 'function'
  )
    return false;
  let direct = false;
  for (let i = end - 1; i >= Math.max(0, end - 4096); i--) {
    const event = object(session.eventAt(i));
    if (event.type === 'turn/start') return direct;
    if (event.type === 'turn/end') return false;
    if (event.type !== 'user/message') continue;
    const source = object(object(event.data).source);
    if (source.principal !== undefined && object(source.principal).kind !== 'owner') return false;
    if (source.kind === 'user' || source.kind === 'user-rpc') direct = true;
  }
  return false;
}

export function createControlTool(control: CommonsControl): ToolDefinitionLike {
  return {
    name: 'commons_control',
    description:
      'Read Commons status, settings and community sites, or prepare an action for the DSH owner to confirm in My profile → Commons → AI control. Do not ask for credentials or put them in this tool. Use settings.read to get the current revision before proposing a change. sign-in.start and operator.step-up hand off passkey verification to the owner.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: { type: 'string', enum: actions },
        input: {
          type: 'object',
          additionalProperties: true,
          description:
            'Action input. Node connection takes revision, endpoint, keyFile and optional alias. Settings writes take revision and config. Site operations take origin. See the Commons control panel for confirmation.',
        },
        operationId: {
          type: 'string',
          description: 'Optional UUID to reuse when preparing the same action.',
        },
      },
    },
    output: { schema: {}, render: (_, result) => [{ type: 'text', text: JSON.stringify(result) }] },
    async execute(args, execution) {
      if (!isOwnerControlTurn(execution))
        return safeFailure(new DshError('FORBIDDEN', 'Owner turn required for Commons control.'));
      // Match the JSON transport projection before DSH validates its canonical result.
      return JSON.parse(
        JSON.stringify(await control.dispatchUi(args, 'agent', execution.signal)),
      ) as unknown;
    },
  };
}
