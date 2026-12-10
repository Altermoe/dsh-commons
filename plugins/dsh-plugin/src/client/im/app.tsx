/**
 * Community-IM app shell.
 *
 * Owns the reducer, the navigation stack, the primary tab bar and every overlay
 * (action sheet, toast, media viewer). Screens read the
 * shell through `ImAppContext`; the Host capability data comes in as one
 * `CapabilityBridge` so capability channels, tools, invocation and admin stay
 * reachable without any screen knowing about Host routes.
 *
 * The panel and preview both render from the community payload. Missing data
 * leaves the capability channels available alongside the community empty state.
 * @module
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { OnboardingScreen } from '../onboarding/screen.js';
import { useGuide } from '../onboarding/use-guide.js';
import type { StatusPayload, Translate } from '../types.js';
import type { ImAction } from './actions.js';
import { ArchivedScreen, ChatsScreen } from './chats-screen.js';
import { ChatSearchScreen } from './chat-search-screen.js';
import { ChatScreen } from './chat-screen.js';
import {
  CommunityMembersScreen,
  CommunityNotificationsScreen,
  CommunityScreen,
} from './community-screen.js';
import { FavoritesScreen } from './favorites-screen.js';
import {
  CommunityPreviewScreen,
  DiscoveryAddressScreen,
  DiscoveryScreen,
  DiscoverySiteScreen,
} from './discovery-screen.js';
import { DiscoverySourcesScreen } from './discovery-sources-screen.js';
import { DISCOVERY_ERRORS, type ImDiscoveryErrorCode } from './discovery.js';
import { CommunityAccountsScreen } from './community-accounts.js';
import { CommunityInvitesScreen } from './community-invites.js';
import { MembersScreen } from './members-screen.js';
import { createImState, imReducer } from './reducer.js';
import { CreateScreen } from './create-screen.js';
import { Icon, type IconName } from './icons.js';
import { hostNotices } from './host-notices.js';
import { HostNoticeBanner, HostNotificationsScreen } from './host-notifications.js';
import { ControlScreen } from './control-screen.js';
import { InfoScreen } from './info-screen.js';
import { GovernanceScreen } from './governance-screen.js';
import { MediaViewer } from './media-viewer.js';
import {
  animatePage,
  pageIdentity,
  rememberPagePosition,
  restorePagePosition,
  type NavigationIntent,
  type PageEntry,
  type PagePosition,
} from './page-transition.js';
import type {
  ImActionSheetConfig,
  ImAppContextValue,
  ImMediaRequest,
  ImRoute,
  ImSheetConfig,
  ImTab,
  ImUi,
  CapabilityBridge,
} from './nav.js';
import { ImAppContext } from './context.js';
import { ProfileScreen, UserProfileScreen } from './profile-screen.js';
import { SearchScreen, type GlobalSearchView } from './search-screen.js';
import { SelectSheet } from './select-field.js';
import { SettingsPageScreen } from './settings-screen.js';
import { AdminScreen } from './admin-screen.js';
import { canCreateRoom, communityById, totalUnread } from './model.js';
import {
  CommunityOperationsScreen,
  PackageAuditScreen,
  RoomOperationsScreen,
} from './ops/screen.js';
import { SectionNavigation } from './pane-resize.js';
import { EmptyState, TextButton } from './primitives.js';
import { useRecentHistory } from './recent-history.js';
import { useImCommands } from './use-commands.js';
import { useLocalPreferences } from './use-local-preferences.js';
import type { ImBootstrap, ImState } from './types.js';
import {
  CapabilityChatScreen,
  CapabilityInfoScreen,
  InvokeScreen,
  SecretsScreen,
  ToolsScreen,
} from './capability-screens.js';

/** Props the panel passes to the app shell. */
export interface ImAppProps {
  t: Translate;
  /** Community bootstrap supplied by the Host or developer preview. */
  bootstrap?: ImBootstrap | null;
  capability: CapabilityBridge;
  reloadStatus: (signal?: AbortSignal) => Promise<StatusPayload | null>;
  /** Fallback identity when the community payload is absent. */
  me?: Partial<ImState['me']>;
  showGuide?: boolean;
  target?: string;
  onGuideSimulation?: (active: boolean) => void;
}

/** One visible toast. */
interface ToastRow {
  id: number;
  text: string;
  emoji?: string;
}

