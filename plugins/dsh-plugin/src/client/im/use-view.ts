import { useCallback, useEffect, useRef, useState } from 'react';
import { failureOf, isResourceUnavailable, readImPage } from '../api.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import type { ImResourcePage, ImState } from './types.js';

type View = ImResourcePage['view'];
type Page<V extends View> = Extract<ImResourcePage, { view: V }>;

export function useImView<V extends View>(
  view: V,
  ref: string,
  enabled: boolean,
  options?: { query?: string; anchor?: string },
) {
  const { bootstrap, recentHistory } = useImApp();
  const { query, anchor } = options ?? {};
  const roomScope = recentHistory?.rooms.get(ref)?.scope;
  const recentScope = enabled && view === 'messages' && !query && !anchor ? roomScope : undefined;
  const cache = recentHistory?.cache;
  const scope = JSON.stringify([bootstrap?.me.id, view, ref, query, anchor, recentScope]);
  const latest = useRef(0);
  const depth = useRef({ scope, pages: 1 });
  const [state, setState] = useState<{
    scope: string;
    page?: Page<V>;
    failure?: Failure;
    confirmedFor?: typeof bootstrap;
    busy: boolean;
  }>();
  const current = enabled && state?.scope === scope ? state : undefined;
  const cachedPage = recentScope ? (cache?.peek(recentScope) as Page<V> | undefined) : undefined;
  const page = current?.page ?? (current?.failure ? undefined : cachedPage);
  const cursor = page?.next;

  const load = useCallback(
    async (after?: string, refresh = false) => {
      if (!enabled) return;
      const serial = ++latest.current;
      const pages = depth.current.scope === scope ? depth.current.pages : 1;
      const sameRequest = () => serial === latest.current;
      setState((previous) => {
        const current = previous?.scope === scope ? previous : undefined;
        const page =
          current?.page ??
          (recentScope && !current?.failure
            ? (cache?.peek(recentScope) as Page<V> | undefined)
            : undefined);
        const settled = page !== undefined || current?.failure !== undefined;
        return { ...current, scope, page, busy: !refresh || !settled };
      });
      try {
        let page =
          recentScope && cache && bootstrap && !after
            ? ((await cache.read(recentScope, ref, bootstrap)) as Page<V>)
            : await readImPage(view, ref, after, query, anchor);
        if (!sameRequest()) return;
        let loaded = 1;
        // Polls and command read-backs revalidate the loaded range in order.
        // Moving cursors then cannot silently strand older pages after a refresh.
        while (!after && loaded < pages && page.next) {
          const next = await readImPage(view, ref, page.next, query, anchor);
          if (!sameRequest()) return;
          page = merge(page, next) as Page<V>;
          loaded++;
        }
        depth.current = { scope, pages: after ? pages + 1 : loaded };
        setState((previous) => ({
          scope,
          confirmedFor: after ? previous?.confirmedFor : bootstrap,
          busy: false,
          page:
            after && previous?.scope === scope && previous.page
              ? (merge(previous.page, page) as Page<V>)
              : page,
        }));
      } catch (error) {
        if (!sameRequest()) return;
        const failure = failureOf(error);
        if (roomScope && isResourceUnavailable(failure)) cache?.forget(roomScope);
        setState((previous) => {
          const current = previous?.scope === scope ? previous : undefined;
          if (isResourceUnavailable(failure)) return { scope, busy: false, failure };
          if (refresh && (current?.page || current?.failure)) return { ...current, busy: false };
          return { scope, busy: false, page: current?.page, failure };
        });
      }
    },
    [anchor, bootstrap, cache, enabled, query, recentScope, ref, roomScope, scope, view],
  );

  useEffect(() => {
    if (!enabled) {
      depth.current = { scope, pages: 1 };
      setState(undefined);
      return;
    }
    const delay = query && depth.current.scope !== scope ? 250 : 0;
    const timer = setTimeout(() => {
      void load(undefined, true);
    }, delay);
    return () => {
      clearTimeout(timer);
      latest.current++;
    };
  }, [bootstrap, enabled, load, query, scope]);
  return {
    page,
    confirmed: !!current?.page && current.confirmedFor === bootstrap,
    busy: enabled && (current?.busy ?? !page),
    loading: enabled && page === undefined && current?.failure === undefined,
    failure: current?.failure,
    retry: () => void load(),
    more: cursor ? () => void load(cursor) : undefined,
  };
}

function merge(before: ImResourcePage, after: ImResourcePage): ImResourcePage {
  if (before.view === 'messages' && after.view === 'messages') {
    const byId = new Map([...after.items, ...before.items].map((item) => [item.id, item]));
    const users = new Map([...before.users, ...after.users].map((user) => [user.id, user]));
    return {
      ...after,
      items: [...byId.values()],
      users: [...users.values()],
      polls: { ...after.polls, ...before.polls },
    };
  }
  if (before.view === 'members' && after.view === 'members')
    return { ...after, items: byId([...before.items, ...after.items]) };
  if (before.view === 'directory' && after.view === 'directory')
    return { ...after, items: byId([...before.items, ...after.items]) };
  if (before.view === 'member' && after.view === 'member')
    return { ...after, items: [...new Set([...before.items, ...after.items])] };
  if (before.view === 'audit' && after.view === 'audit')
    return { ...after, items: byId([...before.items, ...after.items]) };
  return after;
}

function byId<T extends { id: string }>(items: T[]): T[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

export function withView(state: ImState, page: Page<'messages' | 'members'> | undefined): ImState {
  if (!page) return state;
  const users = byId([...state.users, ...(page.view === 'messages' ? page.users : page.items)]);
  if (page.view === 'messages') {
    return {
      ...state,
      users,
      messages: { ...state.messages, [page.ref]: page.items },
      polls: { ...state.polls, ...page.polls },
    };
  }
  const members = new Map(page.items.map((user) => [user.id, user]));
  for (const entry of state.memberships) {
    if (entry.chatId === page.ref && entry.userId === state.me.id && !members.has(entry.userId)) {
      members.set(entry.userId, { ...state.me, online: false, role: entry.role });
    }
  }
  return {
    ...state,
    users,
    chats: state.chats.map((chat) =>
      chat.id === page.ref ? { ...chat, memberIds: [...members.keys()] } : chat,
    ),
    memberships: [
      ...state.memberships.filter((entry) => entry.chatId !== page.ref),
      ...[...members.values()].map((user) => ({
        chatId: page.ref,
        userId: user.id,
        role: user.role,
      })),
    ],
  };
}
