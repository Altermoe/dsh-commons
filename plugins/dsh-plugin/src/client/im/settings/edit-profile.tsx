/**
 * Edit-profile settings page.
 *
 * The signed-in account is community state (`state.me`), so edits go through the
 * reducer's `set-profile` action; the page keeps a local draft while the form is
 * open and leaves its own screen with `ui.back` after saving.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Avatar, PrimaryButton, Section, StatLine, TextField } from '../primitives.js';
import { AvatarColorPicker, InfoNote, SettingsFooter, SettingsPageShell } from './shared.js';

/** Editable profile fields with the shared avatar colour palette. */
export function EditProfilePage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [name, setName] = useState(state.me.name);
  const [username, setUsername] = useState(state.me.username);
  const [bio, setBio] = useState(state.me.bio);
  const [color, setColor] = useState(state.me.color);
  const trimmedName = name.trim();
  const save = (): void => {
    if (trimmedName === '') return;
    dispatch({
      type: 'set-profile',
      draft: {
        name: trimmedName,
        username: username.trim().replace(/^@/, ''),
        bio: bio.trim(),
        color,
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
      <div className="dshc-im-avatarpreview">
        <Avatar name={trimmedName === '' ? state.me.name : trimmedName} color={color} size="hero" />
        <span className="dshc-im-avatarpreview__hint">{t('Pick an avatar colour')}</span>
      </div>
      <Section title={t('Avatar colour')}>
        <AvatarColorPicker value={color} onChange={setColor} label={t('Avatar colour')} />
      </Section>
      <Section title={t('Public profile')}>
        <TextField
          label={t('Name')}
          value={name}
          onChange={setName}
          placeholder={t('Name')}
          maxLength={64}
        />
        <TextField
          label={t('Username')}
          value={username}
          onChange={setUsername}
          placeholder={t('Username')}
          hint={t('Letters, digits and underscores.')}
          maxLength={32}
        />
        <TextField
          label={t('Bio')}
          value={bio}
          onChange={setBio}
          placeholder={t('Bio')}
          multiline
          maxLength={160}
        />
      </Section>
      <Section title={t('Account')}>
        <StatLine
          label={t('Phone')}
          value={state.me.phone === '' ? t('not configured') : state.me.phone}
        />
      </Section>
      <InfoNote>{t('This community client keeps profile edits in memory for the MVP.')}</InfoNote>
    </SettingsPageShell>
  );
}
