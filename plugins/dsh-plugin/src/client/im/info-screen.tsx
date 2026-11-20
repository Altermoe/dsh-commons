/**
 * Chat information page for groups, channels, bots and community conversations.
 *
 * The page is the Telegram-style "info" drill-in: hero identity, quick actions,
 * chip tabs over the shared content and the settings rows the user can change
 * locally. Every mutation goes through `dispatch` and every shared loader
 * through `model.ts`; the screen only owns the active tab and the sheets it
 * opens. With no community bootstrap the shell still routes here only for real
 * chat ids, and a missing chat degrades to an empty state.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { ImInfoTab } from './nav.js';
import {
  chatById,
  chatColor,
  chatKindLabel,
  chatMembers,
  chatPeer,
  chatPresence,
  chatTitle,
  communityById,
  presenceText,
  sharedMedia,
  storyOfUser,
} from './model.js';
import {
  ChipTabs,
  EmptyState,
  IconButton,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  VerifiedBadge,
} from './primitives.js';
import {
  FilesPane,
  Hero,
  LinksPane,
  MediaGrid,
  PersonRow,
  QuickActions,
  VoicePane,
} from './info/shared.js';

/** Content tabs of the info page (the capability `function` tab stays theirs). */
type InfoTabValue = 'members' | 'media' | 'files' | 'links' | 'voice';

/** Map a route tab onto one of the owned content tabs. */
function toInfoTab(tab: ImInfoTab | undefined): InfoTabValue {
  if (tab === 'media' || tab === 'files' || tab === 'links' || tab === 'voice') return tab;
  return 'members';
}

/** Props of the chat info screen. */
export interface InfoScreenProps {
  chatId: string;
  tab?: ImInfoTab;
}

