/**
 * One conversation: header, pinned message bar, message log and composer.
 *
 * The screen is a composition surface: it reads the community state through
 * `useImApp`, renders rows from `chat/message-row.tsx`, delegates message-body
 * variants to `chat/message-content.tsx` and opens the context actions provided
 * by `chat/context-menu.tsx`. Selection, reply/edit context and scroll position
 * are local to this screen.
 * @module
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { submitImCommand } from '../api.js';
import { SkeletonFeed } from '../components/skeleton.js';
import type { ImSheetItem } from './nav.js';
import type { MessageActionsEnv } from './chat/context-menu.js';
import {
  copyText,
  messageText,
  openDeleteConfirm,
  openForwardTargets,
  openMessageActions,
} from './chat/context-menu.js';
import { MessageRow } from './chat/message-row.js';
import { SelectionBar } from './chat/selection-bar.js';
import { Composer } from './composer.js';
import { clearSharedHistoryItem, leaveRoomItem, personalChatItems } from './chats/sheets.js';
import { chatFavoriteAction } from './favorite-actions.js';
import { JoinRoomButton } from './info/shared.js';
import { ImAppContext, useImApp } from './context.js';
import { Icon } from './icons.js';
import {
  canManageChat,
  canWriteChat,
  chatById,
  chatMessages,
  chatPresence,
  chatTitle,
  chatUnread,
  dayKey,
  excerptOf,
  formatDayLabel,
  messageById,
  pinnedMessage,
  userName,
} from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  Screen,
  ScreenHeader,
  TextButton,
  VerifiedBadge,
} from './primitives.js';
import type { ImMessage } from './types.js';
import { useImView, withView } from './use-view.js';

/** Props of the conversation screen. */
export interface ChatScreenProps {
  chatId: string;
  /** Message to scroll to and flash after arriving from search or a jump. */
  highlightMessageId?: string;
}

/** One element of the rendered conversation log. */
type ChatLogItem =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'unread'; key: string }
  | { kind: 'message'; key: string; message: ImMessage; previous: ImMessage | undefined };

const NO_MESSAGES: ImMessage[] = [];

/** Conversation drill-in screen. */
export function ChatScreen({ chatId, highlightMessageId }: ChatScreenProps): ReactNode {
  const app = useImApp();
  const room = app.bootstrap?.chats.find((chat) => chat.id === chatId);
  const enabled = !!room?.allowedActions && !app.bootstrap?.personal?.[chatId]?.hidden;
  const anchor = enabled && room.anchoredHistory ? highlightMessageId : undefined;
  const view = useImView('messages', chatId, enabled, { anchor });
  const summaryId = app.bootstrap?.messages[chatId]?.at(-1)?.id;
  const historyReady = !enabled || view.page !== undefined;
  return (
    <ImAppContext.Provider value={{ ...app, state: withView(app.state, view.page) }}>
      <ChatHistory
        chatId={chatId}
        highlightMessageId={highlightMessageId}
        focusedHistory={anchor !== undefined}
        historyReady={historyReady}
        readReady={
          historyReady && (!enabled || view.confirmed || view.page?.items.at(-1)?.id === summaryId)
        }
        summaryId={summaryId}
        onFocusMessage={
          room?.anchoredHistory
            ? (messageId) => app.ui.replace({ name: 'chat', chatId, messageId })
            : undefined
        }
        loadEarlier={view.more}
        loadingHistory={view.loading}
        loading={view.busy}
        error={view.failure?.code}
        retry={view.retry}
      />
    </ImAppContext.Provider>
  );
}

