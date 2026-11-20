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
import { communityById, communityChats, communityMembers, presenceText } from './model.js';
import { EmptyState, PrimaryButton, Screen, ScreenHeader, Section } from './primitives.js';
import { ChatRow, Hero, PersonRow } from './info/shared.js';

/** Props of the community hub. */
export interface CommunityScreenProps {
  communityId: string;
}

/** Number of member previews shown before the "view all" row. */
const MEMBER_PREVIEW = 8;

/** Community drill-in. */
export function CommunityScreen({ communityId }: CommunityScreenProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const community = communityById(state, communityId);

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

  const chats = communityChats(state, community);
  const members = communityMembers(state, community);
  const joined = community.isMember;

  const toggleMembership = (): void => {
    if (joined) {
      dispatch({ type: 'leave-community', communityId: community.id });
      ui.toast(t('Left the community'));
      return;
    }
    dispatch({ type: 'join-community', communityId: community.id });
    ui.toast(t('Joined the community'));
  };

  const viewAllMembers = (): void => {
    if (members.length === 0) {
      ui.toast(t('No members published for this community.'));
      return;
    }
    ui.sheet({
      title: t('Members'),
      subtitle: t('{count} members', { count: community.memberCount }),
      items: members.map((member) => ({
        id: member.id,
        label: member.name,
        hint: presenceText(member, t),
        icon: 'profile' as const,
        onSelect: () => ui.push({ name: 'user', userId: member.id }),
      })),
    });
  };

  const addChat = (): void => {
    ui.toast(t('Adding chats is not saved by the host in the MVP.'));
  };

  const communitySettings = (): void => {
    ui.toast(t('Community settings are managed by the host in the MVP.'));
  };

  return (
    <Screen header={<ScreenHeader title={t('Community')} onBack={() => ui.back()} />}>
      <div className="dshc-im-pane">
        <Hero
          name={community.title}
          color={community.color}
          title={<span>{community.title}</span>}
          meta={<span>{t('{count} members', { count: community.memberCount })}</span>}
          badges={
            joined ? (
              <span className="dshc-im-badge dshc-im-badge--accent">{t('Joined')}</span>
            ) : undefined
          }
          description={community.description}
        />
        <div className="dshc-im-pad">
          <PrimaryButton
            label={joined ? t('Leave community') : t('Join community')}
            tone={joined ? 'danger' : 'accent'}
            onClick={toggleMembership}
          />
        </div>
        <Section title={t('Community chats')} footnote={t('Linked chats open in place.')}>
          {chats.length === 0 ? (
            <div className="dshc-im-pad">
              <EmptyState
                icon="chats"
                title={t('No chats in this community yet.')}
                text={t('An admin can add a linked chat from this hub.')}
              />
            </div>
          ) : (
            chats.map((chat) => <ChatRow key={chat.id} chat={chat} />)
          )}
        </Section>
        <Section title={t('Members')}>
          {members.length === 0 ? (
            <p className="dshc-im-emptyinline">{t('No members published for this community.')}</p>
          ) : (
            <>
              {members.slice(0, MEMBER_PREVIEW).map((member) => (
                <PersonRow
                  key={member.id}
                  user={member}
                  subtitle={presenceText(member, t)}
                  onClick={() => ui.push({ name: 'user', userId: member.id })}
                />
              ))}
              <button type="button" className="dshc-im-morelink" onClick={viewAllMembers}>
                {t('View all members')}
              </button>
            </>
          )}
        </Section>
        {community.canAddChats ? (
          <Section title={t('Community management')}>
            <button type="button" className="dshc-im-morelink" onClick={addChat}>
              {t('Add chat')}
            </button>
            <button type="button" className="dshc-im-morelink" onClick={communitySettings}>
              {t('Community settings')}
            </button>
          </Section>
        ) : null}
      </div>
    </Screen>
  );
}
