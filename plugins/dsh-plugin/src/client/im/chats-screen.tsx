/**
 * Chats root tab: search, chat actions, folder capsules and the
 * dense conversation list, including the verified capability channels.
 *
 * The list is a projection of the optional community bootstrap plus the Host
 * capability catalog. When community support is disabled the catalog and the
 * community empty state remain visible.
 *
 * `ArchivedScreen` (the archive drill-in) shares the row component and lives in
 * this module because it is the same surface with a narrower filter.
 * @module
 */

import { Fragment } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { isInitialRequest } from '../api.js';
import { SkeletonFeed } from '../components/skeleton.js';
import { FirstRunCard } from '../onboarding/screen.js';
import { CapabilitySection } from './chats/capability-section.js';
import { ChatRow } from './chats/chat-row.js';
import { CommunityRow } from './chats/community-row.js';
import { FolderBar } from './chats/folder-bar.js';
import { archivedChats, folderById, listRows } from './chats/rows.js';
import { useImApp } from './context.js';
import { hasJoinedCommunity } from './host-notices.js';
import { Icon } from './icons.js';
import { canCreateRoom, chatUnread, totalUnread, visibleChats } from './model.js';
import {
  EmptyState,
  IconButton,
  PrimaryButton,
  Screen,
  ScreenHeader,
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
  const { t, state, dispatch, commands, ui, capability, guide, folderId, expandedCommunities } =
    useImApp();
  const folder = folderById(state, folderId);
  const rows = listRows(state, folderId);
  const offline =
    folder === undefined || folder.id === 'all' ? (state.offlineCommunities ?? []) : [];
  const archived = archivedChats(state);
  const unread = totalUnread(state);

  const showCapability = showsCapabilityChannels(folder);
  const loadingCommunity = isInitialRequest(capability.status);
  const listEmpty =
    rows.length === 0 &&
    offline.length === 0 &&
    (!showCapability || (capability.entries.length === 0 && !isInitialRequest(capability.catalog)));
  const canCreate = canCreateRoom(state);

  const openSearch = (): void => ui.push({ name: 'search', mode: 'global' });
  const openDiscovery = (): void => ui.push({ name: 'discovery' });

  const markAllRead = async () => {
    for (const chat of visibleChats(state).filter(
      (chat) => chat.kind !== 'saved' && chatUnread(state, chat) > 0,
    )) {
      if (chat.allowedActions) {
        const receipt = await commands.submit({
          action: 'im.personal.update',
          chatId: chat.id,
          operation: 'mark-read',
        });
        if (!receipt) return;
      } else dispatch({ type: 'read', chatId: chat.id });
    }
    ui.toast(t('All chats marked as read'));
  };

  const openOverflow = (event: MouseEvent<HTMLButtonElement>): void => {
    ui.sheet(
      {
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
            id: 'notifications',
            icon: 'bell',
            label: t('Notification center'),
            onSelect: () => ui.push({ name: 'notifications' }),
          },
          {
            id: 'discovery',
            icon: 'search',
            label: t('Discover & join'),
            onSelect: openDiscovery,
          },
          ...(canCreate
            ? [
                {
                  id: 'create',
                  icon: 'compose' as const,
                  label: t('Create'),
                  onSelect: () => ui.compose(),
                },
              ]
            : []),
          {
            id: 'read-all',
            icon: 'checks',
            label: t('Mark all as read'),
            disabled: unread === 0 || commands.busy,
            onSelect: () => void markAllRead(),
          },
        ],
      },
      event.currentTarget,
    );
  };

  return (
    <>
      <Screen
        header={
          <header className="dshc-im-tabhead">
            <div className="dshc-im-tabhead__row">
              <button
                type="button"
                className="dshc-im-search dshc-im-chats__search"
                onClick={openSearch}
              >
                <span className="dshc-im-search__glyph" aria-hidden="true">
                  <Icon name="search" size={17} />
                </span>
                <span className="dshc-im-chats__searchlabel">
                  {t(
                    state.features
                      ? 'Search chats and recent messages'
                      : 'Search messages and chats',
                  )}
                </span>
              </button>
              <IconButton icon="more" label={t('More')} hasPopup="dialog" onClick={openOverflow} />
            </div>
          </header>
        }
      >
        <div className="dshc-im-chats">
          <FolderBar />
          {guide?.showCard && folderId === 'all' ? <FirstRunCard guide={guide} /> : null}
          {rows.length > 0 || offline.length > 0 ? (
            <div className="dshc-im-chatlist">
              {rows.map((row) => {
                if (row.kind === 'chat') return <ChatRow key={row.chat.id} chat={row.chat} />;
                const { community, children, unread } = row;
                const expanded = expandedCommunities.includes(community.id);
                return (
                  <Fragment key={community.id}>
                    <CommunityRow
                      community={community}
                      children={children}
                      unread={unread}
                      expanded={expanded}
                    />
                    {expanded
                      ? children.map((child) => (
                          <ChatRow key={child.id} chat={child} variant="sub" />
                        ))
                      : null}
                  </Fragment>
                );
              })}
              {offline.map((community) => (
                <CommunityRow key={community.id} community={community} offline />
              ))}
            </div>
          ) : null}
          {showCapability && !loadingCommunity ? <CapabilitySection /> : null}
          {loadingCommunity ? (
            <SkeletonFeed t={t} />
          ) : !hasJoinedCommunity(state) ? (
            <div className="dshc-im-chats__discovery">
              <PrimaryButton label={t('Discover & join')} onClick={openDiscovery} />
            </div>
          ) : listEmpty && folder !== undefined && folder.id !== 'all' ? (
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
          ) : listEmpty && state.discovery === undefined ? (
            <EmptyState
              icon="chats"
              title={t('No chats yet')}
              text={t('Groups and channels appear here when available.')}
              action={
                canCreate ? (
                  <PrimaryButton label={t('New chat')} onClick={() => ui.compose()} />
                ) : undefined
              }
            />
          ) : null}
        </div>
      </Screen>
      {canCreate ? (
        <button
          type="button"
          className="dshc-im-fab"
          onClick={() => ui.compose()}
          aria-label={t('New chat')}
          title={t('Create')}
        >
          <Icon name="compose" size={24} />
        </button>
      ) : null}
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
