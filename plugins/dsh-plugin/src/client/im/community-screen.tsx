/**
 * Community hub screen.
 *
 * A community groups several chats under one identity: this page is the hub
 * that lists the linked conversations, previews the members and exposes the
 * membership and admin controls. Community data arrives only inside the
 * optional bootstrap payload, so a missing id degrades to an empty state.
 * @module
 */

import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import { useImView } from './use-view.js';
import { addressHost } from './discovery.js';
import { FavoriteButton } from './favorite-actions.js';
import {
  communityById,
  communityChats,
  communityMembers,
  communityOperations,
  presenceText,
} from './model.js';
import {
  EmptyState,
  ListRow,
  PageFeedback,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
} from './primitives.js';
import { ChatRow, Hero, PersonRow } from './info/shared.js';

/** Props of the community hub. */
export interface CommunityScreenProps {
  communityId: string;
}

/** Number of member previews shown before the "view all" row. */
const MEMBER_PREVIEW = 8;

/** Community drill-in. */
export function CommunityScreen({ communityId }: CommunityScreenProps): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const community = communityById(state, communityId);
  const directory = useImView(
    'members',
    communityId,
    community?.site !== undefined && community.isMember,
  );

  if (community === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Community')} onBack={() => ui.back()} />}>
        <EmptyState
          icon="community"
          title={t('This community is not available.')}
          text={t('It may have been removed from this device.')}
        />
      </Screen>
    );
  }

  const chats = communityChats(state, community).filter((chat) => chat.archived !== true);
  const members = state.features
    ? (directory.page?.items ?? [])
    : communityMembers(state, community);
  const joined = community.isMember;
  const canChangeMembership = community.ownerId !== state.me.id;
  const operations = communityOperations(state, community.id);

  const toggleMembership = async () => {
    const receipt = await commands.submit({
      action: joined ? 'im.community.leave' : 'im.community.join',
      communityId: community.id,
    });
    if (receipt !== null) ui.toast(joined ? t('Left the community') : t('Joined the community'));
  };

  const viewMember = (userId: string) =>
    userId === state.me.id ? ui.reset('profile') : ui.push({ name: 'user', userId });

  const viewAllMembers = (): void => {
    ui.sheet({
      title: t('Members'),
      subtitle: t('{count} members', { count: community.memberCount }),
      items: members.map((member) => ({
        id: member.id,
        label: member.name,
        hint: presenceText(member, t),
        icon: 'profile' as const,
        onSelect: () => viewMember(member.id),
      })),
    });
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Community')}
          onBack={ui.back}
          actions={
            <FavoriteButton kind="community" targetId={community.id} title={community.title} />
          }
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={community.title}
          color={community.color}
          title={<span>{community.title}</span>}
          meta={
            <>
              {community.site === undefined ? null : <span>{addressHost(community.site)}</span>}
              <span>{t('{count} members', { count: community.memberCount })}</span>
            </>
          }
          badges={
            joined ? (
              <span className="dshc-im-badge dshc-im-badge--accent">{t('Joined')}</span>
            ) : undefined
          }
          description={community.description}
        />
        {canChangeMembership && !joined ? (
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Join community')}
              disabled={commands.busy}
              onClick={() => void toggleMembership()}
            />
          </div>
        ) : null}
        <Section title={t('Community chats')}>
          {chats.length === 0 ? (
            <div className="dshc-im-pad">
              <EmptyState icon="chats" title={t('No chats in this community yet.')} />
            </div>
          ) : (
            chats.map((chat) => <ChatRow key={chat.id} chat={chat} />)
          )}
        </Section>
        {community.canManage ? (
          <Section>
            <ListRow
              icon="link"
              title={t('Discovery and invitations')}
              chevron
              onClick={() => ui.push({ name: 'community-invites', communityId })}
            />
          </Section>
        ) : null}
        <Section title={t('Members')}>
          <PageFeedback {...directory} busy={directory.loading} />
          {members.length === 0 ? (
            directory.loading || (directory.failure && !directory.page) ? null : (
              <p className="dshc-im-emptyinline">{t('No members published for this community.')}</p>
            )
          ) : (
            <>
              {(state.features ? members : members.slice(0, MEMBER_PREVIEW)).map((member) => (
                <PersonRow
                  key={member.id}
                  user={member}
                  subtitle={presenceText(member, t)}
                  onClick={() => viewMember(member.id)}
                />
              ))}
              {!state.features && members.length > MEMBER_PREVIEW ? (
                <button type="button" className="dshc-im-morelink" onClick={viewAllMembers}>
                  {t('View all members')}
                </button>
              ) : null}
            </>
          )}
          {directory.more ? (
            <TextButton
              label={t('Load more members')}
              onClick={directory.more}
              disabled={directory.busy}
            />
          ) : null}
        </Section>
        {operations !== null ? (
          <Section title={t('Community management')}>
            {operations.canCreate ? (
              <ListRow
                icon="add"
                title={t('Add chat')}
                chevron
                onClick={() => ui.compose(community.id)}
              />
            ) : null}
            <ListRow
              icon="settings"
              title={t('Channel operations')}
              chevron
              onClick={() => ui.push({ name: 'community-operations', communityId })}
            />
          </Section>
        ) : null}
        {canChangeMembership && joined ? (
          <div className="dshc-im-pad">
            <p className="dshc-im-guide__hint">
              {t('Leaving ends your membership and access to the community’s member-only rooms.')}
            </p>
            <PrimaryButton
              label={t('Leave community')}
              tone="danger"
              disabled={commands.busy}
              onClick={() => void toggleMembership()}
            />
          </div>
        ) : null}
      </div>
    </Screen>
  );
}
