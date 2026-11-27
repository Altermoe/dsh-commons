import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import {
  addressHost,
  communitySiteOrigin,
  DISCOVERY_ERRORS,
  discoveryCards,
  httpsAddress,
} from './discovery.js';
import type { ImDiscoveryCard } from './discovery.js';
import { DeviceVerification } from './community-accounts.js';
import { Hero } from './info/shared.js';
import {
  EmptyState,
  IconButton,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextButton,
  TextField,
} from './primitives.js';

function useOpenCommunityPreview() {
  const { commands, ui } = useImApp();
  return async (url: string, fromDirectory: boolean) => {
    const receipt = await commands.submit({
      action: 'im.discovery.preview-community',
      url,
      fromDirectory,
    });
    if (receipt?.id === undefined) return;
    const route = { name: 'community-preview', previewId: receipt.id } as const;
    if (fromDirectory) ui.push(route);
    else ui.replace(route);
  };
}

function DiscoveryCard({ card, onOpen }: { card: ImDiscoveryCard; onOpen: () => void }): ReactNode {
  const { commands } = useImApp();
  const host = addressHost(card.url);
  const title = card.recommendations.find((entry) => entry.title !== undefined)?.title ?? host;
  return (
    <article className="dshc-im-discovery-card">
      <ListRow
        icon="community"
        title={title}
        subtitle={host}
        chevron
        disabled={commands.busy}
        onClick={onOpen}
      />
      <ul className="dshc-im-discovery-attribution">
        {card.recommendations.map((entry, index) => (
          <li key={`${entry.sourceUrl}:${entry.url}:${index}`}>
            <strong>{entry.sourceTitle}</strong>
            {entry.title !== undefined && entry.title !== title ? <span>{entry.title}</span> : null}
            {entry.note === undefined ? null : <span>{entry.note}</span>}
            {entry.tags === undefined || entry.tags.length === 0 ? null : (
              <span className="dshc-im-discovery-tags">
                {entry.tags.map((tag) => `#${tag}`).join(' · ')}
              </span>
            )}
          </li>
        ))}
      </ul>
    </article>
  );
}

