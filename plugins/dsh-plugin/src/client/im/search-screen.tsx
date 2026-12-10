/**
 * Global search: recent searches, filter chips and result groups for chats,
 * contacts and message content.
 *
 * The screen is stateless beyond the query and the active filter: every result
 * row is derived from the shared client state through the pure `model.ts`
 * selectors, and opening a result first records the query in the search history.
 * @module
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Translate } from '../types.js';
import type { SearchScreenProps } from './contracts.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { ImSearchFilter } from './nav.js';
import type { ImChat, ImContent, ImMessage, ImState, ImUser } from './types.js';
import type { ImMessageHit } from './model.js';
import {
  chatKindLabel,
  chatLastAt,
  chatTitle,
  formatBytes,
  formatDuration,
  formatListTime,
  messageById,
  searchChats,
  searchMessages,
  searchUsers,
  userName,
} from './model.js';
import {
  Avatar,
  ChipRadios,
  EmptyState,
  ListRow,
  Screen,
  SearchField,
  Section,
  TextButton,
} from './primitives.js';
import type { ChipOption } from './primitives.js';

/** One search tab: the seven message filters plus the combined "All" view. */
type SearchTab = 'all' | ImSearchFilter;

export interface GlobalSearchView {
  query: string;
  tab: SearchTab;
}

interface GlobalSearchScreenProps extends SearchScreenProps {
  initialView?: GlobalSearchView;
  onViewChange?: (view: GlobalSearchView) => void;
}

/** One group of message hits belonging to the same chat. */
interface HitGroup {
  chatId: string;
  hits: ImMessageHit[];
}

/** Filter-specific one-line summary of a message body. */
function contentSummary(state: ImState, content: ImContent, t: Translate): string {
  switch (content.type) {
    case 'text':
      return content.text;
    case 'photo':
      return content.caption ?? t('Photo');
    case 'video':
      return content.caption ?? t('Video');
    case 'voice':
      return `${t('Voice message')} · ${formatDuration(content.durationSec)}`;
    case 'audio':
      return `${content.title} · ${formatDuration(content.durationSec)}`;
    case 'file':
      return `${content.name} · ${formatBytes(content.sizeBytes)}`;
    case 'link':
      return `${content.title} · ${content.site}`;
    case 'location':
      return `${content.title} · ${content.address}`;
    case 'sticker':
      return `${content.emoji} ${t('Sticker')}`;
    case 'gif':
      return `${content.emoji} ${t('GIF')}`;
    case 'poll':
      return t('Poll');
    case 'contact':
      return `${t('Member')} · ${userName(state, content.userId)}`;
    case 'service':
      return content.text;
    default:
      return '';
  }
}

/** One chat result row. */
function ChatResultRow({ chat, onOpen }: { chat: ImChat; onOpen: () => void }): ReactNode {
  const { t, state } = useImApp();
  return (
    <button type="button" className="dshc-im-row" onClick={onOpen}>
      <Avatar name={chatTitle(chat)} color={chat.color} size="md" />
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{chatTitle(chat)}</span>
        <span className="dshc-im-row__subtitle">{chatKindLabel(chat.kind, t)}</span>
      </span>
      <span className="dshc-im-row__value">{formatListTime(chatLastAt(state, chat), t)}</span>
    </button>
  );
}

/** One contact result row. */
function UserResultRow({ user, onOpen }: { user: ImUser; onOpen: () => void }): ReactNode {
  const { t } = useImApp();
  return (
    <button type="button" className="dshc-im-row" onClick={onOpen}>
      <Avatar name={user.name} color={user.color} online={user.online} size="md" />
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{user.name}</span>
        <span className="dshc-im-row__subtitle">
          {user.username === undefined ? t('Member') : `@${user.username}`}
        </span>
      </span>
    </button>
  );
}

