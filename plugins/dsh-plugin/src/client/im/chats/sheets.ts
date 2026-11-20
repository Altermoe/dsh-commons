/**
 * Action menus of the conversation list and the archive.
 *
 * Every mutation goes through the reducer; navigation and confirmations go
 * through the shell UI. Keeping the sheet builders here means the row
 * components stay markup-only and the archive and the list share the same
 * destructive-confirmation flow.
 * @module
 */

import type { CatalogEntry } from '../../types.js';
import type { IconName } from '../icons.js';
import { capabilityChatId } from '../capability-screens.js';
import { chatTitle, chatUnread } from '../model.js';
import type { ImAppContextValue, ImSheetItem } from '../nav.js';
import type { ImChat } from '../types.js';
import { communityOfChat } from './rows.js';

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

/** Open the conversation behind a chat row: community hubs open their hub page. */
export function openChat(app: ImAppContextValue, chat: ImChat): void {
  const community = communityOfChat(app.state, chat);
  if (community !== undefined) {
    app.ui.push({ name: 'community', communityId: community.id });
    return;
  }
  app.ui.push({ name: 'chat', chatId: chat.id });
}

/** Full context menu of one conversation row. */
export function openChatMenu(app: ImAppContextValue, chat: ImChat): void {
  const { t, dispatch, ui } = app;
  const pinned = chat.pinned === true;
  const muted = chat.muted === true;
  const archived = chat.archived === true;
  const unread = chatUnread(app.state, chat);
  const items: ImSheetItem[] = [
    {
      id: 'pin',
      icon: 'pin',
      label: pinned ? t('Unpin') : t('Pin'),
      onSelect: () => {
        dispatch({ type: 'toggle-pin', chatId: chat.id });
        ui.toast(pinned ? t('Chat unpinned') : t('Chat pinned'));
      },
    },
    {
      id: 'mute',
      icon: muted ? 'bell' : 'bell-off',
      label: muted ? t('Unmute') : t('Mute'),
      onSelect: () => {
        dispatch({ type: 'toggle-mute', chatId: chat.id });
        ui.toast(muted ? t('Unmuted') : t('Muted'));
      },
    },
    {
      id: 'read',
      icon: unread > 0 ? 'check' : 'eye',
      label: unread > 0 ? t('Mark as read') : t('Mark as unread'),
      onSelect: () => {
        if (unread > 0) {
          dispatch({ type: 'read', chatId: chat.id });
          ui.toast(t('Marked as read'));
        } else {
          dispatch({ type: 'mark-unread', chatId: chat.id });
          ui.toast(t('Marked as unread'));
        }
      },
    },
    {
      id: 'archive',
      icon: 'archive',
      label: archived ? t('Unarchive') : t('Archive'),
      onSelect: () => {
        dispatch({ type: 'toggle-archive', chatId: chat.id });
        ui.toast(archived ? t('Chat unarchived') : t('Chat archived'));
      },
    },
    {
      id: 'clear',
      icon: 'close',
      label: t('Clear history'),
      onSelect: () =>
        confirmAction(app, {
          title: t('Clear history?'),
          subtitle: t('This keeps the chat but removes its messages.'),
          label: t('Clear history'),
          icon: 'close',
          onConfirm: () => {
            dispatch({ type: 'clear-history', chatId: chat.id });
            ui.toast(t('History cleared'));
          },
        }),
    },
    {
      id: 'delete',
      icon: 'trash',
      label: t('Delete chat'),
      danger: true,
      onSelect: () =>
        confirmAction(app, {
          title: t('Delete chat?'),
          subtitle: t('This removes the conversation from this device.'),
          label: t('Delete'),
          onConfirm: () => {
            dispatch({ type: 'delete-chat', chatId: chat.id });
            ui.toast(t('Chat deleted'));
          },
        }),
    },
  ];
  if (chat.kind === 'group' || chat.kind === 'channel' || chat.kind === 'community') {
    const leaveLabel =
      chat.kind === 'channel'
        ? t('Leave channel')
        : chat.kind === 'community'
          ? t('Leave community')
          : t('Leave group');
    items.push({
      id: 'leave',
      icon: 'back',
      label: leaveLabel,
      danger: true,
      onSelect: () => {
        dispatch({ type: 'delete-chat', chatId: chat.id });
        ui.toast(t('You left the chat'));
      },
    });
  }
  ui.sheet({ title: chatTitle(app.state, chat), items });
}

/** Context menu of an archived row: unarchive or delete. */
export function openArchivedMenu(app: ImAppContextValue, chat: ImChat): void {
  const { t, dispatch, ui } = app;
  ui.sheet({
    title: chatTitle(app.state, chat),
    items: [
      {
        id: 'unarchive',
        icon: 'archive',
        label: t('Unarchive'),
        onSelect: () => {
          dispatch({ type: 'toggle-archive', chatId: chat.id });
          ui.toast(t('Chat unarchived'));
        },
      },
      {
        id: 'delete',
        icon: 'trash',
        label: t('Delete chat'),
        danger: true,
        onSelect: () =>
          confirmAction(app, {
            title: t('Delete chat?'),
            subtitle: t('This removes the conversation from this device.'),
            label: t('Delete'),
            onConfirm: () => {
              dispatch({ type: 'delete-chat', chatId: chat.id });
              ui.toast(t('Chat deleted'));
            },
          }),
      },
    ],
  });
}

/** Context menu of a verified capability channel row. */
export function openCapabilityMenu(app: ImAppContextValue, entry: CatalogEntry): void {
  const { t, ui } = app;
  const chatId = capabilityChatId(entry);
  const title = String(entry.manifest.title ?? entry.manifest.id);
  ui.sheet({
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
  });
}
