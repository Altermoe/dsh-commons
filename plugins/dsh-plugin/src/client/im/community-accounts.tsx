import { useEffect, useState, type ReactNode } from 'react';
import { copyText } from './chat/context-menu.js';
import { useImApp } from './context.js';
import { CommunityAvatarEditor } from './community-avatar.js';
import { addressHost } from './discovery.js';
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextButton,
  TextField,
} from './primitives.js';

export function DeviceVerification({ origin }: { origin: string }): ReactNode {
  const { t, state } = useImApp();
  const account = state.discovery?.accounts?.find((entry) => entry.origin === origin);
  const flow = account?.verification;
  if (!flow && !account?.issue) return null;
  return (
    <div className="dshc-im-pad">
      {account?.issue ? (
        <p className="dshc-im-discovery-error" role="alert">
          {t(
            account.issue === 'IM_AUTH_EXPIRED'
              ? 'The verification code expired. Start verification again in this panel.'
              : account.issue,
          )}
        </p>
      ) : null}
      {flow ? (
        <div role="status">
          <p>
            {t(
              'Open the verification page you started for {site}. Check the address before entering this code.',
              { site: addressHost(origin) },
            )}
          </p>
          <strong>{flow.code}</strong>
          <p>
            <a href={flow.uri} target="_blank" rel="noreferrer noopener">
              {t('Open site verification')}
            </a>
          </p>
        </div>
      ) : null}
    </div>
  );
}

type Session = { id: string; label: string; createdAt: string; current: boolean };
type Passkey = { id: string; createdAt: string };

