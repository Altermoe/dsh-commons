/**
 * Structural subset of the DSH plugin API used by the adapter.
 *
 * The plugin targets the documented DSH extension surface without importing
 * any `@deepseek-ai/*` package: the shipped host packages are a versioned
 * external dependency, and keeping these declarations local makes the adapter
 * buildable and testable in this repository. Runtime behavior is verified
 * against a live harness; see `docs/reference/compatibility.md`.
 */

/** One text block the model reads back as tool output. */
export interface ToolTextBlock {
  readonly type: 'text';
  readonly text: string;
}

/** Tool result content accepted by the model-facing result pipeline. */
export type ToolContent = readonly ToolTextBlock[];

/** Execution context handed to a tool body. */
export interface ToolRunContextLike {
  /** Cooperative cancellation signal owned by the caller. */
  readonly signal: AbortSignal;
}

/** Canonical output declaration and model-facing projection. */
export interface ToolOutputLike {
  /** Supported JSON Schema for the canonical value; `{}` accepts any JSON. */
  readonly schema: Record<string, unknown>;
  /** Pure projection from validated arguments and canonical value to content. */
  render(args: unknown, value: unknown): ToolContent;
}

/** One model-facing tool definition. */
export interface ToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  /** Raw JSON Schema declaration accepted by DSH without extra validation. */
  readonly parameters: Record<string, unknown>;
  readonly output: ToolOutputLike;
  execute(args: Record<string, unknown>, exec: ToolRunContextLike): Promise<unknown>;
}

/** Registry surface for the calling scope. */
export interface ToolRegistryLike {
  register(definition: ToolDefinitionLike): () => void;
}

/** Live agent surface needed for session-scoped tool registration. */
export interface AgentLike {
  /** Session id of the agent. */
  readonly id: string;
  /** Agent-owned context; registrations unwind with the agent. */
  readonly ctx: {
    readonly tools: ToolRegistryLike;
  };
}

/** Minimal logger face; DSH exposes a logger with these methods. */
export interface LoggerLike {
  info?(message: string): void;
  warn?(message: string): void;
  error?(message: string): void;
}

/** Injection handle returned by `ctx.inject`. */
export interface InjectionLike {
  dispose(): void;
}

/** Host plugin context surface used by this plugin. */
export interface PluginContextLike {
  readonly fiber?: { readonly entry?: { readonly options: { readonly config?: unknown } } };
  readonly tools: ToolRegistryLike;
  readonly agents: {
    get(id: string): AgentLike | undefined;
  };
  on(
    event: 'agent/created' | 'agent/disposed',
    listener: (payload: { agent: AgentLike }) => void,
  ): () => void;
  effect(callback: () => void | (() => void), label?: string): () => void;
  inject(deps: readonly string[], callback: (ctx: PluginContextLike) => void): InjectionLike;
  get(name: string): unknown;
  readonly logger?: LoggerLike;
}

/** Exact Fetch route registered on the shared `/api` bridge. */
export interface FetchRouteLike {
  /** Absolute path below `/api`. */
  readonly path: string;
  readonly methods: readonly string[];
  readonly requestBody: 'buffered';
  fetch(request: Request): Promise<Response>;
}

/** Browser connection facade that owns exact Fetch routes. */
export interface ConnectionLike {
  readonly fetch: {
    register(route: FetchRouteLike): () => Promise<void>;
  };
}

/** Credential store face; only writes and presence reads are exposed to the panel. */
export interface CredentialStoreLike {
  resolve(ref: unknown): Promise<{ value: string } | undefined>;
  set(ref: unknown, value: string): Promise<void>;
  unset(ref: unknown): Promise<void>;
  describe(ref: unknown): Promise<{
    configured: boolean;
    source?: string;
    writable: boolean;
  }>;
}
