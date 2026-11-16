import { describe, expect, it } from 'vitest';
import { projectParameters, type ProjectedParameters } from './schema.js';

const SCHEMA_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];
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
];

/**
 * Independent copy of the harness subset check (the adapter may not import
 * `@deepseek-ai/*`): a projection that fails here would be rejected by DSH.
 */
function assertSupportedSubset(
  node: unknown,
  path = 'schema',
): asserts node is Record<string, unknown> {
  expect(node, path).toBeTypeOf('object');
  expect(node, path).not.toBeNull();
  expect(Array.isArray(node), path).toBe(false);
  const record = node as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    expect(
      CONSTRAINT_KEYWORDS.has(key) || ANNOTATION_KEYWORDS.has(key),
      `${path}.${key} must be a supported keyword`,
    ).toBe(true);
  }
  const hasType = Object.hasOwn(record, 'type');
  const hasOneOf = Object.hasOwn(record, 'oneOf');
  expect(hasType && hasOneOf, `${path} cannot be both type and oneOf`).toBe(false);
  if (!hasType && !hasOneOf) {
    for (const key of ONE_OF_SIBLING_KEYWORDS) {
      expect(Object.hasOwn(record, key), `${path}.${key} requires type or oneOf`).toBe(false);
    }
    return;
  }
  if (hasOneOf) {
    for (const key of ONE_OF_SIBLING_KEYWORDS) {
      expect(Object.hasOwn(record, key), `${path}.${key} beside oneOf`).toBe(false);
    }
    expect(Array.isArray(record['oneOf'])).toBe(true);
    expect((record['oneOf'] as unknown[]).length).toBeGreaterThanOrEqual(2);
    for (const [index, branch] of (record['oneOf'] as unknown[]).entries()) {
      assertSupportedSubset(branch, `${path}.oneOf[${index}]`);
    }
    return;
  }
  expect(SCHEMA_TYPES, `${path}.type`).toContain(record['type']);
  const type = record['type'] as string;
  if (type === 'object') {
    const properties = record['properties'];
    if (properties !== undefined) {
      expect(properties).toBeTypeOf('object');
      for (const [name, child] of Object.entries(properties as Record<string, unknown>)) {
        assertSupportedSubset(child, `${path}.properties.${name}`);
      }
    }
    if (record['required'] !== undefined) {
      expect(Array.isArray(record['required'])).toBe(true);
      for (const name of record['required'] as unknown[])
        expect(properties).toHaveProperty(String(name));
    }
    if (record['additionalProperties'] !== undefined) {
      expect(typeof record['additionalProperties']).toBe('boolean');
    }
  } else if (type === 'array') {
    if (record['items'] !== undefined) assertSupportedSubset(record['items'], `${path}.items`);
  }
  for (const scalarKeyword of ['enum', 'const']) {
    if (record[scalarKeyword] === undefined) continue;
    const value = record[scalarKeyword];
    const values = scalarKeyword === 'enum' ? (value as unknown[]) : [value];
    if (scalarKeyword === 'enum') {
      expect(Array.isArray(value), `${path}.enum array`).toBe(true);
      expect((value as unknown[]).length, `${path}.enum length`).toBeGreaterThan(0);
    }
    for (const entry of values) {
      const matches =
        type === 'string'
          ? typeof entry === 'string'
          : type === 'number'
            ? typeof entry === 'number'
            : type === 'integer'
              ? Number.isInteger(entry)
              : type === 'boolean'
                ? typeof entry === 'boolean'
                : type === 'null'
                  ? entry === null
                  : false;
      expect(matches, `${path}.${scalarKeyword} value type`).toBe(true);
    }
  }
}

