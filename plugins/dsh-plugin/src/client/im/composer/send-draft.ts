import { transportIsCurrent, uploadImMedia } from '../../api.js';
import type { ImCommand, ImCommandReceipt } from '../commands.js';
import { draftText, MAX_DRAFT_MEDIA, MAX_DRAFT_TEXT, type DraftPart } from './draft.js';

interface DraftSubmission {
  chatId: string;
  parts: readonly DraftPart[];
  replyToId?: string;
  isCurrent?: () => boolean;
}

/** Upload this snapshot's files, then publish the text and attachments as one message. */
export async function sendDraft(
  { chatId, parts, replyToId, isCurrent }: DraftSubmission,
  submit: (command: ImCommand) => Promise<ImCommandReceipt | null>,
): Promise<ImCommandReceipt | null> {
  const sameTransport = transportIsCurrent();
  const current = () => sameTransport() && isCurrent?.() !== false;
  const media = parts.filter((part) => part.type === 'media');
  const text = draftText(parts).trim();
  if (!current() || (!text && media.length === 0)) return null;
  if (media.length > MAX_DRAFT_MEDIA || text.length > MAX_DRAFT_TEXT) {
    throw Object.assign(new Error('Message exceeds the draft limits'), {
      code: 'IM_INVALID_INPUT',
    });
  }

  const mediaIds: string[] = [];
  try {
    for (const { id, file } of media) {
      if (!current()) return null;
      // Starting the same slot again reuses its completed upload or safely replays its parts.
      mediaIds.push(await uploadImMedia(chatId, file, { uploadId: id, isCurrent: current }));
    }
  } catch (error) {
    if (!current()) return null;
    throw error;
  }
  if (!current()) return null;
  return submit({
    action: 'im.messages.send',
    chatId,
    content: { type: 'text', text },
    ...(replyToId && { replyToId }),
    ...(mediaIds.length > 0 && { mediaIds }),
  });
}
