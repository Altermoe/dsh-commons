/**
 * In-chat search screen: one conversation's message history filtered by a
 * case-insensitive query, with hit snippets and jump-to-message navigation.
 *
 * Matching reuses `searchableText` so text, media captions, file names, poll
 * questions, link titles and contact names are all searchable in one place.
 * Snippets are rendered as plain text (never as markup): remote strings are
 * untrusted and only the matched slice is wrapped in a `<mark>` element.
 * @module
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import {
  chatById,
  chatMessages,
  chatTitle,
  formatListTime,
  searchableText,
  userById,
  userName,
} from './model.js';
import { Avatar, EmptyState, Screen, SearchField, TextButton } from './primitives.js';
import type { ImMessage } from './types.js';
import { useImView, withView } from './use-view.js';

/** Props of the in-chat search screen. */
export interface ChatSearchScreenProps {
  chatId: string;
  onJump: (messageId: string) => void;
}

/** One matched message plus the slice of text to highlight. */
interface ChatSearchHit {
  message: ImMessage;
  who: string;
  color: string | undefined;
  text: string;
}

/** Text before/inside/after one case-insensitive match, with ellipses. */
interface TextSnippet {
  before: string;
  hit: string;
  after: string;
}

/** Characters of context kept on each side of the matched slice. */
const SNIPPET_RADIUS = 46;

/** Cut a snippet around the first case-insensitive occurrence of `needle`. */
function snippetOf(text: string, needle: string): TextSnippet | null {
  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return null;
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(text.length, index + needle.length + SNIPPET_RADIUS);
  return {
    before: `${start > 0 ? '…' : ''}${text.slice(start, index)}`,
    hit: text.slice(index, index + needle.length),
    after: `${text.slice(index + needle.length, end)}${end < text.length ? '…' : ''}`,
  };
}

/** In-chat search drill-in. */
export function ChatSearchScreen({ chatId, onJump }: ChatSearchScreenProps): ReactNode {
  const { t, state: snapshot, ui } = useImApp();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const live = snapshot.features && chatById(snapshot, chatId)?.allowedActions !== undefined;
  const results = useImView('messages', chatId, !!live && needle !== '', { query: needle });
  const state = useMemo(() => withView(snapshot, results.page), [results.page, snapshot]);
  const chat = chatById(state, chatId);

  const hits = useMemo((): ChatSearchHit[] => {
    if (needle === '' || (live && !results.page)) return [];
    const rows: ChatSearchHit[] = [];
    for (const message of chatMessages(state, chatId)) {
      const text = [
        searchableText(state, message.content),
        ...(message.attachments ?? []).map(({ name }) => name),
      ]
        .filter(Boolean)
        .join(' · ');
      const who =
        message.senderId === ''
          ? chat === undefined
            ? ''
            : chatTitle(chat)
          : userName(state, message.senderId);
      // Match the body first and fall back to the sender name, so "ada" finds
      // Ada's messages even when the body is a photo without a caption.
      if (!live && !`${text} ${who}`.toLowerCase().includes(needle)) continue;
      rows.push({
        message,
        who,
        color:
          message.senderId === state.me.id
            ? state.me.color
            : (userById(state, message.senderId)?.color ?? chat?.color),
        text,
      });
    }
    return rows.reverse();
  }, [chat, chatId, live, needle, results.page, state]);

  return (
    <Screen
      header={
        <div className="dshc-im-chatsearch__head">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t('Search messages')}
            maxLength={live ? 120 : undefined}
            autoFocus
            onBack={() => ui.back()}
          />
          {needle === '' || results.busy || results.more || results.failure ? null : (
            <p className="dshc-im-chatsearch__count" role="status">
              {t('{count} results', { count: hits.length })}
            </p>
          )}
        </div>
      }
    >
      {needle === '' ? (
        <EmptyState
          icon="search"
          title={t('Search this chat')}
          text={t(
            live
              ? 'Find messages by text or attachment name.'
              : 'Find messages by text, caption or file name.',
          )}
        />
      ) : results.failure ? (
        <EmptyState
          icon="warning"
          title={t(results.failure.code)}
          action={<TextButton label={t('Retry')} onClick={results.retry} />}
        />
      ) : results.busy && !results.page ? (
        <p className="dshc-im-note" role="status">
          {t('Loading…')}
        </p>
      ) : hits.length === 0 ? (
        <EmptyState
          icon="search"
          title={t('No messages found')}
          text={t('Try a different search term.')}
        />
      ) : (
        <div className="dshc-im-chatsearch__list">
          {hits.map((hit) => {
            const snippet = snippetOf(hit.text, needle);
            return (
              <button
                key={hit.message.id}
                type="button"
                className="dshc-im-chatsearch__row"
                onClick={() => onJump(hit.message.id)}
                aria-label={t('Jump to message from {name}', { name: hit.who })}
              >
                <Avatar name={hit.who} color={hit.color} size="sm" />
                <span className="dshc-im-chatsearch__body">
                  <span className="dshc-im-chatsearch__who">
                    {hit.who}
                    <span className="dshc-im-chatsearch__time">
                      {formatListTime(hit.message.createdAt, t)}
                    </span>
                  </span>
                  <span className="dshc-im-chatsearch__snippet">
                    {snippet === null ? (
                      hit.text
                    ) : (
                      <>
                        {snippet.before}
                        <mark className="dshc-im-chatsearch__hit">{snippet.hit}</mark>
                        {snippet.after}
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {results.more ? (
        <TextButton label={t('Load more')} onClick={results.more} disabled={results.busy} />
      ) : null}
    </Screen>
  );
}
