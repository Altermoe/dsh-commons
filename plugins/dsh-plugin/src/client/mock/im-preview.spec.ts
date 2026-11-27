import { afterEach, describe, expect, it } from 'vitest';
import {
  readImPage,
  readPanelStatus,
  setTransport,
  submitImCommand,
  uploadImMedia,
} from '../api.ts';
import { createMockTransport, initialState } from './fixtures.ts';

function preview() {
  setTransport(createMockTransport(initialState(), { contract: 'v1', delayMs: 0 }));
}

afterEach(() => setTransport(null));

describe('versioned community preview', () => {
  it('loads a room and member directory through the versioned Host reads', async () => {
    preview();
    const { community } = await readPanelStatus();
    expect(community?.features).toEqual({ version: 1 });
    expect(community?.chats.find(({ id }) => id === 'chat-general')).toMatchObject({
      allowedActions: { send: true, manage: true },
      mediaEnabled: true,
    });
    expect(community?.messages['chat-general']).toHaveLength(1);
    const messages = await readImPage('messages', 'chat-general');
    expect(messages.items.length).toBeGreaterThan(1);
    expect(
      messages.items.some(({ attachments }) => attachments?.[0]?.name === 'preview-notes.txt'),
    ).toBe(true);
    const ref = community?.discovery?.accounts?.[0]?.directoryRef;
    expect(ref).toBeDefined();
    const directory = await readImPage('directory', ref!);
    expect(directory.items.length).toBeGreaterThan(1);
  });

  it('uploads binary file parts and reads the attachment back through history', async () => {
    preview();
    await readPanelStatus();
    const text = 'fixture contents\n'.repeat(10_000);
    const file = new File([text], 'attachment.txt', { type: 'text/plain' });
    const mediaId = await uploadImMedia('chat-general', file);
    const receipt = await submitImCommand(
      {
        action: 'im.messages.send',
        chatId: 'chat-general',
        content: { type: 'text', text: '' },
        mediaIds: [mediaId],
      },
      crypto.randomUUID(),
    );
    const messages = await readImPage('messages', 'chat-general');
    const attachment = messages.items.find(({ id }) => id === receipt.id)?.attachments?.[0];
    expect(attachment).toMatchObject({
      id: mediaId,
      name: file.name,
      size: file.size,
      kind: 'file',
    });
    const download = await fetch(attachment!.url);
    expect(await download.text()).toBe(text);
    URL.revokeObjectURL(attachment!.url);
  });

  it('does not send remaining upload requests to a replacement scene', async () => {
    const first = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
    const start = Promise.withResolvers<void>();
    setTransport(async (path, init) => {
      await start.promise;
      return first(path, init);
    });
    const upload = uploadImMedia('chat-general', new File(['contents'], 'attachment.txt'));
    const second = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
    const requests: string[] = [];
    setTransport((path, init) => {
      requests.push(path);
      return second(path, init);
    });
    start.resolve();
    await expect(upload).rejects.toMatchObject({ name: 'AbortError' });
    expect(requests).toEqual([]);
  });
});