/** One message hit inside a chat group. */
function HitRow({ hit, onOpen }: { hit: ImMessageHit; onOpen: () => void }): ReactNode {
  const { t, state } = useImApp();
  const chat = state.chats.find((entry) => entry.id === hit.chatId);
  const message = messageById(state, hit.chatId, hit.messageId);
  const sender = senderName(state, hit, message, t);
  const senderUser =
    message === undefined || message.senderId === ''
      ? undefined
      : state.users.find((user) => user.id === message.senderId);
  const summary = message === undefined ? hit.text : contentSummary(state, message.content, t);
  const snippet = summary === '' ? hit.text : summary;
  return (
    <button type="button" className="dshc-im-hit" onClick={onOpen}>
      <Avatar
        name={sender}
        color={senderUser?.color ?? (chat === undefined ? undefined : chat.color)}
        size="sm"
      />
      <span className="dshc-im-hit__body">
        <span className="dshc-im-hit__top">
          <span className="dshc-im-hit__sender">{sender}</span>
          <span className="dshc-im-hit__time">{formatListTime(hit.createdAt, t)}</span>
        </span>
        <span className="dshc-im-hit__snippet">{snippet}</span>
      </span>
    </button>
  );
}

/** Display name of a hit sender, tolerating channel posts without a sender. */
function senderName(
  state: ImState,
  hit: ImMessageHit,
  message: ImMessage | undefined,
  t: Translate,
): string {
  if (message !== undefined && message.senderId === '') return t('Channel');
  if (hit.senderName !== '') return hit.senderName;
  const chat = state.chats.find((entry) => entry.id === hit.chatId);
  return chat === undefined ? t('Channel') : chatTitle(chat);
}

