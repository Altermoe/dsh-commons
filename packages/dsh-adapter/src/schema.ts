/**
 * Projection from a Commons manifest input schema to the JSON Schema subset
 * that DSH enforces for tool definitions.
 *
 * Capability manifests are authored by remote nodes and may contain arbitrary
 * JSON Schema (`$ref`, `format`, `pattern`, `anyOf`, ...). The tool declaration
 * keeps only keywords the harness understands, bounded in depth and breadth,
 * and wraps a non-object root under an explicit `input` parameter.
 */

/** JSON Schema node shapes the harness enforces. Kept local: the adapter does
 * not import any `@deepseek-ai/*` package. */
const SUPPORTED_TYPES = [
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
] as const;
type SupportedType = (typeof SUPPORTED_TYPES)[number];

const CONSTRAINT_KEYWORDS = new Set([
  'type',
  'oneOf',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
]);
const ANNOTATION_KEYWORDS = new Set(['description', 'title', 'default', 'examples']);
const ONE_OF_SIBLING_KEYWORDS = [
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
] as const;

/** Projection limits: remote schemas are untrusted and must not inflate prompts. */
const MAX_DEPTH = 8;
const MAX_PROPERTIES = 40;
const MAX_SCHEMA_NODES = 256;
const MAX_ENUM_VALUES = 32;
const MAX_PROPERTY_NAME_CHARS = 64;
const MAX_TITLE_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 240;
const MAX_ANNOTATION_CHARS = 200;
const MAX_ENUM_TEXT_CHARS = 64;
const MAX_ONE_OF_BRANCHES = 8;

const WRAPPED_INPUT_DESCRIPTION =
  'Capability input: pass the single JSON value this capability expects as this property.';

/** A JSON Schema value the harness accepts in `enum`/`const`. */
type SchemaScalar = string | number | boolean | null;

export interface ProjectedParameters {
  /** Raw JSON Schema passed as the DSH tool `parameters`. */
  readonly parameters: Record<string, unknown>;
  /** `native` means the model's arguments are the capability input itself. */
  readonly mode: 'native' | 'wrapped';
  /** Unsupported keywords that were dropped, for a description note. */
  readonly droppedKeywords: readonly string[];
}

interface ProjectionState {
  readonly dropped: Set<string>;
  nodes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScalarOfType(type: SupportedType, value: unknown): value is SchemaScalar {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'object':
    case 'array':
      return false;
  }
}

function boundedText(value: string, maxChars: number): string {
  return value.length <= maxChars ? value : `${value.slice(0, maxChars - 1)}…`;
}

function serializedLength(value: unknown): number | undefined {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string' ? serialized.length : undefined;
  } catch {
    return undefined;
  }
}

function lengthOfJson(value: unknown): number | undefined {
  try {
    return typeof value === 'string' ? value.length : serializedLength(value);
  } catch {
    return undefined;
  }
}

function projectAnnotations(
  source: Record<string, unknown>,
  state: ProjectionState,
): Record<string, unknown> {
  const annotations: Record<string, unknown> = {};
  const title = source['title'];
  if (title !== undefined) {
    if (typeof title === 'string') annotations.title = boundedText(title, MAX_TITLE_CHARS);
    else state.dropped.add('title');
  }
  const description = source['description'];
  if (description !== undefined) {
    if (typeof description === 'string') {
      annotations.description = boundedText(description, MAX_DESCRIPTION_CHARS);
    } else {
      state.dropped.add('description');
    }
  }
  if (Object.hasOwn(source, 'default')) {
    const raw = source['default'];
    const length = lengthOfJson(raw);
    if (length !== undefined && length <= MAX_ANNOTATION_CHARS) annotations.default = raw;
    else state.dropped.add('default');
  }
  if (Object.hasOwn(source, 'examples')) {
    const raw = source['examples'];
    const length = lengthOfJson(raw);
    if (length !== undefined && length <= MAX_ANNOTATION_CHARS) annotations.examples = raw;
    else state.dropped.add('examples');
  }
  return annotations;
}

function dropUnsupportedKeywords(source: Record<string, unknown>, state: ProjectionState): void {
  for (const key of Object.keys(source)) {
    if (CONSTRAINT_KEYWORDS.has(key) || ANNOTATION_KEYWORDS.has(key)) continue;
    state.dropped.add(key);
  }
}

