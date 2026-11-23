import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { ChipTabs, ListRow, PrimaryButton, Section, SelectField } from '../primitives.js';
import { InfoNote, SettingsFooter, SettingsPageShell } from './shared.js';

/** Account settings entry points. */
export function AccountPage(): ReactNode {
  const { t, ui } = useImApp();
  return (
    <SettingsPageShell title={t('Account')}>
      <Section>
        <ListRow
          icon="image"
          title={t('Profile photo')}
          subtitle={t('Choose and crop a photo')}
          chevron
          onClick={() => ui.push({ name: 'settings', page: 'avatar' })}
        />
        <ListRow
          icon="key"
          title={t('Passkeys')}
          subtitle={t('Create or recover a passkey')}
          chevron
          onClick={() => ui.push({ name: 'settings', page: 'passkeys' })}
        />
      </Section>
    </SettingsPageShell>
  );
}

/** Crop example that uses an illustration and keeps edits in the preview. */
export function AvatarEditorPage(): ReactNode {
  const { t } = useImApp();
  const [zoom, setZoom] = useState(100);
  return (
    <SettingsPageShell
      title={t('Profile photo')}
      footer={
        <SettingsFooter>
          <PrimaryButton label={t('Save photo')} disabled />
        </SettingsFooter>
      }
    >
      <InfoNote>
        {t(
          'Try cropping the sample image. Choosing and saving a photo are unavailable in this example.',
        )}
      </InfoNote>
      <Section title={t('Crop preview')}>
        <div className="dshc-im-avatar-editor">
          <div
            className="dshc-im-avatar-editor__preview"
            role="img"
            aria-label={t('Sample avatar crop')}
          >
            <span
              className="dshc-im-avatar-editor__image"
              style={{ transform: `scale(${zoom / 100})` }}
            >
              <Icon name="profile" size={72} />
            </span>
          </div>
          <PrimaryButton label={t('Choose photo')} disabled />
        </div>
        <label className="dshc-im-range">
          <span className="dshc-im-range__row">
            <span>{t('Zoom')}</span>
            <span className="dshc-im-range__value">{zoom}%</span>
          </span>
          <input
            type="range"
            className="dshc-im-range__input"
            aria-label={t('Zoom')}
            min={100}
            max={200}
            value={zoom}
            onChange={(event) => setZoom(event.currentTarget.valueAsNumber)}
          />
        </label>
      </Section>
    </SettingsPageShell>
  );
}

/** Example of selecting a passkey provider and starting a setup or recovery flow. */
export function PasskeysPage(): ReactNode {
  const { t } = useImApp();
  const [flow, setFlow] = useState<'create' | 'recover'>('create');
  const [provider, setProvider] = useState('authenticator');
  const create = flow === 'create';
  const providers = [
    { id: 'authenticator', title: t('Authenticator') },
    { id: 'chrome', title: t('Chrome Password Manager') },
    { id: 'edge', title: t('Edge Password Manager') },
  ];
  return (
    <SettingsPageShell
      title={t('Passkeys')}
      footer={
        <SettingsFooter>
          <PrimaryButton label={t(create ? 'Create passkey' : 'Recover passkey')} disabled />
        </SettingsFooter>
      }
    >
      <InfoNote>
        {t('Passkeys are used to sign in. Creation and recovery are shown here as an example.')}
      </InfoNote>
      <Section>
        <div className="dshc-im-chiprow">
          <ChipTabs
            label={t('Passkey setup')}
            value={flow}
            options={[
              { value: 'create', label: t('Set up') },
              { value: 'recover', label: t('Recover') },
            ]}
            onChange={setFlow}
          />
        </div>
        <InfoNote>
          {t(
            create
              ? 'Choose where to save your new passkey. Then confirm the request on your device.'
              : 'Choose the provider where you saved your passkey and confirm your identity to use it again.',
          )}
        </InfoNote>
        <SelectField
          label={t(create ? 'Save passkey to' : 'Use a passkey from')}
          options={providers}
          value={provider}
          onChange={setProvider}
        />
      </Section>
    </SettingsPageShell>
  );
}
