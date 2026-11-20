/**
 * Settings root page and sub-page dispatcher.
 *
 * The root is a drill-in from the profile tab: a profile card plus grouped rows
 * for account, preferences, Commons and about. `SettingsPageScreen` dispatches
 * to the page components; the `commons` page is handled by the shell before it
 * gets here (it renders the root-owned capability settings).
 * @module
 */

import type { ReactNode } from 'react';
import type { SettingsPageProps } from './contracts.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { ImSettingsPage } from './nav.js';
import { Avatar, EmptyState, ListRow, Screen, ScreenHeader, Section } from './primitives.js';
import {
  AboutPage,
  AppearancePage,
  DataPage,
  FoldersPage,
  StickersPage,
} from './settings/content-pages.js';
import {
  DevicesPage,
  LanguagePage,
  NotificationsPage,
  PrivacyPage,
} from './settings/account-pages.js';
import { EditProfilePage } from './settings/edit-profile.js';
import { InfoNote } from './settings/shared.js';

/** Settings root page. */
export function SettingsScreen(): ReactNode {
  const { t, state, ui } = useImApp();
  const me = state.me;
  const open =
    (page: ImSettingsPage): (() => void) =>
    () =>
      ui.push({ name: 'settings', page });
  return (
    <Screen header={<ScreenHeader title={t('Settings')} onBack={() => ui.back()} />}>
      <div className="dshc-im-settingsme">
        <button type="button" className="dshc-im-profilecard" onClick={open('edit-profile')}>
          <Avatar name={me.name} color={me.color} size="xl" />
          <span className="dshc-im-profilecard__body">
            <span className="dshc-im-profilecard__name">{me.name}</span>
            <span className="dshc-im-profilecard__meta">{`@${me.username}`}</span>
            {me.phone === '' ? null : <span className="dshc-im-profilecard__meta">{me.phone}</span>}
          </span>
          <span className="dshc-im-row__chevron" aria-hidden="true">
            <Icon name="chevron-right" size={18} />
          </span>
        </button>
      </div>
      <Section title={t('Account')}>
        <ListRow
          icon="edit"
          tone="accent"
          title={t('Edit profile')}
          subtitle={t('Name, username and avatar')}
          chevron
          onClick={open('edit-profile')}
        />
        <ListRow
          icon="devices"
          tone="success"
          title={t('Devices')}
          subtitle={t('This DSH session')}
          chevron
          onClick={open('devices')}
        />
      </Section>
      <Section title={t('Preferences')}>
        <ListRow
          icon="bell"
          tone="warn"
          title={t('Notifications and sounds')}
          chevron
          onClick={open('notifications')}
        />
        <ListRow
          icon="lock"
          tone="idle"
          title={t('Privacy and security')}
          chevron
          onClick={open('privacy')}
        />
        <ListRow
          icon="data"
          tone="neutral"
          title={t('Data and storage')}
          chevron
          onClick={open('data')}
        />
        <ListRow
          icon="palette"
          tone="accent"
          title={t('Appearance')}
          chevron
          onClick={open('appearance')}
        />
        <ListRow
          icon="folder"
          tone="warn"
          title={t('Chat folders')}
          chevron
          onClick={open('folders')}
        />
        <ListRow
          icon="language"
          tone="success"
          title={t('Language')}
          chevron
          onClick={open('language')}
        />
        <ListRow
          icon="sticker"
          tone="idle"
          title={t('Stickers and emoji')}
          chevron
          onClick={open('stickers')}
        />
      </Section>
      <Section title={t('Commons')}>
        <ListRow
          icon="sparkle"
          tone="accent"
          title={t('Commons')}
          subtitle={t('Capability channels, tools and administration')}
          chevron
          onClick={open('commons')}
        />
      </Section>
      <Section title={t('About')}>
        <ListRow
          icon="info"
          tone="neutral"
          title={t('About')}
          subtitle={t('Version, protocol and license')}
          chevron
          onClick={open('about')}
        />
      </Section>
      <InfoNote>{t('Settings are local to this client in the MVP.')}</InfoNote>
    </Screen>
  );
}

/** One settings sub-page. */
export function SettingsPageScreen({ page }: SettingsPageProps): ReactNode {
  const { t, ui } = useImApp();
  switch (page) {
    case 'edit-profile':
      return <EditProfilePage />;
    case 'notifications':
      return <NotificationsPage />;
    case 'privacy':
      return <PrivacyPage />;
    case 'data':
      return <DataPage />;
    case 'appearance':
      return <AppearancePage />;
    case 'folders':
      return <FoldersPage />;
    case 'devices':
      return <DevicesPage />;
    case 'language':
      return <LanguagePage />;
    case 'stickers':
      return <StickersPage />;
    case 'about':
      return <AboutPage />;
    default:
      return (
        <Screen header={<ScreenHeader title={t('Settings')} onBack={() => ui.back()} />}>
          <EmptyState icon="warning" title={t('This settings page is unavailable.')} text={page} />
        </Screen>
      );
  }
}
