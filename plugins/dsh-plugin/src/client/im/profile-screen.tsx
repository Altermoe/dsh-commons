/**
 * Signed-in profile tab and other users' profile pages.
 *
 * The signed-in tab links to profile editing, account settings, Commons and help.
 * Other members' profiles show their identity and shared rooms.
 * @module
 */

import type { ReactNode } from 'react';
import { isInitialRequest } from '../api.js';
import { SkeletonBar } from '../components/skeleton.js';
import { CapabilityLinks } from './capability-screens.js';
import { useImApp } from './context.js';
import { FavoriteButton } from './favorite-actions.js';
import { addressHost } from './discovery.js';
import type { IconName } from './icons.js';
import { mutualChats, presenceText, userById, visibleChats } from './model.js';
import type { ImRoute, ImSettingsPage } from './nav.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  ListRow,
  PageFeedback,
  Screen,
  ScreenHeader,
  Section,
  StatLine,
  TabHeader,
  TextButton,
  VerifiedBadge,
} from './primitives.js';
import type { RowTone } from './primitives.js';
import { ChatRow, Hero } from './info/shared.js';
import { useImView } from './use-view.js';

/** One row of the profile settings section. */
interface SettingsEntry {
  id: string;
  icon: IconName;
  tone: RowTone;
  title: string;
  subtitle: string;
  page: ImSettingsPage;
}

function hasProfileEntry(route: ImRoute): boolean {
  if (route.name === 'settings') return route.page !== 'avatar' && route.page !== 'passkeys';
  if (route.name === 'onboarding') return route.replay === true;
  return ['tools', 'invoke', 'admin', 'secrets'].includes(route.name);
}

