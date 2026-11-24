import { keyPairFromSeed, nodeIdFromPublicKey, type NodeKeyPair } from '@dsh-commons/protocol';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  dshCommonsConfigSchema,
  loadIdentity,
  parseDshCommonsConfig,
  redactedConfigSummary,
  type DshCommonsConfig,
} from './config.js';
import { CommonsPluginError, isCommonsPluginError } from './errors.js';

const identity = await keyPairFromSeed(new Uint8Array(32).fill(7));
const peer = await keyPairFromSeed(new Uint8Array(32).fill(8));

const peerConfig = (key: NodeKeyPair = peer): Record<string, unknown> => ({
  alias: 'peer',
  endpoint: 'http://127.0.0.1:18082',
  nodeId: key.nodeId,
  publicKeyJwk: key.publicKeyJwk,
});

const validRaw = (): Record<string, unknown> => ({
  node: { alias: 'local', endpoint: 'http://127.0.0.1:8080' },
  peers: [peerConfig()],
});

const envWithKeyFile = { DSH_KEY_FILE: '/keys/node.json' };

function expectConfigError(run: () => unknown, code: string): ConfigError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    expect(isCommonsPluginError(error)).toBe(true);
    const configError = error as ConfigError;
    expect(configError.code).toBe(code);
    return configError;
  }
  throw new Error('expected configuration to fail');
}

describe('dshCommonsConfigSchema', () => {
  it('applies documented defaults', () => {
    const parsed = dshCommonsConfigSchema.parse({});
    expect(parsed.identity).toEqual({});
    expect(parsed.node).toBeUndefined();
    expect(parsed.peers).toEqual([]);
    expect(parsed.community).toEqual({
      enabled: true,
      recommendedSources: [],
      allowPrivateOrigins: [],
    });
    expect(parsed.subject).toBeUndefined();
    expect(parsed.admin).toEqual({ enabled: false, tokenKey: 'DSH_COMMONS_ADMIN_TOKEN' });
    expect(parsed.tools).toEqual({ autoEnable: [] });
    expect(parsed.limits).toEqual({
      timeoutMs: 15_000,
      envelopeTtlSeconds: 60,
      maxOutputChars: 6000,
    });
  });

  it('defaults the local alias to "local" and rejects unknown keys', () => {
    const parsed = dshCommonsConfigSchema.parse({
      node: { endpoint: 'http://127.0.0.1:8080' },
    });
    expect(parsed.node?.alias).toBe('local');
    expect(() => dshCommonsConfigSchema.parse({ surprise: true })).toThrow();
  });

  it('accepts a one-letter peer alias', () => {
    const parsed = dshCommonsConfigSchema.parse({
      peers: [{ ...peerConfig(), alias: 'b' }],
    });
    expect(parsed.peers[0]?.alias).toBe('b');
  });

  it('accepts a fully populated config', () => {
    const parsed = dshCommonsConfigSchema.parse({
      identity: { keyFile: '/keys/node.json' },
      node: { alias: 'alpha', endpoint: 'http://127.0.0.1:8080' },
      peers: [peerConfig()],
      subject: 'user:alice@example.com',
      admin: { enabled: true, tokenKey: 'ALICE_ADMIN_TOKEN' },
      tools: { autoEnable: ['peer/echo.echo@1.0.0'] },
      limits: { timeoutMs: 5000, envelopeTtlSeconds: 30, maxOutputChars: 2048 },
    });
    expect(parsed.subject).toBe('user:alice@example.com');
    expect(parsed.admin).toEqual({ enabled: true, tokenKey: 'ALICE_ADMIN_TOKEN' });
    expect(parsed.limits.timeoutMs).toBe(5000);
  });
});

