/**
 * Shared building blocks of the chat-info, profile and community screens.
 *
 * These rows and panes compose `primitives.tsx` with the pure selectors so the
 * three owned screens stay short and consistent: one avatar row for people and
 * conversations, one hero block, one media grid and the three shared-content
 * panes. They read the shell through `useImApp` and never keep their own data.
 * @module
 */

import type { ReactNode } from 'react';
import { gradientCss } from '../content.js';
import { Attachment } from '../chat/attachment.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import type { IconName } from '../icons.js';
import {
  chatAvatarLabel,
  chatMessages,
  chatPresence,
  chatTitle,
  chatUnread,
  formatBytes,
  formatDuration,
  formatListTime,
  sharedFiles,
  sharedLinks,
  sharedVoice,
} from '../model.js';
import type { ImSharedMedia } from '../model.js';
import {
  Avatar,
  EmptyState,
  ListRow,
  PrimaryButton,
  Section,
  UnreadBadge,
  VerifiedBadge,
} from '../primitives.js';
import type { ImAttachment, ImChat, ImRole, ImUser } from '../types.js';

/** Props of one avatar row (person, chat or member preview). */
export interface AvatarRowProps {
  name: string;
  avatarUrl?: string;
  color?: string;
  emoji?: string;
  online?: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
}

/** Leading-avatar row used by member lists and community chat lists. */
export function AvatarRow({
  name,
  avatarUrl,
  color,
  emoji,
  online = false,
  title,
  subtitle,
  trailing,
  onClick,
}: AvatarRowProps): ReactNode {
  const content = (
    <>
      <Avatar name={name} src={avatarUrl} color={color} emoji={emoji} size="md" online={online} />
      <span className="dshc-im-person__body">
        <span className="dshc-im-person__name">{title}</span>
        {subtitle === undefined ? null : <span className="dshc-im-person__sub">{subtitle}</span>}
      </span>
      {trailing === undefined ? null : <span className="dshc-im-person__trail">{trailing}</span>}
    </>
  );
  if (onClick === undefined) {
    return <div className="dshc-im-person">{content}</div>;
  }
  return (
    <button
      type="button"
      className="dshc-im-person"
      onClick={onClick}
      aria-label={typeof title === 'string' ? title : undefined}
    >
      {content}
    </button>
  );
}

/** Role chip of a chat/community member; plain members carry no chip. */
export function RoleBadge({ role }: { role: ImRole | undefined }): ReactNode {
  const { t } = useImApp();
  if (role === 'owner') return <span className="dshc-im-person__role">{t('Owner')}</span>;
  if (role === 'admin') return <span className="dshc-im-person__role">{t('Admin')}</span>;
  return null;
}

