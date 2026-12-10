import {
  DshError,
  nodeDescriptorSchema,
  nodeIdFromPublicKey,
  WELL_KNOWN_PATH,
} from '@dsh-commons/protocol';
import { verifyCommunityCard } from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { address, CommunityNetwork, responseJson } from './network.js';
import { CommunityStorage, MAX_SITES, type HostData, type StoredSite } from './storage.js';
import * as wire from './wire.js';

export type Site = Awaited<ReturnType<CommunitySites['verify']>>;
export type VerifiedSession = { site: Site; session: wire.AccountSession };
export type RootCredentialLookup = (origin: string, nodeId: string) => Promise<string | undefined>;
type Handoff = z.infer<typeof wire.device> & {
  nodeId: string;
  mode: wire.DeviceMode;
  expiresAt: number;
  pollAt: number;
  sessionId?: string;
};

export class CommunitySites {
  private readonly flow = new Map<string, Handoff>();
  private readonly operators = new Map<string, wire.OperatorSession>();
  private readonly authErrors = new Map<string, string>();

  constructor(
    readonly network: CommunityNetwork,
    readonly storage: CommunityStorage,
    private readonly rootCredential?: RootCredentialLookup,
  ) {}

  async verify(origin: string, allowAlias = false) {
    const response = await this.network.request(address(origin + WELL_KNOWN_PATH));
    const descriptor = responseJson(response, nodeDescriptorSchema, 'IM_COMMUNITY_UNVERIFIED');
    const directory = descriptor.endpoints.community;
    if (
      !directory ||
      (!allowAlias && directory !== `${origin}/v1/community/directory`) ||
      descriptor.nodeId !== nodeIdFromPublicKey(descriptor.publicKey)
    )
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Invalid community node description');
    return {
      origin,
      nodeId: descriptor.nodeId,
      publicKey: descriptor.publicKey,
      directory,
      rootOperator: descriptor.server?.features.includes('community.root-operator') === true,
    };
  }

