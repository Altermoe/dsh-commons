import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import { failureOf, isResourceUnavailable, readImPage } from '../api.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import {
  appendHistory,
  boundedMessagePage,
  historyPage,
  prependHistory,
  refreshHistory,
} from './history-window.js';
import type { HistorySegment, HistoryWindow, MessagePage } from './history-window.js';

type Action = 'refresh' | 'older' | 'newer' | 'latest';

function reader(cached?: MessagePage) {
  const window: HistoryWindow = {
    segments: cached ? [{ page: cached, revision: Symbol('prefetch') }] : [],
    newer: [],
  };
  return {
    window,
    page: cached,
    failedRevision: undefined as symbol | undefined,
    serial: 0,
    request: undefined as Action | undefined,
    failedAction: undefined as Action | undefined,
    failure: undefined as Failure | undefined,
    visible: [] as string[],
    atBottom: true,
  };
}

function visibleSegments(window: HistoryWindow, visible: string[]) {
  const indices = visible
    .map((id) => window.segments.findIndex(({ page }) => page.items.some((item) => item.id === id)))
    .filter((index) => index >= 0);
  const segments = indices.length
    ? window.segments.slice(Math.min(...indices), Math.max(...indices) + 1)
    : [];
  const tail = window.segments.at(-1);
  if (tail && (!segments.length || tail.cursor === undefined) && !segments.includes(tail)) {
    segments.push(tail);
  }
  return segments;
}

/** Recover the reader's visible range when arrivals move its first row outside the verified pages.
 * Modern rooms can read at a message directly. Older hosts can bridge a bounded number of pages.
 */
async function recoverVisible(
  current: HistoryWindow,
  visible: string[],
  fresh: HistorySegment,
  anchored: boolean,
  read: (cursor?: string, anchor?: string) => Promise<HistorySegment>,
  active: () => boolean,
): Promise<HistoryWindow> {
  const firstId = visible[0];
  const lastId = visible.at(-1);
  const target = current.segments.find(({ page }) => page.items.some((item) => item.id === lastId));
  const focus = anchored ? target?.page.items.at(-1)?.id : undefined;
  const head = focus ? await read(undefined, focus) : fresh;
  let window: HistoryWindow = { focus, segments: [head], newer: [] };
  // Bound recovery even if the visible message was concurrently removed.
  const budget = focus ? visibleSegments(current, visible).length + 1 : 8;
  for (let count = 1; count < budget && active(); count++) {
    const oldest = window.segments[0]!;
    if (
      !oldest.page.next ||
      window.segments.some(({ page }) => page.items.some((item) => item.id === firstId))
    )
      break;
    window = prependHistory(window, await read(oldest.page.next, focus));
  }
  return window;
}