function inferType(
  source: Record<string, unknown>,
  state: ProjectionState,
): SupportedType | undefined {
  const declared = source['type'];
  if (declared !== undefined) {
    if (typeof declared === 'string' && (SUPPORTED_TYPES as readonly string[]).includes(declared)) {
      return declared as SupportedType;
    }
    state.dropped.add('type');
  } else if (
    Object.hasOwn(source, 'properties') ||
    Object.hasOwn(source, 'required') ||
    Object.hasOwn(source, 'additionalProperties')
  ) {
    return 'object';
  } else if (Object.hasOwn(source, 'items')) {
    return 'array';
  }
  return undefined;
}

function projectEnum(
  type: SupportedType,
  raw: unknown,
  state: ProjectionState,
): SchemaScalar[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ENUM_VALUES) {
    state.dropped.add('enum');
    return undefined;
  }
  const values: SchemaScalar[] = [];
  for (const entry of raw) {
    if (!isScalarOfType(type, entry)) {
      state.dropped.add('enum');
      return undefined;
    }
    if (typeof entry === 'string' && entry.length > MAX_ENUM_TEXT_CHARS) {
      state.dropped.add('enum');
      return undefined;
    }
    values.push(entry);
  }
  return values;
}

function projectConst(
  type: SupportedType,
  raw: unknown,
  enumValues: readonly SchemaScalar[] | undefined,
  state: ProjectionState,
): SchemaScalar | undefined {
  if (!isScalarOfType(type, raw)) {
    state.dropped.add('const');
    return undefined;
  }
  if (typeof raw === 'string' && raw.length > MAX_ENUM_TEXT_CHARS) {
    state.dropped.add('const');
    return undefined;
  }
  if (enumValues !== undefined && !enumValues.includes(raw)) {
    state.dropped.add('const');
    return undefined;
  }
  return raw;
}

/** Project one object node: properties, required and additionalProperties. */
function projectObjectNode(
  source: Record<string, unknown>,
  depth: number,
  state: ProjectionState,
): Record<string, unknown> {
  for (const keyword of ['items', 'enum', 'const'] as const) {
    if (Object.hasOwn(source, keyword)) state.dropped.add(keyword);
  }

  const output: Record<string, unknown> = { type: 'object' };
  const projectedProperties: Record<string, unknown> = {};
  const rawProperties = source['properties'];
  if (rawProperties !== undefined) {
    if (!isRecord(rawProperties)) {
      state.dropped.add('properties');
    } else {
      let kept = 0;
      for (const [name, child] of Object.entries(rawProperties)) {
        if (kept >= MAX_PROPERTIES) {
          state.dropped.add('properties');
          break;
        }
        if (name.length === 0 || name.length > MAX_PROPERTY_NAME_CHARS) {
          state.dropped.add('properties');
          continue;
        }
        projectedProperties[name] = projectNode(child, depth + 1, state);
        kept += 1;
      }
      if (Object.keys(projectedProperties).length > 0) output.properties = projectedProperties;
    }
  }

  const rawRequired = source['required'];
  if (rawRequired !== undefined) {
    if (!Array.isArray(rawRequired) || rawRequired.some((entry) => typeof entry !== 'string')) {
      state.dropped.add('required');
    } else {
      const required = [...new Set(rawRequired as string[])].filter((name) =>
        Object.hasOwn(projectedProperties, name),
      );
      if (required.length > 0) output.required = required;
    }
  }

  const additional = source['additionalProperties'];
  if (typeof additional === 'boolean') output.additionalProperties = additional;
  else if (additional !== undefined) {
    // The harness only accepts a boolean; a schema-valued map stays open.
    state.dropped.add('additionalProperties');
    output.additionalProperties = true;
  }

  return output;
}

/** Project one array node. */
function projectArrayNode(
  source: Record<string, unknown>,
  depth: number,
  state: ProjectionState,
): Record<string, unknown> {
  for (const keyword of ['properties', 'required', 'enum', 'const'] as const) {
    if (Object.hasOwn(source, keyword)) state.dropped.add(keyword);
  }
  const output: Record<string, unknown> = { type: 'array' };
  if (Object.hasOwn(source, 'items')) output.items = projectNode(source['items'], depth + 1, state);
  return output;
}

