/**
 * Message context actions of the conversation screen.
 *
 * The bubble itself owns the gesture (long press, right click, keyboard Enter);
 * this module turns one message into the shell's action sheet: quick reactions,
 * reply/forward/copy, pin/edit/delete/select, plus the forward-target picker and
 * the two-step delete confirmation. Every mutation is an `ImAction` dispatched
 * through the app context; nothing here reads the clock or generates copy.
 * @module
 */

import type { Translate } from '../../types.js';
import type { ImAction } from '../actions.js';
import { QUICK_REACTIONS } from '../content.js';
import { chatKindLabel, chatTitle, excerptOf, forwardedCopy } from '../model.js';
import type { ImSheetItem, ImUi } from '../nav.js';
import type { ImChat, ImMessage, ImState } from '../types.js';

/** Everything the menu builders need from the conversation screen. */
export interface MessageActionsEnv {
  t: Translate;
  state: ImState;
  dispatch: (action: ImAction) => void;
  ui: ImUi;
  chat: ImChat;
  /** Start a reply to one message. */
  reply: (message: ImMessage) => void;
  /** Start editing one of the signed-in account's text messages. */
  edit: (message: ImMessage) => void;
  /** Enter selection mode with one message already selected. */
  select: (message: ImMessage) => void;
  /** Leave selection mode after a forwarded/deleted batch. */
  afterAction: () => void;
}

/** Copy text to the clipboard; reports whether the write succeeded. */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const clipboard = navigator.clipboard;
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort plain text of one message body. */
export function messageText(message: ImMessage, t: Translate): string {
  return message.content.type === 'text' ? message.content.text : excerptOf(message.content, t);
}

/** Confirm and delete a batch of messages, then leave selection mode. */
export function openDeleteConfirm(env: MessageActionsEnv, messages: ImMessage[]): void {
  if (messages.length === 0) return;
  const count = messages.length;
  env.ui.sheet({
    title: count > 1 ? env.t('Delete {count} messages?', { count }) : env.t('Delete message?'),
    subtitle:
      count > 1
        ? env.t('These messages will be deleted for you.')
        : env.t('This message will be deleted for you.'),
    items: [
      {
        id: 'delete',
        icon: 'trash',
        label: env.t('Delete'),
        danger: true,
        onSelect: () => {
          env.dispatch({
            type: 'delete-messages',
            chatId: env.chat.id,
            messageIds: messages.map((message) => message.id),
          });
          env.ui.toast(env.t('Deleted'), '🗑️');
          env.afterAction();
        },
      },
    ],
  });
}

/** Pick a target conversation and forward the batch there. */
export function openForwardTargets(env: MessageActionsEnv, messages: ImMessage[]): void {
  if (messages.length === 0) return;
  const targets = env.state.chats.filter((chat) => chat.id !== env.chat.id);
  if (targets.length === 0) {
    env.ui.toast(env.t('No other chats to forward to.'));
    return;
  }
  env.ui.sheet({
    title: env.t('Forward to…'),
    items: targets.map((chat) => ({
      id: chat.id,
      label: chatTitle(env.state, chat),
      hint: chatKindLabel(chat.kind, env.t),
      onSelect: () => {
        env.dispatch({
          type: 'forward',
          toChatId: chat.id,
          messages: messages.map((message) => forwardedCopy(env.state, message, chat.id)),
        });
        env.ui.toast(env.t('Forwarded'), '➡️');
        env.afterAction();
      },
    })),
  });
}

/** Open the action sheet for one message. */
export function openMessageActions(env: MessageActionsEnv, message: ImMessage): void {
  if (message.content.type === 'service') return;
  const mine = message.senderId !== '' && message.senderId === env.state.me.id;
  const isChannel = env.chat.kind === 'channel';
  const text = messageText(message, env.t);
  const items: ImSheetItem[] = [];

  for (const emoji of QUICK_REACTIONS) {
    items.push({
      id: `react-${emoji}`,
      label: emoji,
      onSelect: () => {
        env.dispatch({
          type: 'react',
          chatId: message.chatId,
          messageId: message.id,
          emoji,
        });
      },
    });
  }

  if (!isChannel) {
    items.push({
      id: 'reply',
      icon: 'reply',
      label: env.t('Reply'),
      onSelect: () => env.reply(message),
    });
  }
  items.push({
    id: 'forward',
    icon: 'forward',
    label: env.t('Forward'),
    onSelect: () => openForwardTargets(env, [message]),
  });
  items.push({
    id: 'copy',
    icon: 'copy',
    label: env.t('Copy'),
    onSelect: () => {
      void copyText(text).then((ok) => {
        env.ui.toast(ok ? env.t('Copied') : env.t('Copy failed'), ok ? '📋' : '⚠️');
      });
    },
  });
  items.push({
    id: 'pin',
    icon: 'pin',
    label: message.pinned === true ? env.t('Unpin') : env.t('Pin'),
    onSelect: () => {
      const next = message.pinned === true ? null : message.id;
      env.dispatch({ type: 'pin-message', chatId: message.chatId, messageId: next });
      env.ui.toast(next === null ? env.t('Unpinned') : env.t('Pinned'), '📌');
    },
  });
  if (mine && message.content.type === 'text') {
    items.push({
      id: 'edit',
      icon: 'edit',
      label: env.t('Edit'),
      onSelect: () => env.edit(message),
    });
  }
  if (mine) {
    items.push({
      id: 'delete',
      icon: 'trash',
      label: env.t('Delete'),
      danger: true,
      onSelect: () => openDeleteConfirm(env, [message]),
    });
  }
  items.push({
    id: 'select',
    icon: 'check',
    label: env.t('Select messages'),
    onSelect: () => env.select(message),
  });

  env.ui.sheet({
    title: env.t('Message actions'),
    subtitle: text.length > 80 ? `${text.slice(0, 80)}…` : text,
    items,
  });
}
