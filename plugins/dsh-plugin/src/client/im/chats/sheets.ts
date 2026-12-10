import type { CatalogEntry } from '../../types.js';
import type { ImCommand } from '../commands.js';
import type { IconName } from '../icons.js';
import { capabilityChatId } from '../capability-screens.js';
import { chatFavoriteAction } from '../favorite-actions.js';
import { canManageChat, chatTitle, chatUnread, lastMessage } from '../model.js';
import type { ImAppContextValue, ImSheetItem } from '../nav.js';
import type { ImChat } from '../types.js';

/** One destructive confirmation, rendered as a one-action sheet. */
interface ConfirmOptions {
  title: string;
  subtitle?: string;
  label: string;
  icon?: IconName;
  onConfirm: () => void;
}

/** Open a confirmation sheet; the confirm item is styled as destructive. */
export function confirmAction(app: ImAppContextValue, options: ConfirmOptions): void {
  app.ui.sheet({
    title: options.title,
    subtitle: options.subtitle,
    items: [
      {
        id: 'confirm',
        icon: options.icon ?? 'trash',
        label: options.label,
        danger: true,
        onSelect: options.onConfirm,
      },
    ],
  });
}

export function openChat(app: ImAppContextValue, chat: ImChat): void {
  app.ui.push({ name: 'chat', chatId: chat.id });
}

/** Mark the supplied unread conversations as read using their existing storage. */
export async function markChatsRead(app: ImAppContextValue, chats: readonly ImChat[]) {
  const { commands, dispatch, state } = app;
  for (const chat of chats) {
    if (chat.kind === 'saved' || chatUnread(state, chat) === 0) continue;
    if (chat.allowedActions) {
      const last = lastMessage(state, chat.id);
      const receipt = await commands.submit(
        last
          ? { action: 'im.personal.update', chatId: chat.id, operation: 'read', messageId: last.id }
          : { action: 'im.personal.update', chatId: chat.id, operation: 'mark-read' },
      );
      if (!receipt) return false;
    } else {
      dispatch({ type: 'read', chatId: chat.id });
    }
  }
  return true;
}

function personalCommand(app: ImAppContextValue, command: ImCommand, message: string) {
  void app.commands.submit(command).then((receipt) => {
    if (receipt !== null) app.ui.toast(message);
  });
}

export function leaveRoomItem(app: ImAppContextValue, chat: ImChat): ImSheetItem | undefined {
  if (chat.kind === 'saved' || chat.myRole === undefined || chat.myRole === 'owner') return;
  const { t } = app;
  const label = chat.kind === 'channel' ? t('Leave channel') : t('Leave group');
  return {
    id: 'leave',
    icon: 'back',
    label,
    danger: true,
    disabled: app.commands.busy,
    onSelect: () =>
      confirmAction(app, {
        title: chatTitle(chat),
        subtitle: t('Leaving ends your membership in this room.'),
        label,
        icon: 'back',
        onConfirm: () =>
          personalCommand(
            app,
            { action: 'im.members.leave', chatId: chat.id },
            t('You left the chat'),
          ),
      }),
  };
}