/** Project one scalar node, keeping only scalar-compatible keywords. */
function projectScalarNode(
  type: Exclude<SupportedType, 'object' | 'array'>,
  source: Record<string, unknown>,
  state: ProjectionState,
): Record<string, unknown> {
  for (const keyword of ['properties', 'required', 'items'] as const) {
    if (Object.hasOwn(source, keyword)) state.dropped.add(keyword);
  }
  const output: Record<string, unknown> = { type };
  const enumValues = Object.hasOwn(source, 'enum')
    ? projectEnum(type, source['enum'], state)
    : undefined;
  if (enumValues !== undefined) output.enum = enumValues;
  if (Object.hasOwn(source, 'const')) {
    const constValue = projectConst(type, source['const'], enumValues, state);
    if (constValue !== undefined) output.const = constValue;
  }
  return output;
}

/** Project one `oneOf` node; only exact-one unions without sibling constraints survive. */
function projectOneOfNode(
  source: Record<string, unknown>,
  depth: number,
  state: ProjectionState,
): Record<string, unknown> | undefined {
  for (const sibling of ONE_OF_SIBLING_KEYWORDS) {
    if (Object.hasOwn(source, sibling)) {
      state.dropped.add('oneOf');
      return undefined;
    }
  }
  const raw = source['oneOf'];
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_ONE_OF_BRANCHES) {
    state.dropped.add('oneOf');
    return undefined;
  }
  const branches = raw.map((branch) => projectNode(branch, depth + 1, state));
  return { oneOf: branches };
}

/** Project one untrusted schema node into the supported subset (stack-bounded). */
function projectNode(raw: unknown, depth: number, state: ProjectionState): Record<string, unknown> {
  state.nodes += 1;
  if (depth > MAX_DEPTH || state.nodes > MAX_SCHEMA_NODES) {
    state.dropped.add(depth > MAX_DEPTH ? 'depth' : 'schema');
    return {};
  }
  if (!isRecord(raw)) {
    state.dropped.add('schema');
    return {};
  }

  dropUnsupportedKeywords(raw, state);
  const annotations = projectAnnotations(raw, state);

  if (!Object.hasOwn(raw, 'type') && Object.hasOwn(raw, 'oneOf')) {
    const oneOfOutput = projectOneOfNode(raw, depth, state);
    if (oneOfOutput !== undefined) return { ...oneOfOutput, ...annotations };
  } else if (Object.hasOwn(raw, 'type')) {
    // An explicit `type` wins over a contradicting union.
    if (Object.hasOwn(raw, 'oneOf')) state.dropped.add('oneOf');
  }

  const type = inferType(raw, state);
  let output: Record<string, unknown>;
  switch (type) {
    case 'object':
      output = projectObjectNode(raw, depth, state);
      break;
    case 'array':
      output = projectArrayNode(raw, depth, state);
      break;
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
    case 'null':
      output = projectScalarNode(type, raw, state);
      break;
    case undefined:
      // Annotation-only schema: any JSON value.
      output = {};
      break;
  }
  return { ...output, ...annotations };
}

function wrappedParameters(input: Record<string, unknown>): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      input: {
        ...input,
        description:
          typeof input['description'] === 'string' && input['description'].length > 0
            ? input['description']
            : WRAPPED_INPUT_DESCRIPTION,
      },
    },
    required: ['input'],
    additionalProperties: false,
  };
}

/**
 * Project one manifest input schema into supported tool parameters.
 *
 * An object-rooted schema (or one that only declares object keywords) becomes
 * the tool parameters themselves (`mode: 'native'`). Every other root, and an
 * absent or unusable schema, is wrapped as a required `input` property
 * (`mode: 'wrapped'`) so the capability still receives exactly one JSON value.
 *
 * @param inputSchema - `manifest.input.schema`, possibly undefined or invalid.
 * @returns parameters, argument mode, and the dropped keyword names.
 */
export function projectParameters(inputSchema: unknown): ProjectedParameters {
  const state: ProjectionState = { dropped: new Set(), nodes: 0 };
  if (inputSchema === undefined || inputSchema === null || !isRecord(inputSchema)) {
    if (inputSchema !== undefined && inputSchema !== null) state.dropped.add('schema');
    return {
      parameters: wrappedParameters({}),
      mode: 'wrapped',
      droppedKeywords: [...state.dropped].sort(),
    };
  }

  const projected = projectNode(inputSchema, 0, state);
  if (projected['type'] === 'object') {
    return {
      parameters: projected,
      mode: 'native',
      droppedKeywords: [...state.dropped].sort(),
    };
  }

  return {
    parameters: wrappedParameters(projected),
    mode: 'wrapped',
    droppedKeywords: [...state.dropped].sort(),
  };
}
