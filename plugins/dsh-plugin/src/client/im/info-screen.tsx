import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImView, withView } from './use-view.js';
import { leaveRoomItem, personalChatItems } from './chats/sheets.js';
import { useImApp } from './context.js';
import { FavoriteButton } from './favorite-actions.js';
import { Icon } from './icons.js';
import type { ImInfoTab } from './nav.js';
import {
  canManageChat,
  chatById,
  chatKindLabel,
  chatMembers,
  chatPresence,
  chatTitle,
  communityForChat,
  presenceText,
  sharedMedia,
} from './model.js';
import {
  ChipTabs,
  EmptyState,
  ListRow,
  PageFeedback,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
  VerifiedBadge,
} from './primitives.js';
import {
  AttachmentsPane,
  FilesPane,
  Hero,
  JoinRoomButton,
  LinksPane,
  MediaGrid,
  PersonRow,
  QuickActions,
  VoicePane,
} from './info/shared.js';
import { copyText } from './chat/context-menu.js';

type InfoTabValue = Exclude<ImInfoTab, 'function'>;

export function InfoScreen({ chatId, tab }: { chatId: string; tab?: ImInfoTab }): ReactNode {
  const base = useImApp();
  const joined = chatById(base.state, chatId)?.allowedActions !== undefined;
  const [active, setActive] = useState<InfoTabValue>(
    tab === undefined || tab === 'function' ? 'members' : tab,
  );
  const memberPage = useImView('members', chatId, joined && active === 'members');
  const messages = useImView('messages', chatId, joined && active !== 'members');
  const activePage = active === 'members' ? memberPage : messages;
  const app = { ...base, state: withView(base.state, memberPage.page ?? messages.page) };
  const { t, state, ui } = app;
  const chat = chatById(state, chatId);
  if (chat === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Info')} onBack={ui.back} />}>
        <EmptyState icon="info" title={t('This chat is no longer available.')} />
      </Screen>
    );
  }

  const members = chatMembers(state, chat);
  const community = communityForChat(state, chat.id);
  const canManage = canManageChat(state, chat);
  const muted = chat.muted === true;
  const memberCount = chat.subscriberCount ?? chat.memberCount ?? members.length;
  const adminCount = members.filter(
    (member) => member.role === 'owner' || member.role === 'admin',
  ).length;
  const mediaRows = sharedMedia(state, chat.id);
  const personal = personalChatItems(app, chat);
  const leave = leaveRoomItem(app, chat);
  const inviteLink = chat.inviteLink;
  const tabs = [
    { value: 'members' as const, label: t('Members'), badge: memberCount },
    { value: 'media' as const, label: t('Media'), badge: mediaRows.length },
    { value: 'files' as const, label: t('Files') },
    { value: 'links' as const, label: t('Links') },
    { value: 'voice' as const, label: t(joined ? 'Audio' : 'Voice') },
  ];

  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Info')}
          onBack={ui.back}
          actions={
            chat.kind === 'saved' ? undefined : (
              <FavoriteButton kind={chat.kind} targetId={chat.id} title={chatTitle(chat)} />
            )
          }
        />
      }
    >
      <div className="dshc-im-pane">
        <Hero
          name={chatTitle(chat)}
          avatarUrl={chat.avatarUrl}
          color={chat.color}
          title={
            <>
              <span>{chatTitle(chat)}</span>
              {chat.verified === true ? <VerifiedBadge title={t('Verified')} /> : null}
            </>
          }
          meta={<span>{chatPresence(state, chat, t)}</span>}
          badges={
            <>
              <span className="dshc-im-badge">{chatKindLabel(chat.kind, t)}</span>
              {chat.sharedArchived === true ? (
                <span className="dshc-im-badge">{t('Shared archive')}</span>
              ) : null}
            </>
          }
          description={chat.description}
        />
        {chat.governance ? (
          <Section>
            <ListRow
              icon="checks"
              title={t('Channel governance')}
              chevron
              onClick={() => ui.push({ name: 'governance', chatId })}
            />
          </Section>
        ) : null}
        <JoinRoomButton chat={chat} />
        {canManage ? (
          <Section>
            <ListRow
              icon="settings"
              tone="accent"
              title={t('Manage room')}
              chevron
              onClick={() => ui.push({ name: 'operations', chatId })}
            />
          </Section>
        ) : null}
        {chat.myRole === undefined ? null : (
          <>
            <QuickActions
              actions={[
                {
                  id: 'messages',
                  icon: 'chats',
                  label: t('Messages'),
                  onClick: () => ui.push({ name: 'chat', chatId }),
                },
                {
                  id: 'search',
                  icon: 'search',
                  label: t('Search'),
                  onClick: () => ui.push({ name: 'search', mode: 'chat', chatId }),
                },
              ]}
            />
            <div className="dshc-im-pad">
              <ChipTabs
                label={t('Chat detail tabs')}
                value={active}
                options={tabs}
                onChange={setActive}
              />
            </div>
            <div className="dshc-im-infopane">
              <PageFeedback {...activePage} busy={activePage.loading} />
              {active === 'members' && (!joined || memberPage.page) ? (
                <>
                  <p className="dshc-im-listmeta">
                    {joined
                      ? t('{count} members', { count: memberCount })
                      : t('{admins} admins · {members} members', {
                          admins: adminCount,
                          members: memberCount,
                        })}
                  </p>
                  {members.length === 0 ? (
                    <EmptyState icon="users" title={t('No members published for this chat.')} />
                  ) : (
                    <div className="dshc-im-list">
                      {members.map((member) => (
                        <PersonRow
                          key={member.id}
                          user={member}
                          role={member.role}
                          subtitle={presenceText(member, t)}
                          onClick={() =>
                            member.id === state.me.id
                              ? ui.reset('profile')
                              : ui.push({ name: 'user', userId: member.id })
                          }
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : null}
              {active === 'members' && memberPage.more ? (
                <TextButton
                  label={t('Load more members')}
                  disabled={memberPage.busy}
                  onClick={memberPage.more}
                />
              ) : null}
              {active !== 'members' && joined && messages.page ? (
                active === 'links' ? (
                  <LinksPane chatId={chatId} />
                ) : (
                  <AttachmentsPane chatId={chatId} kind={active} />
                )
              ) : null}
              {active !== 'members' && messages.more ? (
                <TextButton
                  label={t('Load earlier messages')}
                  onClick={messages.more}
                  disabled={messages.busy}
                />
              ) : null}
              {!joined && active === 'media' ? (
                <MediaGrid rows={mediaRows} chatId={chatId} />
              ) : null}
              {!joined && active === 'files' ? <FilesPane chatId={chatId} /> : null}
              {!joined && active === 'links' ? <LinksPane chatId={chatId} /> : null}
              {!joined && active === 'voice' ? <VoicePane chatId={chatId} /> : null}
            </div>
          </>
        )}
        <Section title={t('Settings')}>
          {inviteLink === undefined || chat.myRole === undefined ? null : (
            <ListRow
              icon="link"
              tone="accent"
              title={t('Invite link')}
              subtitle={inviteLink}
              right={<Icon name="copy" size={17} />}
              onClick={() =>
                void copyText(inviteLink).then((ok) =>
                  ui.toast(ok ? t('Invite link copied') : inviteLink),
                )
              }
            />
          )}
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
          {personal.length > 0 ? (
            <>
              <ListRow
                icon={muted ? 'bell-off' : 'bell'}
                title={muted ? t('Unmute for me') : t('Mute for me')}
                onClick={personal.find(({ id }) => id === 'mute' && !app.commands.busy)?.onSelect}
              />
              <ListRow
                icon="more"
                title={t('Personal chat actions')}
                chevron
                onClick={() => ui.sheet({ title: chatTitle(chat), items: personal })}
              />
            </>
          ) : null}
          {leave === undefined ? null : (
            <ListRow
              icon="back"
              tone="error"
              title={leave.label}
              danger
              onClick={leave.disabled ? undefined : leave.onSelect}
            />
          )}
        </Section>
      </div>
    </Screen>
  );
}
