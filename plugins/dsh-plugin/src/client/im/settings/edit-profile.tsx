import * as Tabs from '@radix-ui/react-tabs';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CommunityAvatarEditor } from '../community-avatar.js';
import { useImApp } from '../context.js';
import { addressHost } from '../discovery.js';
import { Icon } from '../icons.js';
import {
  Avatar,
  EmptyState,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextField,
} from '../primitives.js';
import { InfoNote, SettingsFooter, SettingsPageShell } from './shared.js';

/** Edit the profile fields available from the current Host. */
export function EditProfilePage({ origin }: { origin?: string }): ReactNode {
  const { state } = useImApp();
  return state.features ? <SiteProfiles key={origin} initialOrigin={origin} /> : <LocalProfile />;
}

function ProfilePreview({
  name,
  avatarUrl,
  color,
  detail,
  bio,
}: {
  name: string;
  avatarUrl?: string;
  color: string;
  detail?: string;
  bio?: string;
}): ReactNode {
  return (
    <div className="dshc-im-editprofile__preview">
      <div className="dshc-im-editprofile__identity">
        <Avatar name={name} src={avatarUrl} color={color} size="lg" />
        <div className="dshc-im-profilecard__identity">
          <h3 className="dshc-im-profilecard__name">{name}</h3>
          {detail ? <span className="dshc-im-profilecard__meta">{detail}</span> : null}
        </div>
      </div>
      {bio ? <p className="dshc-im-profilecard__bio">{bio}</p> : null}
    </div>
  );
}

function SiteProfiles({ initialOrigin }: { initialOrigin?: string }): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const [tab, setTab] = useState(initialOrigin ? 'community' : 'main');
  const communityTab = useRef<HTMLButtonElement>(null);
  const [selectedOrigin, setSelectedOrigin] = useState(initialOrigin);
  const [drafts, setDrafts] = useState(() => new Map<string, string>());
  // Match the primary identity in the Host projection.
  const accounts = (state.discovery?.accounts ?? [])
    .filter(({ signedIn }) => signedIn)
    .sort((left, right) => left.origin.localeCompare(right.origin));
  const primary = accounts[0];
  const account = accounts.find(({ origin }) => origin === selectedOrigin) ?? primary;
  const draftKey = JSON.stringify([account?.origin, account?.accountId]);
  const name = drafts.get(draftKey) ?? account?.name ?? '';
  const displayName = name.trim();
  const canSave =
    account !== undefined && displayName !== '' && displayName !== account.name && !commands.busy;
  const saveName = async (): Promise<void> => {
    if (!account || !canSave) return;
    const receipt = await commands.submit({
      action: 'im.account.profile',
      origin: account.origin,
      displayName,
    });
    if (!receipt) return;
    setDrafts((current) => {
      if (current.get(draftKey) !== name) return current;
      const updated = new Map(current);
      updated.delete(draftKey);
      return updated;
    });
    ui.toast(t('Profile updated'));
  };
  const signIn = (
    <EmptyState
      icon="profile"
      title={t('No signed-in community sites')}
      text={t('Sign in to a community site to edit your profile there.')}
      action={
        <PrimaryButton
          label={t('Community accounts')}
          onClick={() => ui.push({ name: 'settings', page: 'account' })}
        />
      }
    />
  );

  return (
    <Tabs.Root value={tab} onValueChange={setTab} className="dshc-im-editprofile">
      <Screen
        header={
          <>
            <ScreenHeader
              title={t('Edit profile')}
              onBack={ui.back}
              actions={
                tab === 'community' && account ? (
                  <PrimaryButton
                    label={t('Save')}
                    disabled={!canSave}
                    onClick={() => void saveName()}
                  />
                ) : undefined
              }
            />
            <Tabs.List className="dshc-im-editprofile__tabs" aria-label={t('Profile type')}>
              <Tabs.Trigger value="main" className="dshc-im-editprofile__tab">
                {t('Main profile')}
              </Tabs.Trigger>
              <Tabs.Trigger
                value="community"
                className="dshc-im-editprofile__tab"
                ref={communityTab}
              >
                {t('Community profiles')}
              </Tabs.Trigger>
            </Tabs.List>
          </>
        }
      >
        <Tabs.Content value="main">
          {primary ? (
            <div className="dshc-im-pane dshc-im-settings-pane">
              <ProfilePreview
                name={state.me.name}
                avatarUrl={state.me.avatarUrl}
                color={state.me.color}
                detail={t('Profile from {site}', { site: addressHost(primary.origin) })}
              />
              <Section>
                <ListRow
                  icon="profile"
                  title={t('Edit community profile')}
                  chevron
                  onClick={() => {
                    setSelectedOrigin(primary.origin);
                    setTab('community');
                    communityTab.current?.focus();
                  }}
                />
              </Section>
            </div>
          ) : (
            signIn
          )}
        </Tabs.Content>
        <Tabs.Content value="community">
          {account ? (
            <div className="dshc-im-pane dshc-im-settings-pane">
              <SelectField
                label={t('Community site')}
                hideLabel
                dialogTitle={t('Choose a community site')}
                searchPlaceholder={t('Search community sites')}
                value={account.origin}
                onChange={setSelectedOrigin}
                options={accounts.map(({ origin }) => ({
                  id: origin,
                  title: addressHost(origin),
                  icon: (
                    <span className="dshc-im-row__tile">
                      <Icon name="community" size={17} />
                    </span>
                  ),
                }))}
              />
              <ProfilePreview
                name={displayName || account.name || addressHost(account.origin)}
                avatarUrl={account.avatarUrl}
                color={state.me.color}
              />
              <Section>
                <TextField
                  label={t('Display name')}
                  value={name}
                  hint={t('Used in communities on this site.')}
                  maxLength={120}
                  onChange={(next) => setDrafts((current) => new Map(current).set(draftKey, next))}
                />
                <CommunityAvatarEditor
                  key={draftKey}
                  origin={account.origin}
                  current={account.avatarUrl}
                />
              </Section>
            </div>
          ) : (
            signIn
          )}
        </Tabs.Content>
      </Screen>
    </Tabs.Root>
  );
}

