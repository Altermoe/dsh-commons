/**
 * Signed-in profile tab and other users' profile pages.
 *
 * `ProfileScreen` is the fourth root tab: the signed-in identity, the story
 * shortcut, the capability links that keep the Commons plane reachable, and the
 * settings entries. `UserProfileScreen` is the drill-in opened from a chat, a
 * member list or a story: identity, call/message/mute actions, shared media and
 * the mutual groups that connect the two accounts.
 * @module
 */

import type { ReactNode } from 'react';
import { CapabilityLinks } from './capability-screens.js';
import { CONTENT_EMOJI, STORY_GRADIENTS } from './content.js';
import { useImApp } from './context.js';
import type { IconName } from './icons.js';
import {
  localId,
  myStory,
  nowIso,
  presenceText,
  sharedMedia,
  storyOfUser,
  userById,
} from './model.js';
import type { ImSettingsPage } from './nav.js';
import {
  EmptyState,
  IconButton,
  ListRow,
  Screen,
  ScreenHeader,
  Section,
  StatLine,
  TabHeader,
  VerifiedBadge,
} from './primitives.js';
import type { RowTone } from './primitives.js';
import { ChatRow, Hero, MediaGrid, QuickActions } from './info/shared.js';

/** One row of the profile settings section. */
interface SettingsEntry {
  id: string;
  icon: IconName;
  tone: RowTone;
  title: string;
  subtitle: string;
  page: ImSettingsPage;
}

