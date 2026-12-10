import { createHmac, randomBytes } from 'node:crypto';
import { DshError, sha256Hex } from '@dsh-commons/protocol';
import { communitySecretSchema } from '@dsh-commons/protocol/community';
import { Inject, Injectable } from '@nestjs/common';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { sql } from 'drizzle-orm';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig } from '../config/env.js';
import { NodeRootAdminService } from '../root-admin/root-admin.service.js';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import {
  change,
  conflict,
  forbidden,
  future,
  id,
  iso,
  missing,
  one,
  rows,
  time,
  type Queryable,
} from './store.js';

export type DeviceMode = 'create' | 'existing' | 'operate' | 'add-passkey' | 'recover';
export type Session = {
  id: string;
  account_id: string;
  access_until: Date;
};
export type CommunityOperatorCredentials = {
  operatorDigest?: string;
  rootCredential?: string;
};
type Device = {
  digest: string;
  mode: DeviceMode;
  label: string;
  session_id: string | null;
  account_id: string | null;
  denied_at: Date | null;
  redeemed_at: Date | null;
  expires_at: Date;
};
type Challenge = {
  challenge: string;
  device_digest: string;
  account_id: string;
  display_name: string | null;
  recovery_digest: string | null;
};
type Credential = { id: string; account_id: string; public_key: Buffer; counter: string };

const DEVICE_TTL = 600;
const ACCESS_TTL = 900;
const REFRESH_TTL = 30 * 24 * 60 * 60;
const OPERATOR_TTL = 600;
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const badProof = () => new DshError('IM_FORBIDDEN', 'passkey or recovery proof was rejected');
const expired = () =>
  new DshError('IM_AUTH_EXPIRED', 'device request is expired, denied or already consumed');
const signIn = () =>
  new DshError('IM_COMMUNITY_SIGN_IN_REQUIRED', 'a valid site session is required');
const stepUp = () => new DshError('IM_OPERATOR_REQUIRED', 'confirm a passkey to enable operations');

function secret() {
  return randomBytes(32).toString('base64url');
}

@Injectable()
export class CommunityAuth {
  constructor(
    private readonly database: DbService,
    private readonly identity: IdentityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly rootAdmin: NodeRootAdminService,
  ) {}

  private get db() {
    return this.database.db;
  }
  private get site() {
    return this.config.community!;
  }
  private get rpId() {
    return new URL(this.site.origin).hostname;
  }

  async limit(key: string, maxHits: number, seconds: number) {
    const until = future(seconds);
    const hit = await one<{ hits: number }>(
      this.db,
      sql`
      INSERT INTO community_auth_limits (bucket, hits, expires_at)
      VALUES (${sha256Hex(key)}, 1, ${until})
      ON CONFLICT (bucket) DO UPDATE SET
        hits = CASE WHEN community_auth_limits.expires_at <= now() THEN 1
          ELSE LEAST(community_auth_limits.hits + 1, ${maxHits + 1}) END,
        expires_at = CASE WHEN community_auth_limits.expires_at <= now()
          THEN EXCLUDED.expires_at ELSE community_auth_limits.expires_at END
      RETURNING hits
    `,
    );
    if (hit && hit.hits > maxHits) {
      throw new DshError('IM_RATE_LIMITED', 'try again later', { retryAfterSeconds: seconds });
    }
  }

  async session(db: Queryable, token?: string): Promise<Session> {
    if (!token) throw signIn();
    const session = await one<Session>(
      db,
      sql`
      SELECT id, account_id, access_until FROM community_sessions
      WHERE access_digest = ${sha256Hex(token)} AND revoked_at IS NULL AND access_until > now()
    `,
    );
    if (!session) throw signIn();
    return session;
  }

  async sessionById(db: Queryable, sessionId: string) {
    return one<Session>(
      db,
      sql`
      SELECT id, account_id, access_until FROM community_sessions
      WHERE id = ${sessionId} AND revoked_at IS NULL AND access_until > now()
    `,
    );
  }

  async operator(db: Queryable, session: Session, digest?: string | null) {
    if (
      !digest ||
      !(await one(
        db,
        sql`
      SELECT 1 FROM community_operators
      WHERE digest = ${digest} AND session_id = ${session.id} AND expires_at > now()
    `,
      ))
    )
      throw stepUp();
  }

  rootOperator(db: Queryable, credential?: string) {
    return credential ? this.rootAdmin.authorizes(credential, db) : false;
  }

