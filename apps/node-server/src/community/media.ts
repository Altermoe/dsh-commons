import { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  type BucketLocationConstraint,
} from '@aws-sdk/client-s3';
import { DshError } from '@dsh-commons/protocol';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { fileTypeFromBuffer } from 'file-type';
import { APP_CONFIG } from '../common/tokens.js';
import type { AppConfig, S3Config } from '../config/env.js';
import { DbService } from '../db/db.service.js';
import { IdentityService } from '../identity/identity.service.js';
import { NodeSettingsService } from '../identity/node-settings.service.js';
import { CommunityAuth } from './auth.js';
import { getRoom, manageRoom, readRoom, visibleMessages, writable } from './resources.js';
import {
  change,
  conflict,
  future,
  id,
  iso,
  missing,
  one,
  rows,
  time,
  unavailable,
  type Queryable,
} from './store.js';

export const PART_BYTES = 512 * 1024;
const UPLOAD_TTL = 3_600;
const MEDIA_SIZE_CAP = 8;
type Kind = 'image' | 'audio' | 'video' | 'file';
type Upload = {
  id: string;
  room_id: string;
  owner_id: string;
  name: string;
  kind: Kind;
  content_type: string | null;
  size: number;
  completed_at: Date | null;
  finalizing_until: Date | null;
  expires_at: Date;
  deleting: boolean;
};
export type MediaStart = { uploadId: string; name: string; kind: Kind; size: number };
const mediaTooLarge = (maxBytes: number) =>
  new DshError(
    'IM_MEDIA_TOO_LARGE',
    'The file exceeds this node’s upload limit. Choose a smaller file or ask the node administrator to check the upload limit.',
    { maxBytes },
  );

