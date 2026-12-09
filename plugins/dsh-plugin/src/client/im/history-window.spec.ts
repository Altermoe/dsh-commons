import { describe, expect, it } from 'vitest';
import {
  appendHistory,
  boundedMessagePage,
  historyPage,
  MAX_HISTORY_MESSAGES,
  prependHistory,
  refreshHistory,
} from './history-window.js';
import type { HistorySegment, HistoryWindow } from './history-window.js';

const revision = Symbol('snapshot');
const cursor = (end: number) => (end === 2000 ? undefined : 'before-' + end);

function segment(end: number, size = 25): HistorySegment {
  const start = end - size;
  return {
    cursor: cursor(end),
    revision,
    page: {
      ref: 'room',
      view: 'messages',
      next: cursor(start),
      items: Array.from({ length: size }, (_, i) => {
        const id = String(start + i);
        return {
          chatId: 'room',
          createdAt: id,
          senderId: id,
          id,
          content: { type: 'poll' as const, pollId: id },
        };
      }),
      users: Array.from({ length: size }, (_, i) => ({
        id: String(start + i),
        name: 'sender',
        color: '',
        online: false,
      })),
      polls: Object.fromEntries(
        Array.from({ length: size }, (_, i) => {
          const id = String(start + i);
          return [
            id,
            { id, question: '?', options: [], anonymous: false, multiple: false, quiz: false },
          ];
        }),
      ),
    },
  };
}

function open(end = 2000): HistoryWindow {
  return { segments: [segment(end)], newer: [] };
}

describe('bounded chat history', () => {
  it('retains the current range and bounded return cursors after reading thousands of rows', () => {
    let window = open();
    for (let end = 1975; end >= 25; end -= 25) {
      window = prependHistory(window, segment(end));
      const page = historyPage(window)!;
      const kept = new Set(page.items.map((item) => item.id));
      expect(page.items.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGES);
      expect(page.items[0]?.id).toBe(String(end - 25));
      expect(page.next).toBe(cursor(end - 25));
      expect(new Set(page.users.map((user) => user.id))).toEqual(kept);
      expect(new Set(Object.keys(page.polls!))).toEqual(kept);
      expect(window.newer.length).toBeLessThanOrEqual(32);
    }
    while (window.newer.length) {
      const end = Number(window.newer.at(-1)!.slice('before-'.length));
      const oldLatest = window.segments.at(-1)!.page.items.at(-1)!.id;
      window = appendHistory(window, segment(end));
      expect(historyPage(window)!.items).toHaveLength(MAX_HISTORY_MESSAGES);
      expect(window.segments.at(-1)!.page.items[0]!.id).toBe(String(Number(oldLatest) + 1));
    }
    expect(window.segments.at(-1)?.cursor).toBeDefined();
  });

  it('returns to the live head when all evicted newer pages were within the cursor budget', () => {
    let window = open();
    for (let end = 1975; end >= 1775; end -= 25) window = prependHistory(window, segment(end));
    expect(window.newer).toEqual([undefined, cursor(1975)]);
    window = appendHistory(window, segment(1975));
    window = appendHistory(window, segment(2000));
    expect(window.newer).toEqual([]);
    expect(window.segments.at(-1)?.cursor).toBeUndefined();
    expect(historyPage(window)?.items.at(-1)?.id).toBe('1999');
    expect(historyPage(window)?.items[0]?.id).toBe('1800');
  });

  it('revalidates edited or deleted rows and preserves the seam when new messages move the live page', () => {
    let window = prependHistory(open(), segment(1975));
    const tail = { ...segment(2003), cursor: undefined };
    tail.page.items[0]!.content = { type: 'text', text: 'edited' };
    window = refreshHistory(window, tail);
    const page = historyPage(window)!;
    expect(page.items.map((item) => Number(item.id))).toEqual(
      Array.from({ length: 53 }, (_, i) => 1950 + i),
    );
    expect(page.items.find((item) => item.id === '1978')?.content).toEqual({
      type: 'text',
      text: 'edited',
    });
    tail.page = { ...tail.page, items: tail.page.items.filter((item) => item.id !== '1981') };
    window = refreshHistory(window, tail);
    expect(historyPage(window)?.items.some((item) => item.id === '1981')).toBe(false);
    expect(historyPage(window)?.polls).not.toHaveProperty('1981');
  });

  it('drops a disconnected range and can resume at the returned cursor after a large burst', () => {
    const shifted = { ...segment(2500), cursor: undefined };
    const current = refreshHistory(prependHistory(open(), segment(1975)), shifted);
    expect(historyPage(current)?.items).toEqual(shifted.page.items);
    expect(current.segments[0]?.page.next).toBe(cursor(2475));
    const previous = prependHistory(current, segment(2475));
    expect(historyPage(previous)?.items).toHaveLength(50);
  });

  it('deduplicates overlapping pages and terminates empty or repeated results', () => {
    const overlapping = { ...segment(1980), cursor: cursor(1975) };
    let window = prependHistory(open(), overlapping);
    expect(historyPage(window)?.items).toHaveLength(45);
    window = prependHistory(window, overlapping);
    expect(historyPage(window)?.next).toBeUndefined();
    expect(window.segments).toHaveLength(2);
    const empty = segment(1975, 0);
    expect(historyPage(prependHistory(open(), empty))?.next).toBeUndefined();
  });

  it('bounds the first page independently and discards extra users and polls', () => {
    const page = segment(1000, 240).page;
    page.items[0]!.content = { type: 'contact', userId: 'extra' };
    page.items.at(-1)!.content = { type: 'contact', userId: 'kept-contact' };
    page.users.push({ id: 'kept-contact', color: '', name: 'contact', online: true });
    const kept = boundedMessagePage(page);
    expect(kept.items).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(kept.items[0]?.id).toBe('800');
    expect(kept.users).toHaveLength(MAX_HISTORY_MESSAGES + 1);
    expect(kept.polls).not.toHaveProperty('999');
    expect(kept.polls).not.toHaveProperty('799');
  });
});
