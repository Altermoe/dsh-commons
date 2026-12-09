import type { ReactNode } from 'react';
import type { SettingsPageProps } from './contracts.js';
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
import { AccountPage, AvatarEditorPage, PasskeysPage } from './settings/account.js';
import { CommunityAccountsScreen } from './community-accounts.js';
import { useImApp } from './context.js';
import { EmptyState } from './primitives.js';
import { SettingsPageShell } from './settings/shared.js';
import { PluginSettingsForm } from '../components/plugin-settings.js';

/** One settings sub-page. */
export function SettingsPageScreen({ page, origin }: SettingsPageProps): ReactNode {
  const { t, state, bootstrap } = useImApp();
  if (page === 'plugin')
    return (
      <SettingsPageShell title={t('Plugin settings')}>
        <PluginSettingsForm t={t} />
      </SettingsPageShell>
    );
  if (!bootstrap && page !== 'about' && page !== 'language') {
    return (
      <SettingsPageShell title={t('Settings')}>
        <EmptyState
          icon="community"
          title={t('This Host does not provide community services yet.')}
        />
      </SettingsPageShell>
    );
  }
  if (state.features && ['avatar', 'privacy', 'data', 'stickers'].includes(page)) return null;
  if (state.features && ['account', 'passkeys', 'devices'].includes(page))
    return <CommunityAccountsScreen />;
  switch (page) {
    case 'account':
      return <AccountPage />;
    case 'avatar':
      return <AvatarEditorPage />;
    case 'passkeys':
      return <PasskeysPage />;
    case 'edit-profile':
      return <EditProfilePage origin={origin} />;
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
  }
}
