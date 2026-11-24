/**
 * Content renderers of one conversation message.
 *
 * Every body variant of `ImContent` has exactly one renderer here: formatted
 * text, photo/video grids, voice/audio players, files, stickers, GIFs, polls,
 * link previews, locations, contacts and service rows. Media is never real
 * binary in the MVP: payload gradients and emoji stand in for assets, so the
 * only inline styles are content colours and playback geometry.
 *
 * Playback is simulated locally: a voice/audio row keeps its own playhead and
 * timer, because there is no media backend to stream from.
 * @module
 */

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { MEDIA_GRADIENTS, gradientCss } from '../content.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import {
  chatTitle,
  formatBytes,
  formatDuration,
  parseInline,
  pollResults,
  userById,
} from '../model.js';
import { Avatar } from '../primitives.js';
import type { ImChat, ImContent, ImMessage } from '../types.js';

/** Props of `<MessageContent>`. */
export interface MessageContentProps {
  message: ImMessage;
  chat: ImChat;
}

/** One token of formatted text. */
function Spoiler({ text }: { text: string }): ReactNode {
  const { t } = useImApp();
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      className="dshc-im-msg__spoiler"
      data-revealed={revealed ? 'true' : 'false'}
      onClick={() => setRevealed((current) => !current)}
      aria-label={t('Reveal spoiler')}
    >
      {text}
    </button>
  );
}

/** Inline formatting of one text body: bold/italic/code/spoiler/link/mention. */
export function InlineText({ text }: { text: string }): ReactNode {
  const tokens = parseInline(text);
  return (
    <>
      {tokens.map((token, index) => {
        switch (token.type) {
          case 'bold':
            return (
              <strong key={index} className="dshc-im-msg__bold">
                {token.text}
              </strong>
            );
          case 'italic':
            return (
              <em key={index} className="dshc-im-msg__italic">
                {token.text}
              </em>
            );
          case 'code':
            return (
              <code key={index} className="dshc-im-msg__code">
                {token.text}
              </code>
            );
          case 'spoiler':
            return <Spoiler key={index} text={token.text} />;
          case 'link':
            return (
              <a
                key={index}
                className="dshc-im-msg__link"
                href={token.href}
                target="_blank"
                rel="noreferrer noopener"
              >
                {token.text}
              </a>
            );
          case 'mention':
            return (
              <span key={index} className="dshc-im-msg__mention">
                {token.text}
              </span>
            );
          default:
            return <span key={index}>{token.text}</span>;
        }
      })}
    </>
  );
}

/** Link preview card below a text body or as a `link` message. */
function LinkCard({
  url,
  title,
  site,
  description,
  emoji,
}: {
  url: string;
  title: string;
  site: string;
  description?: string;
  emoji?: string;
}): ReactNode {
  return (
    <a className="dshc-im-linkcard" href={url} target="_blank" rel="noreferrer noopener">
      <span className="dshc-im-linkcard__site">
        {emoji === undefined ? (
          <Icon name="link" size={13} />
        ) : (
          <span aria-hidden="true">{emoji}</span>
        )}
        {site}
      </span>
      <span className="dshc-im-linkcard__title">{title}</span>
      {description === undefined ? null : (
        <span className="dshc-im-linkcard__desc">{description}</span>
      )}
      <span className="dshc-im-linkcard__url">{url}</span>
    </a>
  );
}

/** Photo album: one to four tiles in a dense grid. */
function PhotoAlbum({
  message,
  chat,
  content,
}: {
  message: ImMessage;
  chat: ImChat;
  content: Extract<ImContent, { type: 'photo' }>;
}): ReactNode {
  const { t, ui } = useImApp();
  const count = Math.min(content.media.length, 4);
  const title = chatTitle(chat);
  return (
    <div className="dshc-im-msg__album">
      <div className={`dshc-im-media-grid dshc-im-media-grid--${count}`}>
        {content.media.map((media, index) => (
          <button
            key={media.id}
            type="button"
            className="dshc-im-media"
            style={{ background: gradientCss(media.gradient) }}
            onClick={() =>
              ui.openMedia({
                items: content.media,
                index,
                title,
                caption: content.caption,
                chatId: message.chatId,
                messageId: message.id,
              })
            }
            aria-label={t('Photo {index}', { index: index + 1 })}
          >
            {media.emoji === undefined ? null : (
              <span className="dshc-im-media__emoji" aria-hidden="true">
                {media.emoji}
              </span>
            )}
          </button>
        ))}
      </div>
      {content.caption === undefined ? null : (
        <p className="dshc-im-msg__caption">
          <InlineText text={content.caption} />
        </p>
      )}
    </div>
  );
}