/** Global search screen. */
export function SearchScreen({
  filter,
  initialView,
  onViewChange,
}: GlobalSearchScreenProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [{ query, tab }, setView] = useState<GlobalSearchView>(
    () => initialView ?? { query: '', tab: filter ?? 'all' },
  );
  const changeView = (view: GlobalSearchView): void => {
    setView(view);
    onViewChange?.(view);
  };
  const changeQuery = (query: string): void => changeView({ query, tab });
  const trimmed = query.trim();
  const options: ChipOption<SearchTab>[] = [
    { value: 'all', label: t('All') },
    { value: 'chats', label: t('Chats') },
    { value: 'messages', label: t('Messages') },
  ];
  if (!state.features)
    options.push(
      { value: 'media', label: t('Media') },
      { value: 'files', label: t('Files') },
      { value: 'links', label: t('Links') },
      { value: 'music', label: t('Music') },
      { value: 'voice', label: t('Voice') },
    );
  const chatResults = useMemo(() => {
    if (trimmed === '' || (tab !== 'all' && tab !== 'chats')) return [];
    return searchChats(state, trimmed);
  }, [state, trimmed, tab]);
  const userResults = useMemo(() => {
    if (trimmed === '' || state.features || (tab !== 'all' && tab !== 'chats')) return [];
    return searchUsers(state, trimmed);
  }, [state, trimmed, tab]);
  const hits = useMemo(() => {
    if (trimmed === '' || tab === 'chats') return [];
    const found =
      tab === 'all'
        ? searchMessages(state, trimmed, 'messages')
        : searchMessages(state, trimmed, tab);
    return tab === 'all' ? found.slice(0, 8) : found;
  }, [state, trimmed, tab]);
  const groups = useMemo<HitGroup[]>(() => {
    const byChat = new Map<string, ImMessageHit[]>();
    for (const hit of hits) {
      const bucket = byChat.get(hit.chatId);
      if (bucket === undefined) byChat.set(hit.chatId, [hit]);
      else bucket.push(hit);
    }
    return [...byChat.entries()].map(([chatId, chatHits]) => ({ chatId, hits: chatHits }));
  }, [hits]);
  const remember = (): void => {
    if (trimmed === '') return;
    dispatch({ type: 'remember-search', query: trimmed });
  };
  const openChat = (chatId: string): void => {
    remember();
    ui.push({ name: 'chat', chatId });
  };
  const openUser = (userId: string): void => {
    remember();
    ui.push({ name: 'user', userId });
  };
  const openHit = (hit: ImMessageHit): void => {
    remember();
    ui.push({ name: 'chat', chatId: hit.chatId, messageId: hit.messageId });
  };
  const hasResults = chatResults.length + userResults.length + hits.length > 0;
  return (
    <Screen
      header={
        <div
          className="dshc-im-searchhead"
          onKeyDown={(event) => {
            if (event.key === 'Enter') remember();
          }}
        >
          <SearchField
            value={query}
            onChange={changeQuery}
            placeholder={t('Search')}
            maxLength={500}
            autoFocus
            onBack={() => ui.back()}
          />
          <div className="dshc-im-searchchips">
            <ChipRadios
              value={tab}
              options={options}
              onChange={(tab) => changeView({ query, tab })}
              label={t('Search filters')}
            />
          </div>
        </div>
      }
    >
      {trimmed === '' ? (
        <>
          <section className="dshc-im-searchblock">
            <header className="dshc-im-searchblock__head">
              <h3 className="dshc-im-searchblock__title">{t('Recent searches')}</h3>
              {state.recentSearches.length === 0 ? null : (
                <TextButton
                  label={t('Clear')}
                  onClick={() => dispatch({ type: 'clear-search-history' })}
                />
              )}
            </header>
            {state.recentSearches.length === 0 ? (
              <p className="dshc-im-note">{t('No recent searches yet.')}</p>
            ) : (
              <div className="dshc-im-recent">
                {state.recentSearches.map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    className="dshc-im-row"
                    onClick={() => changeQuery(entry)}
                  >
                    <span
                      className="dshc-im-row__tile dshc-im-row__tile--neutral"
                      aria-hidden="true"
                    >
                      <Icon name="clock" size={18} />
                    </span>
                    <span className="dshc-im-row__body">
                      <span className="dshc-im-row__title">{entry}</span>
                    </span>
                    <span className="dshc-im-row__chevron" aria-hidden="true">
                      <Icon name="arrow-up-right" size={16} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
          {state.features ? (
            <p className="dshc-im-note">{t('Search inside a chat to find older messages.')}</p>
          ) : (
            <Section title={t('Search tips')}>
              <ListRow
                icon="search"
                tone="accent"
                title={t('Search by name, @username or message text')}
              />
              <ListRow
                icon="funnel"
                tone="idle"
                title={t('Filter results to media, files, links or voice')}
              />
              <ListRow
                icon="arrow-up-right"
                tone="success"
                title={t('Results jump straight to the message in its chat')}
              />
            </Section>
          )}
        </>
      ) : hasResults ? (
        <>
          {chatResults.length === 0 ? null : (
            <Section title={t('Chats')}>
              {chatResults.map((chat) => (
                <ChatResultRow key={chat.id} chat={chat} onOpen={() => openChat(chat.id)} />
              ))}
            </Section>
          )}
          {userResults.length === 0 ? null : (
            <Section title={t('Members')}>
              {userResults.map((user) => (
                <UserResultRow key={user.id} user={user} onOpen={() => openUser(user.id)} />
              ))}
            </Section>
          )}
          {groups.length === 0 ? null : (
            <div className="dshc-im-hits">
              {groups.map((group) => {
                const chat = state.chats.find((entry) => entry.id === group.chatId);
                return (
                  <div className="dshc-im-hitgroup" key={group.chatId}>
                    <span className="dshc-im-hitgroup__title">
                      {chat === undefined ? t('Messages') : chatTitle(chat)}
                      <span className="dshc-im-hitgroup__count">{group.hits.length}</span>
                    </span>
                    {group.hits.map((hit) => (
                      <HitRow key={hit.messageId} hit={hit} onOpen={() => openHit(hit)} />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon="search"
          title={t('No results')}
          text={t('Nothing matches {query}.', { query: trimmed })}
        />
      )}
    </Screen>
  );
}
