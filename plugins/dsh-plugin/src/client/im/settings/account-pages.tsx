/**
 * Account-side settings pages: notifications, privacy, devices and language.
 *
 * Notification toggles and appearance preferences persist through the reducer's
 * `set-setting` action (in-memory for the MVP). Privacy visibility switches are
 * display-only local state, because the community model has no visibility
 * fields yet; blocked users and the current session do come from shared state
 * and the capability bridge.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { userById } from '../model.js';
import { ListRow, PrimaryButton, Section, StatLine, TextButton, ToggleRow } from '../primitives.js';
import { InfoNote, SettingsPageShell } from './shared.js';

/** Settings keys that hold a plain boolean. */
type BooleanSettingKey =
  | 'privateNotifications'
  | 'groupNotifications'
  | 'channelNotifications'
  | 'inAppPreview'
  | 'inAppSounds'
  | 'saveToGallery';

/** Row model of one notification toggle. */
interface NotificationRow {
  key: BooleanSettingKey;
  title: string;
  subtitle?: string;
}

/** Notification and sound preferences. */
export function NotificationsPage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const setBoolean = (key: BooleanSettingKey, value: boolean): void => {
    dispatch({ type: 'set-setting', key, value });
  };
  const rows: NotificationRow[] = [
    {
      key: 'privateNotifications',
      title: t('Private chats'),
      subtitle: t('Messages from people you talk to directly'),
    },
    {
      key: 'groupNotifications',
      title: t('Groups'),
      subtitle: t('Mentions and replies in groups'),
    },
    {
      key: 'channelNotifications',
      title: t('Channels'),
      subtitle: t('New posts in channels you follow'),
    },
  ];
  return (
    <SettingsPageShell title={t('Notifications and sounds')}>
      <Section title={t('Notifications')}>
        {rows.map((row) => (
          <ToggleRow
            key={row.key}
            title={row.title}
            subtitle={row.subtitle}
            checked={state.settings[row.key]}
            onChange={(next) => setBoolean(row.key, next)}
          />
        ))}
      </Section>
      <Section title={t('In-app')}>
        <ToggleRow
          title={t('Message preview')}
          subtitle={t('Show message text in the chat list')}
          checked={state.settings.inAppPreview}
          onChange={(next) => setBoolean('inAppPreview', next)}
        />
        <ToggleRow
          title={t('Sounds')}
          subtitle={t('Play a sound for incoming messages')}
          checked={state.settings.inAppSounds}
          onChange={(next) => setBoolean('inAppSounds', next)}
        />
      </Section>
      <Section title={t('Advanced')}>
        <ListRow
          icon="bell"
          tone="warn"
          title={t('Exceptions')}
          subtitle={t('Per-chat notification overrides')}
          chevron
          onClick={() => ui.toast(t('Using the default notification rules for every chat.'))}
        />
        <ListRow
          icon="clock"
          tone="idle"
          title={t('Mute duration')}
          subtitle={t('How long a muted chat stays silent')}
          right={t('8 hours')}
          onClick={() => ui.toast(t('Mute duration is fixed in the MVP.'))}
        />
      </Section>
      <InfoNote>{t('Notification preferences are local to this client in the MVP.')}</InfoNote>
    </SettingsPageShell>
  );
}

