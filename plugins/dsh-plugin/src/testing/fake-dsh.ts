/**
 * Minimal in-process fake of the DSH Host plugin context.
 *
 * The e2e suite exercises the real plugin against two real Commons nodes over
 * real HTTP; only the DSH runtime itself is faked here. This fake records every
 * observable effect of `apply` (global and agent-scoped tool registrations,
 * lifecycle listeners, effects, `/api` routes and credential reads) so tests
 * can assert release semantics without a running DSH installation.
 */
import type {
  AgentLike,
  ConnectionLike,
  CredentialStoreLike,
  FetchRouteLike,
  LoggerLike,
  PluginContextLike,
  ToolDefinitionLike,
  ToolRegistryLike,
} from '@dsh-commons/dsh-adapter';

export type FakeLogLevel = 'info' | 'warn' | 'error';

export interface FakeLogEntry {
  readonly level: FakeLogLevel;
  readonly message: string;
}

/** One recorded tool registration, global or scoped to an agent session. */
export interface FakeToolRegistration {
  readonly scope: string;
  readonly name: string;
  readonly definition: ToolDefinitionLike;
  disposed: boolean;
  dispose(): void;
}

/** In-memory credential store matching the DSH credential service face. */
export class FakeCredentialStore implements CredentialStoreLike {
  readonly values = new Map<string, string>();

  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.values.set(key, value);
  }

  async resolve(ref: unknown): Promise<{ value: string } | undefined> {
    const value = this.values.get(this.nameOf(ref));
    return value === undefined || value.length === 0 ? undefined : { value };
  }

  async set(ref: unknown, value: string): Promise<void> {
    if (value.length === 0) throw new Error('empty credential values are not writable');
    this.values.set(this.nameOf(ref), value);
  }

  async unset(ref: unknown): Promise<void> {
    this.values.delete(this.nameOf(ref));
  }

  async describe(ref: unknown): Promise<{
    configured: boolean;
    source?: string;
    writable: boolean;
  }> {
    const configured = (this.values.get(this.nameOf(ref)) ?? '').length > 0;
    return {
      configured,
      ...(configured ? { source: 'credential' } : {}),
      writable: true,
    };
  }

  private nameOf(ref: unknown): string {
    return typeof ref === 'string' ? ref : String(ref);
  }
}

/** Fake agent: the session id plus its own scoped tool registry. */
export class FakeAgent implements AgentLike {
  readonly tools = new Map<string, FakeToolRegistration>();
  ctx: AgentLike['ctx'] = {
    tools: {
      register: () => () => undefined,
    },
  };

  constructor(readonly id: string) {}

  disposeTools(): void {
    for (const record of this.tools.values()) record.dispose();
    this.tools.clear();
  }
}

export interface FakeDshOptions {
  /** Whether the host exposes `ctx.connection` (the Web bridge). Default true. */
  readonly connection?: boolean;
  /** Credential service; `false` models a profile without one. */
  readonly credentials?: FakeCredentialStore | false;
  readonly profileDir?: string;
  readonly agentServices?: boolean;
}

interface FakeEffect {
  readonly label: string;
  active: boolean;
  dispose: () => void;
}

interface FakeRouteEntry {
  readonly route: FetchRouteLike;
  disposed: boolean;
}

