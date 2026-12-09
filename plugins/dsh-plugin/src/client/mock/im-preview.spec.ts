import { afterEach, describe, expect, it } from 'vitest';
import {
  readImPage,
  readPanelStatus,
  setTransport,
  submitImCommand,
  uploadImMedia,
} from '../api.ts';
import type { DraftPart } from '../im/composer/draft.ts';
import { sendDraft } from '../im/composer/send-draft.ts';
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

  it('retries a mixed draft as one reply and reuses completed uploads', async () => {
    const room = 'chat-general';
    const first = {
      type: 'media',
      id: crypto.randomUUID(),
      file: new File(['one'], 'one.txt'),
    } as const;
    const second = {
      type: 'media',
      id: crypto.randomUUID(),
      file: new File(['two'], 'two.txt'),
    } as const;
    const parts: DraftPart[] = [
      { type: 'text', text: 'before ' },
      first,
      { type: 'text', text: 'between ' },
      second,
      { type: 'text', text: 'after' },
    ];
    const host = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
    const writes: string[] = [];
    let commands = 0;
    let interrupt = true;
    setTransport((path, init) => {
      if (path === 'im/command') commands++;
      if (init?.method === 'PUT') {
        const query = new URL(path, 'https://preview.test/').searchParams;
        const id = query.get('upload')!;
        writes.push(id);
        if (id === second.id && interrupt) {
          interrupt = false;
          throw new Error('interrupted part');
        }
      }
      return host(path, init);
    });
    const { community } = await readPanelStatus();
    const replyToId = community!.messages[room]![0]!.id;
    const draft = { chatId: room, parts, replyToId };
    await expect(sendDraft(draft, submitImCommand)).rejects.toThrow('interrupted part');
    expect(commands).toBe(0);
    expect(writes).toEqual([first.id, second.id]);
    const receipt = await sendDraft(draft, submitImCommand);
    expect(writes).toEqual([first.id, second.id, second.id]);
    expect(commands).toBe(1);
    const history = await readImPage('messages', room);
    const message = history.items.find(({ id }) => id === receipt?.id);
    expect(message).toMatchObject({
      replyToId,
      content: { type: 'text', text: 'before between after' },
      attachments: [
        { id: first.id, name: 'one.txt' },
        { id: second.id, name: 'two.txt' },
      ],
    });
    for (const file of message!.attachments!) URL.revokeObjectURL(file.url);
  });

  it('stops publishing the draft when the conversation changes during an upload', async () => {
    const host = createMockTransport(initialState(), { contract: 'v1', delayMs: 0 });
    const requests: string[] = [];
    let current = true;
    setTransport(async (path, init) => {
      requests.push(path);
      const result = await host(path, init);
      if (init?.method === 'PUT') current = false;
      return result;
    });
    const file = new File(['one'], 'one.txt');
    const parts: DraftPart[] = [file, file].map((file) => ({
      type: 'media',
      id: crypto.randomUUID(),
      file,
    }));
    const receipt = await sendDraft(
      { chatId: 'chat-general', parts, isCurrent: () => current },
      submitImCommand,
    );
    expect(receipt).toBeNull();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toContain('&part=0');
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
