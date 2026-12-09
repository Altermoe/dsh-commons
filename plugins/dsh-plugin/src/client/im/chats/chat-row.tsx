/**
 * One dense conversation row of the chat list.
 *
 * The row follows the latest Android Telegram list rhythm: a large avatar with
 * presence decorations, a title line with state marks, one excerpt line
 * with delivery ticks and the unread counter, and a timestamp. The row is a
 * plain `<div>` that wraps the tappable main button and the trailing action
 * button, so no button is ever nested inside another one. Long press, right
 * click and the ⋮ button all open the same action sheet.
 * @module
 */

import type { ReactNode } from 'react';
import type { Translate } from '../../types.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import {
  chatAvatarLabel,
  chatExcerpt,
  chatLastAt,
  chatTitle,
  chatUnread,
  formatListTime,
  isMine,
  lastMessage,
} from '../model.js';
import { Avatar, UnreadBadge, VerifiedBadge } from '../primitives.js';
import type { ImChat, ImMessage } from '../types.js';
import { openChat, openChatMenu } from './sheets.js';
import { useLongPress } from './use-long-press.js';

/** Where a row is rendered; nested community chats shrink their avatar rail. */
export type ChatRowVariant = 'list' | 'sub' | 'archived';

/** Props of `<ChatRow>`. */
export interface ChatRowProps {
  chat: ImChat;
  variant?: ChatRowVariant;
}

/** Delivery tick glyph of the last outgoing message. */
function deliveryMark(
  message: ImMessage | undefined,
  t: Translate,
): { icon: 'check' | 'checks'; label: string; className: string } | undefined {
  if (message === undefined || message.delivery === undefined) return undefined;
  const delivery = message.delivery;
  if (delivery === 'sent') {
    return { icon: 'check', label: t('Sent'), className: 'dshc-im-chatrow__check' };
  }
  const read = delivery === 'read';
  return {
    icon: 'checks',
    label: read ? t('Read') : t('Delivered'),
    className: read
      ? 'dshc-im-chatrow__check dshc-im-chatrow__check--read'
      : 'dshc-im-chatrow__check',
  };
}

/** One conversation row. */
export function ChatRow({ chat, variant = 'list' }: ChatRowProps): ReactNode {
  const app = useImApp();
  const { t, state, route } = app;
  const title = chat.kind === 'saved' ? t('Saved Messages') : chatTitle(chat);
  const unread = variant === 'archived' ? 0 : chatUnread(state, chat);
  const muted = chat.muted === true;
  const draft =
    state.drafts[chat.id]
      ?.map((part) => (part.type === 'text' ? part.text : `[${part.file.name}]`))
      .join('')
      .trim() ?? '';
  const last = lastMessage(state, chat.id);
  const delivery = last !== undefined && isMine(state, last) ? deliveryMark(last, t) : undefined;
  const time = formatListTime(chatLastAt(state, chat), t);
  const classes = ['dshc-im-chatrow'];
  if (variant !== 'list') classes.push(`dshc-im-chatrow--${variant}`);
  if (unread > 0) classes.push('dshc-im-chatrow--unread');
  const open = (): void => openChat(app, chat);
  const openMenu = (trigger?: HTMLElement): void => openChatMenu(app, chat, trigger);
  const { pressHandlers, consumeClick } = useLongPress(openMenu);
  const hasMenu =
    !state.features ||
    chat.kind === 'saved' ||
    chat.allowedActions !== undefined ||
    state.favorites !== undefined;
  const avatarSize = variant === 'sub' ? 'sm' : 'lg';
  const avatar =
    chat.kind === 'saved' ? (
      <Avatar name={title} color={chat.color} size={avatarSize} emoji={chatAvatarLabel(chat)} />
    ) : chat.kind === 'channel' ? (
      <Avatar
        name={title}
        src={chat.avatarUrl}
        color={chat.color}
        size={avatarSize}
        icon="channel"
      />
    ) : (
      <Avatar name={title} color={chat.color} size={avatarSize} />
    );
  return (
    <div
      className={classes.join(' ')}
      onContextMenu={
        hasMenu
          ? (event) => {
              event.preventDefault();
              openMenu();
            }
          : undefined
      }
    >
      <button
        type="button"
        className="dshc-im-chatrow__main"
        aria-current={'chatId' in route && route.chatId === chat.id ? 'page' : undefined}
        onClick={() => {
          if (consumeClick()) return;
          open();
        }}
        {...(hasMenu ? pressHandlers : {})}
      >
        {avatar}
        <span className="dshc-im-chatrow__body">
          <span className="dshc-im-chatrow__top">
            <span className="dshc-im-chatrow__title">
              <span className="dshc-im-chatrow__name">{title}</span>
              {chat.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
              {muted ? (
                <span className="dshc-im-chatrow__mark" title={t('Muted')}>
                  <Icon name="bell-off" size={14} />
                </span>
              ) : null}
              {chat.pinned === true && variant !== 'archived' ? (
                <span className="dshc-im-chatrow__mark" title={t('Pinned')}>
                  <Icon name="pin" size={14} />
                </span>
              ) : null}
            </span>
            <span className="dshc-im-chatrow__time">{time}</span>
          </span>
          <span className="dshc-im-chatrow__bottom">
            <span className="dshc-im-chatrow__excerpt">
              {delivery === undefined ? null : (
                <span className={delivery.className} title={delivery.label}>
                  <Icon name={delivery.icon} size={13} />
                </span>
              )}
              {draft === '' ? (
                <span className="dshc-im-chatrow__text">{chatExcerpt(state, chat, t)}</span>
              ) : (
                <span className="dshc-im-chatrow__draft">
                  {t('Draft: {text}', { text: draft })}
                </span>
              )}
            </span>
            <UnreadBadge count={unread} muted={muted} />
          </span>
        </span>
      </button>
      {hasMenu ? (
        <button
          type="button"
          className="dshc-im-chatrow__more"
          aria-label={t('Chat actions')}
          aria-haspopup="dialog"
          title={t('Chat actions')}
          onClick={(event) => openMenu(event.currentTarget)}
        >
          <Icon name="more" size={18} />
        </button>
      ) : null}
    </div>
  );
}