export function DiscoveryScreen(): ReactNode {
  const { t, state, ui } = useImApp();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const openCommunity = useOpenCommunityPreview();
  const discovery = state.discovery;
  const openSources = () => ui.push({ name: 'discovery-sources' });
  const sourceUrl = discovery?.sources.some(({ url }) => url === source) === true ? source : '';
  const cards = discovery === undefined ? [] : discoveryCards(discovery, sourceUrl, query);
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Discover & join')}
          onBack={ui.back}
          actions={
            discovery && (
              <IconButton icon="settings" label={t('Community sources')} onClick={openSources} />
            )
          }
        />
      }
    >
      {discovery === undefined ? (
        <EmptyState
          icon="community"
          title={t('Community discovery is unavailable')}
          text={t(
            'Check the Host connection and turn on “Enable community discovery and chats” in Plugin settings.',
          )}
          action={
            <TextButton
              label={t('Plugin settings')}
              onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
            />
          }
        />
      ) : (
        <div className="dshc-im-pane">
          <Section>
            <ListRow
              icon="link"
              title={t('Paste an invitation link')}
              chevron
              onClick={() => ui.push({ name: 'discovery-address', mode: 'link' })}
            />
            <ListRow
              icon="search"
              title={t('Browse by domain')}
              chevron
              onClick={() => ui.push({ name: 'discovery-address', mode: 'site' })}
            />
            {state.features ? (
              <ListRow
                icon="profile"
                title={t('Community accounts')}
                chevron
                onClick={() => ui.push({ name: 'community-accounts' })}
              />
            ) : null}
          </Section>
          {discovery.sources.length === 0 ? (
            <EmptyState
              icon="community"
              title={t('No community sources yet')}
              action={<PrimaryButton label={t('Add a community source')} onClick={openSources} />}
            />
          ) : (
            <>
              <TextField label={t('Search by name or tag')} value={query} onChange={setQuery} />
              <SelectField
                label={t('Filter by source')}
                value={sourceUrl}
                onChange={setSource}
                options={[
                  { id: '', title: t('All sources') },
                  ...discovery.sources.map(({ url, title }) => ({
                    id: url,
                    title: `${title} · ${addressHost(url)}`,
                  })),
                ]}
              />
              <div className="dshc-im-discovery-results">
                {discovery.sources
                  .filter((entry) => entry.error !== undefined)
                  .map((entry) => (
                    <ListRow
                      key={entry.url}
                      icon="warning"
                      tone="warn"
                      title={entry.title}
                      subtitle={t(
                        entry.cacheExpired
                          ? 'Source cache expired'
                          : 'Showing cached recommendations',
                      )}
                      chevron
                      onClick={openSources}
                    />
                  ))}
                {cards.length === 0 ? (
                  <EmptyState icon="search" title={t('No matching communities')} />
                ) : (
                  cards.map((card) => (
                    <DiscoveryCard
                      key={card.url}
                      card={card}
                      onOpen={() => void openCommunity(card.url, true)}
                    />
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Screen>
  );
}

function SiteSignIn({ origin }: { origin: string }): ReactNode {
  const { t, commands, state } = useImApp();
  const verification = state.discovery?.accounts?.find(
    (entry) => entry.origin === origin,
  )?.verification;
  const disabled = commands.busy || !!verification || state.discovery?.canSignIn === false;
  const signIn = (mode: 'existing' | 'create') =>
    void commands.submit({ action: 'im.discovery.sign-in', origin, mode });
  return (
    <Section title={t('Account on {site}', { site: addressHost(origin) })}>
      <ListRow
        icon="profile"
        title={t('Sign in to an existing account')}
        chevron
        disabled={disabled}
        onClick={() => signIn('existing')}
      />
      <ListRow
        icon="add-user"
        title={t('Create a site account')}
        chevron
        disabled={disabled}
        onClick={() => signIn('create')}
      />
      <p className="dshc-im-guide__hint">
        {t(
          'A passkey uses your device’s fingerprint, face or screen-lock code to verify your identity.',
        )}
      </p>
      <DeviceVerification origin={origin} />
    </Section>
  );
}

export function DiscoveryAddressScreen({
  mode,
  initialAddress,
}: {
  mode: 'link' | 'site';
  initialAddress?: string;
}): ReactNode {
  const { t, commands, ui } = useImApp();
  const [address, setAddress] = useState(initialAddress ?? '');
  const browse = mode === 'site';
  const origin = browse ? communitySiteOrigin(address) : httpsAddress(address)?.href;
  const validAddress = typeof origin === 'string';
  const openCommunity = useOpenCommunityPreview();
  const find = async () => {
    if (!validAddress) return;
    if (browse) {
      const receipt = await commands.submit({
        action: 'im.discovery.browse-site',
        address: origin,
      });
      if (receipt?.id !== undefined) ui.replace({ name: 'discovery-site', origin: receipt.id });
    } else {
      await openCommunity(origin, false);
    }
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={t(browse ? 'Browse by domain' : 'Paste an invitation link')}
          onBack={ui.back}
        />
      }
    >
      <div className="dshc-im-pane">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void find();
          }}
        >
          <TextField
            label={t(browse ? 'Community service domain' : 'Community or invitation link')}
            value={address}
            onChange={setAddress}
            placeholder={browse ? 'community.example.org' : 'https://…'}
            hint={
              address.trim() !== '' && !validAddress
                ? t(browse ? 'Enter a domain or HTTPS site address.' : 'Enter a valid HTTPS link.')
                : undefined
            }
            maxLength={2_048}
          />
          <div className="dshc-im-pad">
            <PrimaryButton
              type="submit"
              label={t(browse ? 'Browse communities' : 'Preview community')}
              disabled={!validAddress || commands.busy}
            />
          </div>
        </form>
      </div>
    </Screen>
  );
}

export function DiscoverySiteScreen({ origin }: { origin: string }): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const site = state.discovery?.site;
  const openCommunity = useOpenCommunityPreview();
  const host = addressHost(origin);
  return (
    <Screen
      header={<ScreenHeader title={t('Public communities')} subtitle={host} onBack={ui.back} />}
    >
      {site?.origin !== origin ? null : (
        <div className="dshc-im-pane">
          <Section>
            {site.communities.length === 0 ? (
              <p className="dshc-im-emptyinline">{t('No publicly listed communities')}</p>
            ) : (
              site.communities.map(({ url, title }) => (
                <ListRow
                  key={url}
                  icon="community"
                  title={title ?? host}
                  subtitle={host}
                  chevron
                  disabled={commands.busy}
                  onClick={() => void openCommunity(url, true)}
                />
              ))
            )}
          </Section>
          {site.signedIn ? (
            <div className="dshc-im-pad">
              <TextButton
                label={t('View my communities')}
                onClick={() => {
                  ui.setFolder('all');
                  ui.reset('chats');
                }}
              />
              <TextButton
                label={t('Manage signed-in devices')}
                onClick={() => ui.push({ name: 'community-accounts', origin })}
              />
            </div>
          ) : (
            <SiteSignIn origin={origin} />
          )}
        </div>
      )}
    </Screen>
  );
}

export function CommunityPreviewScreen({ previewId }: { previewId: string }): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const preview = state.discovery?.communityPreview;
  const header = <ScreenHeader title={t('Community preview')} onBack={ui.back} />;
  if (preview?.id !== previewId) {
    return (
      <Screen header={header}>
        <EmptyState icon="community" title={t('Community preview is unavailable.')} />
      </Screen>
    );
  }
  const openCommunity = (communityId: string) => ui.replace({ name: 'community', communityId });
  const join = async () => {
    const receipt = await commands.submit({ action: 'im.discovery.join', previewId });
    if (receipt?.id !== undefined) {
      openCommunity(receipt.id);
      ui.toast(t('Joined the community'));
    }
  };
  const { card, origin, issue, joinedCommunityId, signedIn } = preview;
  let action: ReactNode = null;
  if (joinedCommunityId !== undefined) {
    action = (
      <div className="dshc-im-pad">
        <PrimaryButton
          label={t('Open community')}
          onClick={() => openCommunity(joinedCommunityId)}
        />
      </div>
    );
  } else if (signedIn && issue === undefined) {
    action = (
      <div className="dshc-im-pad">
        <PrimaryButton
          label={t('Confirm join')}
          disabled={commands.busy}
          onClick={() => void join()}
        />
      </div>
    );
  } else if (!signedIn && issue === undefined) {
    action = <SiteSignIn origin={origin} />;
  }

  return (
    <Screen header={header}>
      <div className="dshc-im-pane">
        {card === undefined ? null : (
          <>
            <Hero
              name={card.title}
              title={card.title}
              meta={addressHost(origin)}
              description={card.description}
            />
            <Section>
              <ListRow
                icon="eye"
                title={t(card.listed ? 'Publicly listed' : 'Only discoverable by link')}
              />
              <ListRow
                icon={card.joinMode === 'invite' ? 'lock' : 'add-user'}
                title={t(card.joinMode === 'invite' ? 'Invitation required' : 'Open to join')}
              />
            </Section>
          </>
        )}
        {issue === undefined ? null : (
          <p className="dshc-im-discovery-error" role="status">
            {t(DISCOVERY_ERRORS[issue][1])}
          </p>
        )}
        {signedIn && (
          <div className="dshc-im-pad">
            <TextButton
              label={t('Manage signed-in devices')}
              onClick={() => ui.push({ name: 'community-accounts', origin })}
            />
          </div>
        )}
        {action}
      </div>
    </Screen>
  );
}
