import { useState, type ReactNode } from 'react';
import { useImApp } from './context.js';
import { addressHost } from './discovery.js';
import { favoriteAction } from './favorite-actions.js';
import {
  chatById,
  chatMessages,
  communityById,
  excerptOf,
  formatListTime,
  userById,
} from './model.js';
import type { ImRoute } from './nav.js';
import {
  ChipRadios,
  EmptyState,
  IconButton,
  ListRow,
  Screen,
  Section,
  TabHeader,
} from './primitives.js';
import type { ImFavorite, ImFavoriteKind } from './types.js';

const categories = {
  messages: { label: 'Messages', icon: 'saved', empty: 'No saved messages' },
  community: { label: 'Communities', icon: 'community', empty: 'No favorite communities' },
  channel: { label: 'Channels', icon: 'channel', empty: 'No favorite channels' },
  group: { label: 'Groups', icon: 'users', empty: 'No favorite groups' },
  user: { label: 'Users', icon: 'profile', empty: 'No favorite users' },
} as const;
const categoryOrder = ['messages', 'community', 'channel', 'group', 'user'] as const;
type Category = (typeof categoryOrder)[number];

function MessageFavorites(): ReactNode {
  const { t, state, ui, route } = useImApp();
  const saved = state.chats.find((chat) => chat.kind === 'saved' && chat.hidden !== true);
  if (!saved) return <EmptyState icon="saved" title={t('No saved messages')} />;
  const messages = chatMessages(state, saved.id);
  const open = (messageId?: string) => ui.push({ name: 'chat', chatId: saved.id, messageId });
  const active = route.name === 'chat' && route.chatId === saved.id;
  return (
    <>
      <Section>
        <ListRow
          icon="saved"
          title={t('Saved Messages')}
          subtitle={t('{count} messages', { count: messages.length })}
          current={active && route.messageId === undefined}
          chevron
          onClick={() => open()}
        />
      </Section>
      {messages.length === 0 ? (
        <EmptyState
          icon="chats"
          title={t('No saved messages')}
          text={t('Save a message from its actions menu to find it here.')}
        />
      ) : (
        <Section>
          {messages.toReversed().map((message) => (
            <ListRow
              key={message.id}
              title={
                excerptOf(message.content, t).trim() ||
                message.attachments?.[0]?.name ||
                t('Message')
              }
              subtitle={formatListTime(message.createdAt, t)}
              current={active && route.messageId === message.id}
              onClick={() => open(message.id)}
            />
          ))}
        </Section>
      )}
    </>
  );
}

function FavoriteRow({ item }: { item: ImFavorite }): ReactNode {
  const app = useImApp();
  const { t, state, ui, route } = app;
  let title = item.title;
  let destination: ImRoute | undefined;
  let current = false;
  if (item.kind === 'community') {
    const community = communityById(state, item.id);
    if (community) {
      title = community.title;
      destination = { name: 'community', communityId: item.id };
      current = route.name === 'community' && route.communityId === item.id;
    }
  } else if (item.kind === 'user') {
    title = userById(state, item.id)?.name ?? title;
    destination = { name: 'user', userId: item.id };
    current = route.name === 'user' && route.userId === item.id;
  } else {
    const chat = chatById(state, item.id);
    if (chat?.kind === item.kind) {
      title = chat.title ?? title;
      destination = { name: 'chat', chatId: item.id };
      current = 'chatId' in route && route.chatId === item.id;
    }
  }
  const action = favoriteAction(app, item.kind, item.id);
  return (
    <div className="dshc-im-favorite-row">
      <ListRow
        title={title}
        subtitle={destination ? addressHost(item.site) : t('Item unavailable')}
        icon={categories[item.kind].icon}
        current={current}
        chevron={destination !== undefined}
        onClick={destination && (() => ui.push(destination))}
      />
      <IconButton
        icon="close"
        label={t('Remove {name} from favorites', { name: title })}
        size="sm"
        disabled={action?.disabled}
        onClick={action?.onSelect}
      />
    </div>
  );
}

function EntityFavorites({ category }: { category: ImFavoriteKind }): ReactNode {
  const { t, state } = useImApp();
  const items = state.favorites?.filter((item) => item.kind === category) ?? [];
  const { icon, empty } = categories[category];
  return items.length === 0 ? (
    <EmptyState
      icon={icon}
      title={t(empty)}
      text={
        state.favorites === undefined
          ? undefined
          : t('Use the star on a community, chat details, or user profile to add it here.')
      }
    />
  ) : (
    <Section>
      {items.map((item) => (
        <FavoriteRow key={item.id} item={item} />
      ))}
    </Section>
  );
}

export function FavoritesScreen(): ReactNode {
  const { t, route, ui } = useImApp();
  const [category, setCategory] = useState<Category>('messages');
  return (
    <Screen
      className="dshc-im-favorites"
      header={
        <TabHeader title={t('Favorites')}>
          <div className="dshc-im-favorite-filters">
            <ChipRadios
              label={t('Favorite categories')}
              value={category}
              options={categoryOrder.map((value) => ({ value, label: t(categories[value].label) }))}
              onChange={(value) => {
                setCategory(value);
                if (route.name !== 'tabs') ui.reset('favorites');
              }}
            />
          </div>
        </TabHeader>
      }
    >
      {category === 'messages' ? <MessageFavorites /> : <EntityFavorites category={category} />}
    </Screen>
  );
}