/** A recent room caches just its head. Each open reader owns its bounded history window. */
export function useChatHistory(ref: string, enabled: boolean, anchor?: string) {
  const { bootstrap, recentHistory } = useImApp();
  const cache = recentHistory?.cache;
  const roomScope = recentHistory?.rooms.get(ref)?.scope;
  const anchored = !!bootstrap?.chats.find((room) => room.id === ref)?.anchoredHistory;
  const recentScope = enabled && !anchor ? roomScope : undefined;
  const session = useMemo(
    () => reader(recentScope ? cache?.peek(recentScope) : undefined),
    [anchor, bootstrap?.me.id, cache, cache?.revision, enabled, recentScope, ref, roomScope],
  );
  const revision = useMemo(() => Symbol('snapshot'), [bootstrap]);
  const [, redraw] = useReducer((revision: number) => revision + 1, 0);

  const load = useCallback(
    async (action: Action) => {
      if (!enabled || !bootstrap) return;
      if (session.request === action) return;
      if (session.request && action !== 'latest') {
        // User navigation can supersede a background check. Double scroll events share a request.
        if (session.request !== 'refresh') return;
      }
      const current = session.window;
      const oldest = current.segments[0];
      const cursor =
        action === 'older'
          ? oldest?.page.next
          : action === 'newer'
            ? current.newer.at(-1)
            : undefined;
      if ((action === 'older' && !cursor) || (action === 'newer' && !current.newer.length)) return;

      const serial = ++session.serial;
      let requestedFocus: string | undefined;
      const read = async (cursor?: string, focus = anchor): Promise<HistorySegment> => {
        requestedFocus = focus;
        const page =
          recentScope && cache && !cursor && !focus
            ? await cache.read(recentScope, ref, bootstrap)
            : boundedMessagePage(await readImPage('messages', ref, cursor, undefined, focus));
        // A repeated boundary cannot advance the reader and would create a scroll-triggered loop.
        return {
          cursor,
          revision,
          page:
            page.items.length === 0 || (cursor && page.next === cursor)
              ? { ...page, next: undefined }
              : page,
        };
      };
      const fetchWindow = async (): Promise<HistoryWindow | undefined> => {
        let window: HistoryWindow;
        if (action === 'refresh' && current.segments.length > 0) {
          window = current;
          const checks = visibleSegments(current, session.visible);
          for (const segment of checks) {
            if (segment.revision === revision) continue;
            const fresh = await read(segment.cursor, current.focus ?? anchor);
            if (serial !== session.serial) return;
            const preserveOldest = !session.atBottom && checks.includes(current.segments[0]!);
            window = refreshHistory(window, fresh, preserveOldest);
            const firstVisible = session.visible[0];
            if (
              !session.atBottom &&
              !current.focus &&
              !anchor &&
              !segment.cursor &&
              fresh.page.next &&
              firstVisible &&
              !window.segments.some(
                ({ page, revision: checked }) =>
                  checked === revision && page.items.some((item) => item.id === firstVisible),
              )
            ) {
              window = await recoverVisible(
                current,
                session.visible,
                fresh,
                anchored,
                read,
                () => serial === session.serial && !session.atBottom,
              );
              if (serial !== session.serial) return;
              if (session.atBottom) window = { segments: [fresh], newer: [] };
              break;
            }
          }
        } else {
          const segment = await read(
            cursor,
            action === 'latest' ? anchor : (current.focus ?? anchor),
          );
          if (serial !== session.serial) return;
          if (action === 'older') window = prependHistory(current, segment);
          else if (action === 'newer') window = appendHistory(current, segment);
          else window = { segments: [segment], newer: [] };
        }
        return window;
      };
      session.request = action;
      redraw();
      try {
        const window = await fetchWindow().catch(async (error: unknown) => {
          const failure = failureOf(error);
          if (
            serial !== session.serial ||
            !requestedFocus ||
            requestedFocus === anchor ||
            failure.code !== 'IM_NOT_FOUND' ||
            failure.status === 401 ||
            failure.status === 403
          )
            throw error;
          // An implicit history anchor can be deleted while the room is still readable.
          // Recheck access at the live head; a missing room or a revoked membership still clears the reader.
          return { segments: [await read()], newer: [] };
        });
        if (!window || serial !== session.serial) return;
        session.window = window;
        if (window !== current) session.page = historyPage(window);
        // Polls must leave a failed navigation retryable at its original cursor.
        if (
          action !== 'refresh' ||
          session.failedAction === 'refresh' ||
          !current.segments.length
        ) {
          session.failure = undefined;
          session.failedAction = undefined;
        }
      } catch (error) {
        if (serial !== session.serial) return;
        session.failedRevision = revision;
        const failure = failureOf(error);
        if (isResourceUnavailable(failure)) {
          if (roomScope) cache?.forget(roomScope);
          session.window = { segments: [], newer: [] };
          session.page = undefined;
          session.failedAction = 'latest';
          session.failure = failure;
        } else if (action !== 'refresh' || !session.page) {
          session.failedAction = action;
          session.failure = failure;
        }
      } finally {
        if (serial === session.serial) {
          session.request = undefined;
          redraw();
        }
      }
    },
    [anchor, anchored, bootstrap, cache, enabled, recentScope, ref, revision, roomScope, session],
  );

  // Scope changes discard the entire reader. Read-backs within a scope keep its position.
  useLayoutEffect(
    () => () => {
      session.serial++;
      session.request = undefined;
    },
    [session],
  );
  const revalidate = useCallback(() => {
    // Poll only the visible pages and the live head. A failed background read waits
    // for the next snapshot rather than immediately retrying on every render.
    if (
      !session.request &&
      session.failedRevision !== revision &&
      (!session.page ||
        visibleSegments(session.window, session.visible).some(
          (segment) => segment.revision !== revision,
        ))
    )
      void load('refresh');
  }, [load, revision, session]);
  useEffect(revalidate);
  const onVisibleMessage = useCallback(
    (first: string, last?: string) => {
      if (session.visible[0] === first && session.visible[1] === last) return;
      session.visible = last ? [first, last] : [first];
      revalidate();
    },
    [revalidate, session],
  );
  const onBottomChange = useCallback(
    (atBottom: boolean) => {
      session.atBottom = atBottom;
    },
    [session],
  );
  const older = useCallback(() => void load('older'), [load]);
  const newer = useCallback(() => void load('newer'), [load]);
  const latest = useCallback(() => void load('latest'), [load]);
  const retry = useCallback(() => void load(session.failedAction ?? 'refresh'), [load, session]);
  const head = session.window.segments.at(-1);
  return {
    page: session.page,
    confirmed: head?.revision === revision,
    busy: enabled && !!session.request && (session.request !== 'refresh' || !session.page),
    loading: enabled && !session.page && !session.failure,
    failure: session.failure,
    retry,
    more: session.page?.next ? older : undefined,
    later: session.window.newer.length ? newer : undefined,
    detached: !!session.window.focus || head?.cursor !== undefined,
    latest,
    onVisibleMessage,
    onBottomChange,
  };
}