  async start(mode: DeviceMode, label: string, accessToken?: string, operatorToken?: string) {
    const deviceCode = secret();
    const userCode = Array.from(randomBytes(8), (byte) => CODE_ALPHABET[byte % 32]).join('');
    const expiresAt = future(DEVICE_TTL);
    await change(this.db, async (tx) => {
      const session =
        mode === 'operate' || mode === 'add-passkey'
          ? await this.session(tx, accessToken)
          : undefined;
      if (mode === 'add-passkey' && session) {
        await this.operator(tx, session, operatorToken && sha256Hex(operatorToken));
      }
      await tx.execute(sql`
        INSERT INTO community_devices (digest, code_digest, mode, label, session_id, expires_at)
        VALUES (${sha256Hex(deviceCode)}, ${this.codeDigest(userCode)}, ${mode}, ${label}, ${session?.id ?? null}, ${expiresAt})
      `);
    });
    return {
      deviceCode,
      userCode,
      verificationUri: `${this.site.origin}/community/verify`,
      expiresIn: DEVICE_TTL,
      interval: 3,
    };
  }

  private codeDigest(code: string) {
    return createHmac('sha256', this.identity.privateKeyJwk.d)
      .update(`device-code:${code.toUpperCase()}`)
      .digest('hex');
  }

  private async device(db: Queryable, codeDigest: string): Promise<Device> {
    const target = await one<Device>(
      db,
      sql`SELECT * FROM community_devices WHERE code_digest = ${codeDigest}`,
    );
    return this.assertDevice(target);
  }

  private assertDevice(device?: Device): Device {
    if (!device || device.denied_at || device.redeemed_at || time(device.expires_at) <= Date.now())
      throw expired();
    return device;
  }

  private async deviceSession(tx: Queryable, device: Device): Promise<Session | undefined> {
    if (!device.session_id) return undefined;
    const session = await this.sessionById(tx, device.session_id);
    if (!session) throw expired();
    return session;
  }

  async options(code: string, displayName?: string, recoveryCode?: string) {
    await this.limit(`options:${code.toUpperCase()}`, 12, DEVICE_TTL);
    return change(this.db, async (tx) => {
      const device = await this.device(tx, this.codeDigest(code));
      if (device.account_id) throw conflict('device request was already approved');
      const session = await this.deviceSession(tx, device);
      const registration = ['create', 'add-passkey', 'recover'].includes(device.mode);
      const recoveryDigest =
        device.mode === 'recover' && communitySecretSchema.safeParse(recoveryCode).success
          ? sha256Hex(recoveryCode!)
          : null;
      const recovery =
        recoveryDigest &&
        (await one<{ account_id: string }>(
          tx,
          sql`
        SELECT account_id FROM community_recovery WHERE digest = ${recoveryDigest}
      `,
        ));
      if (device.mode === 'recover' && !recovery) throw badProof();
      const accountId = (recovery || session)?.account_id ?? id();
      if (device.mode === 'create' && !displayName) {
        throw new DshError('IM_INVALID_INPUT', 'display name is required for registration');
      }
      const account =
        session || recovery
          ? await one<{ display_name: string }>(
              tx,
              sql`SELECT display_name FROM community_accounts WHERE id = ${accountId}`,
            )
          : undefined;
      const name = account?.display_name ?? displayName ?? this.site.name;
      const options = registration
        ? await generateRegistrationOptions({
            rpName: this.site.name,
            rpID: this.rpId,
            userName: accountId,
            userDisplayName: name,
            userID: Buffer.from(accountId),
            attestationType: 'none',
            authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          })
        : await generateAuthenticationOptions({ rpID: this.rpId, userVerification: 'required' });
      await tx.execute(sql`
        INSERT INTO community_challenges (challenge, device_digest, account_id, display_name, recovery_digest, expires_at)
        VALUES (${options.challenge}, ${device.digest}, ${accountId}, ${name}, ${recoveryDigest}, ${future(120)})
      `);
      return {
        ceremony: registration ? 'register' : 'authenticate',
        mode: device.mode,
        label: device.label,
        options,
      };
    });
  }

  async verify(code: string, challengeValue: string, response: unknown) {
    await this.limit(`verify:${code.toUpperCase()}`, 12, DEVICE_TTL);
    const consumed = await change(this.db, async (tx) => {
      const device = await this.device(tx, this.codeDigest(code));
      if (device.account_id) throw conflict('device request was already approved');
      await this.deviceSession(tx, device);
      const challenge = await one<Challenge>(
        tx,
        sql`
        DELETE FROM community_challenges WHERE challenge = ${challengeValue}
          AND device_digest = ${device.digest} AND expires_at > now() RETURNING *
      `,
      );
      if (!challenge) throw badProof();
      return { device, challenge };
    });
    const { device, challenge } = consumed;
    if (device.mode === 'existing' || device.mode === 'operate') {
      await this.authenticate(device, response as AuthenticationResponseJSON, challenge);
    } else {
      await this.register(device, response as RegistrationResponseJSON, challenge);
    }
    return { approved: true };
  }

