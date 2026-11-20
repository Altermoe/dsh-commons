/**
 * Calls root tab: call history grouped by day.
 *
 * The list is a local call log (there is no telephony in the MVP): rows can be
 * redialed, removed locally and filtered down to missed calls. The day grouping
 * uses the shared `formatDayLabel` selector so dates read the same as the chat
 * list.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { IconName } from './icons.js';
import { dayKey, formatClock, formatDayLabel, formatDuration, userName } from './model.js';
import {
  ChipTabs,
  EmptyState,
  IconButton,
  PrimaryButton,
  Screen,
  TabHeader,
} from './primitives.js';
import type { Translate } from '../types.js';
import type { ImCall } from './types.js';

/** Call-history filter. */
type CallFilter = 'all' | 'missed';

/** One day of calls. */
interface CallGroup {
  key: string;
  label: string;
  calls: ImCall[];
}

/** Whether a call row counts as missed. */
function isMissed(call: ImCall): boolean {
  return call.missed === true || call.direction === 'missed';
}

/** Direction icon of one call row. */
function directionIcon(call: ImCall): IconName {
  if (isMissed(call)) return 'phone-off';
  if (call.direction === 'incoming') return 'calls';
  return 'arrow-up-right';
}

/** Direction label of one call row. */
function directionLabel(call: ImCall, t: Translate): string {
  if (isMissed(call)) return t('Missed');
  if (call.direction === 'incoming') return t('Incoming');
  return t('Outgoing');
}

/** One call-history row: redial on tap, actions on the trailing button. */
function CallRow({
  call,
  onDelete,
}: {
  call: ImCall;
  onDelete: (call: ImCall) => void;
}): ReactNode {
  const { t, state, ui } = useImApp();
  const missed = isMissed(call);
  const duration = call.durationSec;
  return (
    <div className="dshc-im-callrow">
      <button
        type="button"
        className="dshc-im-callrow__main"
        onClick={() => ui.startCall({ userId: call.userId, kind: call.kind })}
        aria-label={`${t('Call back')} ${userName(state, call.userId)}`}
      >
        <span
          className={
            missed
              ? 'dshc-im-callrow__icon dshc-im-callrow__icon--missed'
              : call.direction === 'incoming'
                ? 'dshc-im-callrow__icon dshc-im-callrow__icon--incoming'
                : 'dshc-im-callrow__icon dshc-im-callrow__icon--outgoing'
          }
          aria-hidden="true"
        >
          <Icon name={directionIcon(call)} size={18} />
        </span>
        <span className="dshc-im-callrow__body">
          <span className="dshc-im-callrow__name">{userName(state, call.userId)}</span>
          <span
            className={
              missed
                ? 'dshc-im-callrow__meta dshc-im-callrow__meta--missed'
                : 'dshc-im-callrow__meta'
            }
          >
            <span>{directionLabel(call, t)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatClock(call.at)}</span>
            {duration === undefined || duration <= 0 ? null : (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatDuration(duration)}</span>
              </>
            )}
          </span>
        </span>
        {call.kind === 'video' ? (
          <span className="dshc-im-callrow__trail" aria-hidden="true">
            <Icon name="video" size={16} />
          </span>
        ) : null}
      </button>
      <IconButton icon="more" label={t('Call actions')} size="sm" onClick={() => onDelete(call)} />
    </div>
  );
}

/** Calls root tab. */
export function CallsScreen(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [filter, setFilter] = useState<CallFilter>('all');
  const missedCount = state.calls.filter(isMissed).length;
  const sorted = [...state.calls].sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
  const visible = filter === 'missed' ? sorted.filter(isMissed) : sorted;

  const groups: CallGroup[] = [];
  for (const call of visible) {
    const key = dayKey(call.at);
    const label = formatDayLabel(call.at, t);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.key === key) {
      last.calls.push(call);
    } else {
      groups.push({ key, label, calls: [call] });
    }
  }

  const pickContact = (): void => {
    if (state.users.length === 0) {
      ui.toast(t('No contacts yet.'));
      return;
    }
    ui.sheet({
      title: t('New call'),
      items: state.users.slice(0, 24).map((user) => ({
        id: user.id,
        label: user.name,
        hint: user.username === undefined ? undefined : `@${user.username}`,
        icon: 'phone' as const,
        onSelect: () => ui.startCall({ userId: user.id, kind: 'voice' }),
      })),
    });
  };

  const deleteCall = (call: ImCall): void => {
    dispatch({ type: 'delete-call', callId: call.id });
    ui.toast(t('Call deleted'), '🗑️');
  };

  const openActions = (call: ImCall): void => {
    ui.sheet({
      title: userName(state, call.userId),
      subtitle: call.kind === 'video' ? t('Video call') : t('Voice call'),
      items: [
        {
          id: 'redial',
          label: t('Call back'),
          icon: 'phone',
          onSelect: () => ui.startCall({ userId: call.userId, kind: call.kind }),
        },
        {
          id: 'delete',
          label: t('Delete call'),
          icon: 'trash',
          danger: true,
          onSelect: () => {
            deleteCall(call);
          },
        },
      ],
    });
  };

  return (
    <Screen
      header={
        <TabHeader
          title={t('Calls')}
          subtitle={
            missedCount === 0
              ? t('No missed calls')
              : t('{count} missed calls', { count: missedCount })
          }
          actions={
            <IconButton icon="add" label={t('New call')} tone="accent" onClick={pickContact} />
          }
        >
          <div className="dshc-im-pad">
            <ChipTabs
              label={t('Call filters')}
              value={filter}
              options={[
                { value: 'all', label: t('All') },
                { value: 'missed', label: t('Missed'), badge: missedCount },
              ]}
              onChange={(next) => setFilter(next)}
            />
          </div>
        </TabHeader>
      }
    >
      {visible.length === 0 ? (
        <EmptyState
          emoji="📞"
          title={filter === 'missed' ? t('No missed calls') : t('No calls yet')}
          text={
            filter === 'missed'
              ? t('Calls you miss will appear here.')
              : t('Your call history will appear here.')
          }
          action={
            filter === 'all' ? (
              <PrimaryButton label={t('Start a call')} onClick={pickContact} />
            ) : undefined
          }
        />
      ) : (
        groups.map((group) => (
          <div className="dshc-im-callgroup" key={group.key}>
            <div className="dshc-im-callgroup__label">{group.label}</div>
            <div className="dshc-im-callgroup__body">
              {group.calls.map((call) => (
                <CallRow key={call.id} call={call} onDelete={openActions} />
              ))}
            </div>
          </div>
        ))
      )}
    </Screen>
  );
}