describe('parseDshCommonsConfig', () => {
  it('resolves the key file and keeps the validated configuration', () => {
    const config = parseDshCommonsConfig(validRaw(), { env: envWithKeyFile });
    expect(config.identity.keyFile).toBe('/keys/node.json');
    expect(config.identity.inlineKey).toBeUndefined();
    expect(config.node).toEqual({ alias: 'local', endpoint: 'http://127.0.0.1:8080' });
    expect(config.peers).toHaveLength(1);
    expect(config.peers[0]?.nodeId).toBe(peer.nodeId);
    expect(config.admin.enabled).toBe(false);
  });

  it('prefers the explicit key file to both environment sources, even a malformed inline key', () => {
    const config = parseDshCommonsConfig(
      { identity: { keyFile: '/explicit/node.json' } },
      { env: { ...envWithKeyFile, DSH_PRIVATE_KEY_JWK: 'bad json' } },
    );
    expect(config.identity.keyFile).toBe('/explicit/node.json');
  });

  it('fails when no key source is configured', () => {
    const error = expectConfigError(
      () => parseDshCommonsConfig({}, { env: {} }),
      'COMMONS_PLUGIN_NOT_CONFIGURED',
    );
    expect(error.httpStatus).toBe(503);
    expect(error.message).toContain('Commons settings');
  });

  it('parses an inline private JWK from the environment', () => {
    const config = parseDshCommonsConfig(validRaw(), {
      env: { DSH_PRIVATE_KEY_JWK: JSON.stringify(identity.privateKeyJwk) },
    });
    expect(config.identity.keyFile).toBe('DSH_PRIVATE_KEY_JWK');
    expect(config.identity.inlineKey?.d).toBe(identity.privateKeyJwk.d);
  });

  it('accepts the full key-pair envelope as DSH_PRIVATE_KEY_JWK', () => {
    const config = parseDshCommonsConfig(validRaw(), {
      env: { DSH_PRIVATE_KEY_JWK: JSON.stringify(identity) },
    });
    expect(config.identity.inlineKey).toBeDefined();
    expect(nodeIdFromPublicKey(config.identity.inlineKey ?? identity.publicKeyJwk)).toBe(
      identity.nodeId,
    );
  });

  it('rejects an invalid inline key', () => {
    const error = expectConfigError(
      () =>
        parseDshCommonsConfig(validRaw(), {
          env: { DSH_PRIVATE_KEY_JWK: '{"kty":"RSA"}' },
        }),
      'COMMONS_PLUGIN_KEY_UNAVAILABLE',
    );
    expect(error.message).toContain('DSH_PRIVATE_KEY_JWK');
  });

  it('rejects invalid configuration with structured issues', () => {
    const error = expectConfigError(
      () =>
        parseDshCommonsConfig(
          { node: { alias: 'UPPER', endpoint: 'not-a-url' }, surprise: true },
          { env: envWithKeyFile },
        ),
      'COMMONS_PLUGIN_CONFIG_INVALID',
    );
    expect(error.issues.length).toBeGreaterThan(0);
    expect(error.details).toEqual({ issues: [...error.issues] });
    expect(error.issues.join('\n')).toContain('node.alias');
  });

  it('rejects duplicate node aliases', () => {
    const other = peerConfig();
    const error = expectConfigError(
      () =>
        parseDshCommonsConfig(
          {
            node: { alias: 'peer', endpoint: 'http://127.0.0.1:8080' },
            peers: [other],
          },
          { env: envWithKeyFile },
        ),
      'COMMONS_PLUGIN_CONFIG_INVALID',
    );
    expect(error.issues.join('\n')).toContain('another node');
  });

  it('rejects a peer nodeId that does not match its key', () => {
    const error = expectConfigError(
      () =>
        parseDshCommonsConfig(
          { peers: [{ ...peerConfig(), nodeId: identity.nodeId }] },
          { env: envWithKeyFile },
        ),
      'COMMONS_PLUGIN_CONFIG_INVALID',
    );
    expect(error.issues.join('\n')).toContain('nodeId does not match');
  });
});

