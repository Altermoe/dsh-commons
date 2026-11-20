/**
 * Community hub row of the conversation list.
 *
 * A community is a conversation in the list, but its main action opens the hub
 * and its trailing chevron expands the linked chats inline. Keeping both
 * actions as siblings of the row wrapper avoids nesting interactive elements
 * while still letting the whole main area act as one target.
 * @module
 */

import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { chatLastAt, formatListTime } from '../model.js';
import { Avatar, UnreadBadge } from '../primitives.js';
import type { ImChat, ImCommunity } from '../types.js';
import { rowUnread } from './rows.js';

/** Props of `<CommunityRow>`. */
export interface CommunityRowProps {
  chat: ImChat;
  community: ImCommunity;
  expanded: boolean;
}

/** One community hub row with its expand/collapse chevron. */
export function CommunityRow({ chat, community, expanded }: CommunityRowProps): ReactNode {
  const { t, state, ui } = useImApp();
  const time = formatListTime(chatLastAt(state, chat), t);
  const unread = rowUnread(state, chat);
  const muted = chat.muted === true;
  const chatCount = community.chatIds.length;
  return (
    <div className="dshc-im-chatrow dshc-im-chatrow--community">
      <button
        type="button"
        className="dshc-im-chatrow__main"
        onClick={() => ui.push({ name: 'community', communityId: community.id })}
      >
        <Avatar name={community.title} color={community.color} size="lg" icon="community" />
        <span className="dshc-im-chatrow__body">
          <span className="dshc-im-chatrow__top">
            <span className="dshc-im-chatrow__title">
              <span className="dshc-im-chatrow__name">{community.title}</span>
            </span>
            <span className="dshc-im-chatrow__time">{time}</span>
          </span>
          <span className="dshc-im-chatrow__bottom">
            <span className="dshc-im-chatrow__excerpt">
              <span className="dshc-im-chatrow__mark" aria-hidden="true">
                <Icon name="community" size={13} />
              </span>
              <span className="dshc-im-chatrow__text">
                {chatCount === 1 ? t('1 chat') : t('{count} chats', { count: chatCount })}
              </span>
            </span>
            <UnreadBadge count={unread} muted={muted} />
          </span>
        </span>
      </button>
      <button
        type="button"
        className="dshc-im-chatrow__chev"
        aria-label={expanded ? t('Collapse community') : t('Expand community')}
        aria-expanded={expanded}
        title={expanded ? t('Collapse community') : t('Expand community')}
        onClick={() => ui.toggleCommunity(community.id)}
      >
        <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={18} />
      </button>
    </div>
  );
}
