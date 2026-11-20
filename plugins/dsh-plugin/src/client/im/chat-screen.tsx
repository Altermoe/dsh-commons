/**
 * One conversation: header, pinned message bar, message log and composer.
 *
 * The screen is a composition surface: it reads the community state through
 * `useImApp`, renders rows from `chat/message-row.tsx`, delegates message-body
 * variants to `chat/message-content.tsx` and opens the context actions provided
 * by `chat/context-menu.tsx`. All mutations are `ImAction`s; navigation and
 * overlays go through `ui`. Selection mode, reply/edit context, scroll position
 * and the bot's simulated typing state are local to this screen.
 * @module
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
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
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import {
  chatById,
  chatColor,
  chatMembers,
  chatMessages,
  chatPeer,
  chatPresence,
  chatTitle,
  chatUnread,
  dayKey,
  excerptOf,
  formatDayLabel,
  messageById,
  newMessage,
  nowIso,
  pinnedMessage,
  presenceText,
  userName,
} from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  Screen,
  ScreenHeader,
  VerifiedBadge,
} from './primitives.js';
import type { ImMessage } from './types.js';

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

/** Conversation drill-in screen. */
export function ChatScreen({ chatId, highlightMessageId }: ChatScreenProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const chat = chatById(state, chatId);
  const messages = chatMessages(state, chatId);
  const messageCount = messages.length;

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const countRef = useRef(messageCount);
  countRef.current = messageCount;
  const lastCountRef = useRef(messageCount);
  const atBottomRef = useRef(true);
  const repliedRef = useRef<string | null>(null);

  // The unread divider is anchored at mount: the shell clears the counter as
  // soon as the conversation opens, but the line should stay where the new
  // messages were when the reader arrived.
  const unreadAnchor = useRef<{ chatId: string; index: number; unread: number }>({
    chatId: '',
    index: 0,
    unread: 0,
  });
  if (unreadAnchor.current.chatId !== chatId) {
    const unread = chat === undefined ? 0 : chatUnread(state, chat);
    unreadAnchor.current = {
      chatId,
      index: Math.max(0, messageCount - unread),
      unread,
    };
  }

  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set<string>());
  const selectedRef = useRef<ReadonlySet<string>>(selected);
  selectedRef.current = selected;
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [missed, setMissed] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const scrollToBottom = useCallback(() => {
    const container = scrollRef.current;
    if (container === null) return;
    container.scrollTop = container.scrollHeight;
    atBottomRef.current = true;
    setAtBottom(true);
    setMissed(0);
  }, []);

  const jumpToMessage = useCallback((messageId: string) => {
    const container = scrollRef.current;
    if (container === null) return;
    const selector = `[data-message-id="${CSS.escape(messageId)}"]`;
    const target = container.querySelector<HTMLElement>(selector);
    if (target === null) return;
    container.scrollTop = Math.max(0, target.offsetTop - 8);
    setHighlightId(messageId);
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 1800);
  }, []);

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
    repliedRef.current = null;
    setAtBottom(true);
    setMissed(0);
    setSelecting(false);
    setSelected(new Set<string>());
    setReplyToId(null);
    setEditingId(null);
    setTyping(false);
    scrollToBottom();
  }, [chatId, scrollToBottom]);

  // New messages follow the bottom while the reader is there; otherwise they
  // accumulate into the "jump to latest" counter.
  useEffect(() => {
    const previous = lastCountRef.current;
    lastCountRef.current = messageCount;
    if (messageCount === previous) return;
    if (atBottomRef.current) {
      scrollToBottom();
    } else if (messageCount > previous) {
      setMissed((current) => current + (messageCount - previous));
    }
  }, [messageCount, scrollToBottom]);

  useLayoutEffect(() => {
    if (highlightMessageId === undefined) return;
    jumpToMessage(highlightMessageId);
  }, [chatId, highlightMessageId, jumpToMessage]);

  const replyTo = replyToId === null ? undefined : messageById(state, chatId, replyToId);
  const editing = editingId === null ? undefined : messageById(state, chatId, editingId);
  useEffect(() => {
    if (replyToId !== null && replyTo === undefined) setReplyToId(null);
    if (editingId !== null && editing === undefined) setEditingId(null);
  }, [editing, editingId, replyTo, replyToId]);

  // A bot answers one short line: typing first, then a `receive` action. The
  // replied message id is recorded only when the answer fires, so a cancelled
  // timer (chat switch, unmount) can be retried instead of swallowed.
  useEffect(() => {
    if (chat === undefined || chat.kind !== 'bot' || messageCount === 0) return undefined;
    const latest = messages[messageCount - 1];
    if (latest === undefined || latest.senderId !== state.me.id) return undefined;
    if (latest.content.type === 'service') return undefined;
    if (repliedRef.current === latest.id) return undefined;
    const pendingId = latest.id;
    const delay = 900 + Math.floor(Math.random() * 500);
    const typingTimer = window.setTimeout(() => setTyping(true), delay);
    const replyTimer = window.setTimeout(() => {
      repliedRef.current = pendingId;
      setTyping(false);
      dispatch({
        type: 'receive',
        chatId,
        unread: false,
        message: newMessage({
          chatId,
          senderId: chat.userId ?? '',
          content: { type: 'text', text: t('Understood, {name}.', { name: state.me.name }) },
          at: nowIso(),
        }),
      });
    }, delay + 900);
    return () => {
      window.clearTimeout(typingTimer);
      window.clearTimeout(replyTimer);
    };
  }, [chat, chatId, dispatch, messageCount, messages, state.me.id, state.me.name, t]);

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
  }, [chat, dispatch, exitSelection, state, t, ui]);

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

  const confirmClearHistory = useCallback(() => {
    ui.sheet({
      title: t('Clear history?'),
      subtitle: t('This removes every message in this chat.'),
      items: [
        {
          id: 'clear',
          icon: 'trash',
          label: t('Clear history'),
          danger: true,
          onSelect: () => {
            dispatch({ type: 'clear-history', chatId });
            ui.toast(t('History cleared'), '🧹');
          },
        },
      ],
    });
  }, [chatId, dispatch, t, ui]);

  const confirmLeave = useCallback(
    (label: string) => {
      ui.sheet({
        title: label,
        subtitle: t('This chat will be removed from your list.'),
        items: [
          {
            id: 'leave',
            icon: 'trash',
            label,
            danger: true,
            onSelect: () => {
              dispatch({ type: 'delete-chat', chatId });
              ui.back();
            },
          },
        ],
      });
    },
    [chatId, dispatch, t, ui],
  );

  const startVoiceCall = useCallback(() => {
    if (chat === undefined) return;
    if (chat.kind === 'dm' || chat.kind === 'bot') {
      const peer = chatPeer(state, chat);
      if (peer === undefined) {
        ui.toast(t('This contact is not available.'));
        return;
      }
      ui.startCall({ userId: peer.id, kind: 'voice' });
      return;
    }
    if (chat.kind === 'channel' || chat.kind === 'saved') {
      ui.toast(t('Voice calls are available in private chats only.'));
      return;
    }
    const members = chatMembers(state, chat).filter((user) => user.id !== state.me.id);
    if (members.length === 0) {
      ui.toast(t('No members to call.'));
      return;
    }
    ui.sheet({
      title: t('Call a member'),
      items: members.map((user) => ({
        id: user.id,
        icon: 'phone',
        label: user.name,
        hint: presenceText(user, t),
        onSelect: () => ui.startCall({ userId: user.id, kind: 'voice' }),
      })),
    });
  }, [chat, state, t, ui]);

  const openChatMenu = useCallback(() => {
    if (chat === undefined) return;
    const items: ImSheetItem[] = [];
    if (chat.kind !== 'saved') {
      if (chat.kind === 'dm' || chat.kind === 'bot') {
        items.push({
          id: 'info',
          icon: 'profile',
          label: t('Contact info'),
          onSelect: () => {
            const peer = chatPeer(state, chat);
            if (peer !== undefined) ui.push({ name: 'user', userId: peer.id });
          },
        });
      } else {
        items.push({
          id: 'info',
          icon: 'info',
          label: chat.kind === 'channel' ? t('Channel details') : t('Group info'),
          onSelect: () => ui.push({ name: 'info', chatId }),
        });
      }
    }
    items.push({
      id: 'mute',
      icon: chat.muted === true ? 'bell' : 'bell-off',
      label: chat.muted === true ? t('Unmute') : t('Mute'),
      onSelect: () => {
        dispatch({ type: 'toggle-mute', chatId });
        ui.toast(chat.muted === true ? t('Unmuted') : t('Muted'));
      },
    });
    items.push({
      id: 'search',
      icon: 'search',
      label: t('Search in chat'),
      onSelect: () => ui.push({ name: 'search', mode: 'chat', chatId }),
    });
    items.push({
      id: 'clear',
      icon: 'refresh',
      label: t('Clear history'),
      onSelect: confirmClearHistory,
    });
    items.push({
      id: 'select',
      icon: 'checks',
      label: t('Select messages'),
      onSelect: () => setSelecting(true),
    });
    if (chat.kind !== 'saved') {
      const leaveLabel =
        chat.kind === 'channel'
          ? t('Leave channel')
          : chat.kind === 'group'
            ? t('Leave group')
            : chat.kind === 'community'
              ? t('Leave community')
              : t('Delete chat');
      items.push({
        id: 'leave',
        icon: 'trash',
        label: leaveLabel,
        danger: true,
        onSelect: () => confirmLeave(leaveLabel),
      });
    }
    ui.sheet({ title: chatTitle(state, chat), items });
  }, [chat, chatId, confirmClearHistory, confirmLeave, dispatch, state, t, ui]);

  const openChatInfo = useCallback(() => {
    if (chat === undefined) return;
    if (chat.kind === 'dm' || chat.kind === 'bot') {
      const peer = chatPeer(state, chat);
      if (peer !== undefined) {
        ui.push({ name: 'user', userId: peer.id });
        return;
      }
    }
    if (chat.kind === 'saved') return;
    ui.push({ name: 'info', chatId });
  }, [chat, chatId, state, ui]);

  const logItems = useMemo<ChatLogItem[]>(() => {
    const items: ChatLogItem[] = [];
    const anchor = unreadAnchor.current;
    let previousDay = '';
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      if (message === undefined) continue;
      if (anchor.unread > 0 && index === anchor.index) {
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
  }, [messages, t]);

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
  const pinnedExcerpt =
    pinned === undefined
      ? ''
      : pinned.senderId === ''
        ? excerptOf(pinned.content, t)
        : `${userName(state, pinned.senderId)}: ${excerptOf(pinned.content, t)}`;
  const peer = chatPeer(state, chat);
  const title = chat.kind === 'saved' ? t('Saved Messages') : chatTitle(state, chat);
  const subtitle =
    typing && chat.kind === 'bot'
      ? t('typing…')
      : chat.kind === 'saved'
        ? t('{count} messages', { count: messageCount })
        : chatPresence(state, chat, t);
  const avatar =
    chat.kind === 'saved' ? (
      <Avatar name={title} icon="saved" size="sm" />
    ) : chat.kind === 'bot' ? (
      <Avatar name={title} color={chatColor(state, chat)} icon="bot" size="sm" />
    ) : (
      <Avatar
        name={title}
        color={chatColor(state, chat)}
        size="sm"
        online={peer?.online === true}
      />
    );

  const header = selecting ? (
    <SelectionBar
      t={t}
      count={selected.size}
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
      onTitleClick={openChatInfo}
      actions={
        <>
          <IconButton
            icon="search"
            label={t('Search in chat')}
            onClick={() => ui.push({ name: 'search', mode: 'chat', chatId })}
          />
          <IconButton icon="phone" label={t('Voice call')} onClick={startVoiceCall} />
          <IconButton icon="more" label={t('More')} onClick={openChatMenu} />
        </>
      }
    />
  );

  const footer = selecting ? undefined : (
    <Composer
      chatId={chatId}
      replyTo={replyTo}
      editing={editing}
      onClearContext={clearComposerContext}
      disabled={chat.kind === 'channel'}
      disabledHint={
        chat.kind === 'channel' ? t('Channel posts are published by the provider.') : undefined
      }
    />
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
        onJumpTo={jumpToMessage}
      />
    );
  };

  return (
    <Screen fixed className="dshc-im-chat" header={header} footer={footer}>
      <div className="dshc-im-chat__body">
        {pinned === undefined ? null : (
          <div className="dshc-im-chat__pinned">
            <button
              type="button"
              className="dshc-im-chat__pinned-main"
              onClick={() => jumpToMessage(pinned.id)}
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
            <IconButton
              icon="close"
              label={t('Unpin')}
              size="sm"
              onClick={() => dispatch({ type: 'pin-message', chatId, messageId: null })}
            />
          </div>
        )}
        <div
          className="dshc-im-chat__scroll"
          ref={scrollRef}
          onScroll={handleScroll}
          role="log"
          aria-label={t('Messages')}
        >
          {messageCount === 0 ? (
            <EmptyState
              icon="chats"
              title={t('No messages here yet')}
              text={t('Send a message to start the chat.')}
            />
          ) : (
            <div className="dshc-im-chat__log">{logItems.map(renderLogItem)}</div>
          )}
        </div>
        {atBottom || messageCount === 0 ? null : (
          <button
            type="button"
            className="dshc-im-chat__jump"
            onClick={scrollToBottom}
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