/** Video thumbnail with duration; opens the full-screen viewer. */
function VideoTile({
  message,
  chat,
  content,
}: {
  message: ImMessage;
  chat: ImChat;
  content: Extract<ImContent, { type: 'video' }>;
}): ReactNode {
  const { t, ui } = useImApp();
  const seconds = content.durationSec > 0 ? content.durationSec : (content.media.durationSec ?? 0);
  return (
    <div className="dshc-im-msg__album">
      <button
        type="button"
        className="dshc-im-video"
        style={{ background: gradientCss(content.media.gradient) }}
        onClick={() =>
          ui.openMedia({
            items: [content.media],
            index: 0,
            title: chatTitle(chat),
            caption: content.caption,
            chatId: message.chatId,
            messageId: message.id,
          })
        }
        aria-label={t('Open video')}
      >
        {content.media.emoji === undefined ? null : (
          <span className="dshc-im-video__emoji" aria-hidden="true">
            {content.media.emoji}
          </span>
        )}
        <span className="dshc-im-video__play" aria-hidden="true">
          <Icon name="play" size={22} />
        </span>
        <span className="dshc-im-video__duration">{formatDuration(seconds)}</span>
      </button>
      {content.caption === undefined ? null : (
        <p className="dshc-im-msg__caption">
          <InlineText text={content.caption} />
        </p>
      )}
    </div>
  );
}

/** Local simulated playhead shared by voice and audio rows. */
function useSimulatedPlayback(durationSec: number): {
  playing: boolean;
  elapsed: number;
  toggle: () => void;
} {
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      setElapsed((current) => Math.min(durationSec, current + 0.5));
    }, 500);
    return () => window.clearInterval(timer);
  }, [durationSec, playing]);
  useEffect(() => {
    if (!playing) return;
    if (elapsed < durationSec) return;
    setPlaying(false);
    setElapsed(0);
  }, [durationSec, elapsed, playing]);
  const toggle = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setElapsed((current) => (current >= durationSec ? 0 : current));
    setPlaying(true);
  }, [durationSec, playing]);
  return { playing, elapsed, toggle };
}

/** Voice message: play control, waveform and duration. */
function VoiceBody({ content }: { content: Extract<ImContent, { type: 'voice' }> }): ReactNode {
  const { t } = useImApp();
  const { playing, elapsed, toggle } = useSimulatedPlayback(content.durationSec);
  const progress = content.durationSec === 0 ? 0 : elapsed / content.durationSec;
  const peak = content.waveform.reduce(
    (top, value) => (Number.isFinite(value) ? Math.max(top, value) : top),
    0,
  );
  const scale = peak > 0 ? peak : 1;
  return (
    <div className="dshc-im-voice">
      <button
        type="button"
        className="dshc-im-voice__play"
        onClick={toggle}
        aria-label={playing ? t('Pause voice message') : t('Play voice message')}
      >
        <Icon name={playing ? 'pause' : 'play'} size={17} />
      </button>
      <span className="dshc-im-voice__wave" aria-hidden="true">
        {content.waveform.map((value, index) => {
          const ratio = Math.max(0.12, Math.min(1, (Number.isFinite(value) ? value : 0) / scale));
          const played = index / Math.max(1, content.waveform.length) < progress;
          return (
            <span
              key={index}
              className={
                played ? 'dshc-im-voice__bar dshc-im-voice__bar--played' : 'dshc-im-voice__bar'
              }
              style={{ height: `${Math.round(5 + ratio * 17)}px` }}
            />
          );
        })}
      </span>
      <span className="dshc-im-voice__time">
        {formatDuration(playing ? elapsed : content.durationSec)}
      </span>
    </div>
  );
}

