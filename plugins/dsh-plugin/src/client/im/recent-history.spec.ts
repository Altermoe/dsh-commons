import { afterEach, describe, expect, it, vi } from 'vitest';
import { setTransport } from '../api.js';
import type { Transport } from '../types.js';
import { readableRooms, RecentHistory } from './recent-history.js';
import { createImState } from './reducer.js';
import type { ImBootstrap, ImResourcePage } from './types.js';

const snapshot = createImState();

function history(ref: string, id: string) {
  const page: ImResourcePage = {
    view: 'messages',
    ref,
    items: [
      {
        id,
        chatId: ref,
        senderId: 'me',
        createdAt: '2026-12-01T11:00:00Z',
        content: { type: 'text', text: id },
      },
    ],
    users: [],
  };
  return Response.json({ community: { page } });
}

afterEach(() => setTransport(null));

describe('recent room history', () => {
  it('preserves recent pages across appends and pins and invalidates a rewound tail', () => {
    const room = {
      id: 'room',
      kind: 'group',
      color: 'blue',
      version: 1,
      allowedActions: { send: true, manage: true, announce: false, role: true, leave: true },
    } as const;
    const first = {
      id: 'a',
      chatId: 'room',
      senderId: 'me',
      createdAt: '2026-12-01T10:00:00Z',
      content: { type: 'text', text: 'A' },
    } as const;
    const initial: ImBootstrap = { ...snapshot, chats: [room], messages: { room: [first] } };
    const opened = readableRooms(initial);
    const appended = readableRooms(
      {
        ...initial,
        messages: { room: [{ ...first, id: 'b', createdAt: '2026-12-01T11:00:00Z' }] },
      },
      opened.rooms,
    );
    expect(appended.rooms.get('room')?.scope).toBe(opened.rooms.get('room')?.scope);
    const rewind = readableRooms(initial, appended.rooms);
    expect(rewind.rooms.get('room')?.scope).not.toBe(appended.rooms.get('room')?.scope);
    const pinned = readableRooms(
      { ...initial, chats: [{ ...room, pinnedMessageId: 'a', version: 2 }] },
      rewind.rooms,
    );
    expect(pinned.rooms.get('room')?.scope).toBe(rewind.rooms.get('room')?.scope);
    const hidden = readableRooms(
      { ...initial, personal: { room: { hidden: true } } },
      pinned.rooms,
    );
    expect(hidden.rooms.has('room')).toBe(false);
    expect(hidden.recent).toEqual([]);
  });

  it('shares an in-flight list preload with an opening reader and revalidates on the next visit', async () => {
    const delayed = Promise.withResolvers<Response>();
    const transport = vi
      .fn<Transport>()
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(history('room', 'updated'));
    setTransport(transport);
    const cache = new RecentHistory();
    const preload = cache.read('scope', 'room', snapshot);
    const opening = cache.read('scope', 'room', snapshot);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[0]).toBe('status?imVersion=1&view=messages&ref=room');
    expect(cache.peek('scope')).toBeUndefined();
    delayed.resolve(history('room', 'initial'));
    const first = await preload;
    expect(await opening).toEqual(first);
    expect(first.items[0]?.id).toBe('initial');
    const refresh = cache.read('scope', 'room', snapshot);
    expect(cache.peek('scope')).toEqual(first);
    expect((await refresh).items[0]?.id).toBe('updated');
    expect(cache.peek('scope')?.items[0]?.id).toBe('updated');
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('keeps the newer snapshot when the previous read completes last', async () => {
    const delayed = Promise.withResolvers<Response>();
    const transport = vi
      .fn<Transport>()
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(history('room', 'current'));
    setTransport(transport);
    const cache = new RecentHistory();
    const old = cache.read('scope', 'room', snapshot);
    await cache.read('scope', 'room', { ...snapshot });
    delayed.resolve(history('room', 'outdated'));
    await old;
    expect(cache.peek('scope')?.items[0]?.id).toBe('current');
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it.each([
    [503, 'IM_BACKEND_UNAVAILABLE', 'original'],
    [403, 'IM_FORBIDDEN', undefined],
    [401, 'IM_COMMUNITY_SIGN_IN_REQUIRED', undefined],
    [404, 'IM_NOT_FOUND', undefined],
  ] as const)('revalidates a cached page after %i %s', async (status, code, remaining) => {
    const transport = vi
      .fn<Transport>()
      .mockResolvedValueOnce(history('room', 'original'))
      .mockResolvedValueOnce(Response.json({ error: { code } }, { status }))
      .mockResolvedValueOnce(history('room', 'recovered'));
    setTransport(transport);
    const cache = new RecentHistory();
    await cache.read('scope', 'room', snapshot);
    await expect(cache.read('scope', 'room', snapshot)).rejects.toMatchObject({ status, code });
    expect(cache.peek('scope')?.items[0]?.id).toBe(remaining);
    await cache.read('scope', 'room', snapshot);
    expect(cache.peek('scope')?.items[0]?.id).toBe('recovered');
  });

  it('does not restore history removed by a new membership snapshot', async () => {
    const delayed = Promise.withResolvers<Response>();
    const transport = vi
      .fn<Transport>()
      .mockResolvedValueOnce(history('room', 'original'))
      .mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(history('kept-room', 'retained'));
    setTransport(transport);
    const cache = new RecentHistory();
    await cache.read('room', 'room', snapshot);
    const late = cache.read('room', 'room', snapshot);
    await cache.read('kept-room', 'kept-room', snapshot);
    cache.retain(['kept-room']);
    expect(cache.peek('room')).toBeUndefined();
    delayed.resolve(history('room', 'revoked'));
    await late;
    expect(cache.peek('room')).toBeUndefined();
    expect(cache.peek('kept-room')?.items[0]?.id).toBe('retained');
  });

  it('evicts the least recently read room even when its request is still in flight', async () => {
    const delayed = Promise.withResolvers<Response>();
    setTransport(async (path) => {
      const ref = new URL(path, 'https://host.test').searchParams.get('ref')!;
      return ref === 'slow' ? delayed.promise : history(ref, ref);
    });
    const cache = new RecentHistory();
    const late = cache.read('slow', 'slow', snapshot);
    for (let i = 1; i <= 24; i++) {
      const ref = 'room-' + i;
      await cache.read(ref, ref, snapshot);
    }
    delayed.resolve(history('slow', 'late'));
    await late;
    expect(cache.peek('slow')).toBeUndefined();
    await cache.read('room-1', 'room-1', snapshot);
    await cache.read('room-25', 'room-25', snapshot);
    expect(cache.peek('room-1')?.ref).toBe('room-1');
    expect(cache.peek('room-2')).toBeUndefined();
    expect(cache.peek('room-25')?.ref).toBe('room-25');
  });
});