function project(inputSchema: unknown): ProjectedParameters {
  const projection = projectParameters(inputSchema);
  assertSupportedSubset(projection.parameters);
  expect(() => JSON.stringify(projection.parameters)).not.toThrow();
  return projection;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('projectParameters', () => {
  it('keeps an object-rooted schema native', () => {
    const projection = project({
      type: 'object',
      properties: {
        message: { type: 'string', description: 'text to echo' },
        count: { type: 'integer', enum: [1, 2, 3] },
      },
      required: ['message'],
      additionalProperties: false,
    });
    expect(projection.mode).toBe('native');
    expect(projection.droppedKeywords).toEqual([]);
    expect(projection.parameters).toEqual({
      type: 'object',
      properties: {
        message: { type: 'string', description: 'text to echo' },
        count: { type: 'integer', enum: [1, 2, 3] },
      },
      required: ['message'],
      additionalProperties: false,
    });
  });

  it('wraps non-object roots under a required input parameter', () => {
    const projection = project({ type: 'string', minLength: 2 });
    expect(projection.mode).toBe('wrapped');
    expect(projection.parameters['required']).toEqual(['input']);
    expect(projection.parameters['additionalProperties']).toBe(false);
    const properties = projection.parameters['properties'] as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties['input']['type']).toBe('string');
    expect(projection.droppedKeywords).toContain('minLength');
  });

  it('wraps an absent or unusable schema', () => {
    for (const inputSchema of [undefined, null, 'nope', 42, []]) {
      const projection = project(inputSchema);
      expect(projection.mode, String(inputSchema)).toBe('wrapped');
      expect(projection.parameters['type']).toBe('object');
      expect(projection.parameters['required']).toEqual(['input']);
    }
  });

  it('wraps an annotation-only schema as unconstrained input', () => {
    const projection = project({ description: 'anything' });
    expect(projection.mode).toBe('wrapped');
    const input = (projection.parameters['properties'] as Record<string, Record<string, unknown>>)[
      'input'
    ];
    expect(input['type']).toBeUndefined();
    expect(input['description']).toBe('anything');
  });

  it('treats an object-shaped schema without an explicit type as native', () => {
    const projection = project({ properties: { a: { type: 'string' } }, required: ['a'] });
    expect(projection.mode).toBe('native');
    expect(projection.parameters['type']).toBe('object');
  });

  it('drops unsupported validation keywords and records them sorted', () => {
    const projection = project({
      type: 'object',
      properties: {
        name: {
          type: 'string',
          minLength: 1,
          maxLength: 20,
          pattern: '^[a-z]+$',
          format: 'hostname',
        },
        address: { $ref: '#/definitions/address' },
        choice: { anyOf: [{ type: 'string' }, { type: 'number' }] },
      },
      additionalProperties: { type: 'string' },
      $defs: { address: { type: 'object' } },
    });
    expect(projection.droppedKeywords).toEqual([
      '$defs',
      '$ref',
      'additionalProperties',
      'anyOf',
      'format',
      'maxLength',
      'minLength',
      'pattern',
    ]);
    const properties = projection.parameters['properties'] as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties['name']).toEqual({ type: 'string' });
    expect(properties['address']).toEqual({});
    expect(projection.parameters['additionalProperties']).toBe(true);
    const serialized = JSON.stringify(projection.parameters);
    for (const keyword of ['$ref', 'format', 'pattern', 'anyOf', 'minLength']) {
      expect(serialized).not.toContain(keyword);
    }
  });

  it('keeps a valid oneOf and drops an invalid one', () => {
    const valid = project({
      oneOf: [{ type: 'string' }, { type: 'object', properties: { a: { type: 'string' } } }],
    });
    expect(valid.mode).toBe('wrapped');
    const wrappedInput = (
      valid.parameters['properties'] as Record<string, Record<string, unknown>>
    )['input'];
    expect(wrappedInput['oneOf']).toHaveLength(2);

    const invalid = project({
      oneOf: [{ type: 'string' }],
      type: 'object',
      properties: {},
    });
    expect(invalid.parameters['oneOf']).toBeUndefined();
    expect(invalid.droppedKeywords).toContain('oneOf');

    const withSiblings = project({
      oneOf: [{ type: 'string' }, { type: 'number' }],
      properties: { a: { type: 'string' } },
    });
    expect(withSiblings.parameters['oneOf']).toBeUndefined();
    expect(withSiblings.parameters['type']).toBe('object');
    expect(withSiblings.droppedKeywords).toContain('oneOf');
  });

  it('drops a type array and treats the node as unconstrained', () => {
    const projection = project({
      type: 'object',
      properties: { value: { type: ['string', 'null'] } },
    });
    const value = (projection.parameters['properties'] as Record<string, Record<string, unknown>>)[
      'value'
    ];
    expect(value).toEqual({});
    expect(projection.droppedKeywords).toContain('type');
  });

  it('filters invalid required names and records invalid required shapes', () => {
    const projection = project({
      type: 'object',
      properties: { a: { type: 'string' } },
      required: ['a', 'missing'],
    });
    expect(projection.parameters['required']).toEqual(['a']);

    const invalid = project({ type: 'object', properties: {}, required: 'a' });
    expect(invalid.parameters['required']).toBeUndefined();
    expect(invalid.droppedKeywords).toContain('required');
  });

  it('bounds descriptions, titles and annotations', () => {
    const projection = project({
      type: 'object',
      description: 'd'.repeat(400),
      title: 't'.repeat(200),
      default: { huge: 'x'.repeat(500) },
      examples: ['y'.repeat(500)],
      properties: {},
    });
    expect((projection.parameters['description'] as string).length).toBeLessThanOrEqual(240);
    expect((projection.parameters['title'] as string).length).toBeLessThanOrEqual(80);
    expect(projection.parameters['default']).toBeUndefined();
    expect(projection.parameters['examples']).toBeUndefined();
    expect(projection.droppedKeywords).toEqual(expect.arrayContaining(['default', 'examples']));
  });

  it('caps depth and property breadth', () => {
    const deep: Record<string, unknown> = { type: 'object', properties: {} };
    let cursor = deep['properties'] as Record<string, unknown>;
    for (let index = 0; index < 30; index += 1) {
      cursor[`level${index}`] = { type: 'object', properties: {} };
      cursor = (cursor[`level${index}`] as { properties: Record<string, unknown> }).properties;
    }
    const depthProjection = project(deep);
    expect(depthProjection.droppedKeywords).toContain('depth');
    expect(JSON.stringify(depthProjection.parameters).length).toBeLessThan(4000);

    const wide = {
      type: 'object',
      properties: Object.fromEntries(
        Array.from({ length: 100 }, (_, index) => [`p${index}`, { type: 'string' }]),
      ),
      required: Array.from({ length: 100 }, (_, index) => `p${index}`),
    };
    const wideProjection = project(wide);
    const properties = wideProjection.parameters['properties'] as Record<string, unknown>;
    expect(Object.keys(properties)).toHaveLength(40);
    expect(wideProjection.parameters['required']).toHaveLength(40);
    expect(wideProjection.droppedKeywords).toContain('properties');
  });

  it('drops enums and consts that cannot be represented exactly', () => {
    const tooMany = project({
      type: 'object',
      properties: {
        value: { type: 'string', enum: Array.from({ length: 40 }, (_, i) => `v${i}`) },
      },
    });
    const tooManyValue = (
      tooMany.parameters['properties'] as Record<string, Record<string, unknown>>
    )['value'];
    expect(tooManyValue['enum']).toBeUndefined();
    expect(tooMany.droppedKeywords).toContain('enum');

    const wrongType = project({
      type: 'object',
      properties: { value: { type: 'string', enum: ['ok', 2] } },
    });
    expect(
      (wrongType.parameters['properties'] as Record<string, Record<string, unknown>>)['value'][
        'enum'
      ],
    ).toBeUndefined();

    const mismatch = project({
      type: 'object',
      properties: { value: { type: 'integer', enum: [1, 2], const: 3 } },
    });
    const mismatchValue = (
      mismatch.parameters['properties'] as Record<string, Record<string, unknown>>
    )['value'];
    expect(mismatchValue['const']).toBeUndefined();
    expect(mismatch.droppedKeywords).toContain('const');
  });

  it('records schema-looking non-object children as dropped schema', () => {
    const projection = project({
      type: 'object',
      properties: { broken: 'not-a-schema', alsoBroken: null },
    });
    const properties = projection.parameters['properties'] as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties['broken']).toEqual({});
    expect(properties['alsoBroken']).toEqual({});
    expect(projection.droppedKeywords).toContain('schema');
  });

  it('never mutates the input schema', () => {
    const input = deepFreeze({
      type: 'object',
      properties: {
        message: { type: 'string', minLength: 1 },
        nested: { type: 'array', items: { type: 'object', properties: {} } },
      },
      required: ['message'],
      additionalProperties: false,
    });
    const before = JSON.stringify(input);
    project(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('returns an independent parameters object on every call', () => {
    const input = { type: 'object', properties: { a: { type: 'string' } } };
    const first = project(input);
    const second = project(input);
    expect(first.parameters).toEqual(second.parameters);
    expect(first.parameters).not.toBe(second.parameters);
  });
});