export function s3Client(config: S3Config) {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: config.credentials,
    forcePathStyle: config.forcePathStyle,
    maxAttempts: 2,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export async function initializeBucket(config: S3Config) {
  const client = s3Client(config);
  try {
    await client.send(new HeadBucketCommand({ Bucket: config.bucket }), {
      abortSignal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 404)
      throw error;
    await client.send(
      new CreateBucketCommand({
        Bucket: config.bucket,
        ...(config.region === 'us-east-1'
          ? {}
          : {
              CreateBucketConfiguration: {
                LocationConstraint: config.region as BucketLocationConstraint,
              },
            }),
      }),
      { abortSignal: AbortSignal.timeout(5_000) },
    );
  } finally {
    client.destroy();
  }
}

function validateType(content: Buffer, kind: Kind) {
  const allowed = {
    image: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'],
    audio: [
      'audio/wav',
      'audio/mpeg',
      'audio/ogg',
      'audio/opus',
      'audio/mp4',
      'audio/flac',
      'audio/aac',
    ],
    video: ['video/mp4', 'video/webm'],
  };
  if (kind === 'file') return 'application/octet-stream';
  return fileTypeFromBuffer(content)
    .catch(() => undefined)
    .then((detected) => {
      if (!detected || !allowed[kind].includes(detected.mime)) {
        throw new DshError(
          'IM_MEDIA_TYPE_UNSUPPORTED',
          'file bytes do not match a supported media type',
        );
      }
      return detected.mime;
    });
}

function partSize(upload: Upload, part: number) {
  const remaining = upload.size - part * PART_BYTES;
  return Math.max(0, Math.min(remaining, PART_BYTES));
}

function rangeFor(value: string | undefined, size: number) {
  if (!value) return undefined;
  const match = /^bytes=(\d{0,13})-(\d{0,13})$/.exec(value);
  const invalid = () =>
    new DshError('IM_MEDIA_RANGE_INVALID', 'requested byte range is not satisfiable', { size });
  if (!match || (!match[1] && !match[2])) throw invalid();
  if (!match[1] && Number(match[2]) === 0) throw invalid();
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size || end < start) throw invalid();
  return {
    header: `bytes=${start}-${end}`,
    content: `bytes ${start}-${end}/${size}`,
    length: end - start + 1,
  };
}

@Injectable()
export class CommunityMedia implements OnModuleDestroy {
  private readonly client?: S3Client;

  constructor(
    private readonly database: DbService,
    private readonly auth: CommunityAuth,
    private readonly identity: IdentityService,
    private readonly settings: NodeSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    if (config.s3) this.client = s3Client(config.s3);
  }

  private get db() {
    return this.database.db;
  }
  get enabled() {
    return !!this.client;
  }

  onModuleDestroy() {
    this.client?.destroy();
  }

  async probe() {
    if (!this.client) return;
    await this.client.send(new HeadBucketCommand({ Bucket: this.config.s3!.bucket }), {
      abortSignal: AbortSignal.timeout(4_000),
    });
  }

  private storage(uploadId: string) {
    if (!this.client)
      throw new DshError('IM_FEATURE_UNAVAILABLE', 'media storage is not configured');
    return {
      client: this.client,
      object: {
        Bucket: this.config.s3!.bucket,
        Key: `dsh-commons/${this.identity.nodeId.slice(4)}/${uploadId}`,
      },
    };
  }

  async start(roomId: string, input: MediaStart, token?: string, operatorDigest?: string) {
    if (!this.enabled)
      throw new DshError('IM_FEATURE_UNAVAILABLE', 'media storage is not configured');
    return change(this.db, async (tx) => {
      const actor = await this.writer(tx, roomId, token, operatorDigest);
      const existing = await one<Upload>(
        tx,
        sql`SELECT * FROM community_uploads WHERE id = ${input.uploadId}`,
      );
      const fileName = Array.from(input.name, (character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127 || character === '/' || character === '\\'
          ? '_'
          : character;
      }).join('');
      if (existing) {
        if (existing.owner_id !== actor || existing.room_id !== roomId) throw missing();
        if (
          existing.size !== input.size ||
          existing.name !== fileName ||
          existing.kind !== input.kind
        ) {
          throw conflict('upload ID was already used for different input');
        }
        this.checkExpiry(existing);
        return this.state(existing);
      }
      const { settings } = await this.settings.read(tx);
      const limit = this.settings.uploadLimitBytes(settings)!;
      if (input.size > limit) throw mediaTooLarge(limit);
      const count = await one<{ quantity: string }>(
        tx,
        sql`SELECT count(*) AS quantity FROM community_uploads
        WHERE owner_id = ${actor} AND expires_at > now() AND NOT EXISTS (
          SELECT 1 FROM community_message_media x WHERE x.upload_id = community_uploads.id
        )`,
      );
      if (Number(count?.quantity ?? 0) >= MEDIA_SIZE_CAP) {
        throw new DshError('IM_RATE_LIMITED', 'finish or send an existing upload first');
      }
      const upload = await one<Upload>(
        tx,
        sql`INSERT INTO community_uploads (id, room_id, owner_id, name, kind, size, expires_at)
        VALUES (${input.uploadId}, ${roomId}, ${actor}, ${fileName}, ${input.kind}, ${input.size}, ${future(UPLOAD_TTL)}) RETURNING *`,
      );
      return this.state(upload!);
    });
  }

  private state(upload: Upload) {
    return {
      uploadId: upload.id,
      partSize: PART_BYTES,
      partCount: Math.ceil(upload.size / PART_BYTES),
      expiresAt: iso(upload.expires_at),
      ready: upload.completed_at !== null,
    };
  }

  private checkExpiry(upload: Upload) {
    if (upload.deleting || time(upload.expires_at) <= Date.now()) throw missing();
  }

  private async writer(tx: Queryable, roomId: string, token?: string, operatorDigest?: string) {
    const session = await this.auth.session(tx, token);
    const room = await getRoom(tx, roomId, session.account_id);
    readRoom(room);
    writable(room);
    if (room.kind === 'channel') {
      await this.auth.operator(tx, session, operatorDigest);
      await manageRoom(tx, room, session.account_id);
    }
    return session.account_id;
  }

  private async authorize(
    tx: Queryable,
    uploadId: string,
    roomId: string,
    token?: string,
    operatorDigest?: string,
  ) {
    const actor = await this.writer(tx, roomId, token, operatorDigest);
    const upload = await one<Upload>(
      tx,
      sql`SELECT * FROM community_uploads
      WHERE id = ${uploadId} AND room_id = ${roomId} AND owner_id = ${actor}`,
    );
    if (!upload) throw missing();
    this.checkExpiry(upload);
    return upload;
  }

  async part(
    roomId: string,
    uploadId: string,
    index: number,
    content: Buffer,
    token?: string,
    operatorDigest?: string,
  ) {
    this.storage(uploadId);
    return change(this.db, async (tx) => {
      const upload = await this.authorize(tx, uploadId, roomId, token, operatorDigest);
      const size = partSize(upload, index);
      if (!size || size !== content.length)
        throw new DshError('IM_INVALID_INPUT', 'unexpected media part length');
      if (upload.completed_at) throw conflict('upload is already assembled');
      const previous = await one<{ data: Buffer }>(
        tx,
        sql`SELECT data FROM community_upload_parts
        WHERE upload_id = ${uploadId} AND part = ${index}`,
      );
      if (previous) {
        if (!content.equals(Buffer.from(previous.data)))
          throw conflict('part was already uploaded with different bytes');
      } else {
        await tx.execute(
          sql`INSERT INTO community_upload_parts (upload_id, part, data) VALUES (${uploadId}, ${index}, ${content})`,
        );
      }
      return { ok: true };
    });
  }

  async finish(roomId: string, uploadId: string, token?: string, operatorDigest?: string) {
    const { client, object } = this.storage(uploadId);
    const reservation = id();
    const prepared = await change(this.db, async (tx) => {
      const upload = await this.authorize(tx, uploadId, roomId, token, operatorDigest);
      if (upload.completed_at) return { upload };
      if (upload.finalizing_until && time(upload.finalizing_until) > Date.now()) {
        throw conflict('upload is already being assembled');
      }
      const parts = await rows<{ data: Buffer }>(
        tx,
        sql`SELECT data FROM community_upload_parts
        WHERE upload_id = ${uploadId} ORDER BY part`,
      );
      if (parts.length !== Math.ceil(upload.size / PART_BYTES))
        throw conflict('upload has missing parts');
      const lease = future(60);
      await tx.execute(sql`UPDATE community_uploads SET expires_at = GREATEST(expires_at, ${lease}),
        finalizing_id = ${reservation}, finalizing_until = ${lease} WHERE id = ${upload.id}`);
      return {
        upload,
        content: Buffer.concat(
          parts.map((part) => Buffer.from(part.data)),
          upload.size,
        ),
      };
    });
    if (prepared.content) {
      try {
        const contentType = await validateType(prepared.content, prepared.upload.kind);
        try {
          await client.send(
            new PutObjectCommand({
              ...object,
              Body: prepared.content,
              ContentType: contentType,
              ContentLength: prepared.upload.size,
            }),
            { abortSignal: AbortSignal.timeout(15_000) },
          );
        } catch {
          throw unavailable();
        }
        await change(this.db, async (tx) => {
          await this.authorize(tx, uploadId, roomId, token, operatorDigest);
          if (
            !(await one(
              tx,
              sql`UPDATE community_uploads SET content_type = ${contentType}, completed_at = now()
            WHERE id = ${uploadId} AND finalizing_id = ${reservation} RETURNING id`,
            ))
          ) {
            throw conflict('upload assembly reservation was withdrawn');
          }
          await tx.execute(sql`DELETE FROM community_upload_parts WHERE upload_id = ${uploadId}`);
        });
      } finally {
        await this.db
          .execute(sql`UPDATE community_uploads SET finalizing_id = NULL, finalizing_until = NULL
          WHERE id = ${uploadId} AND finalizing_id = ${reservation}`);
      }
    }
    return { mediaId: uploadId };
  }

  async download(roomId: string, uploadId: string, rangeValue?: string, token?: string) {
    const upload = await this.db.transaction(
      async (tx) => {
        const actor = (await this.auth.session(tx, token)).account_id;
        const room = await getRoom(tx, roomId, actor);
        readRoom(room);
        const record = await one<Upload>(
          tx,
          sql`SELECT u.* FROM community_uploads u WHERE u.id = ${uploadId}
        AND u.completed_at IS NOT NULL AND NOT u.deleting AND EXISTS (
          SELECT 1 FROM community_message_media x JOIN community_messages m ON m.id = x.message_id
          WHERE x.upload_id = u.id AND ${visibleMessages(room, actor)}
        )`,
        );
        if (!record) throw missing();
        return record;
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    const { client, object } = this.storage(upload.id);
    const range = rangeFor(rangeValue, upload.size);
    try {
      const answer = await client.send(new GetObjectCommand({ ...object, Range: range?.header }), {
        abortSignal: AbortSignal.timeout(60_000),
      });
      if (
        !(answer.Body instanceof Readable) ||
        answer.ContentLength !== (range?.length ?? upload.size) ||
        (range && answer.ContentRange !== range.content)
      ) {
        if (answer.Body instanceof Readable) answer.Body.destroy();
        throw unavailable();
      }
      return {
        stream: answer.Body,
        filename: upload.name,
        kind: upload.kind,
        contentType: upload.content_type!,
        length: answer.ContentLength,
        range: range?.content,
      };
    } catch {
      throw unavailable();
    }
  }

  async prune() {
    if (!this.client) return;
    const expired = await change(this.db, (tx) =>
      rows<{ id: string }>(
        tx,
        sql`
      UPDATE community_uploads SET deleting = true, expires_at = ${future(120)} WHERE id IN (
        SELECT u.id FROM community_uploads u WHERE u.expires_at <= now()
          AND (u.finalizing_until IS NULL OR u.finalizing_until <= now())
          AND NOT EXISTS (SELECT 1 FROM community_message_media x WHERE x.upload_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM community_pending_media x WHERE x.upload_id = u.id)
        ORDER BY u.expires_at LIMIT 10
      ) RETURNING id`,
      ),
    );
    for (const record of expired) {
      const { client, object } = this.storage(record.id);
      try {
        await client.send(new DeleteObjectCommand(object), {
          abortSignal: AbortSignal.timeout(4_000),
        });
        await this.db.execute(
          sql`DELETE FROM community_uploads WHERE id = ${record.id} AND deleting`,
        );
      } catch {
        // Keep the row until S3 confirms deletion so an outage cannot orphan the object.
      }
    }
  }
}