/** One tab root. */
function tabRoute(tab: ImTab): ImRoute {
  return { name: 'tabs', tab };
}

interface Navigation {
  stack: ImRoute[];
  entry: PageEntry | null;
}

const PAGE_HEADING =
  ':is(h1,h2,h3,h4,h5,h6,[role="heading"])[tabindex="-1"], .dshc-im-header__identity--action';

const SECTIONS = {
  chats: { screen: ChatsScreen, icon: 'chats', label: 'Chats', prompt: 'Select a chat' },
  members: { screen: MembersScreen, icon: 'contacts', label: 'Members', prompt: 'Select a member' },
  favorites: {
    screen: FavoritesScreen,
    icon: 'star',
    label: 'Favorites',
    prompt: 'Select a favorite',
  },
  profile: {
    screen: ProfileScreen,
    icon: 'profile',
    label: 'My profile',
    prompt: 'Select a setting',
  },
} as const;

/** Primary navigation item. */
function TabItem({
  tab,
  label,
  icon,
  active,
  badge,
  onSelect,
}: {
  tab: ImTab;
  label: string;
  icon: IconName;
  active: boolean;
  badge?: number;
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
  config: ImActionSheetConfig;
  t: Translate;
  onClose: () => void;
}): ReactNode {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const descriptionId = useId();
  useLayoutEffect(() => {
    sheetRef.current
      ?.querySelector<HTMLButtonElement>(
        '.dshc-im-sheet__item:enabled:not(.dshc-im-sheet__item--danger), .dshc-im-sheet__cancel',
      )
      ?.focus();
  }, [config]);

  const keepTabInSheet = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Tab') return;
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const boundary = event.shiftKey ? first : last;
    const target = event.shiftKey ? last : first;
    if (target === undefined || (event.target !== boundary && event.target !== event.currentTarget))
      return;
    event.preventDefault();
    target.focus();
  };

  return (
    <div className="dshc-im-backdrop" role="presentation" onClick={onClose}>
      <div
        className="dshc-im-sheet"
        role="dialog"
        aria-label={config.title ?? t('Actions')}
        aria-describedby={config.subtitle === undefined ? undefined : descriptionId}
        ref={sheetRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={keepTabInSheet}
      >
        {config.title === undefined && config.subtitle === undefined ? null : (
          <div className="dshc-im-sheet__header">
            {config.title === undefined ? null : (
              <span className="dshc-im-sheet__title">{config.title}</span>
            )}
            {config.subtitle === undefined ? null : (
              <span id={descriptionId} className="dshc-im-sheet__subtitle">
                {config.subtitle}
              </span>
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
            aria-pressed={item.checked}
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
export function ImApp({
  t,
  bootstrap,
  capability,
  me,
  reloadStatus,
  showGuide = false,
  target,
  onGuideSimulation,
}: ImAppProps): ReactNode {
  const [state, dispatch] = useReducer(imReducer, undefined, () =>
    createImState(bootstrap ?? null, me),
  );
  useLayoutEffect(() => {
    dispatch({ type: 'snapshot', bootstrap: bootstrap ?? null, me });
  }, [bootstrap, me]);
  const [{ stack, entry }, setNavigation] = useState<Navigation>(() => ({
    stack: [tabRoute('chats')],
    entry: null,
  }));
  const root = stack[0]!;
  const tab = root?.name === 'tabs' ? root.tab : 'chats';
  const [folderId, setFolderId] = useState('all');
  const [expandedCommunities, setExpandedCommunities] = useState<readonly string[]>([]);
  const [sheet, setSheet] = useState<ImSheetConfig | null>(null);
  const [toasts, setToasts] = useState<ToastRow[]>([]);
  const [media, setMedia] = useState<ImMediaRequest | null>(null);
  const returnPositions = useRef(new WeakMap<ImRoute, PagePosition>());
  const searchViews = useRef(new WeakMap<ImRoute, GlobalSearchView>());
  useLayoutEffect(() => {
    setSheet(null);
    setMedia(null);
    returnPositions.current = new WeakMap();
    searchViews.current = new WeakMap();
  }, [bootstrap?.me.id]);
  const toastId = useRef(0);
  const route = stack[stack.length - 1]!;
  const notices = useMemo(() => hostNotices(capability), [capability]);
  const [dismissedNotices, setDismissedNotices] = useState<readonly string[]>([]);
  const bannerNotices = notices.filter((notice) => !dismissedNotices.includes(notice.id));
  useEffect(() => {
    // Only a settled result confirms that a dismissed issue has recovered.
    if (
      capability.status.phase === 'loading' ||
      capability.catalog.phase === 'loading' ||
      capability.tools.phase === 'loading'
    )
      return;
    setDismissedNotices((previous) => {
      const active = previous.filter((id) => notices.some((notice) => notice.id === id));
      return active.length === previous.length ? previous : active;
    });
  }, [capability.catalog.phase, capability.status.phase, capability.tools.phase, notices]);
  const atRoot = route.name === 'tabs';
  const recentHistory = useRecentHistory(bootstrap, atRoot && tab === 'chats');
  const { busy, submit, failure, needsReload, checking, retry, dismiss } = useImCommands(
    reloadStatus,
    bootstrap,
    recentHistory.invalidate,
  );
  const section = SECTIONS[tab];
  const SectionScreen = section.screen;
  const contentRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const tabbarRef = useRef<HTMLElement>(null);
  const sheetOrigin = useRef<{ route: ImRoute; trigger: HTMLElement | null } | null>(null);
  // Keep the guide open while a real task it launched is on top of the stack.
  const guideEntry = stack.find((entry) => entry.name === 'onboarding');
  const guideMode = guideEntry && (guideEntry.replay ? 'replay' : 'initial');
  const guide = useGuide(showGuide, target, capability.status, guideMode);
  const simulating =
    route.name === 'onboarding' && (route.page === 'practice' || route.page === 'hosting-demo');
  useLayoutEffect(() => {
    if (!simulating) return;
    onGuideSimulation?.(true);
    return () => onGuideSimulation?.(false);
  }, [onGuideSimulation, simulating]);
  useLocalPreferences(state, bootstrap, simulating);
  const openSheet = useCallback(
    (config: ImSheetConfig, trigger?: HTMLElement) => {
      const content = contentRef.current;
      const active = trigger ?? content?.ownerDocument.activeElement;
      if (active instanceof HTMLElement && content?.contains(active)) {
        sheetOrigin.current = { route, trigger: active };
      } else {
        // A sheet action can replace the sheet with a confirmation.
        sheetOrigin.current ??= { route, trigger: null };
      }
      setSheet(config);
    },
    [route],
  );

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (content === null) return;
    // Inertness is limited to this panel so other DSH surfaces stay available.
    content.inert = sheet !== null;
    const origin = sheetOrigin.current;
    if (sheet !== null || origin === null) return;
    sheetOrigin.current = null;
    const { activeElement, body } = content.ownerDocument;
    if (activeElement !== body && !content.parentElement?.contains(activeElement)) return;
    if (origin.route === route && origin.trigger && content.contains(origin.trigger)) {
      origin.trigger.focus({ preventScroll: true });
    }
    if (origin.route === route && !content.contains(content.ownerDocument.activeElement)) {
      const panel = atRoot ? sectionRef.current : mainRef.current;
      const heading = panel?.querySelector<HTMLElement>(PAGE_HEADING);
      (heading ?? content).focus({ preventScroll: true });
    }
  }, [atRoot, route, sheet]);

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (entry === null || workspace === null) return;
    return animatePage(workspace, [sectionRef.current, mainRef.current], entry);
  }, [entry]);

  const previousEntry = useRef({ entry, guideEntry, route });
  useLayoutEffect(() => {
    const previous = previousEntry.current;
    previousEntry.current = { entry, guideEntry, route };
    if (entry === null || previous.entry === entry || sheet !== null) return;
    const panel = atRoot ? sectionRef.current : mainRef.current;
    if (panel === null) return;
    if (entry.intent === 'back') {
      const position = returnPositions.current.get(route);
      if (position && restorePagePosition(panel, position)) return;
    }
    const activeTab = tabbarRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const closingGuide =
      previous.route.name === 'onboarding' ||
      (previous.guideEntry !== undefined && guideEntry === undefined);
    const guideButton =
      atRoot && closingGuide
        ? panel.querySelector<HTMLElement>(
            'button.dshc-im-guide-focus, .dshc-im-guide-focus button',
          )
        : null;
    const heading = panel.querySelector<HTMLElement>(PAGE_HEADING);
    const preferred = panel.querySelector<HTMLElement>('[data-dshc-im-page-focus]');
    const target =
      (entry.intent === 'reset' ? activeTab : null) ?? guideButton ?? preferred ?? heading ?? panel;
    if (target !== panel.ownerDocument.activeElement) target.focus({ preventScroll: true });
  }, [atRoot, entry, guideEntry, route, sheet]);

  const navigate = useCallback(
    (intent: NavigationIntent, update: (current: ImRoute[]) => ImRoute[]) => {
      setNavigation((current) => {
        const next = update(current.stack);
        if (next === current.stack) return current;
        const destination = next.at(-1)!;
        const origin = current.stack.at(-1)!;
        const samePage = pageIdentity(destination) === pageIdentity(origin);
        const revealRoot =
          destination.name === 'tabs' &&
          origin.name !== 'tabs' &&
          pageIdentity(current.stack[0]!) === pageIdentity(destination);
        return { stack: next, entry: samePage ? current.entry : { intent, revealRoot } };
      });
    },
    [],
  );

  // A lookup can finish after the user has backed out of its screen.
  const push = useCallback(
    (next: ImRoute, fromSection = false) => {
      if (previousEntry.current.route !== route) return;
      const source = fromSection ? root : route;
      const panel = source.name === 'tabs' ? sectionRef.current : mainRef.current;
      if (panel && pageIdentity(source) !== pageIdentity(next)) {
        const active = sheetOrigin.current?.trigger ?? panel.ownerDocument.activeElement;
        returnPositions.current.set(source, rememberPagePosition(panel, active));
      }
      navigate(next.name === 'tabs' ? 'reset' : 'push', (current) => {
        if (current.at(-1) !== route) return current;
        if (next.name === 'tabs') return [next];
        if (pageIdentity(route) === pageIdentity(next)) return [...current.slice(0, -1), next];
        return fromSection ? [root, next] : [...current, next];
      });
    },
    [navigate, root, route],
  );
  const back = useCallback(() => {
    navigate('back', (current) => (current.length > 1 ? current.slice(0, -1) : current));
  }, [navigate]);
  const exitGuide = useCallback<ImUi['exitGuide']>(
    (destination) => {
      if (guideEntry === undefined) return;
      navigate(destination === undefined ? 'back' : 'replace', (current) => {
        if (current.at(-1) !== route) return current;
        const outside = current.slice(0, current.indexOf(guideEntry));
        return destination === undefined ? outside : [...outside, destination];
      });
    },
    [guideEntry, navigate, route],
  );
  const reset = useCallback(
    (nextTab: ImTab) => {
      navigate('reset', (current) => {
        const active = current.at(-1);
        return active?.name === 'tabs' && active.tab === nextTab ? current : [tabRoute(nextTab)];
      });
    },
    [navigate],
  );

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

  const makeUi = useCallback(
    (open: ImUi['push']): ImUi => ({
      push: open,
      replace: (next) =>
        navigate('replace', (current) =>
          current.at(-1) === route ? [...current.slice(0, -1), next] : current,
        ),
      back,
      exitGuide,
      reset,
      sheet: openSheet,
      toast,
      openMedia: setMedia,
      compose: (communityId) => {
        const community = communityId === undefined ? undefined : communityById(state, communityId);
        if (
          (communityId !== undefined && community === undefined) ||
          !canCreateRoom(state, community)
        )
          return;
        const items = [
          { kind: 'group', icon: 'users', label: t('New group') },
          { kind: 'channel', icon: 'channel', label: t('New channel') },
          ...(community === undefined
            ? [{ kind: 'community', icon: 'community', label: t('New community') } as const]
            : []),
        ] as const;
        openSheet({
          title: t('Create'),
          items: items.map(({ kind, icon, label }) => ({
            id: kind,
            icon,
            label,
            onSelect: () => open({ name: 'create', kind, communityId }),
          })),
        });
      },
      setFolder: setFolderId,
      toggleCommunity,
    }),
    [back, exitGuide, navigate, reset, route, state, t, toast, toggleCommunity, openSheet],
  );
  const ui = useMemo(() => makeUi(push), [makeUi, push]);
  const sectionUi = useMemo(() => makeUi((next) => push(next, true)), [makeUi, push]);

  // Opening a conversation clears its unread counter (capability channels have
  // no local chat row and are skipped here).
  useEffect(() => {
    if (route.name !== 'chat') return;
    if (route.chatId.startsWith('cap:')) return;
    if (bootstrap?.features) return;
    dispatch({ type: 'read', chatId: route.chatId });
  }, [bootstrap?.features, route]);

  // Escape unwinds the focused panel's topmost overlay, then its navigation stack.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (media !== null) setMedia(null);
    else if (sheet !== null) setSheet(null);
    else if (stack.length > 1) back();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const contextValue: ImAppContextValue = useMemo(
    () => ({
      t,
      state,
      dispatch: dispatch as (action: ImAction) => void,
      commands: { busy: busy || needsReload || checking, submit },
      bootstrap,
      recentHistory,
      ui,
      capability,
      guide,
      tab,
      route,
      folderId,
      expandedCommunities,
    }),
    [
      t,
      state,
      busy,
      needsReload,
      checking,
      bootstrap,
      recentHistory,
      submit,
      ui,
      capability,
      guide,
      tab,
      route,
      folderId,
      expandedCommunities,
    ],
  );

  const unread = totalUnread(state);
  const discoveryError =
    failure?.code && Object.hasOwn(DISCOVERY_ERRORS, failure.code)
      ? DISCOVERY_ERRORS[failure.code as ImDiscoveryErrorCode][1]
      : undefined;
  const screen = ((): ReactNode => {
    if (route.name === 'onboarding' && guide) {
      return (
        <OnboardingScreen
          page={route.page}
          step={route.step}
          guide={guide}
          reloadStatus={reloadStatus}
        />
      );
    }
    if (route.name === 'chat') {
      if (route.chatId.startsWith('cap:')) {
        return <CapabilityChatScreen chatId={route.chatId} />;
      }
      return (
        <ChatScreen key={route.chatId} chatId={route.chatId} highlightMessageId={route.messageId} />
      );
    }
    if (route.name === 'info') {
      if (route.chatId.startsWith('cap:')) {
        return <CapabilityInfoScreen chatId={route.chatId} tab={route.tab} />;
      }
      return <InfoScreen chatId={route.chatId} tab={route.tab} />;
    }
    if (route.name === 'governance') {
      return (
        <GovernanceScreen key={route.chatId} chatId={route.chatId} reloadStatus={reloadStatus} />
      );
    }
    if (route.name === 'user') return <UserProfileScreen userId={route.userId} />;
    if (route.name === 'notifications') return <HostNotificationsScreen notices={notices} />;
    if (route.name === 'community') return <CommunityScreen communityId={route.communityId} />;
    if (route.name === 'community-members')
      return <CommunityMembersScreen communityId={route.communityId} />;
    if (route.name === 'community-notifications')
      return <CommunityNotificationsScreen communityId={route.communityId} />;
    if (route.name === 'discovery') return <DiscoveryScreen />;
    if (route.name === 'discovery-address')
      return <DiscoveryAddressScreen mode={route.mode} initialAddress={route.address} />;
    if (route.name === 'discovery-site') return <DiscoverySiteScreen origin={route.origin} />;
    if (route.name === 'discovery-sources') return <DiscoverySourcesScreen />;
    if (route.name === 'community-accounts')
      return <CommunityAccountsScreen initialOrigin={route.origin} />;
    if (route.name === 'community-invites')
      return <CommunityInvitesScreen communityId={route.communityId} />;
    if (route.name === 'community-preview')
      return <CommunityPreviewScreen previewId={route.previewId} />;
    if (route.name === 'archived') return <ArchivedScreen />;
    if (route.name === 'search') {
      if (route.mode === 'chat' && route.chatId !== undefined) {
        return (
          <ChatSearchScreen
            chatId={route.chatId}
            onJump={(messageId) => {
              navigate('replace', (current) => {
                if (current.at(-1) !== route) return current;
                const previous = current.at(-2);
                const replaceChat = previous?.name === 'chat' && previous.chatId === route.chatId;
                return [
                  ...current.slice(0, replaceChat ? -2 : -1),
                  { name: 'chat', chatId: route.chatId ?? '', messageId },
                ];
              });
            }}
          />
        );
      }
      return (
        <SearchScreen
          mode="global"
          filter={route.filter}
          initialView={searchViews.current.get(route)}
          onViewChange={(view) => searchViews.current.set(route, view)}
        />
      );
    }
    if (route.name === 'settings')
      return (
        <SettingsPageScreen
          page={route.page}
          origin={route.page === 'edit-profile' ? route.origin : undefined}
        />
      );
    if (route.name === 'create')
      return (
        <CreateScreen kind={route.kind} folderId={route.folderId} communityId={route.communityId} />
      );
    if (route.name === 'community-operations') {
      return <CommunityOperationsScreen communityId={route.communityId} />;
    }
    if (route.name === 'package-audit') return <PackageAuditScreen packageId={route.packageId} />;
    if (route.name === 'operations') return <RoomOperationsScreen chatId={route.chatId} />;
    if (route.name === 'tools') return <ToolsScreen />;
    if (route.name === 'control') return <ControlScreen />;
    if (route.name === 'invoke') return <InvokeScreen />;
    if (route.name === 'admin') return <AdminScreen route={route} />;
    if (route.name === 'secrets') return <SecretsScreen />;
    return <EmptyState icon={section.icon} title={t(section.prompt)} />;
  })();

  return (
    <ImAppContext.Provider value={contextValue}>
      <div
        className="dshc-im-app"
        onKeyDown={onKeyDown}
        data-wallpaper={state.settings.wallpaper}
        data-corners={state.settings.corners}
        style={{ ['--dshc-im-text-scale' as string]: `${state.settings.textSize / 100}` }}
      >
        <div className="dshc-im-content" ref={contentRef} tabIndex={-1}>
          {route.name !== 'notifications' && bannerNotices.length > 0 ? (
            <HostNoticeBanner
              notices={bannerNotices}
              onOpen={() => push({ name: 'notifications' })}
              onDismiss={() => {
                setDismissedNotices(notices.map((notice) => notice.id));
                contentRef.current?.focus({ preventScroll: true });
              }}
            />
          ) : null}
          <div className="dshc-im-shell" data-section-root={atRoot}>
            <div className="dshc-im-stage">
              {needsReload || failure !== null ? (
                <div className="dshc-im-command-feedback" role="alert">
                  <span>
                    {needsReload
                      ? t('Change saved. Reload community data to see the result.')
                      : t(
                          discoveryError ?? failure?.message ?? 'Request failed',
                          failure?.details as Record<string, string | number> | undefined,
                        )}
                  </span>
                  {needsReload || checking ? (
                    <TextButton
                      label={t(checking ? 'Check operation' : 'Reload community')}
                      disabled={busy}
                      onClick={() => void retry()}
                    />
                  ) : (
                    <TextButton label={t('Dismiss')} onClick={dismiss} />
                  )}
                </div>
              ) : null}
              <div className="dshc-im-workspace" ref={workspaceRef}>
                <SectionNavigation label={t('Resize section navigation')}>
                  <div
                    className="dshc-im-page dshc-im-page--section"
                    ref={sectionRef}
                    tabIndex={-1}
                  >
                    <ImAppContext.Provider value={{ ...contextValue, ui: sectionUi }}>
                      <SectionScreen routes={stack} />
                    </ImAppContext.Provider>
                  </div>
                </SectionNavigation>
                <div className="dshc-im-main">
                  <div className="dshc-im-page dshc-im-page--main" ref={mainRef} tabIndex={-1}>
                    {screen}
                  </div>
                </div>
              </div>
            </div>
            <nav className="dshc-im-tabbar" ref={tabbarRef} aria-label={t('Main navigation')}>
              {(['chats', 'members', 'favorites', 'profile'] as const).map((id) => (
                <TabItem
                  key={id}
                  tab={id}
                  icon={SECTIONS[id].icon}
                  label={t(SECTIONS[id].label)}
                  active={tab === id}
                  badge={id === 'chats' ? unread : undefined}
                  onSelect={reset}
                />
              ))}
            </nav>
          </div>
        </div>
        {sheet === null ? null : 'kind' in sheet ? (
          <SelectSheet config={sheet} t={t} onClose={() => setSheet(null)} />
        ) : (
          <SheetHost config={sheet} t={t} onClose={() => setSheet(null)} />
        )}
        <ToastHost toasts={toasts} />
        {media === null ? null : <MediaViewer request={media} onClose={() => setMedia(null)} />}
      </div>
    </ImAppContext.Provider>
  );
}