/** Privacy visibility switches plus the blocked-user list and current session. */
export function PrivacyPage(): ReactNode {
  const { t, state, dispatch, ui, capability } = useImApp();
  const [lastSeen, setLastSeen] = useState(true);
  const [profilePhoto, setProfilePhoto] = useState(true);
  const [phone, setPhone] = useState(false);
  const [groupInvites, setGroupInvites] = useState(true);
  const [readReceipts, setReadReceipts] = useState(true);
  const blocked = state.blockedUsers
    .map((userId) => userById(state, userId))
    .filter((user): user is NonNullable<typeof user> => user !== undefined);
  const status = capability.status.data;
  const node = status?.node;
  return (
    <SettingsPageShell title={t('Privacy and security')}>
      <Section title={t('Who can see my information')}>
        <ToggleRow
          title={t('Last seen')}
          subtitle={t('Share your last visit time with contacts')}
          checked={lastSeen}
          onChange={setLastSeen}
        />
        <ToggleRow
          title={t('Profile photo')}
          subtitle={t('Show your avatar to other users')}
          checked={profilePhoto}
          onChange={setProfilePhoto}
        />
        <ToggleRow
          title={t('Phone number')}
          subtitle={t('Let contacts discover you by phone')}
          checked={phone}
          onChange={setPhone}
        />
        <ToggleRow
          title={t('Group invites')}
          subtitle={t('Allow members to add you to groups')}
          checked={groupInvites}
          onChange={setGroupInvites}
        />
        <ToggleRow
          title={t('Read receipts')}
          subtitle={t('Send delivery and read marks')}
          checked={readReceipts}
          onChange={setReadReceipts}
        />
      </Section>
      <Section title={t('Blocked users')}>
        {blocked.length === 0 ? (
          <p className="dshc-im-note">{t('No blocked users.')}</p>
        ) : (
          blocked.map((user) => (
            <ListRow
              key={user.id}
              icon="lock"
              tone="error"
              title={user.name}
              subtitle={user.username === undefined ? user.id : `@${user.username}`}
              right={
                <TextButton
                  label={t('Unblock')}
                  onClick={() => {
                    dispatch({ type: 'block-user', userId: user.id, blocked: false });
                    ui.toast(t('{name} unblocked', { name: user.name }));
                  }}
                />
              }
            />
          ))
        )}
      </Section>
      <Section title={t('Active sessions')}>
        <ListRow
          icon="devices"
          tone="accent"
          title={t('This DSH session')}
          subtitle={capability.sessionId ?? t('No session attached')}
          right={t('Current')}
        />
        <StatLine label={t('Node')} value={node?.alias ?? t('not configured')} />
        <StatLine label={t('Node id')} value={status?.identity?.nodeId ?? t('not configured')} />
      </Section>
      <InfoNote>
        {t(
          'Visibility switches are display-only in the MVP; only blocked users are kept in state.',
        )}
      </InfoNote>
    </SettingsPageShell>
  );
}

/** Devices page: the single DSH session known to this panel. */
export function DevicesPage(): ReactNode {
  const { t, capability } = useImApp();
  const status = capability.status.data;
  const node = status?.node;
  const identity = status?.identity?.nodeId;
  return (
    <SettingsPageShell title={t('Devices')}>
      <Section title={t('This session')}>
        <ListRow
          icon="devices"
          tone="success"
          title={t('This DSH session')}
          subtitle={capability.sessionId ?? t('No session attached')}
          right={t('Current')}
        />
        <StatLine label={t('Node')} value={node?.alias ?? t('not configured')} />
        <StatLine label={t('Node id')} value={identity ?? t('not configured')} />
        <StatLine label={t('Subject')} value={status?.subject ?? t('not configured')} />
        <StatLine label={t('Endpoint')} value={node?.endpoint ?? t('not configured')} />
        <StatLine label={t('Version')} value={status?.version ?? t('not configured')} />
      </Section>
      <div className="dshc-im-pad">
        <PrimaryButton label={t('Refresh')} onClick={() => capability.refresh()} />
      </div>
      <InfoNote>
        {t('The MVP shows the current DSH session only; other devices are not tracked.')}
      </InfoNote>
    </SettingsPageShell>
  );
}

/** Language page: display-only, the DSH host owns the active locale. */
export function LanguagePage(): ReactNode {
  const { t } = useImApp();
  const chinese = t('Contacts') !== 'Contacts';
  return (
    <SettingsPageShell title={t('Language')}>
      <Section title={t('Display language')}>
        <ListRow
          icon="language"
          tone="accent"
          title={t('English')}
          subtitle={t('English interface')}
          right={chinese ? undefined : <Icon name="check" size={18} />}
        />
        <ListRow
          icon="language"
          tone="success"
          title={t('Simplified Chinese')}
          subtitle={t('Chinese interface')}
          right={chinese ? <Icon name="check" size={18} /> : undefined}
        />
      </Section>
      <InfoNote>
        {t('The messenger follows the DSH host language and does not switch it itself.')}
      </InfoNote>
    </SettingsPageShell>
  );
}
