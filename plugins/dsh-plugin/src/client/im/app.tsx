/**
 * Community-IM app shell.
 *
 * Owns the reducer, the navigation stack, the bottom tab bar and every overlay
 * (action sheet, toast, media viewer, story viewer, call). Screens read the
 * shell through `ImAppContext`; the Host capability data comes in as one
 * `CapabilityBridge` so capability channels, tools, invocation and admin stay
 * reachable without any screen knowing about Host routes.
 *
 * The panel renders this component for both worlds: a preview with a mock
 * `community` payload and a real DSH panel without one. Missing community data
 * degrades to empty lists plus the capability channels from the catalog.
 * @module
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Translate } from '../types.js';
import type { ImAction } from './actions.js';
import { ArchivedScreen, ChatsScreen } from './chats-screen.js';
import { CallOverlay } from './call-overlay.js';
import { CallsScreen } from './calls-screen.js';
import { ChatSearchScreen } from './chat-search-screen.js';
import { ChatScreen } from './chat-screen.js';
import { CommunityScreen } from './community-screen.js';
import { ContactsScreen } from './contacts-screen.js';
import { createImState, imReducer } from './reducer.js';
import { CreateScreen } from './create-screen.js';
import { Icon } from './icons.js';
import { InfoScreen } from './info-screen.js';
import { MediaViewer } from './media-viewer.js';
import type {
  ImAppContextValue,
  ImCallRequest,
  ImMediaRequest,
  ImRoute,
  ImSheetConfig,
  ImStoryRequest,
  ImTab,
  ImUi,
  CapabilityBridge,
} from './nav.js';
import { ImAppContext } from './context.js';
import { ProfileScreen, UserProfileScreen } from './profile-screen.js';
import { SearchScreen } from './search-screen.js';
import { SettingsPageScreen, SettingsScreen } from './settings-screen.js';
import { StoryViewer } from './story-viewer.js';
import { totalUnread } from './model.js';
import type { ImBootstrap, ImState } from './types.js';
import {
  AdminScreen,
  CapabilityChatScreen,
  CapabilityInfoScreen,
  CommonsSettingsScreen,
  InvokeScreen,
  ToolsScreen,
} from './capability-screens.js';

/** Props the panel passes to the app shell. */
export interface ImAppProps {
  t: Translate;
  /** Optional community bootstrap; the real Host omits it for now. */
  bootstrap?: ImBootstrap | null;
  capability: CapabilityBridge;
  /** Fallback identity when the community payload is absent. */
  me?: Partial<ImState['me']>;
}

/** One visible toast. */
interface ToastRow {
  id: number;
  text: string;
  emoji?: string;
}

/** The root four-tab navigation. */
function tabRoute(tab: ImTab): ImRoute {
  return { name: 'tabs', tab };
}

/** Bottom navigation item. */
function TabItem({
  tab,
  label,
  icon,
  active,
  badge,
  dot,
  onSelect,
}: {
  tab: ImTab;
  label: string;
  icon: 'chats' | 'contacts' | 'calls' | 'profile';
  active: boolean;
  badge?: number;
  dot?: boolean;
  onSelect: (tab: ImTab) => void;
}): ReactNode {
  return (
    <button
      type="button"
      className={
        active ? 'dshc-im-tabbar__item dshc-im-tabbar__item--active' : 'dshc-im-tabbar__item'
      }
      onClick={() => onSelect(tab)}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span className="dshc-im-tabbar__icon">
        <Icon name={icon} size={22} />
        {badge === undefined || badge <= 0 ? null : (
          <span className="dshc-im-tabbar__badge">{badge > 99 ? '99+' : badge}</span>
        )}
        {dot === true ? <span className="dshc-im-tabbar__dot" aria-hidden="true" /> : null}
      </span>
      <span className="dshc-im-tabbar__label">{label}</span>
    </button>
  );
}