describe('loadIdentity', () => {
  const configWith = (identityKeyFile: string): DshCommonsConfig =>
    parseDshCommonsConfig({ identity: { keyFile: identityKeyFile } }, { env: {} });

  it('loads the identity from the key file', async () => {
    const config = configWith('/keys/node.json');
    const readFile = async (): Promise<string> =>
      JSON.stringify({
        nodeId: identity.nodeId,
        privateKeyJwk: identity.privateKeyJwk,
        publicKeyJwk: identity.publicKeyJwk,
      });

    const loaded = await loadIdentity(config, { readFile: readFile as never });
    expect(loaded.nodeId).toBe(identity.nodeId);
    expect(loaded.privateKeyJwk).toEqual(identity.privateKeyJwk);
    expect(loaded.publicKeyJwk).toEqual(identity.publicKeyJwk);
  });

  it('prefers the inline environment key over the key file', async () => {
    const config = parseDshCommonsConfig(validRaw(), {
      env: { DSH_PRIVATE_KEY_JWK: JSON.stringify(identity.privateKeyJwk) },
    });
    const readFile = async (): Promise<string> => {
      throw new Error('the key file must not be read');
    };
    const loaded = await loadIdentity(config, { readFile: readFile as never });
    expect(loaded.nodeId).toBe(identity.nodeId);
  });

  it('reports an unreadable key file', async () => {
    const config = configWith('/keys/missing.json');
    const readFile = async (): Promise<string> => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    };
    await expect(loadIdentity(config, { readFile: readFile as never })).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE',
      issues: ['/keys/missing.json'],
    });
  });

  it('reports a key file that is not JSON', async () => {
    const config = configWith('/keys/node.json');
    const readFile = async (): Promise<string> => 'not-json';
    await expect(loadIdentity(config, { readFile: readFile as never })).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE',
    });
  });

  it('reports a key file without a valid privateKeyJwk', async () => {
    const config = configWith('/keys/node.json');
    const readFile = async (): Promise<string> => JSON.stringify({ privateKeyJwk: { kty: 'RSA' } });
    await expect(loadIdentity(config, { readFile: readFile as never })).rejects.toMatchObject({
      code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE',
    });
  });

  it('maps invalid key material and a JSON null file to the signing diagnostic', async () => {
    for (const content of [
      'null',
      JSON.stringify({ privateKeyJwk: { ...identity.privateKeyJwk, d: 'broken' } }),
      JSON.stringify({ privateKeyJwk: { ...identity.privateKeyJwk, x: peer.publicKeyJwk.x } }),
    ]) {
      await expect(
        loadIdentity(configWith('/keys/node.json'), { readFile: (async () => content) as never }),
      ).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE' });
    }
  });

  it('rejects a key file whose stored nodeId does not match the key', async () => {
    const config = configWith('/keys/node.json');
    const readFile = async (): Promise<string> =>
      JSON.stringify({ nodeId: peer.nodeId, privateKeyJwk: identity.privateKeyJwk });
    const pending = loadIdentity(config, { readFile: readFile as never });
    await expect(pending).rejects.toThrow(/inconsistent/);
    await expect(pending).rejects.toMatchObject({ code: 'COMMONS_PLUGIN_KEY_UNAVAILABLE' });
  });
});

describe('redactedConfigSummary', () => {
  it('summarizes the effective configuration without key material', async () => {
    const config = parseDshCommonsConfig(
      {
        ...validRaw(),
        subject: 'user:alice',
        admin: { enabled: true, tokenKey: 'ALICE_ADMIN_TOKEN' },
      },
      { env: envWithKeyFile },
    );
    const loaded = await loadIdentity(config, {
      readFile: (async () => JSON.stringify({ privateKeyJwk: identity.privateKeyJwk })) as never,
    });
    const summary = redactedConfigSummary(config, loaded);

    expect(summary.identity).toEqual({ nodeId: identity.nodeId, keyFile: '/keys/node.json' });
    expect(summary.node).toEqual({ alias: 'local', endpoint: 'http://127.0.0.1:8080' });
    expect(summary.peers).toEqual([
      { alias: 'peer', endpoint: 'http://127.0.0.1:18082', nodeId: peer.nodeId },
    ]);
    expect(summary.subject).toBe('user:alice');
    expect(summary.admin).toEqual({ enabled: true, tokenKey: 'ALICE_ADMIN_TOKEN' });

    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain(identity.privateKeyJwk.d);
    expect(serialized).not.toContain(identity.privateKeyJwk.x);
    expect(serialized).not.toContain('privateKeyJwk');
  });

  it('defaults the subject to the identity node and omits an absent local node', async () => {
    const config = parseDshCommonsConfig({}, { env: { DSH_KEY_FILE: '/keys/node.json' } });
    const loaded = await loadIdentity(config, {
      readFile: (async () => JSON.stringify({ privateKeyJwk: identity.privateKeyJwk })) as never,
    });
    const summary = redactedConfigSummary(config, loaded);
    expect(summary.subject).toBe(`node:${identity.nodeId}`);
    expect(summary.node).toBeUndefined();
    expect(summary.peers).toEqual([]);
  });

  it('is a CommonsPluginError subtype consumers can detect', () => {
    expect(new ConfigError('COMMONS_PLUGIN_CONFIG_INVALID', 'bad')).toBeInstanceOf(
      CommonsPluginError,
    );
  });
});
