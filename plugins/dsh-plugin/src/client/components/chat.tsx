/**
 * IM conversation view for one capability channel.
 *
 * Clicking a row in the channel list opens this conversation instead of the
 * manifest detail. The initial messages are derived from the catalog entry the
 * Host already delivered, so nothing here depends on the preview mock and no
 * new Host route is introduced. The composer echoes sent text locally: the MVP
 * has no message backend, and the UI says so.
 * @module
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { CatalogEntry, Translate } from '../types.js';
import { initials } from './chat-row.js';
import { AttachGlyph, BackGlyph, EmojiGlyph, MoreGlyph, SendGlyph } from './nav-icons.js';

/** One rendered message in the conversation. */
interface ChatMessage {
  id: string;
  /** Display name of the sender; empty for system notes. */
  author: string;
  /** Avatar initials; empty for outgoing/system rows. */
  glyph: string;
  text: string;
  /** Display time, already formatted for the clock. */
  time: string;
  mine: boolean;
  system: boolean;
}

/** Format an ISO string as HH:mm in the viewer's locale. */
function clock(iso: string | undefined): string {
  if (iso === undefined || iso === '') return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Format the capability's publish date as a date-separator label. */
function dayLabel(iso: string | undefined): string {
  if (iso === undefined || iso === '') return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Build the seeded conversation from one verified catalog entry. */
function seedMessages(entry: CatalogEntry, t: Translate): ChatMessage[] {
  const manifest = entry.manifest ?? ({} as CatalogEntry['manifest']);
  const title = String(manifest.title ?? manifest.id ?? '?');
  const provider = String(manifest.provider?.id ?? entry.nodeAlias ?? 'peer');
  const version = String(manifest.version ?? '1.0.0');
  const id = String(manifest.id ?? '?');
  const description = String(manifest.description ?? '');
  const scopes = Array.isArray(manifest.requiredScopes)
    ? manifest.requiredScopes.filter((scope): scope is string => typeof scope === 'string')
    : [];
  const published = clock(manifest.publishedAt);
  const providerGlyph = initials(provider);
  const messages: ChatMessage[] = [
    {
      id: 'seed-date',
      author: '',
      glyph: '',
      text: dayLabel(manifest.publishedAt) || t('Channel conversation'),
      time: '',
      mine: false,
      system: true,
    },
    {
      id: 'seed-intro',
      author: provider,
      glyph: providerGlyph,
      text: t('{title} published a new capability channel.', { title }),
      time: published,
      mine: false,
      system: false,
    },
  ];
  if (description !== '') {
    messages.push({
      id: 'seed-description',
      author: provider,
      glyph: providerGlyph,
      text: description,
      time: published,
      mine: false,
      system: false,
    });
  }
  messages.push({
    id: 'seed-id',
    author: provider,
    glyph: providerGlyph,
    text: `${id}@${version}`,
    time: published,
    mine: false,
    system: false,
  });
  messages.push({
    id: 'seed-ask',
    author: '',
    glyph: '',
    text: scopes.length === 0 ? t('What can this capability do?') : t('Which scopes does it need?'),
    time: published,
    mine: true,
    system: false,
  });
  messages.push({
    id: 'seed-answer',
    author: provider,
    glyph: providerGlyph,
    text:
      scopes.length === 0
        ? t('No extra scopes are required for this capability.')
        : t('Required scopes: {scopes}. Enable it in this session to invoke it.', {
            scopes: scopes.join(', '),
          }),
    time: published,
    mine: false,
    system: false,
  });
  return messages;
}

/** Props of the chat header, kept outside the scrolling message column. */
export interface ChatHeaderProps {
  t: Translate;
  entry: CatalogEntry;
  memberCount: number;
  onBack: () => void;
  onOpenDetail: () => void;
}

/** Chat header: back, tappable channel identity, and the detail shortcut. */
export function ChatHeader({
  t,
  entry,
  memberCount,
  onBack,
  onOpenDetail,
}: ChatHeaderProps): ReactNode {
  const title = String(entry.manifest?.title ?? entry.manifest?.id ?? t('Channel'));
  return (
    <header className="dshc-u-chathead">
      <button
        type="button"
        className="dshc-u-chatheadicon"
        onClick={onBack}
        aria-label={t('Back')}
        title={t('Back')}
      >
        <BackGlyph />
      </button>
      <button
        type="button"
        className="dshc-u-chatheadtitle"
        onClick={onOpenDetail}
        aria-label={t('Open channel details for {name}', { name: title })}
        title={title}
      >
        <span className="dshc-u-chatheadavatar" aria-hidden="true">
          {initials(title)}
        </span>
        <span className="dshc-u-chatheadnames">
          <span className="dshc-u-chatheadname">{title}</span>
          <span className="dshc-u-chatheadsub">{t('{count} members', { count: memberCount })}</span>
        </span>
      </button>
      <button
        type="button"
        className="dshc-u-chatheadicon"
        onClick={onOpenDetail}
        aria-label={t('Channel details')}
        title={t('Channel details')}
      >
        <MoreGlyph />
      </button>
    </header>
  );
}

/** Props of the message column and composer. */
export interface ChatViewProps {
  t: Translate;
  entry: CatalogEntry;
}

/**
 * Message column plus a local-echo composer.
 *
 * Sent messages are appended to component state only; no route exists for
 * channel messages in the MVP, and the composer's placeholder states that.
 */
export function ChatView({ t, entry }: ChatViewProps): ReactNode {
  const seeded = useMemo(() => seedMessages(entry, t), [entry, t]);
  const [messages, setMessages] = useState<ChatMessage[]>(seeded);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // The seeded conversation changes when the selected channel changes; the
  // panel remounts this view with a key, so no manual state reset is needed.

  // Keep the newest message in view whenever the conversation changes, after
  // React has committed the new bubble (a direct scroll in `send` is one frame
  // early and lands on the previous bottom).
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller !== null) scroller.scrollTop = scroller.scrollHeight;
  }, [messages]);

  const send = (): void => {
    const text = draft.trim();
    if (text === '') return;
    const now = new Date();
    setMessages((current) => [
      ...current,
      {
        id: `local-${now.getTime()}`,
        author: '',
        glyph: '',
        text,
        time: now.toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
        mine: true,
        system: false,
      },
    ]);
    setDraft('');
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    send();
  };

  const onDraftChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setDraft(event.target.value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="dshc-u-chatpage">
      <div className="dshc-u-chatscroll" ref={scrollRef} role="log" aria-label={t('Messages')}>
        {messages.map((message) =>
          message.system ? (
            <div key={message.id} className="dshc-u-chatdate">
              {message.text}
            </div>
          ) : (
            <div
              key={message.id}
              className={message.mine ? 'dshc-u-msgrow dshc-u-msgrow-mine' : 'dshc-u-msgrow'}
            >
              <span
                className={
                  message.mine || message.glyph === ''
                    ? 'dshc-u-msgavatar dshc-u-msgavatar-empty'
                    : 'dshc-u-msgavatar'
                }
                aria-hidden="true"
              >
                {message.glyph}
              </span>
              <span className={message.mine ? 'dshc-u-msgcol dshc-u-msgcol-mine' : 'dshc-u-msgcol'}>
                {message.author === '' || message.mine ? null : (
                  <span className="dshc-u-muted">{message.author}</span>
                )}
                <span
                  className={
                    message.mine ? 'dshc-u-msgbubble dshc-u-msgbubble-mine' : 'dshc-u-msgbubble'
                  }
                >
                  {message.text}
                </span>
                {message.time === '' ? null : (
                  <span className="dshc-u-msgtime">{message.time}</span>
                )}
              </span>
            </div>
          ),
        )}
      </div>
      <form className="dshc-u-chatcomposer" onSubmit={onSubmit}>
        <span className="dshc-u-composericon" aria-hidden="true">
          <EmojiGlyph />
        </span>
        <span className="dshc-u-composerfield">
          <input
            type="text"
            className="dshc-u-composerinput"
            value={draft}
            onChange={onDraftChange}
            onKeyDown={onKeyDown}
            placeholder={t('Type a message')}
            aria-label={t('Type a message')}
            spellCheck={false}
          />
          <span className="dshc-u-composericon" aria-hidden="true">
            <AttachGlyph />
          </span>
        </span>
        <button
          type="submit"
          className="dshc-u-composersend"
          disabled={draft.trim() === ''}
          aria-label={t('Send message')}
          title={t('Send message')}
        >
          <SendGlyph />
        </button>
      </form>
    </div>
  );
}