/** Profile tab root. */
export function ProfileScreen({ routes }: { routes: readonly ImRoute[] }): ReactNode {
  const { t, state, ui, bootstrap, guide, capability } = useImApp();
  const me = state.me;
  const live = !!state.features;
  const loadingProfile = !bootstrap && isInitialRequest(capability.status);
  // Global notifications temporarily take over the detail pane from any profile entry.
  const entry = routes.findLast(
    (route) => route.name === 'notifications' || hasProfileEntry(route),
  );
  const currentPage = entry?.name === 'settings' ? entry.page : undefined;

  const entries: readonly SettingsEntry[] = [
    {
      id: 'account',
      icon: 'profile',
      tone: 'accent',
      title: t('Account'),
      subtitle: t(live ? 'Community sign-in and passkeys' : 'Profile photo and passkeys'),
      page: 'account',
    },
    {
      id: 'notifications',
      icon: 'bell',
      tone: 'success',
      title: t(live ? 'Message preview' : 'Notifications'),
      subtitle: t(live ? 'Show message text in the chat list' : 'Group and channel notifications'),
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
      subtitle: t('Chat text size and wallpaper'),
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
      subtitle: t(live ? 'Community site sessions' : 'This DSH session'),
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
      id: 'about',
      icon: 'info',
      tone: 'neutral',
      title: t('About'),
      subtitle: t('Version and licenses'),
      page: 'about',
    },
  ];

  return (
    <Screen header={<TabHeader title={t('My profile')} />}>
      <div className="dshc-im-pane dshc-im-profile-pane">
        {loadingProfile ? (
          <div className="dshc-im-profilecard" role="status">
            <span className="dshc-u-sr">{t('Loading…')}</span>
            <SkeletonBar width={54} height={54} pill />
            <div className="dshc-u-skelbody">
              <SkeletonBar width="62%" height={14} />
              <SkeletonBar width="40%" height={10} />
            </div>
          </div>
        ) : (
          <div className="dshc-im-profilecard">
            <Avatar name={me.name} src={me.avatarUrl} color={me.color} size="lg" />
            <div className="dshc-im-profilecard__identity">
              <h2 className="dshc-im-profilecard__name">{me.name}</h2>
              {me.username === '' ? null : (
                <span className="dshc-im-profilecard__meta">@{me.username}</span>
              )}
            </div>
            {bootstrap && (!live || state.discovery?.accounts?.some(({ signedIn }) => signedIn)) ? (
              <TextButton
                label={t('Edit profile')}
                current={currentPage === 'edit-profile'}
                onClick={() => ui.push({ name: 'settings', page: 'edit-profile' })}
              />
            ) : null}
            {me.bio === '' ? null : <p className="dshc-im-profilecard__bio">{me.bio}</p>}
          </div>
        )}
        <CapabilityLinks current={entry?.name} />
        {guide && (
          <Section title={t('Help')}>
            <ListRow
              className="dshc-im-guide-focus"
              icon="info"
              title={t('Beginner guide')}
              current={entry?.name === 'onboarding'}
              chevron
              onClick={() => ui.push({ name: 'onboarding', page: 'start', replay: true })}
            />
          </Section>
        )}
        <Section title={t('Settings')}>
          <ListRow
            icon="settings"
            title={t('Plugin settings')}
            current={currentPage === 'plugin'}
            chevron
            onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
          />
          {entries
            .filter(({ page }) => {
              if (page === 'about' || page === 'language') return true;
              if (!bootstrap) return false;
              return !live || (page !== 'privacy' && page !== 'data' && page !== 'stickers');
            })
            .map((entry) => (
              <ListRow
                key={entry.id}
                icon={entry.icon}
                tone={entry.tone}
                title={entry.title}
                subtitle={entry.subtitle}
                current={currentPage === entry.page}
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
  const live = !!state.features;
  const hasDirectory = state.discovery?.accounts?.some((account) => account.directoryRef) === true;
  const profile = useImView('member', userId, live && hasDirectory);
  const user = live && hasDirectory ? profile.page?.user : userById(state, userId);

  if (user === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Profile')} onBack={() => ui.back()} />}>
        <PageFeedback {...profile} busy={profile.loading} />
        {profile.loading || profile.failure ? null : (
          <EmptyState icon="profile" title={t('This profile is not available.')} />
        )}
      </Screen>
    );
  }

  const blocked = state.blockedUsers.includes(user.id);
  const mutual = live
    ? visibleChats(state).filter((chat) => chat.myRole && profile.page?.items.includes(chat.id))
    : mutualChats(state, user.id);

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
          actions={
            <>
              {user.id === state.me.id ? null : (
                <FavoriteButton kind="user" targetId={user.id} title={user.name} />
              )}
              {live ? null : (
                <IconButton icon="more" label={t('More actions')} onClick={openMore} />
              )}
            </>
          }
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={user.name}
          avatarUrl={user.avatarUrl}
          color={user.color}
          online={user.online}
          title={
            <>
              <span>{user.name}</span>
              {user.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
            </>
          }
          meta={user.site ? addressHost(user.site) : presenceText(user, t)}
          badges={
            !live && blocked ? (
              <span className="dshc-im-badge dshc-im-badge--accent">{t('Blocked')}</span>
            ) : undefined
          }
          description={user.bio}
        />
        {live ? null : (
          <Section>
            <StatLine
              label={t('Username')}
              value={user.username === undefined ? t('Not set') : `@${user.username}`}
            />
            <StatLine label={t('Phone')} value={user.phone ?? t('Hidden')} />
          </Section>
        )}
        <Section title={t('Shared groups and channels')}>
          <PageFeedback {...profile} busy={false} />
          {mutual.length === 0 ? (
            <p className="dshc-im-emptyinline">{t('No shared groups or channels.')}</p>
          ) : (
            mutual.map((chat) => <ChatRow key={chat.id} chat={chat} />)
          )}
          {profile.more ? (
            <TextButton label={t('Load more')} onClick={profile.more} disabled={profile.busy} />
          ) : null}
        </Section>
        {live ? null : (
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
        )}
      </div>
    </Screen>
  );
}
