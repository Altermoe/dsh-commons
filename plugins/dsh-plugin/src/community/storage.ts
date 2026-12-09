import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { CommonsPluginError, type CredentialStoreLike } from '@dsh-commons/dsh-adapter';
import { DshError, nodeIdSchema, sha256Hex } from '@dsh-commons/protocol';
import {
  communityIdSchema as id,
  communityNameSchema,
  isCommunityOrigin,
} from '@dsh-commons/protocol/community';
import { z } from 'zod';
import { attachment, indexEntry, session, type AccountSession } from './wire.js';

export const MAX_SITES = 32;
export const MAX_SOURCES = 16;
export const MAX_FAVORITES = 500;
const originSchema = z.string().max(2048).refine(isCommunityOrigin);
const siteSchema = z.object({ origin: originSchema, nodeId: nodeIdSchema.optional() });
const operationSchema = z.object({
  id,
  origin: originSchema,
  nodeId: nodeIdSchema,
  accountId: id,
  action: z.string().max(80),
  hash: z.string().length(64),
  created: z.number().int(),
});
const sourceSchema = z.object({
  url: z.string().max(2048),
  title: z.string().max(120),
  entries: z.array(indexEntry).max(200),
  lastSuccessAt: z.iso.datetime(),
  error: z
    .enum(['IM_SOURCE_UNREACHABLE', 'IM_SOURCE_INVALID', 'IM_SOURCE_VERSION_UNSUPPORTED'])
    .optional(),
});
const savedSchema = z.object({
  id,
  text: z.string().max(8_000),
  createdAt: z.iso.datetime(),
  origin: originSchema.optional(),
  nodeId: nodeIdSchema.optional(),
  accountId: id.optional(),
  roomId: id.optional(),
  attachments: z.array(attachment).max(4).optional(),
});
export const favoriteKindSchema = z.enum(['community', 'channel', 'group', 'user']);
const favoriteSchema = z.object({
  kind: favoriteKindSchema,
  id,
  title: communityNameSchema,
  origin: originSchema,
  nodeId: nodeIdSchema,
  accountId: id,
});
export const preferenceSchema = z.object({
  drafts: z
    .record(z.string().regex(/^(?:saved|[a-f0-9]{64})$/), z.string().max(8_000))
    .refine((value) => Object.keys(value).length <= 24),
  folders: z
    .array(
      z.object({
        id: z.string().max(128),
        name: z.string().max(80),
        emoji: z.string().max(16).optional(),
        kinds: z
          .array(z.enum(['group', 'channel', 'saved']))
          .max(3)
          .optional(),
        unreadOnly: z.boolean().optional(),
      }),
    )
    .max(32),
  recentSearches: z.array(z.string().max(500)).max(30),
  blockedUsers: z.array(z.string().max(128)).max(100),
  settings: z.object({
    groupNotifications: z.boolean(),
    channelNotifications: z.boolean(),
    inAppPreview: z.boolean(),
    inAppSounds: z.boolean(),
    saveToGallery: z.boolean(),
    autoDownload: z.enum(['always', 'wifi', 'never']),
    textSize: z.number().int().min(75).max(200),
    wallpaper: z.enum(['plain', 'dots', 'grid']),
    corners: z.enum(['default', 'round', 'square']),
  }),
});
const dataSchema = z.object({
  version: z.literal(1),
  sites: z.array(siteSchema).max(MAX_SITES),
  sources: z.array(sourceSchema).max(MAX_SOURCES),
  operations: z.array(operationSchema).max(1_000),
  saved: z.array(savedSchema).max(500).default([]),
  favorites: z.array(favoriteSchema).max(MAX_FAVORITES).default([]),
  preferences: z
    .array(z.object({ principal: z.string().length(64), value: preferenceSchema }))
    .max(8)
    .default([]),
});

export type HostData = z.infer<typeof dataSchema>;
export type StoredSite = z.infer<typeof siteSchema>;
export type HostOperation = z.infer<typeof operationSchema>;
export type StoredSource = z.infer<typeof sourceSchema>;
export type SavedMessage = z.infer<typeof savedSchema>;

const emptyData = (): HostData => ({
  version: 1,
  sites: [],
  sources: [],
  operations: [],
  saved: [],
  favorites: [],
  preferences: [],
});

/** Metadata belongs to the owner of one DSH profile. Credentials use a separate store. */
export class CommunityStorage {
  readonly namespace: string;
  private readonly file: string | undefined;

  constructor(
    profile: unknown,
    private readonly credentials: () => CredentialStoreLike | undefined,
  ) {
    const directory = z.object({ dir: z.string() }).safeParse(profile).data?.dir;
    if (directory && isAbsolute(directory))
      this.file = join(directory, 'dsh-commons-community.json');
    this.namespace = this.file ? sha256Hex(this.file) : randomUUID();
  }

  get canSignIn() {
    return this.file !== undefined && this.credentials() !== undefined;
  }

  async load(): Promise<HostData> {
    if (!this.file) return emptyData();
    try {
      const raw = await readFile(this.file, 'utf8');
      if (raw.length > 16_000_000) throw new Error('State exceeds size limit');
      return dataSchema.parse(JSON.parse(raw) as unknown);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyData();
      throw new DshError('IM_BACKEND_UNAVAILABLE', 'Cannot read DSH community profile state');
    }
  }

  async save(data: HostData): Promise<void> {
    if (!this.file)
      throw new DshError('IM_FEATURE_UNAVAILABLE', 'DSH profile storage is unavailable');
    const path = this.file;
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
      const value = JSON.stringify(dataSchema.parse(data));
      if (value.length > 16_000_000) throw new Error('State exceeds size limit');
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(temp, value, { flag: 'wx', mode: 0o600 });
      await rename(temp, path);
    } catch {
      throw new DshError('IM_BACKEND_UNAVAILABLE', 'Cannot save DSH community profile state');
    } finally {
      await unlink(temp).catch(() => undefined);
    }
  }

  private secretRef(origin: string) {
    return `DSH_COMMONS_IM_${this.namespace.toUpperCase()}_${sha256Hex(origin).toUpperCase()}`;
  }

  private requireCredentials() {
    const store = this.credentials();
    if (store && this.file) return store;
    throw new CommonsPluginError(
      'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
      'DSH profile credentials are unavailable',
    );
  }

  async session(origin: string): Promise<AccountSession | undefined> {
    if (!this.canSignIn) return undefined;
    const value = await this.secret(() =>
      this.requireCredentials().resolve(this.secretRef(origin)),
    );
    if (!value?.value) return undefined;
    return this.secret(async () => session.parse(JSON.parse(value.value) as unknown));
  }

  async saveSession(origin: string, state: AccountSession): Promise<void> {
    await this.secret(() =>
      this.requireCredentials().set(this.secretRef(origin), JSON.stringify(state)),
    );
  }

  async forgetSession(origin: string): Promise<void> {
    await this.secret(() => this.requireCredentials().unset(this.secretRef(origin)));
  }

  async inviteToken(operation: HostOperation): Promise<string> {
    return this.secret(async () => {
      const store = this.requireCredentials();
      const ref = this.secretRef('invite-key');
      let key = (await store.resolve(ref))?.value;
      if (key === undefined) {
        key = randomBytes(32).toString('base64url');
        await store.set(ref, key);
      }
      return createHmac('sha256', Buffer.from(key, 'base64url'))
        .update(JSON.stringify([operation.nodeId, operation.accountId, operation.id]))
        .digest('base64url');
    });
  }

  private async secret<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch {
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
        'Cannot access DSH profile credentials',
      );
    }
  }
}