function LocalProfile(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [name, setName] = useState(state.me.name);
  const [username, setUsername] = useState(state.me.username);
  const [bio, setBio] = useState(state.me.bio);
  const trimmedName = name.trim();
  const trimmedUsername = username.trim().replace(/^@/, '');
  const save = (): void => {
    if (trimmedName === '') return;
    dispatch({
      type: 'set-profile',
      draft: {
        name: trimmedName,
        username: trimmedUsername,
        bio: bio.trim(),
      },
    });
    ui.toast(t('Profile updated'));
    ui.back();
  };
  return (
    <SettingsPageShell
      title={t('Edit profile')}
      footer={
        <SettingsFooter>
          <PrimaryButton label={t('Save')} disabled={trimmedName === ''} onClick={save} />
        </SettingsFooter>
      }
    >
      <ProfilePreview
        name={trimmedName || state.me.name}
        avatarUrl={state.me.avatarUrl}
        color={state.me.color}
        detail={trimmedUsername ? `@${trimmedUsername}` : undefined}
        bio={bio.trim()}
      />
      <Section title={t('Public profile')}>
        <TextField label={t('Name')} value={name} onChange={setName} maxLength={64} />
        <TextField
          label={t('Username')}
          value={username}
          onChange={setUsername}
          hint={t('Letters, digits and underscores.')}
          maxLength={32}
        />
        <TextField label={t('Bio')} value={bio} onChange={setBio} multiline maxLength={160} />
      </Section>
      <InfoNote>{t('This community client keeps profile edits in memory for the MVP.')}</InfoNote>
    </SettingsPageShell>
  );
}
