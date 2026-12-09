import { useEffect, useRef } from 'react';
import { postJson } from '../api.js';
import { draftText } from './composer/draft.js';
import type { ImBootstrap, ImState } from './types.js';

export function useLocalPreferences(
  state: ImState,
  bootstrap: ImBootstrap | null | undefined,
  paused: boolean,
) {
  const stored = useRef<{ id: string; value: string }>();
  const current = state.features && bootstrap?.me.id === state.me.id;
  const { id } = state.me;
  const { drafts, folders, recentSearches, settings, blockedUsers } = state;
  useEffect(() => {
    if (!current) return;
    const preferences = {
      drafts: Object.fromEntries(
        Object.entries(drafts)
          .map(([id, parts]) => [id, draftText(parts)] as const)
          .filter(([, text]) => text !== '')
          .slice(-24)
          .map(([key, text]) => [key, text.slice(0, 8_000)]),
      ),
      folders: folders.filter((item) => !item.builtin).slice(-32),
      recentSearches: recentSearches.slice(0, 30),
      settings,
      blockedUsers: blockedUsers.slice(-100),
    };
    const value = JSON.stringify({ id, preferences });
    if (stored.current?.id !== id) {
      stored.current = { id, value };
      return;
    }
    if (paused || stored.current.value === value) return;
    const timeout = setTimeout(() => {
      void postJson('im/command', { action: 'im.preferences.update', principal: id, preferences })
        .then(() => {
          if (stored.current?.id === id) stored.current = { id, value };
        })
        .catch(() => undefined);
    }, 350);
    return () => clearTimeout(timeout);
  }, [blockedUsers, current, drafts, folders, id, paused, recentSearches, settings]);
}