/** One overlay: backdrop plus a bottom action sheet. */
function SheetHost({
  config,
  t,
  onClose,
}: {
  config: ImSheetConfig;
  t: Translate;
  onClose: () => void;
}): ReactNode {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    sheetRef.current?.focus();
  }, []);
  return (
    <div
      className="dshc-im-backdrop"
      role="presentation"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div
        className="dshc-im-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={config.title ?? t('Actions')}
        tabIndex={-1}
        ref={sheetRef}
        onClick={(event) => event.stopPropagation()}
      >
        {config.title === undefined && config.subtitle === undefined ? null : (
          <div className="dshc-im-sheet__header">
            {config.title === undefined ? null : (
              <span className="dshc-im-sheet__title">{config.title}</span>
            )}
            {config.subtitle === undefined ? null : (
              <span className="dshc-im-sheet__subtitle">{config.subtitle}</span>
            )}
          </div>
        )}
        {config.items.map((item, index) => (
          <button
            key={item.id ?? `${item.label}-${index}`}
            type="button"
            className={
              item.danger === true
                ? 'dshc-im-sheet__item dshc-im-sheet__item--danger'
                : 'dshc-im-sheet__item'
            }
            disabled={item.disabled === true}
            onClick={() => {
              onClose();
              item.onSelect?.();
            }}
          >
            {item.icon === undefined && item.emoji === undefined ? null : (
              <span className="dshc-im-sheet__icon" aria-hidden="true">
                {item.emoji ?? <Icon name={item.icon ?? 'info'} size={18} />}
              </span>
            )}
            <span className="dshc-im-sheet__labels">
              <span className="dshc-im-sheet__label">{item.label}</span>
              {item.hint === undefined ? null : (
                <span className="dshc-im-sheet__hint">{item.hint}</span>
              )}
            </span>
            {item.checked === undefined ? null : (
              <span className="dshc-im-sheet__check" aria-hidden="true">
                {item.checked ? <Icon name="check" size={18} /> : null}
              </span>
            )}
          </button>
        ))}
        <button type="button" className="dshc-im-sheet__cancel" onClick={onClose}>
          {config.cancelLabel ?? t('Cancel')}
        </button>
      </div>
    </div>
  );
}

/** Toast column. */
function ToastHost({ toasts }: { toasts: ToastRow[] }): ReactNode {
  if (toasts.length === 0) return null;
  return (
    <div className="dshc-im-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <span key={toast.id} className="dshc-im-toast">
          {toast.emoji === undefined ? null : `${toast.emoji} `}
          {toast.text}
        </span>
      ))}
    </div>
  );
}

