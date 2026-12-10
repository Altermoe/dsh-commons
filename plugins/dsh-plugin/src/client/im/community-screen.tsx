import type { ReactNode } from 'react';
import { confirmAction, markChatsRead } from './chats/sheets.js';
import { useImApp } from './context.js';
import { addressHost } from './discovery.js';
import { FavoriteButton } from './favorite-actions.js';
import { ChatRow, PersonRow, QuickActions, type QuickAction } from './info/shared.js';
import {
  chatTitle,
  communityById,
  communityChats,
  communityMembers,
  communityOperations,
  communityUnread,
  presenceText,
} from './model.js';
import {
  Avatar,
  EmptyState,
  ListRow,
  PageFeedback,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
  ToggleRow,
  UnreadBadge,
} from './primitives.js';
import type { ImChat } from './types.js';
import { useImView } from './use-view.js';

interface CommunityScreenProps {
  communityId: string;
}

function personalChats(chats: ImChat[], live: boolean): ImChat[] {
  return chats.filter((chat) => chat.kind !== 'saved' && (!live || chat.allowedActions));
}

function CommunityUnavailable(): ReactNode {
  const { t } = useImApp();
  return (
    <EmptyState
      icon="community"
      title={t('This community is not available.')}
      text={t('Go back to the chat list and reopen the community if it is still listed.')}
    />
  );
}

/** Community overview and shortcuts to its controls. */
export function CommunityScreen({ communityId }: CommunityScreenProps): ReactNode {
  const app = useImApp();
  const { t, state, commands, ui } = app;
  const community = communityById(state, communityId);
  const title = t('Community control panel');

  if (community === undefined) {
    return (
      <Screen header={<ScreenHeader title={title} onBack={ui.back} />}>
        <CommunityUnavailable />
      </Screen>
    );
  }

  const chats = communityChats(state, community).filter((chat) => chat.archived !== true);
  const unread = communityUnread(state, community);
  const joined = community.isMember;
  const site = community.site;
  const canChangeMembership = community.ownerId !== state.me.id;
  const canEditProfile =
    site !== undefined &&
    state.discovery?.accounts?.some((account) => account.origin === site && account.signedIn);
  const operations = communityOperations(state, communityId);
  const shortcuts: QuickAction[] = [];
  if (!state.features || (joined && site !== undefined)) {
    shortcuts.push({
      id: 'members',
      icon: 'users',
      label: t('Members'),
      onClick: () => ui.push({ name: 'community-members', communityId }),
    });
  }
  if (personalChats(chats, !!state.features).length > 0) {
    shortcuts.push({
      id: 'notifications',
      icon: 'bell',
      label: t('Notifications'),
      onClick: () => ui.push({ name: 'community-notifications', communityId }),
    });
  }
  if (community.canManage && community.joinPolicy !== undefined) {
    shortcuts.push({
      id: 'invitations',
      icon: 'add-user',
      label: t('Invitations'),
      onClick: () => ui.push({ name: 'community-invites', communityId }),
    });
  }
  if (operations !== null) {
    shortcuts.push({
      id: 'operations',
      icon: 'settings',
      label: t('Channel operations'),
      onClick: () => ui.push({ name: 'community-operations', communityId }),
    });
  }

  const toggleMembership = async () => {
    const receipt = await commands.submit({
      action: joined ? 'im.community.leave' : 'im.community.join',
      communityId,
    });
    if (receipt !== null) ui.toast(joined ? t('Left the community') : t('Joined the community'));
  };
  const markAllRead = async () => {
    if (await markChatsRead(app, chats)) ui.toast(t('Community chats marked as read'));
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={title}
          onBack={ui.back}
          actions={
            <FavoriteButton kind="community" targetId={communityId} title={community.title} />
          }
        />
      }
    >
      <div className="dshc-im-pane dshc-im-community-panel">
        <div className="dshc-im-community-panel__overview">
          <div className="dshc-im-community-panel__identity">
            <Avatar name={community.title} color={community.color} size="lg" />
            <div className="dshc-im-community-panel__details">
              <h3 className="dshc-im-community-panel__name">{community.title}</h3>
              <div className="dshc-im-community-panel__meta">
                <span>{t('{count} members', { count: community.memberCount })}</span>
                {site === undefined ? null : <span>{addressHost(site)}</span>}
                {joined ? (
                  <span className="dshc-im-badge dshc-im-badge--accent">{t('Joined')}</span>
                ) : null}
              </div>
            </div>
          </div>
          {community.description ? (
            <p className="dshc-im-community-panel__description">{community.description}</p>
          ) : null}
        </div>
        {shortcuts.length > 0 ? <QuickActions actions={shortcuts} /> : null}
        {canChangeMembership && !joined ? (
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Join community')}
              disabled={commands.busy}
              onClick={() => void toggleMembership()}
            />
          </div>
        ) : null}
        {chats.length > 0 ? (
          <Section>
            <ListRow
              icon="checks"
              title={t('Mark all as read')}
              right={unread > 0 ? <UnreadBadge count={unread} /> : undefined}
              disabled={commands.busy || unread === 0}
              onClick={() => void markAllRead()}
            />
          </Section>
        ) : null}
        {operations?.canCreate ? (
          <Section title={t('Community management')}>
            <ListRow
              icon="users"
              title={t('Create group')}
              chevron
              onClick={() => ui.push({ name: 'create', kind: 'group', communityId })}
            />
            <ListRow
              icon="channel"
              title={t('Create channel')}
              chevron
              onClick={() => ui.push({ name: 'create', kind: 'channel', communityId })}
            />
          </Section>
        ) : null}
        <Section title={t('Community chats')}>
          {chats.length === 0 ? (
            <p className="dshc-im-emptyinline">{t('No chats in this community yet.')}</p>
          ) : (
            chats.map((chat) => <ChatRow key={chat.id} chat={chat} />)
          )}
        </Section>
        {joined && (canEditProfile || canChangeMembership) ? (
          <Section title={t('Membership')}>
            {canEditProfile ? (
              <ListRow
                icon="profile"
                title={t('Edit community profile')}
                chevron
                onClick={() => ui.push({ name: 'settings', page: 'edit-profile', origin: site })}
              />
            ) : null}
            {canChangeMembership ? (
              <ListRow
                icon="back"
                tone="error"
                title={t('Leave community')}
                danger
                disabled={commands.busy}
                onClick={() =>
                  confirmAction(app, {
                    title: t('Leave community'),
                    subtitle: t(
                      'Leaving ends your membership and access to the community’s member-only rooms.',
                    ),
                    label: t('Leave community'),
                    icon: 'back',
                    onConfirm: () => void toggleMembership(),
                  })
                }
              />
            ) : null}
          </Section>
        ) : null}
      </div>
    </Screen>
  );
}

