import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.ts';

const basePg = {
  DSH_DATABASE_URL: 'postgres://commons:commons@127.0.0.1:5432/commons',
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
});
