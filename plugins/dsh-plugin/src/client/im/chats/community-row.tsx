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
import type { ImCommunityAccount } from '../discovery.js';
import { Icon } from '../icons.js';
import { chatLastAt, formatListTime } from '../model.js';
import { Avatar, UnreadBadge } from '../primitives.js';
import type { ImChat, ImCommunity, ImOfflineCommunity } from '../types.js';

/** Props of `<CommunityRow>`. */
export type CommunityRowProps =
  | {
      community: ImCommunity;
      children: ImChat[];
      unread: number;
      expanded: boolean;
      offline?: false;
    }
  | { community: ImOfflineCommunity; offline: true };

function connectionStatus(
  props: CommunityRowProps,
  accounts: ImCommunityAccount[] | undefined,
  refreshFailed: boolean,
) {
  if (refreshFailed) return 'unknown';
  if (props.offline) return 'offline';
  const account = accounts?.find(({ origin }) => origin === props.community.site);
  if (account?.issue === 'IM_COMMUNITY_OFFLINE') return 'offline';
  // The Host verified /me even if a separate account operation reported an issue.
  if (account?.signedIn) return 'online';
  return 'unknown';
}

/** One community hub row with its expand/collapse chevron. */
export function CommunityRow(props: CommunityRowProps): ReactNode {
  const { t, state, route, ui, capability } = useImApp();
  const { community } = props;
  const lastAt = props.offline
    ? undefined
    : props.children
        .map((chat) => chatLastAt(state, chat) ?? '')
        .sort()
        .at(-1);
  const time = formatListTime(lastAt, t);
  const status = connectionStatus(
    props,
    state.discovery?.accounts,
    capability.status.error !== null,
  );
  const statusLabel = status === 'unknown' ? t('Status unknown') : t(status);
  const heading = (
    <>
      <Avatar name={community.title} color={community.color} size="md" icon="community" />
      <span className="dshc-im-chatrow__body">
        <span className="dshc-im-chatrow__top">
          <span className="dshc-im-chatrow__title">
            <span className="dshc-im-chatrow__name">{community.title}</span>
          </span>
          {time && <span className="dshc-im-chatrow__time">{time}</span>}
        </span>
        <span className="dshc-im-chatrow__bottom">
          <span
            className="dshc-im-badge dshc-im-community-status"
            data-state={status}
            title={statusLabel}
          >
            <span className="dshc-im-chatrow__text">{statusLabel}</span>
          </span>
          {props.offline ? null : <UnreadBadge count={props.unread} />}
        </span>
      </span>
    </>
  );
  if (props.offline) {
    return (
      <div className="dshc-im-chatrow dshc-im-chatrow--community dshc-im-chatrow--offline">
        <div className="dshc-im-chatrow__main">{heading}</div>
      </div>
    );
  }
  const { expanded } = props;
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
        {heading}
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