  private async approve(tx: Queryable, device: Device, accountId: string) {
    const current = this.assertDevice(
      await one<Device>(
        tx,
        sql`
      SELECT * FROM community_devices WHERE digest = ${device.digest}
    `,
      ),
    );
    if (current.account_id) throw conflict('device request was already approved');
    const session = await this.deviceSession(tx, current);
    if (session && session.account_id !== accountId) throw badProof();
    await tx.execute(
      sql`UPDATE community_devices SET account_id = ${accountId} WHERE digest = ${device.digest}`,
    );
  }

  private async register(device: Device, response: RegistrationResponseJSON, challenge: Challenge) {
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: this.site.origin,
      expectedRPID: this.rpId,
      requireUserVerification: true,
    }).catch(() => {
      throw badProof();
    });
    if (!result.verified) throw badProof();
    const credential = result.registrationInfo.credential;
    await change(this.db, async (tx) => {
      const accountId = challenge.account_id;
      if (await one(tx, sql`SELECT 1 FROM community_credentials WHERE id = ${credential.id}`)) {
        throw conflict('passkey already registered');
      }
      if (device.mode === 'create') {
        await tx.execute(sql`
          INSERT INTO community_accounts (id, display_name) VALUES (${accountId}, ${challenge.display_name})
        `);
      }
      if (device.mode === 'recover') {
        const used = await one(
          tx,
          sql`DELETE FROM community_recovery
          WHERE account_id = ${accountId} AND digest = ${challenge.recovery_digest} RETURNING digest`,
        );
        if (!used) throw badProof();
        await tx.execute(sql`DELETE FROM community_recovery WHERE account_id = ${accountId}`);
        await tx.execute(sql`UPDATE community_sessions SET revoked_at = now()
          WHERE account_id = ${accountId} AND revoked_at IS NULL`);
        await tx.execute(sql`DELETE FROM community_credentials WHERE account_id = ${accountId}`);
        await tx.execute(sql`UPDATE community_devices SET denied_at = now()
          WHERE account_id = ${accountId} AND redeemed_at IS NULL`);
      }
      await tx.execute(sql`
        INSERT INTO community_credentials (id, account_id, public_key, counter)
        VALUES (${credential.id}, ${accountId}, ${Buffer.from(credential.publicKey)}, ${credential.counter})
      `);
      await this.approve(tx, device, accountId);
    });
  }

  private async authenticate(
    device: Device,
    response: AuthenticationResponseJSON,
    challenge: Challenge,
  ) {
    if (typeof response?.id !== 'string' || response.id.length > 2048) throw badProof();
    await change(this.db, async (tx) => {
      const credential = await one<Credential>(
        tx,
        sql`SELECT * FROM community_credentials WHERE id = ${response.id}`,
      );
      if (!credential) throw badProof();
      const handle = Buffer.from(credential.account_id).toString('base64url');
      if (
        (response.response?.userHandle && response.response.userHandle !== handle) ||
        (device.session_id && challenge.account_id !== credential.account_id)
      )
        throw badProof();
      const result = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: this.site.origin,
        expectedRPID: this.rpId,
        requireUserVerification: true,
        credential: {
          id: credential.id,
          publicKey: new Uint8Array(credential.public_key),
          counter: Number(credential.counter),
        },
      }).catch(() => {
        throw badProof();
      });
      if (!result.verified) throw badProof();
      await tx.execute(sql`UPDATE community_credentials SET counter = ${result.authenticationInfo.newCounter}
        WHERE id = ${credential.id}`);
      await this.approve(tx, device, credential.account_id);
    });
  }

  async deny(code: string) {
    await this.limit(`deny:${code.toUpperCase()}`, 12, DEVICE_TTL);
    return change(this.db, async (tx) => {
      const device = await this.device(tx, this.codeDigest(code));
      await tx.execute(
        sql`UPDATE community_devices SET denied_at = now() WHERE digest = ${device.digest}`,
      );
      return { ok: true };
    });
  }

  async redeem(deviceCode: string) {
    const digest = sha256Hex(deviceCode);
    await this.limit(`redeem:${digest}`, 24, 60);
    return change(this.db, async (tx) => {
      const device = this.assertDevice(
        await one<Device>(tx, sql`SELECT * FROM community_devices WHERE digest = ${digest}`),
      );
      if (!device.account_id) throw new DshError('IM_AUTH_PENDING', 'waiting for device approval');
      const session = await this.deviceSession(tx, device);
      await tx.execute(
        sql`UPDATE community_devices SET redeemed_at = now() WHERE digest = ${digest}`,
      );
      if (device.mode === 'add-passkey') return { ok: true };
      if (device.mode === 'operate' && session) {
        const operatorToken = secret();
        const until = new Date(
          Math.min(future(OPERATOR_TTL).getTime(), time(session.access_until)),
        );
        await tx.execute(sql`INSERT INTO community_operators (digest, session_id, expires_at)
          VALUES (${sha256Hex(operatorToken)}, ${session.id}, ${until})`);
        return { operatorToken, expiresAt: iso(until) };
      }
      return this.issue(tx, device.account_id, device.label);
    });
  }

  async refresh(refreshToken: string) {
    return change(this.db, async (tx) => {
      const session = await one<Session & { label: string }>(
        tx,
        sql`SELECT * FROM community_sessions
        WHERE refresh_digest = ${sha256Hex(refreshToken)} AND revoked_at IS NULL AND refresh_until > now()`,
      );
      if (!session) throw signIn();
      return this.issue(tx, session.account_id, session.label, session.id);
    });
  }

  private async issue(tx: Queryable, accountId: string, label: string, sessionId: string = id()) {
    const accessToken = secret();
    const refreshToken = secret();
    const until = future(ACCESS_TTL);
    await tx.execute(sql`
      INSERT INTO community_sessions (id, account_id, label, access_digest, refresh_digest, access_until, refresh_until)
      VALUES (${sessionId}, ${accountId}, ${label}, ${sha256Hex(accessToken)}, ${sha256Hex(refreshToken)}, ${until}, ${future(REFRESH_TTL)})
      ON CONFLICT (id) DO UPDATE SET access_digest = EXCLUDED.access_digest, refresh_digest = EXCLUDED.refresh_digest,
        access_until = EXCLUDED.access_until, refresh_until = EXCLUDED.refresh_until
    `);
    return { sessionId, accountId, accessToken, refreshToken, expiresAt: iso(until) };
  }

  async sessions(token?: string) {
    return this.db.transaction(
      async (tx) => {
        const session = await this.session(tx, token);
        const devices = await rows<{ id: string; label: string; created_at: Date }>(
          tx,
          sql`
        SELECT id, label, created_at FROM community_sessions WHERE account_id = ${session.account_id}
          AND revoked_at IS NULL AND refresh_until > now() ORDER BY created_at DESC LIMIT 100
      `,
        );
        return devices.map((device) => ({
          id: device.id,
          label: device.label,
          createdAt: iso(device.created_at),
          current: device.id === session.id,
        }));
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async revoke(targetId: string, token?: string) {
    return change(this.db, async (tx) => {
      const session = await this.session(tx, token);
      if (
        !(await one(
          tx,
          sql`UPDATE community_sessions SET revoked_at = COALESCE(revoked_at, now())
        WHERE id = ${targetId} AND account_id = ${session.account_id} RETURNING id`,
        ))
      )
        throw missing();
      return { ok: true };
    });
  }

  async recoveryCodes(token?: string, operator?: string) {
    return change(this.db, async (tx) => {
      const session = await this.session(tx, token);
      await this.operator(tx, session, operator && sha256Hex(operator));
      await tx.execute(
        sql`DELETE FROM community_recovery WHERE account_id = ${session.account_id}`,
      );
      const codes = Array.from({ length: 8 }, secret);
      await tx.execute(sql`INSERT INTO community_recovery (digest, account_id) VALUES
        ${sql.join(
          codes.map((code) => sql`(${sha256Hex(code)}, ${session.account_id})`),
          sql`,`,
        )}`);
      return { codes };
    });
  }

  async credentials(token?: string) {
    const session = await this.session(this.db, token);
    const records = await rows<{ id: string; created_at: Date }>(
      this.db,
      sql`
      SELECT id, created_at FROM community_credentials WHERE account_id = ${session.account_id} ORDER BY created_at
    `,
    );
    return records.map((record) => ({ id: record.id, createdAt: iso(record.created_at) }));
  }

  async removeCredential(credentialId: string, token?: string, operator?: string) {
    return change(this.db, async (tx) => {
      const session = await this.session(tx, token);
      await this.operator(tx, session, operator && sha256Hex(operator));
      const rest = await one(
        tx,
        sql`SELECT 1 FROM community_credentials
        WHERE account_id = ${session.account_id} AND id <> ${credentialId}`,
      );
      if (!rest) throw forbidden();
      if (
        !(await one(
          tx,
          sql`DELETE FROM community_credentials
        WHERE id = ${credentialId} AND account_id = ${session.account_id} RETURNING id`,
        ))
      )
        throw missing();
      return { ok: true };
    });
  }

  async prune() {
    await this.db.execute(sql`DELETE FROM community_challenges WHERE expires_at <= now()`);
    await this.db.execute(sql`DELETE FROM community_devices WHERE expires_at <= now()`);
    await this.db.execute(sql`DELETE FROM community_operators WHERE expires_at <= now()`);
    await this.db.execute(sql`DELETE FROM community_auth_limits WHERE expires_at <= now()`);
  }
}
