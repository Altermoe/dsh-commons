import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { failureOf, isResourceUnavailable, readImPage } from '../api.js';
import { boundedMessagePage } from './history-window.js';
import type { ImCommand } from './commands.js';
import type { ImBootstrap, ImResourcePage } from './types.js';

type MessagePage = Extract<ImResourcePage, { view: 'messages' }>;
type Entry = {
  ref: string;
  page?: MessagePage;
  pending?: { snapshot: ImBootstrap; request: Promise<MessagePage> };
};

const MAX_ROOMS = 24;
const PRELOAD_ROOMS = 4;

/** Only the newest page survives navigation. Older pages belong to the open reader. */
export class RecentHistory {
  private readonly entries = new Map<string, Entry>();
  revision = 0;

  peek(scope: string) {
    return this.entries.get(scope)?.page;
  }

  forget(scope: string) {
    this.entries.delete(scope);
  }

  forgetRoom(ref: string) {
    this.revision++;
    for (const [scope, entry] of this.entries) {
      if (entry.ref === ref) this.forget(scope);
    }
  }

  retain(scopes: Iterable<string>) {
    const allowed = new Set(scopes);
    for (const scope of this.entries.keys()) {
      if (!allowed.has(scope)) this.forget(scope);
    }
  }

  read(scope: string, ref: string, snapshot: ImBootstrap): Promise<MessagePage> {
    const previous = this.entries.get(scope);
    if (previous?.pending?.snapshot === snapshot) return previous.pending.request;

    // Move the room to the newest position and detach old requests. A late
    // response can only update its own entry, even after eviction or revocation.
    const entry: Entry = { ref, page: previous?.page };
    this.entries.delete(scope);
    this.entries.set(scope, entry);
    if (this.entries.size > MAX_ROOMS) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.forget(oldest);
    }
    const request = readImPage('messages', ref).then(
      (page) => {
        entry.page = boundedMessagePage(page);
        entry.pending = undefined;
        return entry.page;
      },
      (error: unknown) => {
        entry.pending = undefined;
        if (isResourceUnavailable(failureOf(error))) entry.page = undefined;
        throw error;
      },
    );
    entry.pending = { snapshot, request };
    return request;
  }
}

type ReadableRoom = {
  scope: string;
  revision: number;
  visibility: string;
  version?: number;
  lastId?: string;
  lastAt?: string;
};

export function readableRooms(
  snapshot: ImBootstrap | null | undefined,
  previous?: Map<string, ReadableRoom>,
) {
  const rooms = new Map<string, ReadableRoom>();
  const active: { ref: string; scope: string; at: string }[] = [];
  if (!snapshot) return { rooms, recent: [] };
  for (const room of snapshot.chats) {
    const personal = snapshot.personal?.[room.id];
    if (!room.allowedActions || personal?.hidden || room.kind === 'saved') continue;
    const latest = snapshot.messages[room.id]?.at(-1);
    const prior = previous?.get(room.id);
    const visibility = JSON.stringify([!!latest, personal?.hiddenMessageIds]);
    // A rewind, or a version change with a different tail, can indicate a
    // deletion/clear. Pinning or renaming with the same tail preserves history.
    const consistent =
      prior &&
      prior.visibility === visibility &&
      (prior.lastId === latest?.id ||
        (prior.version === room.version && (prior.lastAt ?? '') <= (latest?.createdAt ?? '')));
    const revision = prior && !consistent ? prior.revision + 1 : (prior?.revision ?? 0);
    const scope = JSON.stringify([room.id, revision]);
    rooms.set(room.id, {
      scope,
      revision,
      visibility,
      version: room.version,
      lastId: latest?.id,
      lastAt: latest?.createdAt,
    });
    if (latest && !personal?.archived && !room.archived && !room.sharedArchived)
      active.push({ ref: room.id, scope, at: latest.createdAt });
  }
  active.sort((a, b) => b.at.localeCompare(a.at));
  return { rooms, recent: active.slice(0, PRELOAD_ROOMS) };
}

export function useRecentHistory(snapshot: ImBootstrap | null | undefined, preload: boolean) {
  const cache = useMemo(() => new RecentHistory(), [snapshot?.me.id]);
  const previous = useRef<Map<string, ReadableRoom>>();
  const { rooms, recent } = useMemo(() => readableRooms(snapshot, previous.current), [snapshot]);
  useLayoutEffect(() => {
    previous.current = rooms;
    cache.retain(Array.from(rooms.values(), (room) => room.scope));
  }, [cache, rooms]);

  useEffect(() => {
    if (!preload || !snapshot) return;
    let cancelled = false;
    // Host community reads share a queue. Warm a few active rooms serially
    // while the chat list is open and let navigation stop the remaining work.
    const warm = async () => {
      for (const { ref, scope } of recent) {
        if (cancelled || document.visibilityState !== 'visible') return;
        if (!cache.peek(scope)) {
          await cache.read(scope, ref, snapshot).catch(() => undefined);
        }
      }
    };
    const timer = setTimeout(() => void warm(), 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cache, preload, recent, snapshot]);
  // Personal hides and individual message deletions need not change the
  // room version or the list excerpt. Detach those pages before read-back.
  const invalidate = useCallback(
    (command: ImCommand) => {
      if (
        command.action === 'im.account.forget' ||
        command.action === 'im.account.revoke' ||
        command.action === 'im.community.leave'
      ) {
        cache.revision++;
        cache.retain([]);
      } else if (
        command.action === 'im.messages.delete' ||
        command.action === 'im.messages.clear' ||
        command.action === 'im.members.leave' ||
        command.action === 'im.channel.delete' ||
        (command.action === 'im.personal.update' &&
          ['hide', 'clear', 'hide-messages'].includes(command.operation))
      ) {
        cache.forgetRoom(command.chatId);
      }
    },
    [cache],
  );
  return useMemo(() => ({ cache, rooms, invalidate }), [cache, rooms, invalidate]);
}