/** Audio track row with a simulated progress bar. */
function AudioBody({ content }: { content: Extract<ImContent, { type: 'audio' }> }): ReactNode {
  const { t } = useImApp();
  const { playing, elapsed, toggle } = useSimulatedPlayback(content.durationSec);
  const percent = content.durationSec === 0 ? 0 : Math.round((elapsed / content.durationSec) * 100);
  return (
    <div className="dshc-im-audio">
      <button
        type="button"
        className="dshc-im-audio__play"
        onClick={toggle}
        aria-label={playing ? t('Pause audio') : t('Play audio')}
      >
        <Icon name={playing ? 'pause' : 'play'} size={17} />
      </button>
      <span className="dshc-im-audio__body">
        <span className="dshc-im-audio__title">{content.title}</span>
        <span className="dshc-im-audio__performer">{content.performer ?? t('Unknown artist')}</span>
        <span className="dshc-im-audio__track">
          <span className="dshc-im-audio__fill" style={{ width: `${percent}%` }} />
        </span>
      </span>
      <span className="dshc-im-audio__time">
        {formatDuration(playing ? elapsed : content.durationSec)}
      </span>
    </div>
  );
}

/** File attachment row. */
function FileBody({ content }: { content: Extract<ImContent, { type: 'file' }> }): ReactNode {
  return (
    <div className="dshc-im-file">
      <span className="dshc-im-file__tile" aria-hidden="true">
        <Icon name="file" size={19} />
      </span>
      <span className="dshc-im-file__body">
        <span className="dshc-im-file__name">{content.name}</span>
        <span className="dshc-im-file__meta">
          {content.ext.toUpperCase()} · {formatBytes(content.sizeBytes)}
        </span>
      </span>
      <span className="dshc-im-file__download" aria-hidden="true">
        <Icon name="download" size={17} />
      </span>
    </div>
  );
}

/** Deterministic content gradient for a GIF glyph. */
function gifGradient(seed: string): [string, string] {
  const point = seed.codePointAt(0) ?? 0;
  const pair = MEDIA_GRADIENTS[point % MEDIA_GRADIENTS.length];
  if (pair === undefined) return ['#f6d365', '#fda085'];
  return [pair[0], pair[1]];
}

/** Poll card: options, result bars, quiz correctness and total votes. */
function PollBody({
  pollId,
  message,
  chat,
}: {
  pollId: string;
  message: ImMessage;
  chat: ImChat;
}): ReactNode {
  const { t, state, dispatch, commands } = useImApp();
  const poll = state.polls[pollId];
  if (poll === undefined) {
    return <span className="dshc-im-msg__caption">{t('Poll unavailable')}</span>;
  }
  const results = pollResults(poll);
  const answered = poll.myVotes.length > 0 || poll.closed === true;
  return (
    <div className="dshc-im-poll">
      <span className="dshc-im-poll__question">{poll.question}</span>
      <span className="dshc-im-poll__badges">
        {poll.quiz ? <span className="dshc-im-poll__badge">{t('Quiz')}</span> : null}
        {poll.multiple ? (
          <span className="dshc-im-poll__badge">{t('Multiple answers')}</span>
        ) : null}
        {poll.anonymous ? <span className="dshc-im-poll__badge">{t('Anonymous poll')}</span> : null}
      </span>
      {poll.options.map((option) => {
        const mine = poll.myVotes.includes(option.id);
        const correct = poll.quiz && poll.correctOptionId === option.id;
        const percent = results.percents[option.id] ?? 0;
        const classes = ['dshc-im-poll__option'];
        if (mine) classes.push('dshc-im-poll__option--mine');
        else if (answered && correct) classes.push('dshc-im-poll__option--correct');
        return (
          <button
            key={option.id}
            type="button"
            className={classes.join(' ')}
            aria-pressed={mine}
            disabled={
              poll.closed === true ||
              commands.busy ||
              (chat.interactions === true && chat.sharedArchived === true)
            }
            onClick={() => {
              if (!chat.interactions) {
                dispatch({ type: 'vote', pollId: poll.id, optionId: option.id });
                return;
              }
              const choices = mine
                ? poll.myVotes.filter((id) => id !== option.id)
                : poll.multiple
                  ? [...poll.myVotes, option.id]
                  : [option.id];
              void commands.submit({
                action: 'im.messages.vote',
                chatId: chat.id,
                messageId: message.id,
                choices: choices.map(Number),
              });
            }}
          >
            <span
              className="dshc-im-poll__bar"
              style={{ width: `${percent}%` }}
              aria-hidden="true"
            />
            <span className="dshc-im-poll__label">{option.text}</span>
            <span className="dshc-im-poll__pct">{percent}%</span>
            {mine ? (
              <span className="dshc-im-poll__mark" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
            ) : null}
            {answered && correct && !mine ? (
              <span className="dshc-im-poll__mark dshc-im-poll__mark--correct" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
            ) : null}
          </button>
        );
      })}
      <span className="dshc-im-poll__meta">
        <span>{t('{count} votes', { count: results.total })}</span>
        {poll.closed === true ? <span>{t('Poll closed')}</span> : null}
      </span>
    </div>
  );
}

