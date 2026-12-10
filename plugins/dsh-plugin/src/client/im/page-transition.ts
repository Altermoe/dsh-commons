import type { ImRoute } from './nav.js';

export type NavigationIntent = 'push' | 'back' | 'replace' | 'reset';

export interface PageEntry {
  intent: NavigationIntent;
  revealRoot: boolean;
}

/** Parameters such as a message anchor can change within the same page. */
export function pageIdentity(route: ImRoute): string {
  const { name } = route;
  switch (name) {
    case 'tabs':
      return JSON.stringify([name, route.tab]);
    case 'onboarding':
      return JSON.stringify([name, route.page, route.step, route.replay]);
    case 'chat':
    case 'info':
    case 'governance':
    case 'operations':
      return JSON.stringify([name, route.chatId]);
    case 'user':
      return JSON.stringify([name, route.userId]);
    case 'community':
    case 'community-members':
    case 'community-notifications':
    case 'community-operations':
    case 'community-invites':
      return JSON.stringify([name, route.communityId]);
    case 'discovery-address':
      return JSON.stringify([name, route.mode]);
    case 'discovery-site':
    case 'community-accounts':
      return JSON.stringify([name, route.origin]);
    case 'community-preview':
      return JSON.stringify([name, route.previewId]);
    case 'search':
      return JSON.stringify([name, route.mode, route.chatId]);
    case 'settings':
      return JSON.stringify([name, route.page, route.page === 'edit-profile' && route.origin]);
    case 'create':
      return JSON.stringify([name, route.kind, route.folderId, route.communityId]);
    case 'package-audit':
      return JSON.stringify([name, route.packageId]);
    case 'admin': {
      const selected = typeof route.selected === 'object' ? route.selected.id : route.selected;
      return JSON.stringify([name, route.tab, selected, route.edit]);
    }
    default:
      return name;
  }
}

const SCROLL_AREA = '.dshc-im-screen__scroll';
const TRIGGER = 'button, a[href], input, select, textarea, [role="button"]';

export interface PagePosition {
  scrollTop: number | undefined;
  trigger: HTMLElement | null;
  label: string | null;
}

function triggerLabel(element: HTMLElement): string | null {
  return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? null;
}

export function rememberPagePosition(
  page: HTMLElement,
  active: Element | null | undefined,
): PagePosition {
  const trigger = active instanceof HTMLElement && page.contains(active) ? active : null;
  return {
    scrollTop: page.querySelector(SCROLL_AREA)?.scrollTop,
    trigger,
    label: trigger && triggerLabel(trigger),
  };
}

export function restorePagePosition(
  page: HTMLElement,
  { trigger, label, scrollTop }: PagePosition,
): boolean {
  const scroll = page.querySelector(SCROLL_AREA);
  if (scroll !== null && scrollTop !== undefined) scroll.scrollTop = scrollTop;
  let target = trigger;
  if (target !== null && !page.contains(target)) {
    // Detail pages may remount. Restore a recreated control only if it is unique.
    const matches = [...page.querySelectorAll<HTMLElement>(TRIGGER)].filter(
      (candidate) => candidate.tagName === trigger?.tagName && triggerLabel(candidate) === label,
    );
    target = label && matches.length === 1 ? matches[0]! : null;
  }
  target?.focus({ preventScroll: true });
  return target !== null && target === page.ownerDocument.activeElement;
}

export function animatePage(
  workspace: HTMLElement,
  pages: ReadonlyArray<HTMLElement | null>,
  { intent, revealRoot }: PageEntry,
): (() => void) | undefined {
  workspace.dataset.pageEnter = intent;
  workspace.toggleAttribute('data-page-reveal-root', revealRoot);
  const animations = pages.flatMap((page) => page?.getAnimations() ?? []);
  const clear = () => {
    delete workspace.dataset.pageEnter;
    workspace.removeAttribute('data-page-reveal-root');
  };
  if (animations.length === 0) {
    clear();
    return;
  }
  let active = true;
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (active) clear();
  });
  return () => {
    active = false;
    clear();
    // Resolve the removed CSS animation before another navigation can set it again.
    for (const page of pages) page?.getAnimations();
  };
}
