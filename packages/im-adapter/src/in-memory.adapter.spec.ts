import { describe, expect, it } from 'vitest';
import { InMemoryImAdapter } from './in-memory.adapter.ts';

describe('InMemoryImAdapter', () => {
  it('joins the bot when a channel is ensured', async () => {
    const adapter = new InMemoryImAdapter('@bot:local');
    await adapter.ensureChannel('!room:local');
    expect(await adapter.listMembers('!room:local')).toEqual(['@bot:local']);
  });

  it('adds members and lists them sorted', async () => {
    const adapter = new InMemoryImAdapter('@bot:local');
    await adapter.ensureChannel('!room:local');
    await adapter.joinChannel('!room:local', '@zoe:local');
    await adapter.joinChannel('!room:local', '@alice:local');
    expect(await adapter.listMembers('!room:local')).toEqual([
      '@alice:local',
      '@bot:local',
      '@zoe:local',
    ]);
  });

  it('posts messages in order with metadata', async () => {
    const adapter = new InMemoryImAdapter();
    await adapter.ensureChannel('!room:local');
    const first = await adapter.postMessage('!room:local', {
      body: 'first',
      metadata: { catalog: { entries: 1 } },
    });
    const second = await adapter.postMessage('!room:local', { body: 'second', format: 'html' });

    expect(first.id).not.toBe(second.id);
    const messages = await adapter.listMessages('!room:local');
    expect(messages.map((message) => message.body)).toEqual(['first', 'second']);
    expect(messages[0]?.metadata).toEqual({ catalog: { entries: 1 } });
    expect(messages[1]?.format).toBe('html');
  });

  it('refuses to post into a channel that does not exist', async () => {
    const adapter = new InMemoryImAdapter();
    await expect(adapter.postMessage('!missing:local', { body: 'x' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('limits the number of returned messages', async () => {
    const adapter = new InMemoryImAdapter();
    await adapter.ensureChannel('!room:local');
    for (let index = 0; index < 5; index += 1) {
      await adapter.postMessage('!room:local', { body: `message-${index}` });
    }
    const messages = await adapter.listMessages('!room:local', 2);
    expect(messages.map((message) => message.body)).toEqual(['message-3', 'message-4']);
  });

  it('maps message events and ignores everything else', () => {
    const adapter = new InMemoryImAdapter();
    expect(
      adapter.mapEvent({
        type: 'm.room.message',
        room_id: '!room:local',
        sender: '@alice:local',
        content: { body: 'hello' },
      }),
    ).toMatchObject({ type: 'message', channelId: '!room:local', senderId: '@alice:local' });
    expect(adapter.mapEvent({ type: 'm.typing' })).toBeNull();
    expect(adapter.mapEvent(null)).toBeNull();
    expect(adapter.mapEvent('not-an-event')).toBeNull();
  });
});