export function personalChatItems(app: ImAppContextValue, chat: ImChat): ImSheetItem[] {
  if (app.state.features && chat.kind !== 'saved' && !chat.allowedActions) return [];
  const { t, dispatch, commands } = app;
  const chatId = chat.id;
  const action = 'im.personal.update' as const;
  const pinned = chat.pinned === true;
  const muted = chat.muted === true;
  const archived = chat.archived === true;
  const unread = chatUnread(app.state, chat);
  const items: ImSheetItem[] = [
    {
      id: 'pin',
      icon: 'pin',
      label: pinned ? t('Unpin for me') : t('Pin for me'),
      disabled: commands.busy,
      onSelect: () =>
        personalCommand(
          app,
          { action, chatId, operation: 'pin', value: !pinned },
          pinned ? t('Chat unpinned') : t('Chat pinned'),
        ),
    },
    {
      id: 'mute',
      icon: muted ? 'bell' : 'bell-off',
      label: muted ? t('Unmute for me') : t('Mute for me'),
      disabled: commands.busy,
      onSelect: () =>
        personalCommand(
          app,
          { action, chatId, operation: 'mute', value: !muted },
          muted ? t('Unmuted') : t('Muted'),
        ),
    },
    {
      id: 'read',
      icon: unread > 0 ? 'check' : 'eye',
      label: unread > 0 ? t('Mark as read') : t('Mark as unread'),
      onSelect: () => {
        if (!app.state.features || chat.kind === 'saved') {
          dispatch({ type: unread > 0 ? 'read' : 'mark-unread', chatId });
          return;
        }
        const last = lastMessage(app.state, chatId);
        void commands.submit(
          unread === 0
            ? { action, chatId, operation: 'mark-unread' }
            : last
              ? { action, chatId, operation: 'read', messageId: last.id }
              : { action, chatId, operation: 'mark-read' },
        );
      },
    },
  ];
  if (chat.sharedArchived !== true) {
    items.push({
      id: 'archive',
      icon: 'archive',
      label: archived ? t('Unarchive for me') : t('Archive for me'),
      disabled: commands.busy,
      onSelect: () =>
        personalCommand(
          app,
          { action, chatId, operation: 'archive', value: !archived },
          archived ? t('Chat unarchived') : t('Chat archived'),
        ),
    });
  }
  if (chat.myRole !== undefined) {
    items.push({
      id: 'clear',
      icon: 'trash',
      label: t('Clear history for me'),
      disabled: commands.busy,
      onSelect: () =>
        confirmAction(app, {
          title: chatTitle(chat),
          subtitle: t('This clears the current history from your view.'),
          label: t('Clear history for me'),
          onConfirm: () =>
            personalCommand(app, { action, chatId, operation: 'clear' }, t('History cleared')),
        }),
    });
  }
  items.push({
    id: 'delete',
    icon: 'trash',
    label: t('Remove chat for me'),
    danger: true,
    disabled: commands.busy,
    onSelect: () =>
      confirmAction(app, {
        title: chatTitle(chat),
        subtitle: t('This removes the chat from your view.'),
        label: t('Remove chat for me'),
        onConfirm: () =>
          personalCommand(app, { action, chatId, operation: 'hide' }, t('Chat deleted')),
      }),
  });
  return app.state.features && chat.kind === 'saved'
    ? items.filter(({ id }) => id === 'clear')
    : items;
}

export function openChatMenu(app: ImAppContextValue, chat: ImChat, trigger?: HTMLElement): void {
  const items = personalChatItems(app, chat);
  const favorite = chatFavoriteAction(app, chat);
  if (favorite) items.unshift(favorite);
  const leave = leaveRoomItem(app, chat);
  if (leave !== undefined) items.push(leave);
  if (items.length === 0) return;
  app.ui.sheet({ title: chatTitle(chat), items }, trigger);
}

export function clearSharedHistoryItem(app: ImAppContextValue, chat: ImChat): ImSheetItem {
  const { t, commands } = app;
  return {
    id: 'clear-shared',
    icon: 'trash',
    label: t('Clear history for everyone'),
    danger: true,
    disabled: commands.busy,
    onSelect: () => {
      if (!canManageChat(app.state, chat)) return;
      confirmAction(app, {
        title: chatTitle(chat),
        subtitle: t('This permanently clears the message history for all members.'),
        label: t('Clear history for everyone'),
        onConfirm: () =>
          personalCommand(
            app,
            { action: 'im.messages.clear', chatId: chat.id },
            t('History cleared'),
          ),
      });
    },
  };
}

/** Context menu of a verified capability channel row. */
export function openCapabilityMenu(
  app: ImAppContextValue,
  entry: CatalogEntry,
  trigger?: HTMLElement,
): void {
  const { t, ui } = app;
  const chatId = capabilityChatId(entry);
  const title = String(entry.manifest.title ?? entry.manifest.id);
  ui.sheet(
    {
      title,
      subtitle: t('Verified capability channel'),
      items: [
        {
          id: 'detail',
          icon: 'info',
          label: t('View channel details'),
          onSelect: () => ui.push({ name: 'info', chatId, tab: 'function' }),
        },
        {
          id: 'open',
          icon: 'chats',
          label: t('Open channel'),
          onSelect: () => ui.push({ name: 'chat', chatId }),
        },
      ],
    },
    trigger,
  );
}
