import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { PrimaryButton, Section, TextField } from '../primitives.js';
import { InfoNote, SettingsFooter, SettingsPageShell } from './shared.js';

/** Edit the public profile fields in the current client. */
export function EditProfilePage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [name, setName] = useState(state.me.name);
  const [username, setUsername] = useState(state.me.username);
  const [bio, setBio] = useState(state.me.bio);
  const trimmedName = name.trim();
  const save = (): void => {
    if (trimmedName === '') return;
    dispatch({
      type: 'set-profile',
      draft: {
        name: trimmedName,
        username: username.trim().replace(/^@/, ''),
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
