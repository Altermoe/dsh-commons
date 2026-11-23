import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.ts';

const basePg = {
  DSH_DATABASE_URL: 'postgres://commons:commons@127.0.0.1:5432/commons',
};
const community = {
  DSH_COMMUNITY_ENABLED: 'true',
  DSH_PUBLIC_BASE_URL: 'https://community.example.org',
  DSH_COMMUNITY_MATRIX_URL: 'http://synapse:8008',
  DSH_COMMUNITY_MATRIX_SERVER: 'matrix.example.org',
  DSH_COMMUNITY_MATRIX_AS_TOKEN: 'outbound-test-token-123456',
  DSH_COMMUNITY_MATRIX_HS_TOKEN: 'inbound-test-token-1234567',
};

describe('loadConfig', () => {
  it('requires a database url for the pg driver', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DSH_DATABASE_URL/);
  });

  it('fills in development defaults', () => {
    const config = loadConfig({ ...basePg });
    expect(config.env).toBe('development');
    expect(config.port).toBe(8080);
    expect(config.host).toBe('127.0.0.1');
    expect(config.db.driver).toBe('pg');
    expect(config.db.autoMigrate).toBe(true);
    expect(config.clockSkewMs).toBe(60_000);
    expect(config.providerTimeoutMs).toBe(5_000);
    expect(config.im.driver).toBe('memory');
    expect(config.community).toBeUndefined();
  });

  it('parses explicit values and coerces types', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '0',
      HOST: '0.0.0.0',
      DSH_NODE_NAME: 'node-a',
      DSH_PUBLIC_BASE_URL: 'https://a.example.org',
      DSH_DB_DRIVER: 'pglite',
      DSH_AUTO_MIGRATE: 'false',
      DSH_ADMIN_TOKEN: 'a-long-admin-token',
      DSH_CLOCK_SKEW_SECONDS: '30',
      DSH_ENVELOPE_TTL_SECONDS: '120',
      DSH_PROVIDER_TIMEOUT_MS: '1500',
      DSH_PGLITE_DIR: './.data/pglite',
    });
    expect(config.port).toBe(0);
    expect(config.nodeName).toBe('node-a');
    expect(config.publicBaseUrl).toBe('https://a.example.org');
    expect(config.db).toEqual({
      driver: 'pglite',
      pgliteDir: './.data/pglite',
      autoMigrate: false,
    });
    expect(config.clockSkewMs).toBe(30_000);
    expect(config.envelopeTtlSeconds).toBe(120);
    expect(config.providerTimeoutMs).toBe(1500);
  });

  it('refuses the development admin token in production', () => {
    expect(() =>
      loadConfig({ ...basePg, NODE_ENV: 'production', DSH_ADMIN_TOKEN: 'dev-admin-token' }),
    ).toThrow(/admin token/i);
  });

  it('accepts a strong token in production', () => {
    const config = loadConfig({
      ...basePg,
      NODE_ENV: 'production',
      DSH_ADMIN_TOKEN: 'a-very-long-production-token',
    });
    expect(config.adminToken).toBe('a-very-long-production-token');
  });

  it('requires Matrix credentials when the matrix driver is selected', () => {
    expect(() => loadConfig({ ...basePg, DSH_IM_DRIVER: 'matrix' })).toThrow(
      /DSH_MATRIX_HOMESERVER/,
    );

    const config = loadConfig({
      ...basePg,
      DSH_IM_DRIVER: 'matrix',
      DSH_MATRIX_HOMESERVER: 'https://matrix.example.org',
      DSH_MATRIX_ACCESS_TOKEN: 'token',
      DSH_MATRIX_ROOM_ID: '!room:example.org',
    });
    expect(config.im).toEqual({
      driver: 'matrix',
      matrix: {
        homeserver: 'https://matrix.example.org',
        accessToken: 'token',
        defaultRoomId: '!room:example.org',
      },
    });
  });

  it('rejects out-of-range numbers', () => {
    expect(() => loadConfig({ ...basePg, PORT: '70000' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...basePg, DSH_PROVIDER_TIMEOUT_MS: '0' })).toThrow(ConfigError);
  });

  it('rejects unknown enums', () => {
    expect(() => loadConfig({ ...basePg, DSH_DB_DRIVER: 'mysql' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...basePg, DSH_IM_DRIVER: 'slack' })).toThrow(ConfigError);
  });

  it('reports every invalid field at once', () => {
    try {
      loadConfig({ NODE_ENV: 'production', DSH_IM_DRIVER: 'matrix' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const issues = (error as ConfigError).issues.join('\n');
      expect(issues).toContain('DSH_DATABASE_URL');
      expect(issues).toContain('DSH_ADMIN_TOKEN');
      expect(issues).toContain('DSH_MATRIX_HOMESERVER');
      expect(issues).toContain('DSH_MATRIX_ACCESS_TOKEN');
    }
  });

  it('requires persistent storage, a canonical origin and separate AS tokens for community mode', () => {
    expect(() => loadConfig({ ...basePg, DSH_COMMUNITY_ENABLED: 'true' })).toThrow(
      /DSH_COMMUNITY_MATRIX_AS_TOKEN/,
    );
    expect(() => loadConfig({ ...community, DSH_DB_DRIVER: 'pglite' })).toThrow(
      /requires PostgreSQL/,
    );
    expect(() =>
      loadConfig({
        ...basePg,
        ...community,
        DSH_PUBLIC_BASE_URL: 'https://community.example.org/login',
      }),
    ).toThrow(/canonical HTTPS/);
    expect(() =>
      loadConfig({
        ...basePg,
        ...community,
        DSH_COMMUNITY_MATRIX_HS_TOKEN: community.DSH_COMMUNITY_MATRIX_AS_TOKEN,
      }),
    ).toThrow(/tokens must differ/);
    expect(loadConfig({ ...basePg, ...community })).toMatchObject({
      community: {
        origin: community.DSH_PUBLIC_BASE_URL,
        matrix: { namespace: 'dsh', serverName: 'matrix.example.org' },
      },
    });
  });

  it('configures AWS default endpoints or custom S3 and rejects partial credentials', () => {
    expect(loadConfig({ ...basePg, DSH_S3_BUCKET: 'media' }).s3).toMatchObject({
      region: 'us-east-1',
      forcePathStyle: false,
    });
    const custom = { DSH_S3_BUCKET: 'media', DSH_S3_ENDPOINT: 'https://s3.example.org' };
    expect(loadConfig({ ...basePg, ...custom }).s3).toMatchObject({
      endpoint: custom.DSH_S3_ENDPOINT,
      forcePathStyle: true,
    });
    expect(() => loadConfig({ ...basePg, ...custom, DSH_S3_ACCESS_KEY_ID: 'access' })).toThrow(
      /provided together/,
    );
    expect(() => loadConfig({ ...basePg, ...custom, DSH_S3_SESSION_TOKEN: 'temporary' })).toThrow(
      /provided together/,
    );
    expect(() => loadConfig({ ...basePg, DSH_S3_ENDPOINT: custom.DSH_S3_ENDPOINT })).toThrow(
      /DSH_S3_BUCKET/,
    );
    expect(() =>
      loadConfig({ ...basePg, ...custom, DSH_S3_ENDPOINT: 'https://secret@s3.example.org/' }),
    ).toThrow(/cannot contain credentials/);
  });
});
