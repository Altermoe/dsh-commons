/**
 * DSH Commons browser half.
 *
 * Built by `scripts/build-client.mjs` into `client.js`, which registers this
 * module with the page through `window.__ModuleLoader__.load`. The factory gets
 * React from the browser module table and returns an ordinary Cordis plugin
 * (`inject` + `apply`); every other dependency is inlined by the bundle.
 *
 * The panel reaches the Host half only through relative `api/dsh-commons/*`
 * routes on the page's own origin. It never contacts a Commons node directly,
 * never receives the node private key, and never reads back the admin token
 * value: the token form posts a value once and afterwards reads only the
 * configured/writable state.
 * @module
 */
import type { ReactNode } from 'react';
import { CommonsHeaderAction } from './components/header-action.js';
import { CommonsPanel, type CommonsPanelProps } from './components/panel.js';
import { PluginSettingsForm } from './components/plugin-settings.js';
import { PANEL_CSS } from './styles.js';
import type { Translate } from './types.js';
import { ACTION_ID, NS, TAB_ID, TAB_KIND } from './constants.js';
import type { PluginContext } from './context.js';
import { ZH } from './locale.js';

/** Services this plugin waits for before touching any registry. */
export const inject = ['slots'];

interface CommonsTabProps extends Omit<CommonsPanelProps, 'target'> {
  useTabInfo?: () => { tab: { navigation?: { params?: unknown } } } | undefined;
}

function useNoTabInfo(): undefined {
  return undefined;
}

/** Forward the sidebar opener's node alias to the panel and reset on navigation to another node. */
function CommonsTab({ t, sessionId, useTabInfo = useNoTabInfo }: CommonsTabProps): ReactNode {
  const params = useTabInfo()?.tab.navigation?.params;
  const target =
    params !== null &&
    typeof params === 'object' &&
    'target' in params &&
    typeof params.target === 'string' &&
    params.target !== ''
      ? params.target
      : undefined;
  return <CommonsPanel key={target} t={t} sessionId={sessionId} target={target} />;
}

function BundleSettings({ t }: { t: Translate }): ReactNode {
  return (
    <div className="dshc-root dshc-im-settings-slot" style={{ height: 'auto' }}>
      <style dangerouslySetInnerHTML={{ __html: PANEL_CSS }} />
      <PluginSettingsForm t={t} />
    </div>
  );
}

/** Register the bundle settings independently of sidebar availability. */
export function apply(ctx: PluginContext): void {
  ctx.inject(['locale'], (shared) => {
    const t = shared.locale.bind(NS);
    // English source keys need no entries; the Chinese dictionary carries translations.
    shared.effect(() => shared.locale.register(NS, 'en', {}), 'dsh-commons: english dictionary');
    shared.effect(() => shared.locale.register(NS, 'zh', ZH), 'dsh-commons: chinese dictionary');
    shared.effect(
      () =>
        shared.slots.inject('plugins.bundle.config', () =>
          shared.slots.register(
            { name: 'plugins.bundle.config', key: TAB_ID, locale: NS },
            BundleSettings,
          ),
        ),
      'dsh-commons: bundle settings',
    );
    shared.inject(['sidebarRightTabs', 'sidebarRight'], (scoped) => {
      // Stage one: the tab type. Pages open by kind and are offered on the guide page.
      scoped.effect(
        () =>
          scoped.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            priority: 'extension',
            title: () => t('Commons'),
            guide: [
              {
                id: 'commons',
                order: 30,
                title: () => t('Commons'),
                description: () =>
                  t('Discover, enable and invoke Commons capabilities for this session.'),
              },
            ],
          }),
        'dsh-commons: tab type',
      );
      // Stage two: the tab body, dispatched by the definition's id.
      scoped.effect(
        () =>
          scoped.slots.inject('sidebar.right.pane.tab', () =>
            scoped.slots.register(
              { name: 'sidebar.right.pane.tab', key: TAB_ID, locale: NS },
              CommonsTab,
            ),
          ),
        'dsh-commons: panel body',
      );
      // Session-header shortcut. openTab acts on the on-screen session and throws
      // when the column has nothing to act on, so a click fails in the console
      // instead of breaking the header.
      const openCommons = (): void => {
        try {
          scoped.sidebarRight.openTab(TAB_KIND);
        } catch (error) {
          console.warn('dsh-commons: could not open the Commons tab', error);
        }
      };
      scoped.effect(
        () =>
          scoped.slots.inject('conversation.session.header.actions', () =>
            scoped.slots.register(
              {
                name: 'conversation.session.header.actions',
                id: ACTION_ID,
                order: 50,
                label: () => t('Commons'),
                locale: NS,
                inject: () => ({ openCommons }),
              },
              CommonsHeaderAction,
            ),
          ),
        'dsh-commons: header action',
      );
    });
  });
}
