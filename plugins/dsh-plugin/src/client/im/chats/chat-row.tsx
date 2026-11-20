/**
 * One dense conversation row of the chat list.
 *
 * The row follows the latest Android Telegram list rhythm: a large avatar with
 * presence/story decorations, a title line with state marks, one excerpt line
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
  chatColor,
  chatExcerpt,
  chatLastAt,
  chatPeer,
  chatTitle,
  chatUnread,
  formatListTime,
  isMine,
  lastMessage,
  storyOfUser,
} from '../model.js';
import { Avatar, UnreadBadge, VerifiedBadge } from '../primitives.js';
import type { ImChat, ImMessage, ImState } from '../types.js';
import { openArchivedMenu, openChat, openChatMenu } from './sheets.js';
import { useLongPress } from './use-long-press.js';

/** Where a row is rendered; nested community chats shrink their avatar rail. */
export type ChatRowVariant = 'list' | 'sub' | 'archived';

/** Props of `<ChatRow>`. */
export interface ChatRowProps {
  chat: ImChat;
  variant?: ChatRowVariant;
}

/** Story ring state of a user, if the user has an active story. */
function storyRing(state: ImState, userId: string | undefined): 'none' | 'unseen' | 'seen' {
  if (userId === undefined) return 'none';
  const story = storyOfUser(state, userId);
  if (story === undefined) return 'none';
  return story.items.every((item) => item.seen) ? 'seen' : 'unseen';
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
  const { t, state } = app;
  const title = chatTitle(state, chat);
  const peer = chatPeer(state, chat);
  const ring = storyRing(state, peer?.id);
  const unread = variant === 'archived' ? 0 : chatUnread(state, chat);
  const muted = chat.muted === true;
  const draft = (state.drafts[chat.id] ?? '').trim();
  const last = lastMessage(state, chat.id);
  const delivery = last !== undefined && isMine(state, last) ? deliveryMark(last, t) : undefined;
  const time = formatListTime(chatLastAt(state, chat), t);
  const classes = ['dshc-im-chatrow'];
  if (variant !== 'list') classes.push(`dshc-im-chatrow--${variant}`);
  if (unread > 0) classes.push('dshc-im-chatrow--unread');
  const open = (): void => openChat(app, chat);
  const openMenu = (): void => {
    if (variant === 'archived') openArchivedMenu(app, chat);
    else openChatMenu(app, chat);
  };
  const { pressHandlers, consumeClick } = useLongPress(openMenu);
  const avatarSize = variant === 'sub' ? 'sm' : 'lg';
  const avatar =
    chat.kind === 'saved' ? (
      <Avatar
        name={title}
        color={chatColor(state, chat)}
        size={avatarSize}
        emoji={chatAvatarLabel(state, chat)}
      />
    ) : chat.kind === 'channel' ? (
      <Avatar name={title} color={chatColor(state, chat)} size={avatarSize} icon="channel" />
    ) : (
      <Avatar
        name={title}
        color={chatColor(state, chat)}
        size={avatarSize}
        online={peer?.online === true}
        ring={ring}
      />
    );
  return (
    <div
      className={classes.join(' ')}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu();
      }}
    >
      <button
        type="button"
        className="dshc-im-chatrow__main"
        onClick={() => {
          if (consumeClick()) return;
          open();
        }}
        {...pressHandlers}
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
      <button
        type="button"
        className="dshc-im-chatrow__more"
        aria-label={t('Chat actions')}
        title={t('Chat actions')}
        onClick={openMenu}
      >
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}