  assertPin(site: Site, stored?: StoredSite) {
    if (stored?.nodeId && stored.nodeId !== site.nodeId) {
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'The saved community node identity changed');
    }
  }

  track(data: HostData, site: Site) {
    const existing = data.sites.find((item) => item.origin === site.origin);
    this.assertPin(site, existing);
    if (existing?.nodeId) return false;
    if (existing) {
      existing.nodeId = site.nodeId;
    } else {
      if (data.sites.length >= MAX_SITES)
        throw new DshError('IM_RATE_LIMITED', 'Too many saved community sites');
      data.sites.push({ origin: site.origin, nodeId: site.nodeId });
    }
    return true;
  }

  async card(origin: string, proof: z.infer<typeof wire.signedCard>) {
    const site = await this.verify(origin);
    const card = await verifyCommunityCard(proof, site);
    if (!card)
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Community card could not be verified');
    return { site, card };
  }

  async bound(site: Site, stored: StoredSite | undefined, required: true): Promise<VerifiedSession>;
  async bound(
    site: Site,
    stored?: StoredSite,
    required?: false,
  ): Promise<VerifiedSession | undefined>;
  async bound(site: Site, stored?: StoredSite, required = false) {
    this.assertPin(site, stored);
    const session = stored?.nodeId ? await this.storage.session(site.origin) : undefined;
    if (!session) {
      if (required)
        throw new DshError('IM_COMMUNITY_SIGN_IN_REQUIRED', 'Sign in to the community site');
      return undefined;
    }
    if (Date.parse(session.expiresAt) > Date.now() + 10_000) return { site, session };
    try {
      const next = await this.call(site, '/auth/refresh', wire.session, {
        method: 'POST',
        data: { refreshToken: session.refreshToken },
      });
      if (next.accountId !== session.accountId || next.sessionId !== session.sessionId) {
        throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Community refresh returned another account');
      }
      await this.storage.saveSession(site.origin, next);
      return { site, session: next };
    } catch (error) {
      if (error instanceof DshError && error.code === 'IM_COMMUNITY_SIGN_IN_REQUIRED') {
        await this.storage.forgetSession(site.origin);
        this.operators.delete(site.origin);
        if (!required) return undefined;
      }
      throw error;
    }
  }

  async signedIn(data: HostData, origin: string) {
    const stored = data.sites.find((entry) => entry.origin === origin);
    if (!stored?.nodeId)
      throw new DshError('IM_COMMUNITY_SIGN_IN_REQUIRED', 'Sign in to the community site');
    return this.bound(await this.verify(origin), stored, true);
  }

  async readSnapshot(auth: VerifiedSession) {
    const snapshot = await this.call(auth.site, '/me', wire.snapshot, { auth, rootOperator: true });
    if (
      snapshot.account.id !== auth.session.accountId ||
      snapshot.sessionId !== auth.session.sessionId
    ) {
      throw new DshError(
        'IM_COMMUNITY_UNVERIFIED',
        'The community account changed. Sign in to the expected account and try again.',
      );
    }
    return snapshot;
  }

  operatorExpiry(auth: VerifiedSession) {
    return this.operators.get(auth.site.origin)?.expiresAt;
  }

  async start(data: HostData, origin: string, mode: wire.DeviceMode) {
    if (!this.storage.canSignIn)
      throw new DshError('IM_FEATURE_UNAVAILABLE', 'DSH profile credentials are unavailable');
    const site = await this.verify(origin);
    const existing = data.sites.find((entry) => entry.origin === origin);
    this.assertPin(site, existing);
    const current = await this.bound(site, existing);
    if (current && mode === 'create') {
      throw new DshError('IM_CONFLICT', 'Sign out before creating a different account');
    }
    if ((mode === 'operate' || mode === 'add-passkey') && !current) {
      throw new DshError('IM_COMMUNITY_SIGN_IN_REQUIRED', 'Sign in to the community site');
    }
    if (this.track(data, site)) await this.storage.save(data);
    const device = await this.call(site, '/auth/device', wire.device, {
      method: 'POST',
      data: { mode, label: 'DSH Commons' },
      ...(mode === 'operate' || mode === 'add-passkey' ? { auth: current } : {}),
    });
    if (device.verificationUri !== `${origin}/community/verify`) {
      throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Invalid verification page origin');
    }
    this.authErrors.delete(origin);
    this.flow.set(origin, {
      ...device,
      mode,
      nodeId: site.nodeId,
      sessionId: current?.session.sessionId,
      expiresAt: Date.now() + device.expiresIn * 1_000,
      pollAt: Date.now() + device.interval * 1_000,
    });
  }

  notice(origin: string) {
    const pending = this.flow.get(origin);
    return {
      ...(pending
        ? {
            verification: {
              uri: pending.verificationUri,
              code: pending.userCode,
              mode: pending.mode,
              expiresAt: new Date(pending.expiresAt).toISOString(),
            },
          }
        : {}),
      error: this.authErrors.get(origin),
    };
  }

  async advance(site: Site, stored: StoredSite) {
    const pending = this.flow.get(site.origin);
    if (!pending || pending.pollAt > Date.now()) return;
    const end = (code?: string) => {
      this.flow.delete(site.origin);
      if (code) this.authErrors.set(site.origin, code);
      else this.authErrors.delete(site.origin);
    };
    if (pending.expiresAt <= Date.now() || pending.nodeId !== site.nodeId) {
      end('IM_AUTH_EXPIRED');
      return;
    }
    pending.pollAt = Date.now() + pending.interval * 1_000;
    try {
      if (pending.mode === 'add-passkey' || pending.mode === 'operate') {
        const current = await this.bound(site, stored, true);
        if (current.session.sessionId !== pending.sessionId) {
          end('IM_AUTH_EXPIRED');
          return;
        }
      }
      const result = await this.call(
        site,
        '/auth/token',
        z.union([wire.session, wire.operator, wire.ok]),
        {
          method: 'POST',
          data: { deviceCode: pending.deviceCode },
        },
      );
      const expected =
        pending.mode === 'operate'
          ? 'operatorToken'
          : pending.mode === 'add-passkey'
            ? 'ok'
            : 'accessToken';
      if (!(expected in result))
        throw new DshError('IM_COMMUNITY_UNVERIFIED', 'Unexpected device receipt');
      if ('accessToken' in result) {
        this.operators.delete(site.origin);
        await this.storage.saveSession(site.origin, result);
      } else if ('operatorToken' in result) {
        this.operators.set(site.origin, result);
      }
      end();
    } catch (error) {
      if (
        error instanceof DshError &&
        !['IM_AUTH_PENDING', 'IM_RATE_LIMITED', 'IM_COMMUNITY_OFFLINE'].includes(error.code)
      ) {
        end(error.code);
      } else if (!(error instanceof DshError)) {
        end('IM_BACKEND_UNAVAILABLE');
      }
    }
  }

  async forget(origin: string) {
    await this.storage.forgetSession(origin);
    this.operators.delete(origin);
    this.flow.delete(origin);
    this.authErrors.delete(origin);
  }

  headers(auth: VerifiedSession) {
    const operator = this.operators.get(auth.site.origin);
    return {
      authorization: `Bearer ${auth.session.accessToken}`,
      ...(operator && Date.parse(operator.expiresAt) > Date.now()
        ? { 'x-dsh-operator-token': operator.operatorToken }
        : {}),
    };
  }

  async call<T>(
    site: Site,
    path: string,
    schema: z.ZodType<T>,
    options: {
      method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      data?: unknown;
      auth?: VerifiedSession;
      key?: string;
      rootOperator?: boolean;
    } = {},
  ) {
    const body = options.data === undefined ? undefined : Buffer.from(JSON.stringify(options.data));
    const headers = options.auth ? this.headers(options.auth) : undefined;
    const root =
      options.rootOperator &&
      site.rootOperator &&
      options.auth?.site === site &&
      headers?.['x-dsh-operator-token']
        ? await this.rootCredential?.(site.origin, site.nodeId).catch(() => undefined)
        : undefined;
    const response = await this.network.request(address(`${site.origin}/v1/community${path}`), {
      method: options.method,
      body,
      headers: {
        ...headers,
        ...(root ? { 'x-dsh-admin-token': root } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(options.key ? { 'idempotency-key': options.key } : {}),
      },
    });
    return responseJson(response, schema);
  }
}
