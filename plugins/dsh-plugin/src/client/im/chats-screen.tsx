/**
 * Chats root tab: headlines, search entry, folder capsules, stories and the
 * dense conversation list, including the verified capability channels.
 *
 * The list is a projection of the optional community bootstrap plus the Host
 * capability catalog. A real Host omits the community payload, so the same
 * screen must render the catalog channels and a useful empty state with empty
 * chats/users: every lookup falls back instead of assuming a join succeeds.
 *
 * `ArchivedScreen` (the archive drill-in) shares the row component and lives in
 * this module because it is the same surface with a narrower filter.
 * @module
 */

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { CapabilitySection } from './chats/capability-section.js';
import { ChatRow } from './chats/chat-row.js';
import { CommunityRow } from './chats/community-row.js';
import { FolderBar } from './chats/folder-bar.js';
import { StoryStrip } from './chats/story-strip.js';
import {
  archivedChats,
  communityChildChats,
  communityOfChat,
  folderById,
  topLevelChats,
} from './chats/rows.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import { chatUnread, totalUnread } from './model.js';
import {
  EmptyState,
  IconButton,
  PrimaryButton,
  Screen,
  ScreenHeader,
  TabHeader,
  TextButton,
} from './primitives.js';
import type { ImFolder } from './types.js';

/** Whether the selected folder shows verified capability channels. */
function showsCapabilityChannels(folder: ImFolder | undefined): boolean {
  if (folder === undefined || folder.id === 'all') return true;
  return folder.kinds !== undefined && folder.kinds.includes('channel');
}

/** Conversation list root tab (the app's default page). */
export function ChatsScreen(): ReactNode {
  const { t, state, dispatch, ui, capability, folderId, expandedCommunities } = useImApp();
  const folder = folderById(state, folderId);
  const rows = topLevelChats(state, folderId);
  const archived = archivedChats(state);
  const unread = totalUnread(state);
  const online = state.users.filter((user) => user.online && user.id !== state.me.id).length;
  const summary = [unread > 0 ? t('{count} unread', { count: unread }) : t('All caught up')];
  if (online > 0) summary.push(t('{count} online', { count: online }));

  const showCapability = showsCapabilityChannels(folder);
  const catalogPhase = capability.catalog.phase;
  const catalogLoading = showCapability && (catalogPhase === 'loading' || catalogPhase === 'idle');
  const capabilityEntries = showCapability ? capability.entries : [];
  const empty = rows.length === 0 && !catalogLoading && capabilityEntries.length === 0;
  const hasVisibleChats = state.chats.some((chat) => chat.archived !== true);

  const openSearch = (): void => ui.push({ name: 'search', mode: 'global' });

  const markAllRead = (): void => {
    for (const chat of state.chats) {
      if (chatUnread(state, chat) > 0) dispatch({ type: 'read', chatId: chat.id });
    }
    ui.toast(t('All chats marked as read'));
  };

  const openOverflow = (): void => {
    ui.sheet({
      title: t('Commons'),
      items: [
        {
          id: 'archived',
          icon: 'archive',
          label: t('Archived chats'),
          hint: t('{count} chats', { count: archived.length }),
          onSelect: () => ui.push({ name: 'archived' }),
        },
        {
          id: 'group',
          icon: 'users',
          label: t('New group'),
          onSelect: () => ui.push({ name: 'create', kind: 'group' }),
        },
        {
          id: 'channel',
          icon: 'channel',
          label: t('New channel'),
          onSelect: () => ui.push({ name: 'create', kind: 'channel' }),
        },
        {
          id: 'community',
          icon: 'community',
          label: t('New community'),
          onSelect: () => ui.push({ name: 'create', kind: 'community' }),
        },
        {
          id: 'read-all',
          icon: 'checks',
          label: t('Mark all as read'),
          disabled: unread === 0,
          onSelect: markAllRead,
        },
        {
          id: 'settings',
          icon: 'settings',
          label: t('Settings'),
          onSelect: () => ui.push({ name: 'settings' }),
        },
      ],
    });
  };

  return (
    <>
      <Screen
        header={
          <TabHeader
            title={t('Commons')}
            subtitle={summary.join(' · ')}
            actions={
              <>
                <IconButton icon="search" label={t('Search')} onClick={openSearch} />
                <IconButton icon="more" label={t('More')} onClick={openOverflow} />
              </>
            }
          >
            <button
              type="button"
              className="dshc-im-search dshc-im-chats__search"
              onClick={openSearch}
            >
              <span className="dshc-im-search__glyph" aria-hidden="true">
                <Icon name="search" size={17} />
              </span>
              <span className="dshc-im-chats__searchlabel">{t('Search messages and chats')}</span>
            </button>
          </TabHeader>
        }
      >
        <div className="dshc-im-chats">
          <FolderBar />
          <StoryStrip />
          {rows.length === 0 ? null : (
            <div className="dshc-im-chatlist">
              {rows.map((chat) => {
                const community = communityOfChat(state, chat);
                if (community === undefined) return <ChatRow key={chat.id} chat={chat} />;
                const expanded = expandedCommunities.includes(community.id);
                return (
                  <Fragment key={chat.id}>
                    <CommunityRow chat={chat} community={community} expanded={expanded} />
                    {expanded
                      ? communityChildChats(state, community).map((child) => (
                          <ChatRow key={child.id} chat={child} variant="sub" />
                        ))
                      : null}
                  </Fragment>
                );
              })}
            </div>
          )}
          {showCapability ? <CapabilitySection /> : null}
          {empty ? (
            hasVisibleChats ? (
              <EmptyState
                icon="folder"
                title={t('No chats in this folder')}
                text={t('Pick another folder or create a new one.')}
                action={
                  <TextButton
                    label={t('Edit folders')}
                    onClick={() => ui.push({ name: 'settings', page: 'folders' })}
                  />
                }
              />
            ) : (
              <EmptyState
                icon="chats"
                title={t('No chats yet')}
                text={t('Start a conversation or join a community.')}
                action={<PrimaryButton label={t('New chat')} onClick={() => ui.compose()} />}
              />
            )
          ) : null}
        </div>
      </Screen>
      <button
        type="button"
        className="dshc-im-fab"
        onClick={() => ui.compose()}
        aria-label={t('New chat')}
        title={t('New message')}
      >
        <Icon name="compose" size={24} />
      </button>
    </>
  );
}

/** Archived-chats drill-in screen. */
export function ArchivedScreen(): ReactNode {
  const { t, state, ui } = useImApp();
  const chats = archivedChats(state);
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Archived chats')}
          subtitle={t('{count} chats', { count: chats.length })}
          onBack={() => ui.back()}
        />
      }
    >
      <div className="dshc-im-chats dshc-im-chats--archived">
        {chats.length === 0 ? (
          <EmptyState
            icon="archive"
            title={t('No archived chats')}
            text={t('Chats you archive will appear here.')}
          />
        ) : (
          <div className="dshc-im-chatlist">
            {chats.map((chat) => (
              <ChatRow key={chat.id} chat={chat} variant="archived" />
            ))}
          </div>
        )}
      </div>
    </Screen>
  );
}
