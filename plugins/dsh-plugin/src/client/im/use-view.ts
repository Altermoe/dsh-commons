import { useCallback, useEffect, useRef, useState } from 'react';
import { failureOf, readImPage } from '../api.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import type { ImBootstrap, ImResourcePage, ImState } from './types.js';

type View = ImResourcePage['view'];
type Page<V extends View> = Extract<ImResourcePage, { view: V }>;

export function useImView<V extends View>(view: V, ref: string, enabled: boolean, query?: string) {
  const { bootstrap } = useImApp();
  const latest = useRef(0);
  const [state, setState] = useState<{
    ref: string;
    query?: string;
    snapshot?: ImBootstrap | null;
    page?: Page<V>;
    failure?: Failure;
    busy: boolean;
  }>();
  const current =
    enabled && state?.ref === ref && state.query === query && state.snapshot === bootstrap
      ? state
      : undefined;
  const cursor = current?.page?.next;

  const load = useCallback(
    async (after?: string) => {
      if (!enabled || !bootstrap?.features) return;
      const serial = ++latest.current;
      setState((previous) => ({
        ref,
        query,
        snapshot: bootstrap,
        busy: true,
        ...(after && previous ? { page: previous.page } : {}),
      }));
      try {
        const page = await readImPage(view, ref, after, query);
        if (serial !== latest.current) return;
        setState((previous) => ({
          ref,
          query,
          snapshot: bootstrap,
          busy: false,
          page: after && previous?.page ? (merge(previous.page, page) as Page<V>) : page,
        }));
      } catch (error) {
        if (serial === latest.current)
          setState({ ref, query, snapshot: bootstrap, busy: false, failure: failureOf(error) });
      }
    },
    [bootstrap, enabled, query, ref, view],
  );

  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(
      () => {
        void load();
      },
      query ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      latest.current++;
    };
  }, [enabled, load, query]);
  return {
    page: current?.page,
    busy: current?.busy === true,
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
    return { ...after, items: [...before.items, ...after.items] };
  if (before.view === 'audit' && after.view === 'audit')
    return { ...after, items: [...before.items, ...after.items] };
  return after;
}

export function withView(state: ImState, page: ImResourcePage | undefined): ImState {
  if (!page) return state;
  if (page.view === 'audit') return { ...state, audit: page.items };
  const users = [
    ...new Map(
      [...state.users, ...(page.view === 'messages' ? page.users : page.items)].map((user) => [
        user.id,
        user,
      ]),
    ).values(),
  ];
  if (page.view === 'messages') {
    return {
      ...state,
      users,
      messages: { ...state.messages, [page.ref]: page.items },
      polls: { ...state.polls, ...page.polls },
    };
  }
  const byId = new Map(page.items.map((user) => [user.id, user]));
  for (const entry of state.memberships) {
    if (entry.chatId === page.ref && !byId.has(entry.userId)) {
      byId.set(entry.userId, { ...state.me, online: false, role: entry.role });
    }
  }
  return {
    ...state,
    users,
    chats: state.chats.map((chat) =>
      chat.id === page.ref ? { ...chat, memberIds: [...byId.keys()] } : chat,
    ),
    memberships: [
      ...state.memberships.filter((entry) => entry.chatId !== page.ref),
      ...[...byId.values()].map((user) => ({ chatId: page.ref, userId: user.id, role: user.role })),
    ],
    communities: state.communities.map((community) =>
      community.id === page.ref
        ? { ...community, memberCount: Math.max(community.memberCount, page.items.length) }
        : community,
    ),
  };
}
