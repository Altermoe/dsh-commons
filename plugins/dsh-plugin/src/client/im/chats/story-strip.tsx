/**
 * Horizontal story strip above the conversation list.
 *
 * The first tile is always the signed-in account: with a live story it opens
 * the viewer, without one it offers a small picker that publishes a new slide
 * through the reducer. Remaining tiles are ordered by the model selector
 * (unseen before seen) and ring the avatar according to the unseen state.
 * @module
 */

import type { ReactNode } from 'react';
import { CONTENT_EMOJI, STORY_GRADIENTS } from '../content.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { localId, myStory, nowIso, sortStories, userById } from '../model.js';
import { Avatar } from '../primitives.js';
import type { ImStory, ImStoryItem, ImUser } from '../types.js';

/** Fallback content gradient when the palette is shorter than expected. */
const FALLBACK_GRADIENT: readonly [string, string] = ['#6b7c93', '#3c4657'];

/** Background of one picker choice, always a fresh mutable tuple. */
function gradientAt(index: number): [string, string] {
  const gradient = STORY_GRADIENTS[index] ?? STORY_GRADIENTS[0] ?? FALLBACK_GRADIENT;
  return [gradient[0], gradient[1]];
}

/** Content emoji of one picker choice. */
function emojiAt(index: number): string {
  return CONTENT_EMOJI[index] ?? '📷';
}

/** Picker choices: emoji, gradient and caption of a fresh story slide. */
const STORY_CHOICES: readonly {
  id: string;
  emojiIndex: number;
  gradientIndex: number;
  label: string;
  caption: string;
}[] = [
  { id: 'sunset', emojiIndex: 0, gradientIndex: 0, label: 'Sunset story', caption: 'Golden hour' },
  { id: 'ocean', emojiIndex: 2, gradientIndex: 7, label: 'Ocean story', caption: 'Ocean' },
  {
    id: 'note',
    emojiIndex: 4,
    gradientIndex: 5,
    label: 'Text story',
    caption: 'Hello from Commons',
  },
];

/** Whether every slide of a story was already seen. */
function storySeen(story: ImStory): boolean {
  return story.items.every((item) => item.seen);
}

/** The story strip. */
export function StoryStrip(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const mine = myStory(state);
  const others = sortStories(state, state.stories)
    .filter((story) => story.userId !== state.me.id)
    .map((story) => ({ story, user: userById(state, story.userId) }))
    .filter((entry): entry is { story: ImStory; user: ImUser } => entry.user !== undefined);

  const addStory = (choice: (typeof STORY_CHOICES)[number]): void => {
    const item: ImStoryItem = {
      id: localId('story-item'),
      gradient: gradientAt(choice.gradientIndex),
      emoji: emojiAt(choice.emojiIndex),
      caption: t(choice.caption),
      createdAt: nowIso(),
      viewers: 0,
      seen: true,
    };
    dispatch({ type: 'add-story', item });
    ui.toast(t('Story added'));
  };

  const openPicker = (): void => {
    ui.sheet({
      title: t('Add to my story'),
      subtitle: t('Choose a background for the new story.'),
      items: STORY_CHOICES.map((choice) => ({
        id: choice.id,
        emoji: emojiAt(choice.emojiIndex),
        label: t(choice.label),
        hint: t(choice.caption),
        onSelect: () => addStory(choice),
      })),
    });
  };

  const mineLabel = mine === undefined ? t('Add to my story') : t('Open your story');
  return (
    <div className="dshc-im-stories" role="group" aria-label={t('Stories')}>
      <button
        type="button"
        className="dshc-im-story"
        aria-label={mineLabel}
        title={mineLabel}
        onClick={() => {
          if (mine === undefined) openPicker();
          else ui.openStory({ storyId: mine.id });
        }}
      >
        <span className="dshc-im-story__avatar">
          <Avatar
            name={state.me.name}
            color={state.me.color}
            size="lg"
            ring={mine === undefined ? 'none' : storySeen(mine) ? 'seen' : 'unseen'}
          />
          {mine === undefined ? (
            <span className="dshc-im-story__add" aria-hidden="true">
              <Icon name="add" size={13} />
            </span>
          ) : null}
        </span>
        <span className="dshc-im-story__name">{t('Your story')}</span>
      </button>
      {others.map(({ story, user }) => {
        const unseen = story.items.filter((item) => item.seen !== true).length;
        const label = t('Open story of {name}', { name: user.name });
        return (
          <button
            key={story.id}
            type="button"
            className="dshc-im-story"
            aria-label={label}
            title={user.name}
            onClick={() => ui.openStory({ storyId: story.id })}
          >
            <span className="dshc-im-story__avatar">
              <Avatar
                name={user.name}
                color={user.color}
                size="lg"
                online={user.online}
                ring={storySeen(story) ? 'seen' : 'unseen'}
              />
              {unseen > 0 ? (
                <span className="dshc-im-story__count" aria-hidden="true">
                  {unseen}
                </span>
              ) : null}
            </span>
            <span className="dshc-im-story__name">{user.name}</span>
          </button>
        );
      })}
    </div>
  );
}
