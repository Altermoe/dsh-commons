import { useState } from 'react';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import { addressHost, DISCOVERY_ERRORS, httpsAddress } from './discovery.js';
import type { ImDiscoverySource } from './discovery.js';
import {
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
  TextField,
} from './primitives.js';

function SourceTime({ at }: { at: string }): ReactNode {
  return <time dateTime={at}>{new Date(at).toLocaleString()}</time>;
}

function SubscribedSource({ source }: { source: ImDiscoverySource }): ReactNode {
  const { t, commands } = useImApp();
  const refresh = () =>
    void commands.submit({ action: 'im.discovery.refresh-source', url: source.url });
  const remove = () =>
    void commands.submit({ action: 'im.discovery.remove-source', url: source.url });
  return (
    <article className="dshc-im-discovery-card">
      <ListRow icon="data" title={source.title} subtitle={addressHost(source.url)} />
      <div className="dshc-im-discovery-source-status">
        <span>
          {t('Last successful refresh')} <SourceTime at={source.lastSuccessAt} />
        </span>
        {source.error === undefined ? null : (
          <>
            <span className="dshc-im-discovery-error" role="status">
              {t(DISCOVERY_ERRORS[source.error][1])}
            </span>
            {source.cacheExpired ? (
              <span>{t('Source cache expired')}</span>
            ) : source.cacheExpiresAt === undefined ? null : (
              <span>
                {t('Cached until')} <SourceTime at={source.cacheExpiresAt} />
              </span>
            )}
          </>
        )}
      </div>
      <p className="dshc-im-guide__hint">
        {t('Removing a source clears its recommendations. You stay in communities you joined.')}
      </p>
      <div className="dshc-im-discovery-actions">
        <TextButton
          label={t(source.error === undefined ? 'Refresh' : 'Retry')}
          disabled={commands.busy}
          onClick={refresh}
        />
        <TextButton
          label={t('Remove source')}
          tone="danger"
          disabled={commands.busy}
          onClick={remove}
        />
      </div>
    </article>
  );
}

export function DiscoverySourcesScreen(): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const [address, setAddress] = useState('');
  const [previewedUrl, setPreviewedUrl] = useState<string>();
  const normalized = httpsAddress(address)?.href;
  const discovery = state.discovery;
  const sourcePreview = discovery?.sourcePreview;
  const preview =
    sourcePreview?.url === normalized && previewedUrl === normalized ? sourcePreview : undefined;
  const alreadySubscribed = discovery?.sources.some(({ url }) => normalized === url) === true;
  const previewSource = async (url: string) => {
    setPreviewedUrl(undefined);
    const receipt = await commands.submit({ action: 'im.discovery.preview-source', url });
    setPreviewedUrl(receipt?.id);
  };
  const subscribe = async (url: string) => {
    const receipt = await commands.submit({ action: 'im.discovery.subscribe', url });
    if (receipt !== null)
      setAddress((current) => (httpsAddress(current)?.href === url ? '' : current));
  };

  return (
    <Screen header={<ScreenHeader title={t('Community sources')} onBack={ui.back} />}>
      {discovery === undefined ? null : (
        <div className="dshc-im-pane">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (normalized !== undefined) void previewSource(normalized);
            }}
          >
            {discovery.sources.length === 0 && (
              <p className="dshc-im-guide__hint">
                {t('An index is a list of communities collected by someone else.')}
              </p>
            )}
            <TextField
              label={t('Community index URL')}
              value={address}
              onChange={setAddress}
              placeholder="https://…"
              maxLength={2_048}
              hint={
                address.trim() !== '' && normalized === undefined
                  ? t('Enter a valid HTTPS link.')
                  : undefined
              }
            />
            <div className="dshc-im-pad">
              <PrimaryButton
                type="submit"
                label={t('Preview source')}
                disabled={commands.busy || normalized === undefined || alreadySubscribed}
              />
            </div>
          </form>
          {alreadySubscribed ? (
            <p className="dshc-im-emptyinline" role="status">
              {t('You already subscribe to this source.')}
            </p>
          ) : null}
          {preview === undefined || alreadySubscribed ? null : (
            <Section title={t('Source preview')}>
              <ListRow icon="data" title={preview.title} subtitle={addressHost(preview.url)} />
              <p className="dshc-im-emptyinline">
                {t('{count} valid entries', { count: preview.entryCount })}
              </p>
              <div className="dshc-im-pad">
                <PrimaryButton
                  label={t('Subscribe')}
                  disabled={commands.busy}
                  onClick={() => void subscribe(preview.url)}
                />
              </div>
            </Section>
          )}
          {discovery.sources.length === 0 ? null : (
            <div className="dshc-im-discovery-results">
              {discovery.sources.map((source) => (
                <SubscribedSource key={source.url} source={source} />
              ))}
            </div>
          )}
          {discovery.recommendedSources.length === 0 ? null : (
            <Section title={t('Recommended sources')}>
              {discovery.recommendedSources.map(({ url, title }) => (
                <ListRow
                  key={url}
                  icon="star"
                  title={title ?? addressHost(url)}
                  subtitle={addressHost(url)}
                  chevron
                  disabled={commands.busy}
                  onClick={() => {
                    setAddress(url);
                    void previewSource(url);
                  }}
                />
              ))}
            </Section>
          )}
        </div>
      )}
    </Screen>
  );
}
