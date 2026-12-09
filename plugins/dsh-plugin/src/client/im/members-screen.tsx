/** Member directory and capability nodes. */
import { useState, type ReactNode } from 'react';
import { isInitialRequest } from '../api.js';
import { SkeletonBar, SkeletonFeed } from '../components/skeleton.js';
import type { NodeHealth } from '../types.js';
import { useImApp } from './context.js';
import { addressHost } from './discovery.js';
import type { ImSheetItem } from './nav.js';
import type { ImUser } from './types.js';
import {
  canCreateRoom,
  chatExcerpt,
  groupUsersByLetter,
  memberDirectory,
  presenceText,
  visibleChats,
} from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  ListRow,
  PageFeedback,
  Screen,
  SearchField,
  Section,
  SelectField,
  TabHeader,
  TextButton,
} from './primitives.js';
import { useImView } from './use-view.js';

/** One directory row: avatar with presence, name and handle. */
function MemberRow({ user }: { user: ImUser }): ReactNode {
  const { t, ui } = useImApp();
  const subtitle = user.username === undefined ? presenceText(user, t) : `@${user.username}`;
  return (
    <button
      type="button"
      className="dshc-im-row"
      onClick={() => ui.push({ name: 'user', userId: user.id })}
    >
      <Avatar
        name={user.name}
        src={user.avatarUrl}
        color={user.color}
        online={user.online}
        size="lg"
      />
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{user.name}</span>
        {subtitle ? <span className="dshc-im-row__subtitle">{subtitle}</span> : null}
      </span>
    </button>
  );
}

/** Members root tab. */
export function MembersScreen(): ReactNode {
  const { t, state, ui, capability } = useImApp();
  const [selectedSite, selectSite] = useState('');
  const [query, setQuery] = useState('');
  const accounts = (state.discovery?.accounts ?? []).filter((account) => account.directoryRef);
  const site = accounts.find((account) => account.origin === selectedSite) ?? accounts[0];
  const directory = useImView('directory', site?.directoryRef ?? '', !!site, {
    query: query.trim().slice(0, 120),
  });
  const loadingStatus = isInitialRequest(capability.status);
  const loadingMembers = loadingStatus || directory.loading;
  const members = state.features ? (directory.page?.items ?? []) : memberDirectory(state);
  const sections = groupUsersByLetter(members);
  const savedChat = visibleChats(state).find((chat) => chat.kind === 'saved');
  const status = capability.status.data;
  const nodes: NodeHealth[] =
    capability.nodes.length > 0
      ? capability.nodes
      : status?.node === undefined
        ? []
        : [{ ...status.node, local: true }];
  const nodeId = status?.identity?.nodeId;
  const onlineLabel = (node: NodeHealth): string =>
    node.online === true ? t('online') : node.online === false ? t('offline') : t('none');
  const openNode = (node: NodeHealth): void => {
    const items: ImSheetItem[] = [
      {
        id: 'endpoint',
        icon: 'link',
        label: t('Endpoint'),
        hint: node.endpoint ?? t('not configured'),
      },
      {
        id: 'node-id',
        icon: 'shield',
        label: t('Node id'),
        hint: (node.local ? nodeId : node.nodeId) ?? t('not configured'),
      },
      { id: 'status', icon: 'info', label: t('Status'), hint: onlineLabel(node) },
    ];
    if (node.error !== undefined) {
      items.push({
        id: 'error',
        icon: 'warning',
        label: t('Last error'),
        hint: node.error,
        danger: true,
      });
    }
    items.push({
      id: 'refresh',
      icon: 'refresh',
      label: t('Refresh'),
      onSelect: () => capability.refresh(),
    });
    ui.sheet({
      title: node.name ?? node.alias,
      subtitle: node.endpoint ?? t('not configured'),
      items,
    });
  };
  return (
    <Screen
      header={
        <TabHeader
          title={t('Members')}
          subtitle={
            loadingMembers ? (
              <SkeletonBar width={58} />
            ) : !directory.more && (directory.page || !directory.failure) ? (
              t('{count} members', { count: members.length })
            ) : undefined
          }
          actions={
            <>
              <IconButton
                icon="search"
                label={t('Search')}
                onClick={() => ui.push({ name: 'search', mode: 'global' })}
              />
              {canCreateRoom(state) ? (
                <IconButton icon="compose" label={t('Create')} onClick={() => ui.compose()} />
              ) : null}
            </>
          }
        />
      }
    >
      {savedChat === undefined ? null : (
        <Section title={t('Saved Messages')}>
          <ListRow
            icon="saved"
            tone="accent"
            title={t('Saved Messages')}
            subtitle={chatExcerpt(state, savedChat, t)}
            chevron
            onClick={() => ui.push({ name: 'chat', chatId: savedChat.id })}
          />
        </Section>
      )}
      <Section>
        {accounts.length > 1 && site ? (
          <SelectField
            label={t('Community site')}
            value={site.origin}
            options={accounts.map(({ origin }) => ({ id: origin, title: addressHost(origin) }))}
            onChange={selectSite}
          />
        ) : null}
        {site ? (
          <div className="dshc-im-pad">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t('Search members')}
              maxLength={120}
            />
          </div>
        ) : null}
        <PageFeedback {...directory} busy={loadingMembers} />
        {members.length === 0 ? (
          loadingMembers || (!directory.page && directory.failure) ? null : (
            <div className="dshc-im-emptywrap">
              <EmptyState
                icon="contacts"
                title={t(query.trim() ? 'No results' : 'No members yet')}
                text={
                  query.trim() ? undefined : t('Members of your groups and channels appear here.')
                }
              />
            </div>
          )
        ) : (
          sections.map((section) => (
            <div className="dshc-im-contactgroup" key={section.key}>
              <h4 className="dshc-im-letter">{section.key}</h4>
              {section.users.map((user) => (
                <MemberRow key={user.id} user={user} />
              ))}
            </div>
          ))
        )}
        {directory.more ? (
          <TextButton
            label={t('Load more members')}
            onClick={directory.more}
            disabled={directory.busy}
          />
        ) : null}
      </Section>
      <Section title={t('Commons')}>
        {loadingStatus ? (
          <SkeletonFeed t={t} count={1} />
        ) : nodes.length === 0 ? (
          <div className="dshc-im-emptywrap">
            <EmptyState
              icon="community"
              title={t('No nodes configured')}
              text={t('Refresh to load the capability plane.')}
              action={<TextButton label={t('Refresh')} onClick={() => capability.refresh()} />}
            />
          </div>
        ) : (
          nodes.map((node) => (
            <ListRow
              key={node.alias}
              icon={node.local === true ? 'shield' : 'users'}
              tone={node.local === true ? 'accent' : 'success'}
              title={node.name ?? node.alias}
              subtitle={`${node.alias} · ${node.endpoint ?? t('not configured')}`}
              right={
                <span className="dshc-im-noderight">
                  {node.local === true ? <span className="dshc-im-badge">{t('local')}</span> : null}
                  <span
                    className={
                      node.online === true
                        ? 'dshc-im-nodestate dshc-im-nodestate--on'
                        : 'dshc-im-nodestate'
                    }
                  >
                    {onlineLabel(node)}
                  </span>
                </span>
              }
              chevron
              onClick={() => openNode(node)}
            />
          ))
        )}
      </Section>
    </Screen>
  );
}