export function CommunityAccountsScreen({
  initialOrigin,
}: { initialOrigin?: string } = {}): ReactNode {
  const { t, state, commands, ui, guide } = useImApp();
  const accounts = state.discovery?.accounts ?? [];
  const [selected, select] = useState(initialOrigin ?? '');
  const [sessions, setSessions] = useState<Session[]>();
  const [passkeys, setPasskeys] = useState<Passkey[]>();
  const [codes, setCodes] = useState<string[]>([]);
  const [addresses, setAddresses] = useState('');
  const [name, setName] = useState('');
  const account = accounts.find((entry) => entry.origin === selected) ?? accounts[0];
  const origin = account?.origin;
  const signedIn = account?.signedIn === true;
  const operator = account?.operator === true;
  useEffect(() => {
    setSessions(undefined);
    setPasskeys(undefined);
    setCodes([]);
    setName(account?.name ?? '');
  }, [account?.name, origin, signedIn]);

  const refreshDetails = async (action: 'im.account.sessions' | 'im.account.credentials') => {
    if (!origin) return;
    const receipt = await commands.submit({ action, origin });
    if (!receipt) return;
    if (action === 'im.account.sessions') setSessions(receipt.data as Session[]);
    else setPasskeys(receipt.data as Passkey[]);
  };

  const start = (mode: 'existing' | 'create' | 'operate' | 'add-passkey' | 'recover') => {
    if (origin) void commands.submit({ action: 'im.discovery.sign-in', origin, mode });
  };

  const importSites = async () => {
    const lines = addresses
      .split(/\r?\n/g)
      .map((value) => value.trim())
      .filter(Boolean);
    const receipt = await commands.submit({ action: 'im.discovery.import-sites', sites: lines });
    if (receipt) ui.toast(t('Community site addresses imported'));
  };

  return (
    <Screen header={<ScreenHeader title={t('Community accounts')} onBack={ui.back} />}>
      <div className="dshc-im-pane">
        {origin ? (
          <>
            <SelectField
              label={t('Community site')}
              value={origin}
              onChange={select}
              options={accounts.map((entry) => ({
                id: entry.origin,
                title: addressHost(entry.origin),
              }))}
            />
            <DeviceVerification origin={origin} />
            {signedIn ? (
              <>
                <Section title={t('Profile on {site}', { site: addressHost(origin) })}>
                  {account.accountId ? (
                    <ListRow
                      icon="copy"
                      title={t('Community account ID')}
                      subtitle={account.accountId}
                      onClick={() =>
                        void copyText(account.accountId ?? '').then(() => ui.toast(t('Copied')))
                      }
                    />
                  ) : null}
                  <TextField
                    label={t('Display name')}
                    value={name}
                    onChange={setName}
                    maxLength={120}
                  />
                  <PrimaryButton
                    label={t('Save profile')}
                    disabled={commands.busy || !name.trim() || account.name === name.trim()}
                    onClick={() =>
                      void commands.submit({
                        action: 'im.account.profile',
                        origin,
                        displayName: name.trim(),
                      })
                    }
                  />
                  <CommunityAvatarEditor key={origin} origin={origin} current={account.avatarUrl} />
                </Section>
                <ServicePackages origin={origin} />
                <Section title={t('Passkeys')}>
                  {guide && (
                    <ListRow
                      icon="info"
                      title={t('Passkeys and one-time recovery codes')}
                      chevron
                      onClick={() => ui.push({ name: 'onboarding', page: 'passkeys' })}
                    />
                  )}
                  {operator ? (
                    <>
                      <ListRow
                        icon="key"
                        title={t('Add a passkey')}
                        disabled={commands.busy || !!account.verification}
                        onClick={() => start('add-passkey')}
                      />
                      <ListRow
                        icon="lock"
                        title={t('Replace recovery codes')}
                        disabled={commands.busy}
                        onClick={() =>
                          void commands
                            .submit({ action: 'im.account.recovery-codes', origin })
                            .then((receipt) => {
                              if (receipt) setCodes((receipt.data as { codes: string[] }).codes);
                            })
                        }
                      />
                      {codes.length > 0 ? (
                        <div className="dshc-im-pad">
                          <p>
                            {t('Save these recovery codes offline. Each code can be used once.')}
                          </p>
                          <pre>{codes.join('\n')}</pre>
                          <TextButton
                            label={t('Copy recovery codes')}
                            onClick={() => void copyText(codes.join('\n'))}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <ListRow
                      icon="lock"
                      title={t('Verify for community operations')}
                      disabled={commands.busy || !!account.verification}
                      onClick={() => start('operate')}
                    />
                  )}
                  <ListRow
                    icon="key"
                    title={t('Registered passkeys')}
                    disabled={commands.busy}
                    onClick={() => void refreshDetails('im.account.credentials')}
                  />
                  {passkeys?.map((item) => (
                    <ListRow
                      key={item.id}
                      icon="key"
                      title={new Date(item.createdAt).toLocaleString()}
                      right={
                        operator && passkeys.length > 1 ? (
                          <TextButton
                            label={t('Remove')}
                            disabled={commands.busy}
                            onClick={() =>
                              void commands
                                .submit({
                                  action: 'im.account.remove-passkey',
                                  origin,
                                  credentialId: item.id,
                                })
                                .then((receipt) => {
                                  if (receipt)
                                    setPasskeys((previous) =>
                                      previous?.filter((entry) => entry.id !== item.id),
                                    );
                                })
                            }
                          />
                        ) : undefined
                      }
                    />
                  ))}
                </Section>
                <Section title={t('Devices')}>
                  <ListRow
                    icon="devices"
                    title={t('Show signed-in devices')}
                    disabled={commands.busy}
                    onClick={() => void refreshDetails('im.account.sessions')}
                  />
                  {sessions?.map((item) => (
                    <ListRow
                      key={item.id}
                      icon="devices"
                      title={item.label}
                      subtitle={
                        item.current ? t('Current') : new Date(item.createdAt).toLocaleString()
                      }
                      right={
                        <TextButton
                          label={t(item.current ? 'Sign out' : 'Revoke')}
                          disabled={commands.busy}
                          onClick={() =>
                            void commands
                              .submit({
                                action: 'im.account.revoke',
                                origin,
                                sessionId: item.id,
                              })
                              .then((receipt) => {
                                if (receipt)
                                  setSessions((previous) =>
                                    previous?.filter((entry) => entry.id !== item.id),
                                  );
                              })
                          }
                        />
                      }
                    />
                  ))}
                </Section>
              </>
            ) : (
              <Section>
                <ListRow
                  icon="profile"
                  title={t('Sign in to an existing account')}
                  onClick={() => start('existing')}
                  disabled={commands.busy || !!account?.verification}
                />
                <ListRow
                  icon="add-user"
                  title={t('Create a site account')}
                  onClick={() => start('create')}
                  disabled={commands.busy || !!account?.verification}
                />
                <ListRow
                  icon="key"
                  title={t('Recover passkey')}
                  onClick={() => start('recover')}
                  disabled={commands.busy || !!account?.verification}
                />
              </Section>
            )}
          </>
        ) : (
          <EmptyState icon="community" title={t('No community sites yet')} />
        )}
        <Section title={t('Community site addresses')}>
          <ListRow
            icon="search"
            title={t('Browse by domain')}
            onClick={() => ui.push({ name: 'discovery-address', mode: 'site' })}
            chevron
          />
          <TextField
            label={t('One site address per line')}
            value={addresses}
            onChange={setAddresses}
            multiline
            maxLength={8192}
          />
          <TextButton
            label={t('Import site addresses')}
            disabled={commands.busy || !addresses.trim()}
            onClick={() => void importSites()}
          />
          <TextButton
            label={t('Export site addresses')}
            disabled={commands.busy || accounts.length === 0}
            onClick={() =>
              void commands.submit({ action: 'im.discovery.export-sites' }).then((receipt) => {
                if (receipt) setAddresses((receipt.data as { sites: string[] }).sites.join('\n'));
              })
            }
          />
        </Section>
      </div>
    </Screen>
  );
}

function ServicePackages({ origin }: { origin: string }): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const packages =
    state.servicePackages?.filter((pack) => pack.site === origin && pack.owner) ?? [];
  const [selected, select] = useState('');
  const [target, setTarget] = useState('');
  const pack = packages.find((entry) => entry.id === selected) ?? packages[0];
  if (!pack) return null;
  return (
    <Section title={t('Service packages')}>
      <SelectField
        label={t('Service package')}
        value={pack.id}
        onChange={select}
        options={packages.map((entry) => ({ id: entry.id, title: entry.title }))}
      />
      <TextField
        label={t('Community account ID')}
        value={target}
        onChange={setTarget}
        maxLength={36}
      />
      <PrimaryButton
        label={t('Delegate operations for seven days')}
        disabled={!pack.operator || commands.busy || target.trim().length !== 36}
        onClick={() =>
          void commands.submit({
            action: 'im.package.delegate',
            packageId: pack.id,
            accountId: target.trim(),
            scopes: ['create', 'communities', 'rooms'],
            expiresAt: new Date(Date.now() + 604_800_000).toISOString(),
          })
        }
      />
      <TextButton
        label={t('Revoke delegation')}
        disabled={!pack.operator || commands.busy || target.trim().length !== 36}
        onClick={() =>
          void commands.submit({
            action: 'im.package.revoke',
            packageId: pack.id,
            accountId: target.trim(),
          })
        }
      />
      {pack.operator ? (
        <ListRow
          icon="info"
          title={t('Operations audit')}
          chevron
          onClick={() => ui.push({ name: 'package-audit', packageId: pack.id })}
        />
      ) : null}
    </Section>
  );
}