/** One person row: avatar, name with badges, presence line, optional trailing. */
export function PersonRow({
  user,
  role,
  subtitle,
  trailing,
  onClick,
}: {
  user: ImUser;
  role?: ImRole;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
}): ReactNode {
  const { t } = useImApp();
  return (
    <AvatarRow
      name={user.name}
      avatarUrl={user.avatarUrl}
      color={user.color}
      online={user.online}
      title={
        <>
          <span className="dshc-im-person__label">{user.name}</span>
          {user.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
          <RoleBadge role={role} />
        </>
      }
      subtitle={subtitle}
      trailing={trailing}
      onClick={onClick}
    />
  );
}

/** One conversation row: avatar, title, presence line and unread counter. */
export function ChatRow({ chat, onClick }: { chat: ImChat; onClick?: () => void }): ReactNode {
  const { t, state, ui } = useImApp();
  const unread = chatUnread(state, chat);
  return (
    <AvatarRow
      name={chatAvatarLabel(chat)}
      color={chat.color}
      title={<span className="dshc-im-person__label">{chatTitle(chat)}</span>}
      subtitle={chatPresence(state, chat, t)}
      trailing={unread > 0 ? <UnreadBadge count={unread} muted={chat.muted === true} /> : undefined}
      onClick={onClick ?? (() => ui.push({ name: 'chat', chatId: chat.id }))}
    />
  );
}

/** Join an available group or subscribe to an available channel. */
export function JoinRoomButton({ chat }: { chat: ImChat }): ReactNode {
  const { t, commands } = useImApp();
  if (chat.canJoin !== true || chat.myRole !== undefined) return null;
  return (
    <div className="dshc-im-pad">
      <PrimaryButton
        label={chat.kind === 'channel' ? t('Subscribe') : t('Join group')}
        disabled={commands.busy}
        onClick={() => void commands.submit({ action: 'im.members.join', chatId: chat.id })}
      />
    </div>
  );
}

/** Centered hero block of the info, profile and community pages. */
export function Hero({
  name,
  avatarUrl,
  color,
  emoji,
  online = false,
  title,
  meta,
  badges,
  description,
}: {
  name: string;
  avatarUrl?: string;
  color?: string;
  emoji?: string;
  online?: boolean;
  title: ReactNode;
  meta?: ReactNode;
  badges?: ReactNode;
  description?: string;
}): ReactNode {
  return (
    <div className="dshc-im-hero">
      <Avatar name={name} src={avatarUrl} color={color} emoji={emoji} size="hero" online={online} />
      <div className="dshc-im-hero__title">{title}</div>
      {meta === undefined ? null : <div className="dshc-im-hero__meta">{meta}</div>}
      {badges === undefined ? null : <div className="dshc-im-hero__badges">{badges}</div>}
      {description === undefined || description === '' ? null : (
        <p className="dshc-im-hero__desc">{description}</p>
      )}
    </div>
  );
}

/** One quick action of a hero row. */
export interface QuickAction {
  id: string;
  icon: IconName;
  label: string;
  onClick: () => void;
  /** Toggle state, e.g. muted notifications. */
  active?: boolean;
}

/** Icon-and-label action row under a hero. */
export function QuickActions({ actions }: { actions: readonly QuickAction[] }): ReactNode {
  return (
    <div className="dshc-im-quick">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={
            action.active === true
              ? 'dshc-im-quick__btn dshc-im-quick__btn--on'
              : 'dshc-im-quick__btn'
          }
          onClick={action.onClick}
          aria-pressed={action.active === undefined ? undefined : action.active}
        >
          <Icon name={action.icon} size={21} />
          <span className="dshc-im-quick__label">{action.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Three-column media grid; opens the shell media viewer at the tapped item. */
export function MediaGrid({
  rows,
  chatId,
}: {
  rows: readonly ImSharedMedia[];
  chatId: string;
}): ReactNode {
  const { t, ui } = useImApp();
  if (rows.length === 0) {
    return (
      <EmptyState
        icon="image"
        title={t('No shared media yet.')}
        text={t('Photos and videos shared in this chat will appear here.')}
      />
    );
  }
  const items = rows.map((row) => row.media);
  return (
    <div className="dshc-im-album">
      {rows.map((row, index) => (
        <button
          key={`${row.messageId}-${row.media.id}`}
          type="button"
          className="dshc-im-album__tile"
          style={{ backgroundImage: gradientCss(row.media.gradient) }}
          aria-label={row.caption ?? t('Open media')}
          onClick={() => ui.openMedia({ items, index, chatId })}
        >
          {row.media.emoji === undefined ? (
            <Icon name={row.media.kind === 'video' ? 'play' : 'image'} size={22} />
          ) : (
            <span className="dshc-im-album__emoji" aria-hidden="true">
              {row.media.emoji}
            </span>
          )}
          {row.media.kind === 'video' && row.media.durationSec !== undefined ? (
            <span className="dshc-im-album__badge">{formatDuration(row.media.durationSec)}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** Shared files pane with per-row size and time. */
export function FilesPane({ chatId }: { chatId: string }): ReactNode {
  const { t, state } = useImApp();
  const rows = sharedFiles(state, chatId);
  if (rows.length === 0) {
    return <EmptyState icon="file" title={t('No shared files yet.')} />;
  }
  return (
    <Section>
      {rows.map((row) => (
        <ListRow
          key={row.messageId}
          icon="file"
          tone="neutral"
          title={row.name}
          subtitle={formatBytes(row.sizeBytes)}
          right={formatListTime(row.createdAt, t)}
        />
      ))}
    </Section>
  );
}

/** Shared links pane with site and time. */
export function LinksPane({ chatId }: { chatId: string }): ReactNode {
  const { t, state } = useImApp();
  const rows = sharedLinks(state, chatId);
  if (rows.length === 0) {
    return <EmptyState icon="link" title={t('No shared links yet.')} />;
  }
  return (
    <Section>
      {rows.map((row) => (
        <ListRow
          key={`${row.messageId}:${row.link.url}`}
          icon="link"
          tone="accent"
          title={row.link.title}
          subtitle={row.link.site}
          right={formatListTime(row.createdAt, t)}
          onClick={
            /^https?:\/\//i.test(row.link.url)
              ? () => window.open(row.link.url, '_blank', 'noopener,noreferrer')
              : undefined
          }
        />
      ))}
    </Section>
  );
}

export function AttachmentsPane({
  chatId,
  kind,
}: {
  chatId: string;
  kind: 'media' | 'files' | 'voice';
}): ReactNode {
  const { t, state } = useImApp();
  const attachments = new Map<string, ImAttachment>();
  for (const message of chatMessages(state, chatId).toReversed()) {
    for (const file of message.attachments ?? []) {
      const group = file.kind === 'file' ? 'files' : file.kind === 'audio' ? 'voice' : 'media';
      if (group === kind) attachments.set(file.id, file);
    }
  }
  const empty =
    kind === 'files'
      ? 'No shared files yet.'
      : kind === 'voice'
        ? 'No audio shared yet.'
        : 'No shared media yet.';
  return attachments.size === 0 ? (
    <EmptyState
      icon={kind === 'files' ? 'file' : kind === 'voice' ? 'music' : 'image'}
      title={t(empty)}
    />
  ) : (
    <div className="dshc-im-pad">
      {[...attachments.values()].map((file) => (
        <Attachment key={file.id} file={file} />
      ))}
    </div>
  );
}

/** Shared voice/audio pane with duration and time. */
export function VoicePane({ chatId }: { chatId: string }): ReactNode {
  const { t, state } = useImApp();
  const rows = sharedVoice(state, chatId);
  if (rows.length === 0) {
    return <EmptyState icon="music" title={t('No voice messages yet.')} />;
  }
  return (
    <Section>
      {rows.map((row) => (
        <ListRow
          key={row.messageId}
          icon="play"
          tone="success"
          title={row.title === 'Voice message' ? t('Voice message') : row.title}
          subtitle={formatDuration(row.durationSec)}
          right={formatListTime(row.createdAt, t)}
        />
      ))}
    </Section>
  );
}
