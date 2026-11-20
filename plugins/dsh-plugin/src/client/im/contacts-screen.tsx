/**
 * Contacts root tab: quick creation actions, the address book grouped by letter
 * and the capability nodes the panel knows about.
 *
 * Contact rows come from the community payload (`users[].isContact`), so a real
 * Host without a community bootstrap still renders the capability node section
 * from the `CapabilityBridge` and the creation actions.
 * @module
 */

import type { ReactNode } from 'react';
import type { NodeHealth } from '../types.js';
import { useImApp } from './context.js';
import type { ImSheetItem } from './nav.js';
import type { ImUser } from './types.js';
import { chatExcerpt, groupUsersByLetter, presenceText } from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  ListRow,
  Screen,
  Section,
  TabHeader,
  TextButton,
} from './primitives.js';

/** One address-book row: avatar with presence, name and handle. */
function ContactRow({ user }: { user: ImUser }): ReactNode {
  const { t, ui } = useImApp();
  const subtitle = user.username === undefined ? presenceText(user, t) : `@${user.username}`;
  return (
    <button
      type="button"
      className="dshc-im-row"
      onClick={() => ui.push({ name: 'user', userId: user.id })}
    >
      <Avatar name={user.name} color={user.color} online={user.online} size="lg" />
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{user.name}</span>
        <span className="dshc-im-row__subtitle">{subtitle}</span>
      </span>
    </button>
  );
}

/** Contacts root tab. */
export function ContactsScreen(): ReactNode {
  const { t, state, ui, capability } = useImApp();
  const contacts = state.users.filter((user) => user.isContact === true);
  const sections = groupUsersByLetter(contacts);
  const savedChat = state.chats.find((chat) => chat.kind === 'saved');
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
        hint: nodeId ?? t('not configured'),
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
          title={t('Contacts')}
          subtitle={t('{count} contacts', { count: contacts.length })}
          actions={
            <>
              <IconButton
                icon="search"
                label={t('Search')}
                onClick={() => ui.push({ name: 'search', mode: 'global' })}
              />
              <IconButton
                icon="add-user"
                label={t('New contact')}
                onClick={() => ui.push({ name: 'create', kind: 'contact' })}
              />
            </>
          }
        />
      }
    >
      <Section title={t('Quick actions')}>
        <ListRow
          icon="users"
          tone="accent"
          title={t('New group')}
          subtitle={t('Bring people together around a topic')}
          chevron
          onClick={() => ui.push({ name: 'create', kind: 'group' })}
        />
        <ListRow
          icon="channel"
          tone="success"
          title={t('New channel')}
          subtitle={t('Broadcast updates to subscribers')}
          chevron
          onClick={() => ui.push({ name: 'create', kind: 'channel' })}
        />
        <ListRow
          icon="community"
          tone="warn"
          title={t('New community')}
          subtitle={t('Group several chats under one hub')}
          chevron
          onClick={() => ui.push({ name: 'create', kind: 'community' })}
        />
        <ListRow
          icon="add-user"
          tone="idle"
          title={t('New contact')}
          subtitle={t('Add someone by name or username')}
          chevron
          onClick={() => ui.push({ name: 'create', kind: 'contact' })}
        />
      </Section>
      <Section title={t('Saved Messages')}>
        {savedChat === undefined ? (
          <div className="dshc-im-emptywrap">
            <EmptyState
              icon="saved"
              title={t('No saved messages yet')}
              text={t('Forward a message to Saved Messages and it will appear here.')}
            />
          </div>
        ) : (
          <ListRow
            icon="saved"
            tone="accent"
            title={t('Saved Messages')}
            subtitle={chatExcerpt(state, savedChat, t)}
            chevron
            onClick={() => ui.push({ name: 'chat', chatId: savedChat.id })}
          />
        )}
      </Section>
      <Section title={t('Contacts')}>
        {contacts.length === 0 ? (
          <div className="dshc-im-emptywrap">
            <EmptyState
              icon="contacts"
              title={t('No contacts yet')}
              text={t('Add a contact to start a private conversation.')}
              action={
                <TextButton
                  label={t('New contact')}
                  onClick={() => ui.push({ name: 'create', kind: 'contact' })}
                />
              }
            />
          </div>
        ) : (
          sections.map((section) => (
            <div className="dshc-im-contactgroup" key={section.key}>
              <h4 className="dshc-im-letter">{section.key}</h4>
              {section.users.map((user) => (
                <ContactRow key={user.id} user={user} />
              ))}
            </div>
          ))
        )}
      </Section>
      <Section
        title={t('Commons')}
        footnote={t('Nodes are reported by the capability plane, not by the community payload.')}
      >
        {nodes.length === 0 ? (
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
      <Section title={t('Discover')}>
        <ListRow
          icon="gift"
          tone="success"
          title={t('Invite friends')}
          subtitle={t('Share this community with someone')}
          chevron
          onClick={() => ui.toast(t('Invites are not available in the MVP yet.'))}
        />
        <ListRow
          icon="location"
          tone="idle"
          title={t('People nearby')}
          subtitle={t('Find community members around you')}
          chevron
          onClick={() => ui.toast(t('People nearby is not available in the MVP yet.'))}
        />
      </Section>
    </Screen>
  );
}