function ChatHistory({
  chatId,
  highlightMessageId,
  focusedHistory,
  historyReady,
  readReady,
  summaryId,
  onFocusMessage,
  loadEarlier,
  loadingHistory,
  loading,
  error,
  retry,
}: ChatScreenProps & {
  loadEarlier?: () => void;
  focusedHistory: boolean;
  historyReady: boolean;
  readReady: boolean;
  summaryId?: string;
  onFocusMessage?: (id: string | undefined) => void;
  loadingHistory: boolean;
  loading: boolean;
  error?: string;
  retry: () => void;
}): ReactNode {
  const app = useImApp();
  const { t, state, dispatch, ui, commands } = app;
  const chat = chatById(state, chatId);
  const messages = historyReady ? chatMessages(state, chatId) : NO_MESSAGES;
  const messageCount = messages.length;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const countRef = useRef(messageCount);
  countRef.current = messageCount;
  const lastCountRef = useRef(messageCount);
  const lastMessageRef = useRef<string>();
  const atBottomRef = useRef(true);

  // Use the snapshot tail at entry so a cached or newly arrived page can't
  // shift the unread divider. Older hosts can supply history without a summary.
  const unread = chat ? chatUnread(state, chat) : 0;
  const unreadAtOpen = useRef(unread);
  const lastIdAtOpen = useRef<string | null | undefined>(summaryId);
  if (readReady && !focusedHistory && lastIdAtOpen.current === undefined) {
    lastIdAtOpen.current = messages.at(-1)?.id ?? null;
  }

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set<string>());
  const selectedRef = useRef<ReadonlySet<string>>(selected);
  selectedRef.current = selected;
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [missed, setMissed] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const readRef = useRef('');
  const newest = messages.at(-1)?.id;
  const joined = !!chat?.allowedActions;
  useEffect(() => {
    if (!joined || !readReady || focusedHistory || !atBottom || unread === 0) return;
    const stamp = `${chatId}:${newest ?? ''}`;
    if (readRef.current === stamp) return;
    readRef.current = stamp;
    void submitImCommand(
      newest
        ? { action: 'im.personal.update', chatId, operation: 'read', messageId: newest }
        : { action: 'im.personal.update', chatId, operation: 'mark-read' },
    )
      .then(() => dispatch({ type: 'read', chatId, expectedLastId: summaryId ?? null }))
      .catch(() => {
        if (readRef.current === stamp) readRef.current = '';
      });
  }, [atBottom, chatId, dispatch, focusedHistory, joined, newest, readReady, summaryId, unread]);
  const jumpPages = useRef(0);
  useEffect(() => {
    jumpPages.current = 0;
  }, [chatId, highlightMessageId]);
  useEffect(() => {
    if (
      focusedHistory ||
      !highlightMessageId ||
      !loadEarlier ||
      loading ||
      jumpPages.current >= 5 ||
      messages.some((message) => message.id === highlightMessageId)
    )
      return;
    jumpPages.current++;
    loadEarlier();
  }, [focusedHistory, highlightMessageId, loadEarlier, loading, messages]);

  const scrollToBottom = useCallback(() => {
    const container = scrollRef.current;
    if (container === null) return;
    container.scrollTop = container.scrollHeight;
    atBottomRef.current = true;
    setAtBottom(true);
    setMissed(0);
  }, []);

  // Opening the tools or growing the draft shortens the viewport under the
  // reader. Keep its last line visible if it was pinned before the resize.
  const visibleChatId = chat?.id;
  useLayoutEffect(() => {
    const log = scrollRef.current;
    if (!log || focusedHistory) return;
    let previousHeight = log.clientHeight;
    const observer = new ResizeObserver(() => {
      const height = log.clientHeight;
      if (height === previousHeight) return;
      const previousBottom = Math.max(0, log.scrollHeight - previousHeight);
      previousHeight = height;
      if (Math.abs(previousBottom - log.scrollTop) <= 1) scrollToBottom();
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, [focusedHistory, scrollToBottom, visibleChatId]);

  const jumpToMessage = useCallback((messageId: string) => {
    const container = scrollRef.current;
    if (container === null) return false;
    const selector = `[data-message-id="${CSS.escape(messageId)}"]`;
    const target = container.querySelector<HTMLElement>(selector);
    if (target === null) return false;
    container.scrollTop +=
      target.getBoundingClientRect().top - container.getBoundingClientRect().top - 8;
    setHighlightId(messageId);
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 1800);
    return true;
  }, []);
  const focusMessage = (messageId: string) => {
    if (!jumpToMessage(messageId)) onFocusMessage?.(messageId);
  };

  const handleScroll = useCallback(() => {
    const container = scrollRef.current;
    if (container === null) return;
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    const next = remaining < 56;
    atBottomRef.current = next;
    setAtBottom(next);
    if (next) setMissed(0);
  }, []);

  useEffect(
    () => () => {
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  // Opening another conversation resets the whole local UI of the screen.
  useLayoutEffect(() => {
    lastCountRef.current = countRef.current;
    atBottomRef.current = true;
    setAtBottom(true);
    setMissed(0);
    setSelecting(false);
    setSelected(new Set<string>());
    setReplyToId(null);
    setEditingId(null);
    scrollToBottom();
  }, [chatId, scrollToBottom]);

  // New messages follow the bottom while the reader is there; otherwise they
  // accumulate into the "jump to latest" counter.
  useLayoutEffect(() => {
    const previousCount = lastCountRef.current;
    const previousLast = lastMessageRef.current;
    lastCountRef.current = messageCount;
    lastMessageRef.current = newest;
    if (messageCount === previousCount && newest === previousLast) return;
    if (atBottomRef.current) {
      scrollToBottom();
    } else if (!focusedHistory && newest !== previousLast && previousLast) {
      const previousIndex = messages.findIndex((message) => message.id === previousLast);
      if (previousIndex >= 0) setMissed((current) => current + (messageCount - previousIndex - 1));
    }
  }, [focusedHistory, messageCount, messages, newest, scrollToBottom]);

  useLayoutEffect(() => {
    if (highlightMessageId === undefined) return;
    jumpToMessage(highlightMessageId);
  }, [chatId, highlightMessageId, jumpToMessage, messageCount]);

  const replyTo = replyToId === null ? undefined : messageById(state, chatId, replyToId);
  const editing = editingId === null ? undefined : messageById(state, chatId, editingId);
  useEffect(() => {
    if (replyToId !== null && replyTo === undefined) setReplyToId(null);
    if (editingId !== null && editing === undefined) setEditingId(null);
  }, [editing, editingId, replyTo, replyToId]);

  const clearComposerContext = useCallback(() => {
    setReplyToId(null);
    setEditingId(null);
  }, []);

  const toggleSelected = useCallback((messageId: string) => {
    const next = new Set(selectedRef.current);
    if (next.has(messageId)) next.delete(messageId);
    else next.add(messageId);
    selectedRef.current = next;
    setSelected(next);
    if (next.size === 0) setSelecting(false);
  }, []);

  const exitSelection = useCallback(() => {
    setSelecting(false);
    setSelected(new Set<string>());
  }, []);

  const actionsEnv = useMemo<MessageActionsEnv | null>(() => {
    if (chat === undefined) return null;
    return {
      t,
      state,
      dispatch,
      commands,
      ui,
      chat,
      reply: (message: ImMessage) => {
        setEditingId(null);
        setReplyToId(message.id);
      },
      edit: (message: ImMessage) => {
        setReplyToId(null);
        setEditingId(message.id);
      },
      select: (message: ImMessage) => {
        setSelecting(true);
        setSelected(new Set([message.id]));
      },
      afterAction: exitSelection,
    };
  }, [chat, commands, dispatch, exitSelection, state, t, ui]);

  const openActions = useCallback(
    (message: ImMessage) => {
      if (actionsEnv !== null) openMessageActions(actionsEnv, message);
    },
    [actionsEnv],
  );

  const selectedMessages = useMemo(
    () => messages.filter((message) => selected.has(message.id)),
    [messages, selected],
  );

  const copySelected = useCallback(() => {
    if (selectedMessages.length === 0) return;
    const text = selectedMessages.map((message) => messageText(message, t)).join('\n\n');
    void copyText(text).then((ok) => {
      ui.toast(ok ? t('Copied') : t('Copy failed'), ok ? '📋' : '⚠️');
    });
  }, [selectedMessages, t, ui]);

  const forwardSelected = useCallback(() => {
    if (actionsEnv === null || selectedMessages.length === 0) return;
    openForwardTargets(actionsEnv, selectedMessages);
  }, [actionsEnv, selectedMessages]);

  const deleteSelected = useCallback(() => {
    if (actionsEnv === null || selectedMessages.length === 0) return;
    openDeleteConfirm(actionsEnv, selectedMessages);
  }, [actionsEnv, selectedMessages]);

  const openChatMenu = (event: MouseEvent<HTMLButtonElement>): void => {
    if (chat === undefined) return;
    const items: ImSheetItem[] = [...personalChatItems(app, chat)];
    const favorite = chatFavoriteAction(app, chat);
    if (favorite) items.unshift(favorite);
    if (chat.kind !== 'saved') {
      items.unshift({
        id: 'info',
        icon: 'info',
        label: chat.kind === 'channel' ? t('Channel details') : t('Group info'),
        onSelect: () => ui.push({ name: 'info', chatId }),
      });
    }
    if (messageCount > 0) {
      items.unshift({
        id: 'select',
        icon: 'checks',
        label: t('Select messages'),
        onSelect: () => setSelecting(true),
      });
    }
    if (canManageChat(state, chat)) items.push(clearSharedHistoryItem(app, chat));
    const leave = leaveRoomItem(app, chat);
    if (leave !== undefined) items.push(leave);
    ui.sheet({ title: chatTitle(chat), items }, event.currentTarget);
  };

  const openChatInfo = () => {
    if (chat !== undefined && chat.kind !== 'saved') ui.push({ name: 'info', chatId });
  };

  const logItems = useMemo<ChatLogItem[]>(() => {
    const items: ChatLogItem[] = [];
    const lastAtOpen = messages.findIndex((message) => message.id === lastIdAtOpen.current);
    const unreadIndex = Math.max(0, lastAtOpen + 1 - unreadAtOpen.current);
    let previousDay = '';
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      if (message === undefined) continue;
      if (!focusedHistory && unreadAtOpen.current > 0 && lastAtOpen >= 0 && index === unreadIndex) {
        items.push({ kind: 'unread', key: 'unread' });
      }
      const day = dayKey(message.createdAt);
      if (day !== previousDay) {
        items.push({
          kind: 'day',
          key: `day-${day}`,
          label: formatDayLabel(message.createdAt, t),
        });
        previousDay = day;
      }
      items.push({
        kind: 'message',
        key: message.id,
        message,
        previous: messages[index - 1],
      });
    }
    return items;
  }, [focusedHistory, messages, t]);

  if (chat === undefined) {
    return (
      <Screen fixed header={<ScreenHeader title={t('Chat not found')} onBack={() => ui.back()} />}>
        <EmptyState
          icon="chats"
          title={t('Chat not found')}
          text={t('This conversation is no longer available.')}
        />
      </Screen>
    );
  }

  const pinned = pinnedMessage(state, chatId);
  const pinnedId = pinned?.id ?? (chat.anchoredHistory ? chat.pinnedMessageId : undefined);
  const pinnedExcerpt =
    pinned === undefined
      ? ''
      : pinned.senderId === ''
        ? excerptOf(pinned.content, t)
        : `${userName(state, pinned.senderId)}: ${excerptOf(pinned.content, t)}`;
  const title = chat.kind === 'saved' ? t('Saved Messages') : chatTitle(chat);
  const subtitle =
    chat.kind === 'saved'
      ? t('{count} messages', { count: messageCount })
      : chatPresence(state, chat, t);
  const avatar = (
    <Avatar
      name={title}
      color={chat.color}
      icon={chat.kind === 'saved' ? 'saved' : undefined}
      size="sm"
    />
  );
  const writable = canWriteChat(chat);
  const canManage = canManageChat(state, chat);
  const showLatest = () => {
    if (focusedHistory) onFocusMessage?.(undefined);
    scrollToBottom();
  };

  const header = selecting ? (
    <SelectionBar
      t={t}
      count={selectedMessages.length}
      onClose={exitSelection}
      onCopy={copySelected}
      onForward={forwardSelected}
      onDelete={deleteSelected}
    />
  ) : (
    <ScreenHeader
      className="dshc-im-chat__header"
      onBack={() => ui.back()}
      avatar={avatar}
      title={
        <span className="dshc-im-chat__title">
          <span className="dshc-im-chat__title-text">{title}</span>
          {chat.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
        </span>
      }
      subtitle={subtitle}
      onTitleClick={chat.kind === 'saved' ? undefined : openChatInfo}
      actions={
        <>
          {chat.myRole !== undefined ? (
            <IconButton
              icon="search"
              label={t('Search in chat')}
              onClick={() => ui.push({ name: 'search', mode: 'chat', chatId })}
            />
          ) : null}
          <IconButton icon="more" label={t('More')} hasPopup="dialog" onClick={openChatMenu} />
        </>
      }
    />
  );

  const composerHint =
    chat.sharedArchived === true
      ? t('This room is archived and read-only.')
      : chat.kind === 'channel'
        ? t('Only authorized operators can post announcements.')
        : undefined;
  const footer = selecting ? undefined : chat.myRole === undefined ? (
    <JoinRoomButton chat={chat} />
  ) : (
    <>
      {writable && state.features && chat.kind === 'group' ? (
        <p className="dshc-im-guide__hint">
          {t('Posting to {group} · Visible to group members', { group: title })}
        </p>
      ) : null}
      <Composer
        key={JSON.stringify([state.me.id, editing?.id, writable])}
        chatId={chatId}
        replyTo={replyTo}
        editing={editing}
        onClearContext={clearComposerContext}
        onSent={focusedHistory ? showLatest : undefined}
        disabled={!writable}
        disabledHint={composerHint}
      />
    </>
  );

  const renderLogItem = (item: ChatLogItem): ReactNode => {
    if (item.kind === 'day') {
      return (
        <div key={item.key} className="dshc-im-chat__day">
          {item.label}
        </div>
      );
    }
    if (item.kind === 'unread') {
      return (
        <div key={item.key} className="dshc-im-chat__unread">
          <span>{t('Unread messages')}</span>
        </div>
      );
    }
    if (item.message.content.type === 'service') {
      return (
        <div key={item.key} className="dshc-im-chat__service">
          {item.message.content.emoji === undefined ? null : `${item.message.content.emoji} `}
          {item.message.content.text}
        </div>
      );
    }
    return (
      <MessageRow
        key={item.key}
        message={item.message}
        chat={chat}
        previous={item.previous}
        highlighted={highlightId === item.message.id}
        selecting={selecting}
        selected={selected.has(item.message.id)}
        onToggleSelect={toggleSelected}
        onOpenActions={openActions}
        onJumpTo={focusMessage}
      />
    );
  };

  return (
    <Screen fixed className="dshc-im-chat" header={header} footer={footer}>
      <div className="dshc-im-chat__body">
        {pinnedId === undefined ? null : (
          <div className="dshc-im-chat__pinned">
            <button
              type="button"
              className="dshc-im-chat__pinned-main"
              onClick={() => focusMessage(pinnedId)}
              aria-label={t('Pinned message')}
            >
              <span className="dshc-im-chat__pinned-icon" aria-hidden="true">
                <Icon name="pin" size={15} />
              </span>
              <span className="dshc-im-chat__pinned-text">
                <span className="dshc-im-chat__pinned-title">{t('Pinned message')}</span>
                <span className="dshc-im-chat__pinned-excerpt">{pinnedExcerpt}</span>
              </span>
            </button>
            {canManage ? (
              <IconButton
                icon="close"
                label={t('Unpin for everyone')}
                size="sm"
                disabled={commands.busy}
                onClick={() =>
                  void commands.submit({ action: 'im.messages.pin', chatId, messageId: null })
                }
              />
            ) : null}
          </div>
        )}
        <div
          className="dshc-im-chat__scroll"
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-label={t('Messages')}
        >
          {error ? (
            <div className="dshc-im-pad" role="alert">
              {t(error)} <TextButton label={t('Retry')} onClick={retry} />
            </div>
          ) : null}
          {loadEarlier ? (
            <div className="dshc-im-pad">
              <TextButton
                label={t('Load earlier messages')}
                disabled={loading}
                onClick={loadEarlier}
              />
            </div>
          ) : null}
          {messageCount > 0 ? (
            <div className="dshc-im-chat__log">{logItems.map(renderLogItem)}</div>
          ) : loadingHistory ? (
            <SkeletonFeed t={t} count={3} />
          ) : error ? null : (
            <EmptyState
              icon="chats"
              title={t('No messages here yet')}
              text={
                writable
                  ? t('Send a message to start the chat.')
                  : chat.myRole === undefined
                    ? t('Join this room to read its history.')
                    : undefined
              }
            />
          )}
        </div>
        {!focusedHistory && (atBottom || messageCount === 0) ? null : (
          <button
            type="button"
            className="dshc-im-chat__jump"
            onClick={showLatest}
            aria-label={t('Jump to latest')}
          >
            <Icon name="chevron-down" size={16} />
            <span>{t('Jump to latest')}</span>
            {missed > 0 ? (
              <span className="dshc-im-chat__jump-badge">{missed > 99 ? '99+' : missed}</span>
            ) : null}
          </button>
        )}
      </div>
    </Screen>
  );
}