/** Location card with a content-coloured map block. */
function LocationBody({
  content,
}: {
  content: Extract<ImContent, { type: 'location' }>;
}): ReactNode {
  const { t, ui } = useImApp();
  return (
    <button
      type="button"
      className="dshc-im-location"
      style={{ background: gradientCss(content.gradient) }}
      onClick={() => ui.toast(t('Map preview is not available in the MVP.'), '📍')}
      aria-label={t('Open location')}
    >
      <span className="dshc-im-location__pin" aria-hidden="true">
        <Icon name="location" size={18} />
      </span>
      <span className="dshc-im-location__info">
        <span className="dshc-im-location__title">{content.title}</span>
        <span className="dshc-im-location__address">{content.address}</span>
      </span>
    </button>
  );
}

/** Contact card; opens the user profile. */
function ContactBody({ userId }: { userId: string }): ReactNode {
  const { t, state, ui } = useImApp();
  const user = userById(state, userId);
  if (user === undefined) {
    return <span className="dshc-im-msg__caption">{t('Member')}</span>;
  }
  return (
    <button
      type="button"
      className="dshc-im-contact"
      onClick={() => ui.push({ name: 'user', userId: user.id })}
      aria-label={t('Open profile')}
    >
      <Avatar name={user.name} color={user.color} size="md" />
      <span className="dshc-im-contact__body">
        <span className="dshc-im-contact__name">{user.name}</span>
        <span className="dshc-im-contact__meta">
          {user.username === undefined ? t('Member') : `@${user.username}`}
        </span>
      </span>
      <span className="dshc-im-contact__chevron" aria-hidden="true">
        <Icon name="chevron-right" size={17} />
      </span>
    </button>
  );
}

/** Render the body of one message according to its content variant. */
export function MessageContent({ message, chat }: MessageContentProps): ReactNode {
  const content = message.content;
  switch (content.type) {
    case 'text':
      return (
        <>
          <span className="dshc-im-msg__text">
            <InlineText text={content.text} />
          </span>
          {content.preview === undefined ? null : (
            <LinkCard
              url={content.preview.url}
              title={content.preview.title}
              site={content.preview.site}
              description={content.preview.description}
              emoji={content.preview.emoji}
            />
          )}
        </>
      );
    case 'photo':
      return <PhotoAlbum message={message} chat={chat} content={content} />;
    case 'video':
      return <VideoTile message={message} chat={chat} content={content} />;
    case 'voice':
      return <VoiceBody content={content} />;
    case 'audio':
      return <AudioBody content={content} />;
    case 'file':
      return <FileBody content={content} />;
    case 'sticker':
      return (
        <span className="dshc-im-sticker">
          <span className="dshc-im-sticker__glyph" aria-hidden="true">
            {content.emoji}
          </span>
          {content.label === undefined ? null : (
            <span className="dshc-im-sticker__label">{content.label}</span>
          )}
        </span>
      );
    case 'gif': {
      const gradient = gifGradient(content.emoji);
      return (
        <span className="dshc-im-gif" style={{ background: gradientCss(gradient) }}>
          <span className="dshc-im-gif__glyph" aria-hidden="true">
            {content.emoji}
          </span>
          {content.label === undefined ? null : (
            <span className="dshc-im-gif__label">{content.label}</span>
          )}
        </span>
      );
    }
    case 'poll':
      return <PollBody pollId={content.pollId} message={message} chat={chat} />;
    case 'link':
      return (
        <LinkCard
          url={content.url}
          title={content.title}
          site={content.site}
          description={content.description}
          emoji={content.emoji}
        />
      );
    case 'location':
      return <LocationBody content={content} />;
    case 'contact':
      return <ContactBody userId={content.userId} />;
    case 'service':
      return <span className="dshc-im-msg__text">{content.text}</span>;
    default:
      return null;
  }
}
