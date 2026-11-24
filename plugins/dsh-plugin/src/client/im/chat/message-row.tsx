/**
 * One message row of the conversation log.
 *
 * A row owns the bubble, sender identity (group/community only), reply quote,
 * forwarded-from line, delivery/views meta, reactions and the gesture that opens
 * the context action sheet: long press (450 ms), right click or keyboard Enter.
 * The row never renders the raw body itself; `MessageContent` handles variants.
 * @module
 */

import { useEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import {
  chatTitle,
  dayKey,
  excerptOf,
  formatClock,
  isMine,
  replyTarget,
  userById,
  userName,
} from '../model.js';
import { Avatar } from '../primitives.js';
import type { ImChat, ImMessage } from '../types.js';
import { MessageContent } from './message-content.js';

/** Props of `<MessageRow>`. */
export interface MessageRowProps {
  message: ImMessage;
  chat: ImChat;
  /** Previous message of the same day section, used to collapse author runs. */
  previous?: ImMessage;
  /** Briefly highlighted after a jump (pinned bar, reply quote, search hit). */
  highlighted: boolean;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: (messageId: string) => void;
  onOpenActions: (message: ImMessage) => void;
  onJumpTo: (messageId: string) => void;
}

/** Delivery state label, used as the accessible name of the tick. */
function deliveryLabel(delivery: ImMessage['delivery'], t: (key: string) => string): string {
  if (delivery === 'read') return t('Read');
  if (delivery === 'delivered') return t('Delivered');
  return t('Sent');
}

/** One message bubble and its interactive surface. */
export function MessageRow({
  message,
  chat,
  previous,
  highlighted,
  selecting,
  selected,
  onToggleSelect,
  onOpenActions,
  onJumpTo,
}: MessageRowProps): ReactNode {
  const { t, state, dispatch, commands } = useImApp();
  const attachmentLabel = message.attachments?.map((file) => file.name).join(', ');
  const bodyRepeatsAttachment =
    attachmentLabel && message.content.type === 'text' && message.content.text === attachmentLabel;
  const own = isMine(state, message);
  const reply = replyTarget(state, message);
  const sender = message.senderId === '' ? undefined : userById(state, message.senderId);
  const isGroup = chat.kind === 'group';
  const continuation =
    previous !== undefined &&
    previous.senderId === message.senderId &&
    previous.content.type !== 'service' &&
    message.content.type !== 'service' &&
    dayKey(previous.createdAt) === dayKey(message.createdAt);
  const showAvatar = isGroup && !own && !continuation;
  const channelPost = message.senderId === '' && message.content.type !== 'service';
  const showAuthor = channelPost || (isGroup && !own && !continuation);
  const reactions = message.reactions ?? [];

  const pressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const clearPress = (): void => {
    if (pressTimer.current === null) return;
    window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  useEffect(() => clearPress, []);

  const beginPress = (event: PointerEvent<HTMLDivElement>): void => {
    if (selecting || event.button !== 0) return;
    longPressFired.current = false;
    clearPress();
    pressTimer.current = window.setTimeout(() => {
      longPressFired.current = true;
      onOpenActions(message);
    }, 450);
  };

  const handleClickCapture = (event: MouseEvent<HTMLDivElement>): void => {
    if (longPressFired.current) {
      longPressFired.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!selecting) return;
    event.preventDefault();
    event.stopPropagation();
    onToggleSelect(message.id);
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (selecting) return;
    onOpenActions(message);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (selecting) {
      onToggleSelect(message.id);
      return;
    }
    onOpenActions(message);
  };

  const classes = ['dshc-im-msg'];
  classes.push(own ? 'dshc-im-msg--own' : 'dshc-im-msg--other');
  if (chat.kind === 'channel') classes.push('dshc-im-msg--channel');
  if (highlighted) classes.push('dshc-im-msg--highlight');
  if (selecting) classes.push('dshc-im-msg--selecting');
  if (selecting && selected) classes.push('dshc-im-msg--selected');
  if (continuation) classes.push('dshc-im-msg--continuation');

  const authorStyle: CSSProperties | undefined = channelPost
    ? { color: chat.color }
    : sender === undefined
      ? undefined
      : { color: sender.color };
  const replyAuthor =
    reply === undefined
      ? ''
      : reply.senderId === ''
        ? t('Channel')
        : reply.senderId === state.me.id
          ? t('You')
          : userName(state, reply.senderId);

  return (
    <div
      className={classes.join(' ')}
      data-message-id={message.id}
      onClickCapture={handleClickCapture}
    >
      {selecting ? (
        <span className="dshc-im-msg__check" aria-hidden="true">
          {selected ? <Icon name="check" size={14} /> : null}
        </span>
      ) : null}
      {showAvatar || (isGroup && !own && continuation) ? (
        <span className="dshc-im-msg__pic">
          {showAvatar ? (
            <Avatar name={userName(state, message.senderId)} color={sender?.color} size="sm" />
          ) : null}
        </span>
      ) : null}
      <div className="dshc-im-msg__main">
        {showAuthor ? (
          <span className="dshc-im-msg__author" style={authorStyle}>
            {channelPost ? chatTitle(chat) : userName(state, message.senderId)}
          </span>
        ) : null}
        <div
          className="dshc-im-msg__bubble"
          role="group"
          tabIndex={0}
          aria-label={t('Message actions')}
          onContextMenu={handleContextMenu}
          onPointerDown={beginPress}
          onPointerMove={clearPress}
          onPointerUp={clearPress}
          onPointerCancel={clearPress}
          onPointerLeave={clearPress}
          onKeyDown={handleKeyDown}
        >
          {message.forwardedFrom === undefined ? null : (
            <span className="dshc-im-msg__forward">
              <Icon name="forward" size={13} />
              {t('Forwarded from {name}', { name: message.forwardedFrom })}
            </span>
          )}
          {reply === undefined ? null : (
            <button
              type="button"
              className="dshc-im-msg__reply"
              onClick={() => onJumpTo(reply.id)}
              aria-label={t('Jump to message')}
            >
              <span className="dshc-im-msg__reply-author">{replyAuthor}</span>
              <span className="dshc-im-msg__reply-text">{excerptOf(reply.content, t)}</span>
            </button>
          )}
          {bodyRepeatsAttachment ? null : <MessageContent message={message} chat={chat} />}
          {message.attachments?.map((file) => (
            <div className="dshc-im-message-file" key={file.id}>
              {file.kind === 'image' ? <img src={file.url} alt={file.name} loading="lazy" /> : null}
              {file.kind === 'audio' ? <audio src={file.url} controls preload="none" /> : null}
              {file.kind === 'video' ? (
                <video src={file.url} controls preload="none" aria-label={file.name} />
              ) : null}
              <a href={file.url + '&download=1'} download={file.name}>
                {file.name}
              </a>
            </div>
          ))}
          <span className="dshc-im-msg__meta">
            {chat.kind === 'channel' && message.views !== undefined ? (
              <span
                className="dshc-im-msg__views"
                aria-label={t('{count} views', { count: message.views })}
              >
                <Icon name="eye" size={13} />
                {message.views}
              </span>
            ) : null}
            {message.editedAt === undefined ? null : (
              <span className="dshc-im-msg__edited">{t('edited')}</span>
            )}
            <span className="dshc-im-msg__time">{formatClock(message.createdAt)}</span>
            {own && message.delivery !== undefined ? (
              <span
                className={
                  message.delivery === 'read'
                    ? 'dshc-im-msg__delivery dshc-im-msg__delivery--read'
                    : 'dshc-im-msg__delivery'
                }
                aria-label={deliveryLabel(message.delivery, t)}
              >
                <Icon name={message.delivery === 'sent' ? 'check' : 'checks'} size={14} />
              </span>
            ) : null}
          </span>
        </div>
        {reactions.length === 0 ? null : (
          <span className="dshc-im-msg__reactions">
            {reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={
                  reaction.mine === true
                    ? 'dshc-im-reaction dshc-im-reaction--mine'
                    : 'dshc-im-reaction'
                }
                aria-pressed={reaction.mine === true}
                aria-label={t('React with {emoji}', { emoji: reaction.emoji })}
                disabled={
                  commands.busy || (chat.interactions === true && chat.sharedArchived === true)
                }
                onClick={() => {
                  if (chat.interactions) {
                    void commands.submit({
                      action: 'im.messages.react',
                      chatId: chat.id,
                      messageId: message.id,
                      emoji: reaction.emoji,
                      selected: !reaction.mine,
                    });
                    return;
                  }
                  dispatch({
                    type: 'react',
                    chatId: message.chatId,
                    messageId: message.id,
                    emoji: reaction.emoji,
                  });
                }}
              >
                <span aria-hidden="true">{reaction.emoji}</span>
                <span className="dshc-im-reaction__count">{reaction.count}</span>
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
