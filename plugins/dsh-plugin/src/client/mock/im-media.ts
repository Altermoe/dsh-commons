import { z } from 'zod';
import type { ImAttachment, ImBootstrap } from '../im/types.js';
import { MockImError } from './im-error.js';

const PART_SIZE = 128 * 1024;
const metaSchema = z.object({
  uploadId: z.uuid(),
  name: z.string().min(1).max(255),
  kind: z.enum(['image', 'video', 'audio', 'file']),
  size: z
    .number()
    .int()
    .positive()
    .max(8 * 1024 * 1024),
});

interface Upload {
  chatId: string;
  meta: z.output<typeof metaSchema>;
  parts: Map<number, Blob>;
  file?: ImAttachment;
}

/** A local-file preview of the Host's three upload steps. */
export function createImPreviewMedia() {
  const uploads = new Map<string, Upload>();
  const key = (client: string, seed: ImBootstrap, id: string) =>
    JSON.stringify([client, seed.me.id, id]);
  return {
    upload(seed: ImBootstrap, client: string, query: URLSearchParams, body: unknown, blob?: Blob) {
      const chatId = query.get('chat');
      if (
        !seed.chats.some(
          ({ id, kind, sharedArchived }) => id === chatId && kind === 'group' && !sharedArchived,
        ) ||
        !seed.memberships.some(({ chatId: id, userId }) => id === chatId && userId === seed.me.id)
      ) {
        throw new MockImError('IM_FORBIDDEN');
      }
      const id = query.get('upload');
      if (!id) {
        const result = metaSchema.safeParse(body);
        if (!result.success) throw new MockImError('IM_INVALID_INPUT');
        const meta = result.data;
        const ref = key(client, seed, meta.uploadId);
        const previous = uploads.get(ref);
        if (!previous) uploads.set(ref, { chatId: chatId!, meta, parts: new Map() });
        return {
          partSize: PART_SIZE,
          partCount: Math.ceil(meta.size / PART_SIZE),
          ready: !!previous?.file,
        };
      }
      const upload = uploads.get(key(client, seed, id));
      if (!upload || upload.chatId !== chatId) throw new MockImError('IM_NOT_FOUND');
      const { meta, parts } = upload;
      const count = Math.ceil(meta.size / PART_SIZE);
      const part = query.get('part');
      if (part !== null) {
        const index = Number(part);
        if (
          !blob ||
          !Number.isInteger(index) ||
          index < 0 ||
          index >= count ||
          blob.size !== Math.min(PART_SIZE, meta.size - index * PART_SIZE)
        ) {
          throw new MockImError('IM_INVALID_INPUT');
        }
        if (!upload.file) parts.set(index, blob);
        return { ok: true };
      }
      if (!upload.file) {
        if (parts.size !== count) throw new MockImError('IM_CONFLICT');
        const ordered = Array.from({ length: count }, (_, index) => parts.get(index)!);
        const content = new Blob(ordered, { type: ordered[0]?.type });
        upload.file = {
          id,
          name: meta.name,
          kind: meta.kind,
          size: meta.size,
          url: URL.createObjectURL(content),
        };
        parts.clear();
      }
      return { mediaId: id };
    },
    attachments(seed: ImBootstrap, client: string, body: Record<string, unknown>) {
      if (body.action !== 'im.messages.send' || body.mediaIds === undefined) return undefined;
      const result = z.array(z.uuid()).min(1).max(4).safeParse(body.mediaIds);
      if (!result.success) throw new MockImError('IM_INVALID_INPUT');
      return result.data.map((id) => {
        const upload = uploads.get(key(client, seed, id));
        if (!upload?.file || upload.chatId !== body.chatId) throw new MockImError('IM_NOT_FOUND');
        return upload.file;
      });
    },
  };
}