export function CommunityMembersScreen({ communityId }: CommunityScreenProps): ReactNode {
  const { t, state, ui } = useImApp();
  const community = communityById(state, communityId);
  const live = !!state.features;
  const directory = useImView(
    'members',
    communityId,
    live && !!community?.site && community.isMember,
  );
  const members = !community
    ? []
    : live
      ? (directory.page?.items ?? [])
      : communityMembers(state, community);

  return (
    <Screen
      header={<ScreenHeader title={t('Members')} subtitle={community?.title} onBack={ui.back} />}
    >
      {community === undefined ? (
        <CommunityUnavailable />
      ) : (
        <div className="dshc-im-pane">
          <Section title={t('{count} members', { count: community.memberCount })}>
            <PageFeedback {...directory} busy={directory.loading} />
            {members.map((member) => (
              <PersonRow
                key={member.id}
                user={member}
                subtitle={presenceText(member, t)}
                onClick={() =>
                  member.id === state.me.id
                    ? ui.reset('profile')
                    : ui.push({ name: 'user', userId: member.id })
                }
              />
            ))}
            {members.length === 0 && !directory.loading && !directory.failure ? (
              <p className="dshc-im-emptyinline">{t('No members published for this community.')}</p>
            ) : null}
            {directory.more ? (
              <TextButton
                label={t('Load more members')}
                onClick={directory.more}
                disabled={directory.busy}
              />
            ) : null}
          </Section>
        </div>
      )}
    </Screen>
  );
}

export function CommunityNotificationsScreen({ communityId }: CommunityScreenProps): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const community = communityById(state, communityId);
  const chats = community
    ? personalChats(
        communityChats(state, community).filter((chat) => chat.archived !== true),
        !!state.features,
      )
    : [];

  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Community notifications')}
          subtitle={community?.title}
          onBack={ui.back}
        />
      }
    >
      {community === undefined ? (
        <CommunityUnavailable />
      ) : (
        <div className="dshc-im-pane">
          <Section title={t('Mute chats')}>
            {chats.length === 0 ? (
              <p className="dshc-im-emptyinline">{t('No joined chats to mute.')}</p>
            ) : (
              chats.map((chat) => (
                <ToggleRow
                  key={chat.id}
                  title={chatTitle(chat)}
                  checked={chat.muted === true}
                  disabled={commands.busy}
                  onChange={(value) =>
                    void commands.submit({
                      action: 'im.personal.update',
                      chatId: chat.id,
                      operation: 'mute',
                      value,
                    })
                  }
                />
              ))
            )}
          </Section>
        </div>
      )}
    </Screen>
  );
}
