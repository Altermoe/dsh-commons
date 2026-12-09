/**
 * Community hub row of the conversation list.
 *
 * The main action opens the hub
 * and its trailing chevron expands the linked chats inline. Keeping both
 * actions as siblings of the row wrapper avoids nesting interactive elements
 * while still letting the whole main area act as one target.
 * @module
 */

import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { addressHost } from '../discovery.js';
import { Icon } from '../icons.js';
import { chatLastAt, formatListTime } from '../model.js';
import { Avatar, UnreadBadge } from '../primitives.js';
import type { ImChat, ImCommunity } from '../types.js';

/** Props of `<CommunityRow>`. */
export interface CommunityRowProps {
  children: ImChat[];
  unread: number;
  community: ImCommunity;
  expanded: boolean;
}

/** One community hub row with its expand/collapse chevron. */
export function CommunityRow({
  children,
  unread,
  community,
  expanded,
}: CommunityRowProps): ReactNode {
  const { t, state, route, ui } = useImApp();
  const lastAt = children
    .map((chat) => chatLastAt(state, chat) ?? '')
    .sort()
    .at(-1);
  const time = formatListTime(lastAt, t);
  const chatCount = children.length;
  return (
    <div className="dshc-im-chatrow dshc-im-chatrow--community">
      <button
        type="button"
        className="dshc-im-chatrow__main"
        aria-current={
          route.name === 'community' && route.communityId === community.id ? 'page' : undefined
        }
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
                {community.site === undefined ? null : `${addressHost(community.site)} · `}
                {chatCount === 1 ? t('1 chat') : t('{count} chats', { count: chatCount })}
              </span>
            </span>
            <UnreadBadge count={unread} />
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
