import type { ImResourcePage } from './types.js';

export type MessagePage = Extract<ImResourcePage, { view: 'messages' }>;
export const MAX_HISTORY_MESSAGES = 200;
const MAX_RETURN_CURSORS = 32;

/** Pages are ordered oldest first. A cursor addresses its page, including undefined for the head. */
export interface HistorySegment {
  cursor?: string;
  page: MessagePage;
  revision: symbol;
}
export interface HistoryWindow {
  segments: HistorySegment[];
  /** A window held at a message while the live head is beyond its resident range. */
  focus?: string;
  newer: (string | undefined)[];
}

export function boundedMessagePage(page: MessagePage, items = page.items): MessagePage {
  const kept = [...new Map(items.map((item) => [item.id, item])).values()].slice(
    -MAX_HISTORY_MESSAGES,
  );
  const users = new Set<string>();
  const polls: NonNullable<MessagePage['polls']> = {};
  for (const item of kept) {
    users.add(item.senderId);
    if (item.content.type === 'contact') users.add(item.content.userId);
    if (item.content.type === 'poll') {
      const poll = page.polls?.[item.content.pollId];
      if (poll) polls[poll.id] = poll;
    }
  }
  const authors = new Map(
    page.users.filter((user) => users.has(user.id)).map((user) => [user.id, user]),
  );
  return { ...page, items: kept, users: [...authors.values()], polls };
}

function trim(segments: HistorySegment[], newer: HistoryWindow['newer'], loadingOlder: boolean) {
  let count = segments.reduce((sum, segment) => sum + segment.page.items.length, 0);
  while (count > MAX_HISTORY_MESSAGES || segments.length > MAX_HISTORY_MESSAGES) {
    const removed = loadingOlder ? segments.pop()! : segments.shift()!;
    if (loadingOlder) newer.push(removed.cursor);
    count -= removed.page.items.length;
  }
  return { segments, newer: newer.slice(-MAX_RETURN_CURSORS) };
}

export function prependHistory(window: HistoryWindow, segment: HistorySegment): HistoryWindow {
  // Some older hosts return their last page again for an expired cursor.
  const ids = new Set(window.segments.flatMap(({ page }) => page.items.map((item) => item.id)));
  const additions = segment.page.items.filter((item) => !ids.has(item.id));
  const first = window.segments[0];
  if (first && !additions.length) {
    return {
      ...window,
      segments: [
        { ...first, page: { ...first.page, next: undefined } },
        ...window.segments.slice(1),
      ],
    };
  }
  const repeated = window.segments.some(
    ({ cursor }) => cursor !== undefined && cursor === segment.page.next,
  );
  const page = boundedMessagePage(segment.page, additions);
  const older = { ...segment, page: repeated ? { ...page, next: undefined } : page };
  return { ...window, ...trim([older, ...window.segments], [...window.newer], true) };
}

/** Reconcile a fresh upper range against its lower neighbour. Real-time arrivals can move the seam. */
function joinNewer(older: HistorySegment[], fresh: HistorySegment): HistorySegment[] {
  const next = fresh.page.next;
  const first = fresh.page.items[0];
  if (!next || !first) return [fresh];
  for (let index = older.length - 1; index >= 0; index--) {
    const segment = older[index]!;
    if (next === segment.cursor) return [...older.slice(0, index + 1), fresh];
    const overlap = segment.page.items.findIndex((item) => item.id === first.id);
    if (overlap !== -1) {
      const prior = older.slice(0, index);
      if (overlap > 0) {
        prior.push({
          ...segment,
          cursor: next,
          page: boundedMessagePage(segment.page, segment.page.items.slice(0, overlap)),
        });
      }
      return [...prior, fresh];
    }
  }
  // No cursor or row bridges the gap (for example a full page of new arrivals).
  // Keep the authoritative range and let its cursor retrieve adjacent history.
  return [fresh];
}

export function appendHistory(window: HistoryWindow, segment: HistorySegment): HistoryWindow {
  return {
    ...window,
    ...trim(joinNewer(window.segments, segment), window.newer.slice(0, -1), false),
  };
}

export function refreshHistory(
  window: HistoryWindow,
  fresh: HistorySegment,
  preserveOldest = false,
): HistoryWindow {
  const index = window.segments.findIndex((segment) => segment.cursor === fresh.cursor);
  if (index < 0) return window;
  const previous = window.segments[index]!;
  const older = window.segments.slice(0, index);
  const lower =
    (!preserveOldest && index === 0) || previous.page.next === fresh.page.next
      ? [...older, fresh]
      : joinNewer([...older, previous], fresh);
  return {
    ...window,
    ...trim([...lower, ...window.segments.slice(index + 1)], [...window.newer], preserveOldest),
  };
}

export function historyPage({ segments }: HistoryWindow): MessagePage | undefined {
  const first = segments[0];
  if (!first || segments.length === 1) return first?.page;
  const pages = segments.map(({ page }) => page);
  return boundedMessagePage({
    ...first.page,
    items: pages.flatMap((page) => page.items),
    users: [
      ...new Map(pages.flatMap((page) => page.users).map((user) => [user.id, user])).values(),
    ],
    polls: Object.assign({}, ...pages.map((page) => page.polls)),
  });
}
