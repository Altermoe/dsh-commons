import { afterEach, describe, expect, it } from 'vitest';
import { setTransport } from '../api.js';
import { configFromFields, readSettings, saveSettings } from './plugin-settings.js';

describe('Commons profile settings form', () => {
  afterEach(() => setTransport(null));

  it('offers a retry for an incomplete settings reply and requires Host confirmation of a save', async () => {
    setTransport(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({}) }));
    await expect(readSettings()).rejects.toThrow('incomplete Commons settings');
    await expect(saveSettings('revision', configFromFields(new FormData()))).rejects.toThrow(
      'did not confirm',
    );
  });
  it('submits optional node identity, surviving peer rows, lists and limits in their Host types', () => {
    const data = new FormData();
    for (const [key, value] of Object.entries({
      community: 'on',
      origins: ' https://one.test \n\n https://two.test ',
      sources: 'https://index.test/list',
      alias: 'local',
      endpoint: 'http://localhost:8080',
      keyFile: ' /keys/node.json ',
      subject: 'user:one',
      admin: 'on',
      auth: 'iam',
      tokenKey: 'COMMONS_ADMIN',
      autoEnable: 'b/echo.echo@1.0.0\n',
      timeoutMs: '1200',
      envelopeTtlSeconds: '20',
      maxOutputChars: '3000',
      peer: '3',
      'peer.3.alias': 'b',
      'peer.3.endpoint': 'https://b.test',
      'peer.3.nodeId': 'dsh:b',
      'peer.3.x': 'public-value',
      'peer.3.kid': 'v2',
    }))
      data.set(key, value);
    expect(configFromFields(data)).toEqual({
      community: {
        enabled: true,
        allowPrivateOrigins: ['https://one.test', 'https://two.test'],
        recommendedSources: ['https://index.test/list'],
      },
      node: { alias: 'local', endpoint: 'http://localhost:8080' },
      identity: { keyFile: '/keys/node.json' },
      subject: 'user:one',
      admin: { enabled: true, auth: 'iam', tokenKey: 'COMMONS_ADMIN' },
      tools: { autoEnable: ['b/echo.echo@1.0.0'] },
      limits: { timeoutMs: 1200, envelopeTtlSeconds: 20, maxOutputChars: 3000 },
      peers: [
        {
          alias: 'b',
          endpoint: 'https://b.test',
          nodeId: 'dsh:b',
          publicKeyJwk: { kty: 'OKP', crv: 'Ed25519', x: 'public-value', kid: 'v2' },
        },
      ],
    });
    for (const key of ['endpoint', 'keyFile', 'subject', 'admin', 'auth', 'community', 'peer'])
      data.delete(key);
    const cleared = configFromFields(data);
    expect(cleared.identity).toEqual({});
    expect(cleared.node).toBeUndefined();
    expect(cleared.subject).toBeUndefined();
    expect(cleared.admin).toEqual({ enabled: false, tokenKey: 'COMMONS_ADMIN' });
    expect(cleared.community.enabled).toBe(false);
    expect(cleared.peers).toEqual([]);
  });
});