/** Community-IM application shell. */
export function ImApp({ t, bootstrap, capability, me }: ImAppProps): ReactNode {
  const [state, dispatch] = useReducer(imReducer, undefined, () =>
    createImState(bootstrap ?? null, me),
  );
  const [stack, setStack] = useState<ImRoute[]>([{ name: 'tabs', tab: 'chats' }]);
  const [tab, setTab] = useState<ImTab>('chats');
  const [folderId, setFolderId] = useState('all');
  const [expandedCommunities, setExpandedCommunities] = useState<readonly string[]>([]);
  const [sheet, setSheet] = useState<ImSheetConfig | null>(null);
  const [toasts, setToasts] = useState<ToastRow[]>([]);
  const [media, setMedia] = useState<ImMediaRequest | null>(null);
  const [story, setStory] = useState<ImStoryRequest | null>(null);
  const [call, setCall] = useState<ImCallRequest | null>(null);
  const toastId = useRef(0);
  const route = stack[stack.length - 1] ?? tabRoute(tab);

  const push = useCallback((next: ImRoute) => {
    setStack((current) => [...current, next]);
    if (next.name === 'tabs') setTab(next.tab);
  }, []);
  const back = useCallback(() => {
    setStack((current) => (current.length > 1 ? current.slice(0, -1) : current));
  }, []);
  const reset = useCallback((nextTab: ImTab) => {
    setTab(nextTab);
    setStack([{ name: 'tabs', tab: nextTab }]);
  }, []);

  const toast = useCallback((text: string, emoji?: string) => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((current) => [...current, { id, text, emoji }]);
    setTimeout(() => {
      setToasts((current) => current.filter((row) => row.id !== id));
    }, 2200);
  }, []);

  const toggleCommunity = useCallback((communityId: string) => {
    setExpandedCommunities((current) =>
      current.includes(communityId)
        ? current.filter((id) => id !== communityId)
        : [...current, communityId],
    );
  }, []);

  const ui: ImUi = useMemo(
    () => ({
      push,
      back,
      reset,
      sheet: setSheet,
      toast,
      openMedia: setMedia,
      openStory: setStory,
      startCall: setCall,
      compose: () => {
        setSheet({
          title: t('New message'),
          items: [
            {
              id: 'group',
              icon: 'users',
              label: t('New group'),
              onSelect: () => push({ name: 'create', kind: 'group' }),
            },
            {
              id: 'channel',
              icon: 'channel',
              label: t('New channel'),
              onSelect: () => push({ name: 'create', kind: 'channel' }),
            },
            {
              id: 'community',
              icon: 'community',
              label: t('New community'),
              onSelect: () => push({ name: 'create', kind: 'community' }),
            },
            {
              id: 'contact',
              icon: 'add-user',
              label: t('New contact'),
              onSelect: () => push({ name: 'create', kind: 'contact' }),
            },
          ],
        });
      },
      setFolder: setFolderId,
      toggleCommunity,
    }),
    [push, back, reset, t, toast, toggleCommunity],
  );

  // Opening a conversation clears its unread counter (capability channels have
  // no local chat row and are skipped here).
  useEffect(() => {
    if (route.name !== 'chat') return;
    if (route.chatId.startsWith('cap:')) return;
    dispatch({ type: 'read', chatId: route.chatId });
  }, [route]);

  // Escape unwinds the topmost overlay first, then the navigation stack.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (call !== null) {
        setCall(null);
        return;
      }
      if (story !== null) {
        setStory(null);
        return;
      }
      if (media !== null) {
        setMedia(null);
        return;
      }
      if (sheet !== null) {
        setSheet(null);
        return;
      }
      if (stack.length > 1) back();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [back, call, media, sheet, stack.length, story]);

  const contextValue: ImAppContextValue = useMemo(
    () => ({
      t,
      state,
      dispatch: dispatch as (action: ImAction) => void,
      ui,
      capability,
      tab,
      route,
      folderId,
      expandedCommunities,
    }),
    [t, state, ui, capability, tab, route, folderId, expandedCommunities],
  );

  const unread = totalUnread(state);
  const missedCalls = state.calls.filter(
    (entry) => entry.missed === true && entry.direction === 'missed',
  ).length;

  const screen = ((): ReactNode => {
    if (route.name === 'chat') {
      if (route.chatId.startsWith('cap:')) {
        return <CapabilityChatScreen chatId={route.chatId} />;
      }
      return <ChatScreen chatId={route.chatId} highlightMessageId={route.messageId} />;
    }
    if (route.name === 'info') {
      if (route.chatId.startsWith('cap:')) {
        return <CapabilityInfoScreen chatId={route.chatId} tab={route.tab} />;
      }
      return <InfoScreen chatId={route.chatId} tab={route.tab} />;
    }
    if (route.name === 'user') return <UserProfileScreen userId={route.userId} />;
    if (route.name === 'community') return <CommunityScreen communityId={route.communityId} />;
    if (route.name === 'archived') return <ArchivedScreen />;
    if (route.name === 'search') {
      if (route.mode === 'chat' && route.chatId !== undefined) {
        return (
          <ChatSearchScreen
            chatId={route.chatId}
            onJump={(messageId) => {
              setStack((current) => [
                ...current.slice(0, -1),
                { name: 'chat', chatId: route.chatId ?? '', messageId },
              ]);
            }}
          />
        );
      }
      return <SearchScreen mode="global" filter={route.filter} />;
    }
    if (route.name === 'settings') {
      if (route.page === undefined) return <SettingsScreen />;
      if (route.page === 'commons') return <CommonsSettingsScreen />;
      return <SettingsPageScreen page={route.page} />;
    }
    if (route.name === 'create')
      return <CreateScreen kind={route.kind} folderId={route.folderId} />;
    if (route.name === 'tools') return <ToolsScreen />;
    if (route.name === 'invoke') return <InvokeScreen />;
    if (route.name === 'admin' || route.name === 'secrets') return <AdminScreen />;
    if (route.tab === 'contacts') return <ContactsScreen />;
    if (route.tab === 'calls') return <CallsScreen />;
    if (route.tab === 'profile') return <ProfileScreen />;
    return <ChatsScreen />;
  })();

  return (
    <ImAppContext.Provider value={contextValue}>
      <div
        className="dshc-im-app"
        data-wallpaper={state.settings.wallpaper}
        data-corners={state.settings.corners}
        style={{ ['--dshc-im-text-scale' as string]: `${state.settings.textSize / 100}` }}
      >
        <div className="dshc-im-shell">
          {screen}
          {route.name === 'tabs' ? (
            <nav className="dshc-im-tabbar" aria-label={t('Main navigation')}>
              <TabItem
                tab="contacts"
                icon="contacts"
                label={t('Contacts')}
                active={tab === 'contacts'}
                onSelect={reset}
              />
              <TabItem
                tab="calls"
                icon="calls"
                label={t('Calls')}
                active={tab === 'calls'}
                dot={missedCalls > 0}
                onSelect={reset}
              />
              <TabItem
                tab="chats"
                icon="chats"
                label={t('Chats')}
                active={tab === 'chats'}
                badge={unread}
                onSelect={reset}
              />
              <TabItem
                tab="profile"
                icon="profile"
                label={t('Profile')}
                active={tab === 'profile'}
                onSelect={reset}
              />
            </nav>
          ) : null}
          {sheet === null ? null : (
            <SheetHost config={sheet} t={t} onClose={() => setSheet(null)} />
          )}
          <ToastHost toasts={toasts} />
        </div>
        {media === null ? null : <MediaViewer request={media} onClose={() => setMedia(null)} />}
        {story === null ? null : <StoryViewer request={story} onClose={() => setStory(null)} />}
        {call === null ? null : <CallOverlay request={call} onClose={() => setCall(null)} />}
      </div>
    </ImAppContext.Provider>
  );
}
