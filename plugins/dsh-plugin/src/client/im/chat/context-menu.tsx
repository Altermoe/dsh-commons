import type { Translate } from '../../types.js';
import { QUICK_REACTIONS } from '../content.js';
import {
  canManageChat,
  canWriteChat,
  chatKindLabel,
  chatTitle,
  excerptOf,
  visibleChats,
} from '../model.js';
import type { ImAppContextValue, ImSheetItem } from '../nav.js';
import type { ImChat, ImMessage } from '../types.js';

export interface MessageActionsEnv extends Pick<
  ImAppContextValue,
  't' | 'state' | 'dispatch' | 'ui' | 'commands'
> {
  chat: ImChat;
  reply: (message: ImMessage) => void;
  edit: (message: ImMessage) => void;
  select: (message: ImMessage) => void;
  afterAction: () => void;
}

export async function copyText(text: string): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard === undefined) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function messageText(message: ImMessage, t: Translate): string {
  return message.content.type === 'text' ? message.content.text : excerptOf(message.content, t);
}

export function openDeleteConfirm(env: MessageActionsEnv, messages: ImMessage[]): void {
  if (messages.length === 0) return;
  const { t, chat, commands, ui } = env;
  const chatId = chat.id;
  const messageIds = messages.map((message) => message.id);
  const items: ImSheetItem[] = [];
  const confirm = (everyone: boolean) => {
    void commands
      .submit(
        everyone
          ? { action: 'im.messages.delete', chatId, messageIds }
          : { action: 'im.personal.update', chatId, operation: 'hide-messages', messageIds },
      )
      .then((receipt) => {
        if (receipt === null) return;
        ui.toast(t('Deleted'));
        env.afterAction();
      });
  };
  items.push({
    id: 'delete-personal',
    icon: 'trash',
    label: t('Delete for me'),
    danger: true,
    hint: t('Remove the selected messages from your view.'),
    disabled: commands.busy,
    onSelect: () => confirm(false),
  });
  if (canManageChat(env.state, chat)) {
    items.push({
      id: 'delete-shared',
      icon: 'trash',
      label: t('Delete for everyone'),
      danger: true,
      hint: t('Permanently remove the selected messages for all members.'),
      disabled: commands.busy,
      onSelect: () => confirm(true),
    });
  }
  ui.sheet({
    title: chatTitle(chat),
    subtitle:
      messages.length === 1
        ? t('Delete message?')
        : t('Delete {count} messages?', { count: messages.length }),
    items,
  });
}

export function openForwardTargets(env: MessageActionsEnv, messages: ImMessage[]): void {
  if (messages.length === 0) return;
  const { t, state, chat: origin, commands, ui } = env;
  const targets = visibleChats(state).filter(
    (chat) =>
      chat.id !== origin.id &&
      canWriteChat(chat) &&
      (!state.features || chat.kind === 'saved' || (origin.site && origin.site === chat.site)),
  );
  if (targets.length === 0) {
    ui.toast(t('No other chats to forward to.'));
    return;
  }
  ui.sheet({
    title: t('Forward to…'),
    items: targets.map((chat) => ({
      id: chat.id,
      label: chat.kind === 'saved' ? t('Saved Messages') : chatTitle(chat),
      hint: chatKindLabel(chat.kind, t),
      disabled: commands.busy,
      onSelect: () => forwardMessages(env, chat.id, messages, t('Forwarded')),
    })),
  });
}

function forwardMessages(
  env: MessageActionsEnv,
  chatId: string,
  messages: ImMessage[],
  feedback: string,
): void {
  void env.commands
    .submit({
      action: 'im.messages.forward',
      chatId,
      fromChatId: env.chat.id,
      messageIds: messages.map((message) => message.id),
    })
    .then((receipt) => {
      if (!receipt) return;
      env.ui.toast(feedback);
      env.afterAction();
    });
}

export function openMessageActions(env: MessageActionsEnv, message: ImMessage): void {
  if (message.content.type === 'service') return;
  const { t, state, chat, commands, dispatch, ui } = env;
  const writable = canWriteChat(chat);
  const mine = message.senderId === state.me.id;
  const text = messageText(message, t);
  const items: ImSheetItem[] = (
    !state.features || (chat.interactions && !chat.sharedArchived) ? QUICK_REACTIONS : []
  ).map((emoji) => ({
    id: 'react-' + emoji,
    label: emoji,
    onSelect: () => {
      if (chat.interactions) {
        const selected = message.reactions?.find((item) => item.emoji === emoji)?.mine !== true;
        void commands.submit({
          action: 'im.messages.react',
          chatId: chat.id,
          messageId: message.id,
          emoji,
          selected,
        });
      } else {
        dispatch({ type: 'react', chatId: message.chatId, messageId: message.id, emoji });
      }
    },
  }));
  if (writable && (!state.features || chat.kind !== 'saved')) {
    items.push({
      id: 'reply',
      icon: 'reply',
      label: t('Reply'),
      onSelect: () => env.reply(message),
    });
  }
  const saved = state.chats.find(
    (target) => target.kind === 'saved' && target.hidden !== true && canWriteChat(target),
  );
  if (saved && chat.kind !== 'saved') {
    items.push({
      id: 'favorite',
      icon: 'star-outline',
      label: t('Save message'),
      disabled: commands.busy,
      onSelect: () => forwardMessages(env, saved.id, [message], t('Message saved')),
    });
  }
  items.push(
    {
      id: 'forward',
      icon: 'forward',
      label: t('Forward'),
      onSelect: () => openForwardTargets(env, [message]),
    },
    {
      id: 'copy',
      icon: 'copy',
      label: t('Copy'),
      onSelect: () => {
        void copyText(text).then((ok) => ui.toast(ok ? t('Copied') : t('Copy failed')));
      },
    },
  );
  if (canManageChat(state, chat)) {
    const pinned = message.pinned === true;
    items.push({
      id: 'pin',
      icon: 'pin',
      disabled: commands.busy,
      label: pinned ? t('Unpin for everyone') : t('Pin for everyone'),
      onSelect: () =>
        void commands.submit({
          action: 'im.messages.pin',
          chatId: chat.id,
          messageId: pinned ? null : message.id,
        }),
    });
  }
  if (
    writable &&
    mine &&
    message.content.type === 'text' &&
    (!state.features || chat.kind !== 'saved')
  ) {
    items.push({ id: 'edit', icon: 'edit', label: t('Edit'), onSelect: () => env.edit(message) });
  }
  items.push(
    {
      id: 'delete',
      icon: 'trash',
      label: t('Delete'),
      danger: true,
      onSelect: () => openDeleteConfirm(env, [message]),
    },
    {
      id: 'select',
      icon: 'check',
      label: t('Select messages'),
      onSelect: () => env.select(message),
    },
  );
  ui.sheet({
    title: t('Message actions'),
    subtitle: text.length > 80 ? text.slice(0, 80) + '…' : text,
    items,
  });
}