/** Profile tab root. */
export function ProfileScreen(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const me = state.me;
  const story = myStory(state);

  const addStory = (): void => {
    ui.sheet({
      title: t('Add to my story'),
      subtitle: t('Story slides are local to the MVP.'),
      items: CONTENT_EMOJI.slice(0, 6).map((emoji, index) => ({
        id: `${emoji}-${index}`,
        emoji,
        label: t('Photo'),
        onSelect: () => {
          const gradient = STORY_GRADIENTS[index % STORY_GRADIENTS.length] ?? [
            '#667eea',
            '#764ba2',
          ];
          dispatch({
            type: 'add-story',
            item: {
              id: localId('story-item'),
              gradient: [gradient[0], gradient[1]],
              emoji,
              createdAt: nowIso(),
              viewers: 0,
              seen: false,
            },
          });
          ui.toast(t('Story added'), emoji);
        },
      })),
    });
  };

  const openStory = (): void => {
    if (story === undefined) {
      addStory();
      return;
    }
    ui.openStory({ storyId: story.id });
  };

  const entries: readonly SettingsEntry[] = [
    {
      id: 'account',
      icon: 'profile',
      tone: 'accent',
      title: t('Account'),
      subtitle: me.username === '' ? t('Not set') : `@${me.username}`,
      page: 'edit-profile',
    },
    {
      id: 'notifications',
      icon: 'bell',
      tone: 'success',
      title: t('Notifications'),
      subtitle: t('Messages, groups and channels'),
      page: 'notifications',
    },
    {
      id: 'privacy',
      icon: 'lock',
      tone: 'warn',
      title: t('Privacy'),
      subtitle: t('Blocked users, last seen'),
      page: 'privacy',
    },
    {
      id: 'data',
      icon: 'data',
      tone: 'idle',
      title: t('Data and storage'),
      subtitle: t('Storage and downloads'),
      page: 'data',
    },
    {
      id: 'appearance',
      icon: 'palette',
      tone: 'accent',
      title: t('Appearance'),
      subtitle: t('Theme, text size, wallpaper'),
      page: 'appearance',
    },
    {
      id: 'folders',
      icon: 'folder',
      tone: 'success',
      title: t('Chat folders'),
      subtitle: t('{count} folders', { count: state.folders.length }),
      page: 'folders',
    },
    {
      id: 'devices',
      icon: 'devices',
      tone: 'neutral',
      title: t('Devices'),
      subtitle: t('Active sessions'),
      page: 'devices',
    },
    {
      id: 'language',
      icon: 'language',
      tone: 'idle',
      title: t('Language'),
      subtitle: t('Interface language'),
      page: 'language',
    },
    {
      id: 'stickers',
      icon: 'sticker',
      tone: 'warn',
      title: t('Stickers'),
      subtitle: t('{count} packs', { count: state.stickerPacks.length }),
      page: 'stickers',
    },
    {
      id: 'commons',
      icon: 'sparkle',
      tone: 'accent',
      title: t('Commons'),
      subtitle: t('Capabilities and nodes'),
      page: 'commons',
    },
    {
      id: 'about',
      icon: 'info',
      tone: 'neutral',
      title: t('About'),
      subtitle: t('Version and licenses'),
      page: 'about',
    },
  ];

  return (
    <Screen
      header={
        <TabHeader
          title={t('Profile')}
          subtitle={t('Your account and preferences.')}
          actions={
            <IconButton
              icon="settings"
              label={t('Settings')}
              onClick={() => ui.push({ name: 'settings' })}
            />
          }
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={me.name}
          color={me.color}
          online
          title={
            <>
              <span>{me.name}</span>
            </>
          }
          meta={
            <>
              {me.username === '' ? null : <span>@{me.username}</span>}
              {me.phone === '' ? null : (
                <span>
                  {t('Phone')}: {me.phone}
                </span>
              )}
              <span>{t('online')}</span>
            </>
          }
          description={me.bio === '' ? t('Add a short bio in Edit profile.') : me.bio}
        />
        <QuickActions
          actions={[
            {
              id: 'edit',
              icon: 'edit',
              label: t('Edit profile'),
              onClick: () => ui.push({ name: 'settings', page: 'edit-profile' }),
            },
            {
              id: 'story',
              icon: 'camera',
              label: story === undefined ? t('Add story') : t('My story'),
              onClick: openStory,
            },
          ]}
        />
        <CapabilityLinks />
        <Section title={t('Settings')}>
          {entries.map((entry) => (
            <ListRow
              key={entry.id}
              icon={entry.icon}
              tone={entry.tone}
              title={entry.title}
              subtitle={entry.subtitle}
              chevron
              onClick={() => ui.push({ name: 'settings', page: entry.page })}
            />
          ))}
        </Section>
      </div>
    </Screen>
  );
}

/** Props of another user's profile page. */
export interface UserProfileScreenProps {
  userId: string;
}

/** Other-user profile drill-in. */
export function UserProfileScreen({ userId }: UserProfileScreenProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const user = userById(state, userId);

  if (user === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Profile')} onBack={() => ui.back()} />}>
        <EmptyState
          icon="profile"
          title={t('This profile is not available.')}
          text={t('The user may have left the community.')}
        />
      </Screen>
    );
  }

  const blocked = state.blockedUsers.includes(user.id);
  const story = storyOfUser(state, user.id);
  const ring =
    story === undefined ? 'none' : story.items.every((item) => item.seen) ? 'seen' : 'unseen';
  const dm = state.chats.find(
    (chat) => (chat.kind === 'dm' || chat.kind === 'bot') && chat.userId === user.id,
  );
  const media = dm === undefined ? [] : sharedMedia(state, dm.id);
  const mutual = state.chats.filter(
    (chat) =>
      (chat.kind === 'group' || chat.kind === 'community') &&
      (chat.memberIds ?? []).includes(state.me.id) &&
      (chat.memberIds ?? []).includes(user.id),
  );

  const openChat = (): void => {
    if (dm !== undefined) {
      ui.push({ name: 'chat', chatId: dm.id });
      return;
    }
    const chatId = localId('chat');
    dispatch({
      type: 'create-chat',
      chat: { id: chatId, kind: 'dm', userId: user.id, color: user.color },
    });
    ui.push({ name: 'chat', chatId });
  };

  const call = (kind: 'voice' | 'video'): void => {
    ui.startCall({ userId: user.id, kind });
  };

  const toggleBlock = (): void => {
    dispatch({ type: 'block-user', userId: user.id, blocked: !blocked });
    ui.toast(blocked ? t('User unblocked') : t('User blocked'));
  };

  const openMore = (): void => {
    ui.sheet({
      title: t('More actions'),
      items: [
        {
          id: 'block',
          label: blocked
            ? t('Unblock {name}', { name: user.name })
            : t('Block {name}', { name: user.name }),
          icon: 'lock',
          danger: !blocked,
          onSelect: toggleBlock,
        },
        {
          id: 'report',
          label: t('Report {name}', { name: user.name }),
          icon: 'warning',
          danger: true,
          onSelect: () => ui.toast(t('Report sent')),
        },
        {
          id: 'share',
          label: t('Share profile'),
          icon: 'share',
          onSelect: () => ui.toast(t('Profile link copied'), '🔗'),
        },
      ],
    });
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={user.name}
          onBack={() => ui.back()}
          actions={<IconButton icon="more" label={t('More actions')} onClick={openMore} />}
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={user.name}
          color={user.color}
          ring={ring}
          online={user.online}
          title={
            <>
              <span>{user.name}</span>
              {user.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
            </>
          }
          meta={<span>{presenceText(user, t)}</span>}
          badges={
            blocked ? (
              <span className="dshc-im-badge dshc-im-badge--accent">{t('Blocked')}</span>
            ) : undefined
          }
          description={user.bio}
        />
        <QuickActions
          actions={[
            { id: 'message', icon: 'chats', label: t('Message'), onClick: openChat },
            { id: 'call', icon: 'phone', label: t('Call'), onClick: () => call('voice') },
            { id: 'video', icon: 'video', label: t('Video'), onClick: () => call('video') },
            {
              id: 'mute',
              icon: 'bell-off',
              label: t('Mute'),
              onClick: () => ui.toast(t('Notifications muted for {name}', { name: user.name })),
            },
            { id: 'more', icon: 'more', label: t('More'), onClick: openMore },
          ]}
        />
        <Section>
          <StatLine
            label={t('Username')}
            value={user.username === undefined ? t('Not set') : `@${user.username}`}
          />
          <StatLine label={t('Phone')} value={user.phone ?? t('Hidden')} />
          <StatLine label={t('Last seen')} value={presenceText(user, t)} />
        </Section>
        <Section title={t('Shared media')}>
          {media.length === 0 ? (
            <div className="dshc-im-pad">
              <EmptyState
                icon="image"
                title={t('No shared media yet.')}
                text={
                  dm === undefined
                    ? t('Start a private chat to see shared media.')
                    : t('Photos and videos shared in this chat will appear here.')
                }
              />
            </div>
          ) : (
            <MediaGrid rows={media} chatId={dm?.id ?? ''} />
          )}
        </Section>
        <Section title={t('Mutual groups')}>
          {mutual.length === 0 ? (
            <p className="dshc-im-emptyinline">{t('No mutual groups.')}</p>
          ) : (
            mutual.map((chat) => <ChatRow key={chat.id} chat={chat} />)
          )}
        </Section>
        <Section>
          <ListRow
            icon="lock"
            tone="error"
            danger
            title={
              blocked
                ? t('Unblock {name}', { name: user.name })
                : t('Block {name}', { name: user.name })
            }
            subtitle={t('Blocked users cannot call or message you.')}
            onClick={toggleBlock}
          />
          <ListRow
            icon="warning"
            tone="warn"
            title={t('Report {name}', { name: user.name })}
            subtitle={t('Reports are local to the MVP.')}
            onClick={() => ui.toast(t('Report sent'))}
          />
        </Section>
      </div>
    </Screen>
  );
}