type FakeAgentListener = (payload: { agent: AgentLike }) => void;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Poll until the predicate returns a defined value; throws after the timeout. */
export async function waitForCondition<T>(
  predicate: () => T | undefined | false,
  description = 'condition',
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = predicate();
    if (value !== undefined && value !== false) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Fake DSH Host context: records registrations and can drive lifecycle events. */
export class FakeDsh {
  readonly logs: FakeLogEntry[] = [];
  readonly globalTools = new Map<string, FakeToolRegistration>();
  readonly agents = new Map<string, FakeAgent>();
  readonly toolRegistrations: FakeToolRegistration[] = [];
  readonly routes = new Map<string, FakeRouteEntry>();
  readonly effects: FakeEffect[] = [];
  readonly injections: string[][] = [];
  readonly credentials: FakeCredentialStore | undefined;
  readonly connection: ConnectionLike | undefined;
  readonly ctx: PluginContextLike;

  disposed = false;

  private readonly listeners = new Map<
    'agent/created' | 'agent/disposed',
    Set<FakeAgentListener>
  >();
  private readonly agentServices: boolean;

  constructor(options: FakeDshOptions = {}) {
    this.agentServices = options.agentServices !== false;
    this.credentials =
      options.credentials === false
        ? undefined
        : (options.credentials ?? new FakeCredentialStore());
    this.connection = options.connection === false ? undefined : this.createConnection();

    const logger: LoggerLike = {
      info: (message) => this.log('info', message),
      warn: (message) => this.log('warn', message),
      error: (message) => this.log('error', message),
    };

    this.ctx = {
      tools: {
        register: (definition) => this.registerTool(this.globalTools, 'global', definition),
      },
      agents: {
        get: (id) => this.agents.get(id),
      },
      on: (event, listener) => this.onEvent(event, listener),
      effect: (callback, label) => this.addEffect(callback, label),
      inject: (deps, callback) => this.inject(deps, callback),
      get: (service) =>
        service === 'profileContext' && options.profileDir
          ? { dir: options.profileDir }
          : this.service(service),
      logger,
    };
  }

  log(level: FakeLogLevel, message: string): void {
    this.logs.push({ level, message });
  }

  /** Build a live agent; the plugin only sees it after `emitCreated`. */
  createAgent(sessionId: string): FakeAgent {
    if (this.agents.has(sessionId)) throw new Error(`agent "${sessionId}" already exists`);
    const agent = new FakeAgent(sessionId);
    const registry: ToolRegistryLike = {
      register: (definition) => this.registerTool(agent.tools, sessionId, definition),
    };
    agent.ctx = { tools: registry };
    this.agents.set(sessionId, agent);
    return agent;
  }

  agent(sessionId: string): FakeAgent | undefined {
    return this.agents.get(sessionId);
  }

  emitCreated(sessionId: string): void {
    const agent = this.agents.get(sessionId);
    if (agent === undefined) throw new Error(`no agent "${sessionId}" to announce`);
    this.emit('agent/created', { agent });
  }

  emitDisposed(sessionId: string): void {
    const agent = this.agents.get(sessionId);
    if (agent === undefined) throw new Error(`no agent "${sessionId}" to dispose`);
    this.emit('agent/disposed', { agent });
    agent.disposeTools();
    this.agents.delete(sessionId);
  }

  /** Emit a lifecycle event to the listeners registered through `ctx.on`. */
  emit(event: 'agent/created' | 'agent/disposed', payload: { agent: AgentLike }): void {
    const listeners = this.listeners.get(event);
    if (listeners === undefined) return;
    for (const listener of listeners) listener(payload);
  }

  hasRoute(path: string): boolean {
    return this.routes.has(path);
  }

  /** Call one recorded Fetch route with a JSON body, like the `/api` bridge would. */
  async callRoute(
    path: string,
    init: {
      method?: 'GET' | 'POST' | 'PUT';
      body?: unknown;
      rawBody?: BodyInit;
      headers?: HeadersInit;
    } = {},
  ): Promise<Response> {
    const method = init.method ?? 'GET';
    const entry = this.routes.get(new URL(path, 'http://localhost').pathname);
    if (entry === undefined || !entry.route.methods.includes(method)) {
      return new Response(
        JSON.stringify({ error: { code: 'NOT_FOUND', message: `no ${method} route for ${path}` } }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      );
    }
    const headers = new Headers(init.headers);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    const body = init.rawBody ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
    const request = new Request(`http://localhost${path}`, {
      method,
      ...(body === undefined ? {} : { body }),
      headers,
    });
    return entry.route.fetch(request);
  }

  /** Call one recorded route and decode the JSON response. */
  async callJson<T = unknown>(
    path: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; rawBody?: string } = {},
  ): Promise<{ status: number; body: T }> {
    const response = await this.callRoute(path, init);
    const text = await response.text();
    return {
      status: response.status,
      body: (text.length === 0 ? undefined : JSON.parse(text)) as T,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    while (this.effects.length > 0) {
      const effect = this.effects.pop();
      if (effect === undefined || !effect.active) continue;
      effect.active = false;
      try {
        effect.dispose();
      } catch (error) {
        this.log(
          'warn',
          `fake-dsh: effect "${effect.label}" failed to dispose: ${messageOf(error)}`,
        );
      }
    }
    for (const agent of this.agents.values()) agent.disposeTools();
    this.agents.clear();
    this.listeners.clear();
  }

  private service(name: string): unknown {
    if (this.agentServices && (name === 'tools' || name === 'agents')) return this.ctx[name];
    if (name === 'connection') return this.connection;
    if (name === 'credentials') return this.credentials;
    return undefined;
  }

  private createConnection(): ConnectionLike {
    return {
      fetch: {
        register: (route: FetchRouteLike) => {
          if (this.routes.has(route.path)) {
            throw new Error(`route "${route.path}" is already registered`);
          }
          this.routes.set(route.path, { route, disposed: false });
          return async () => {
            const entry = this.routes.get(route.path);
            if (entry !== undefined) {
              entry.disposed = true;
              this.routes.delete(route.path);
            }
          };
        },
      },
    };
  }

  private registerTool(
    registry: Map<string, FakeToolRegistration>,
    scope: string,
    definition: ToolDefinitionLike,
  ): () => void {
    if (registry.has(definition.name)) {
      throw new Error(`tool "${definition.name}" is already registered in scope "${scope}"`);
    }
    const record: FakeToolRegistration = {
      scope,
      name: definition.name,
      definition,
      disposed: false,
      dispose: () => {
        if (record.disposed) return;
        record.disposed = true;
        registry.delete(definition.name);
      },
    };
    registry.set(definition.name, record);
    this.toolRegistrations.push(record);
    return () => record.dispose();
  }

  private onEvent(
    event: 'agent/created' | 'agent/disposed',
    listener: FakeAgentListener,
  ): () => void {
    const set = this.listeners.get(event) ?? new Set<FakeAgentListener>();
    set.add(listener);
    this.listeners.set(event, set);
    return () => {
      set.delete(listener);
    };
  }

  private addEffect(callback: () => void | (() => void), label?: string): () => void {
    const result = callback();
    const effect: FakeEffect = {
      label: label ?? 'effect',
      active: true,
      dispose: typeof result === 'function' ? result : () => undefined,
    };
    this.effects.push(effect);
    return () => {
      if (!effect.active) return;
      effect.active = false;
      const index = this.effects.indexOf(effect);
      if (index >= 0) this.effects.splice(index, 1);
      effect.dispose();
    };
  }

  private inject(
    deps: readonly string[],
    callback: (ctx: PluginContextLike) => void,
  ): { dispose(): void } {
    this.injections.push([...deps]);
    if (deps.every((dep) => this.service(dep) !== undefined)) callback(this.ctx);
    return { dispose: () => undefined };
  }
}
