import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import type { ImAppContextValue, ImSheetItem } from './nav.js';
import { IconButton } from './primitives.js';
import type { ImChat, ImFavoriteKind } from './types.js';

export function favoriteAction(
  app: ImAppContextValue,
  kind: ImFavoriteKind,
  targetId: string,
): ImSheetItem | undefined {
  const { t, state, commands, ui } = app;
  if (state.favorites === undefined) return undefined;
  const selected = state.favorites.some((item) => item.kind === kind && item.id === targetId);
  return {
    id: 'favorite',
    icon: selected ? 'star' : 'star-outline',
    label: t(selected ? 'Remove from favorites' : 'Add to favorites'),
    checked: selected,
    disabled: commands.busy,
    onSelect: () =>
      void commands
        .submit({ action: 'im.favorites.update', kind, targetId, selected: !selected })
        .then((receipt) => {
          if (receipt) ui.toast(t(selected ? 'Removed from favorites' : 'Added to favorites'));
        }),
  };
}

export function chatFavoriteAction(app: ImAppContextValue, chat: ImChat): ImSheetItem | undefined {
  return chat.kind === 'saved' ? undefined : favoriteAction(app, chat.kind, chat.id);
}

export function FavoriteButton({
  kind,
  targetId,
  title,
}: {
  kind: ImFavoriteKind;
  targetId: string;
  title: string;
}): ReactNode {
  const app = useImApp();
  const action = favoriteAction(app, kind, targetId);
  if (!action) return null;
  return (
    <IconButton
      icon={action.checked ? 'star' : 'star-outline'}
      label={app.t('Favorite {name}', { name: title })}
      active={action.checked}
      disabled={action.disabled}
      onClick={action.onSelect}
    />
  );
}