/** Chat info drill-in. */
export function InfoScreen({ chatId, tab }: InfoScreenProps): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [active, setActive] = useState<InfoTabValue>(toInfoTab(tab));
  const chat = chatById(state, chatId);

  if (chat === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Info')} onBack={() => ui.back()} />}>
        <EmptyState
          icon="info"
          title={t('This chat is no longer available.')}
          text={t('It may have been deleted on this device.')}
        />
      </Screen>
    );
  }

  const members = chatMembers(state, chat);
  const meMember = members.find((member) => member.id === state.me.id);
  const peer = chatPeer(state, chat);
  const community =
    chat.communityId === undefined ? undefined : communityById(state, chat.communityId);
  const canManage =
    meMember?.role === 'owner' || meMember?.role === 'admin' || community?.canAddChats === true;
  const muted = chat.muted === true;
  const peerStory = peer === undefined ? undefined : storyOfUser(state, peer.id);
  const ring =
    peerStory === undefined
      ? 'none'
      : peerStory.items.every((item) => item.seen)
        ? 'seen'
        : 'unseen';
  const memberCount = chat.memberCount ?? members.length;
  const adminCount = members.filter(
    (member) => member.role === 'owner' || member.role === 'admin',
  ).length;
  const mediaRows = sharedMedia(state, chat.id);
  const destructiveLabel =
    chat.kind === 'dm' || chat.kind === 'bot' || chat.kind === 'saved'
      ? t('Delete chat')
      : t('Leave chat');

  const editInfo = (): void => {
    ui.toast(t('Editing chat info is not saved by the host in the MVP.'));
  };

  const openNotifications = (): void => {
    const durations: readonly { id: string; label: string }[] = [
      { id: '1h', label: t('1 hour') },
      { id: '1d', label: t('1 day') },
      { id: '1w', label: t('1 week') },
      { id: 'forever', label: t('forever') },
    ];
    ui.sheet({
      title: t('Notifications'),
      subtitle: muted ? t('Muted') : t('Notifications are on'),
      items: [
        ...durations.map((duration) => ({
          id: duration.id,
          label: t('Mute for {duration}', { duration: duration.label }),
          icon: 'bell-off' as const,
          checked: muted && duration.id === 'forever',
          onSelect: () => {
            if (!muted) dispatch({ type: 'toggle-mute', chatId: chat.id });
            ui.toast(t('Muted for {duration}', { duration: duration.label }), '🔕');
          },
        })),
        {
          id: 'unmute',
          label: t('Unmute'),
          icon: 'bell' as const,
          checked: !muted,
          onSelect: () => {
            if (muted) dispatch({ type: 'toggle-mute', chatId: chat.id });
            ui.toast(muted ? t('Unmuted') : t('Notifications are on'));
          },
        },
      ],
    });
  };

  const copyInviteLink = (): void => {
    const link = chat.inviteLink;
    if (link === undefined || link === '') {
      ui.toast(t('No invite link is set for this chat.'));
      return;
    }
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      ui.toast(t('Invite link: {link}', { link }));
      return;
    }
    void clipboard.writeText(link).then(
      () => ui.toast(t('Invite link copied'), '🔗'),
      () => ui.toast(t('Invite link: {link}', { link })),
    );
  };

  const startChatCall = (): void => {
    if (chat.kind === 'dm' || chat.kind === 'bot') {
      if (peer === undefined) {
        ui.toast(t('This chat cannot be called.'));
        return;
      }
      ui.startCall({ userId: peer.id, kind: 'voice' });
      return;
    }
    if (chat.kind === 'group' || chat.kind === 'community') {
      const candidates = members.filter((member) => member.id !== state.me.id);
      if (candidates.length === 0) {
        ui.toast(t('No one to call yet.'));
        return;
      }
      ui.sheet({
        title: t('Start a group call'),
        subtitle: t('Calls are simulated in the MVP.'),
        items: candidates.slice(0, 12).map((member) => ({
          id: member.id,
          label: member.name,
          hint: t('Voice call'),
          icon: 'phone' as const,
          onSelect: () => ui.startCall({ userId: member.id, kind: 'voice' }),
        })),
      });
      return;
    }
    ui.toast(t('Calls are not available in this chat.'));
  };

  const addMember = (): void => {
    const memberIds = new Set([...(chat.memberIds ?? []), state.me.id]);
    const candidates = state.users.filter((user) => !memberIds.has(user.id));
    if (candidates.length === 0) {
      ui.toast(t('Everyone is already a member.'));
      return;
    }
    ui.sheet({
      title: t('Add member'),
      items: candidates.slice(0, 24).map((user) => ({
        id: user.id,
        label: user.name,
        hint: user.username === undefined ? undefined : `@${user.username}`,
        icon: 'add-user' as const,
        onSelect: () => ui.toast(t('{name} invited', { name: user.name }), '✅'),
      })),
    });
  };

  const confirmDestructive = (): void => {
    ui.sheet({
      title: `${destructiveLabel}?`,
      subtitle: t('This only changes the local chat list in the MVP.'),
      items: [
        {
          id: 'confirm',
          label: destructiveLabel,
          icon: 'trash',
          danger: true,
          onSelect: () => {
            dispatch({ type: 'delete-chat', chatId: chat.id });
            ui.back();
            ui.toast(t('Chat deleted'), '🗑️');
          },
        },
      ],
    });
  };

  const tabs = [
    { value: 'members' as const, label: t('Members'), badge: memberCount },
    { value: 'media' as const, label: t('Media'), badge: mediaRows.length },
    { value: 'files' as const, label: t('Files') },
    { value: 'links' as const, label: t('Links') },
    { value: 'voice' as const, label: t('Voice') },
  ];

  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Info')}
          onBack={() => ui.back()}
          actions={
            canManage ? (
              <IconButton icon="edit" label={t('Edit info')} onClick={editInfo} />
            ) : undefined
          }
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={chatTitle(state, chat)}
          color={chatColor(state, chat)}
          ring={ring}
          online={peer?.online === true}
          title={
            <>
              <span>{chatTitle(state, chat)}</span>
              {chat.verified === true || peer?.verified === true ? (
                <VerifiedBadge title={t('Verified')} />
              ) : null}
            </>
          }
          meta={<span>{chatPresence(state, chat, t)}</span>}
          badges={
            <>
              <span className="dshc-im-badge">{chatKindLabel(chat.kind, t)}</span>
              {muted ? (
                <span className="dshc-im-badge">
                  <Icon name="bell-off" size={12} />
                  {t('Muted')}
                </span>
              ) : null}
            </>
          }
          description={chat.description}
        />
        <QuickActions
          actions={[
            {
              id: 'messages',
              icon: 'chats',
              label: t('Messages'),
              onClick: () => ui.push({ name: 'chat', chatId: chat.id }),
            },
            {
              id: 'mute',
              icon: muted ? 'bell-off' : 'bell',
              label: muted ? t('Unmute') : t('Mute'),
              active: muted,
              onClick: () => {
                dispatch({ type: 'toggle-mute', chatId: chat.id });
                ui.toast(muted ? t('Unmuted') : t('Muted'));
              },
            },
            {
              id: 'search',
              icon: 'search',
              label: t('Search'),
              onClick: () => ui.push({ name: 'search', mode: 'chat', chatId: chat.id }),
            },
            {
              id: 'call',
              icon: 'phone',
              label: t('Call'),
              onClick: startChatCall,
            },
          ]}
        />
        <div className="dshc-im-pad">
          <ChipTabs
            label={t('Chat detail tabs')}
            value={active}
            options={tabs}
            onChange={(next) => setActive(next)}
          />
        </div>
        <div className="dshc-im-infopane">
          {active === 'members' ? (
            <>
              <p className="dshc-im-listmeta">
                {t('{admins} admins · {members} members', {
                  admins: adminCount,
                  members: memberCount,
                })}
              </p>
              {members.length === 0 ? (
                <EmptyState
                  icon="users"
                  title={t('No members published for this chat.')}
                  text={t('Member ids arrive with the community payload.')}
                />
              ) : (
                <div className="dshc-im-list">
                  {members.map((member) => (
                    <PersonRow
                      key={member.id}
                      user={member}
                      subtitle={presenceText(member, t)}
                      onClick={() => ui.push({ name: 'user', userId: member.id })}
                    />
                  ))}
                </div>
              )}
              <div className="dshc-im-pad">
                <PrimaryButton label={t('Add member')} onClick={addMember} />
              </div>
            </>
          ) : null}
          {active === 'media' ? <MediaGrid rows={mediaRows} chatId={chat.id} /> : null}
          {active === 'files' ? <FilesPane chatId={chat.id} /> : null}
          {active === 'links' ? <LinksPane chatId={chat.id} /> : null}
          {active === 'voice' ? <VoicePane chatId={chat.id} /> : null}
        </div>
        <Section title={t('Settings')}>
          <ListRow
            icon="bell"
            tone={muted ? 'idle' : 'accent'}
            title={t('Notifications')}
            subtitle={muted ? t('Muted') : t('On')}
            chevron
            onClick={openNotifications}
          />
          {chat.kind === 'group' || chat.kind === 'channel' || chat.kind === 'community' ? (
            <ListRow
              icon="link"
              tone="accent"
              title={t('Invite link')}
              subtitle={chat.inviteLink ?? t('Not set')}
              right={<Icon name="copy" size={17} />}
              onClick={copyInviteLink}
            />
          ) : null}
          {community === undefined ? null : (
            <ListRow
              icon="community"
              tone="success"
              title={t('Linked community')}
              subtitle={community.title}
              chevron
              onClick={() => ui.push({ name: 'community', communityId: community.id })}
            />
          )}
        </Section>
        {canManage ? (
          <Section title={t('Administration')}>
            <ListRow
              icon="edit"
              tone="accent"
              title={t('Edit info')}
              subtitle={t('Title, description and photo.')}
              chevron
              onClick={editInfo}
            />
            <ListRow
              icon="shield"
              tone="warn"
              title={t('Member permissions')}
              subtitle={t('Who can post, invite and pin.')}
              chevron
              onClick={() => ui.toast(t('Member permissions are managed by the host in the MVP.'))}
            />
          </Section>
        ) : null}
        <Section>
          <ListRow
            icon="trash"
            tone="error"
            title={destructiveLabel}
            subtitle={t('Removes the conversation from this device.')}
            danger
            onClick={confirmDestructive}
          />
        </Section>
      </div>
    </Screen>
  );
}
