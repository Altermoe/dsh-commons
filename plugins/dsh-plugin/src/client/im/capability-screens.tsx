/**
 * Capability-plane screens inside the community shell.
 *
 * The IM metaphor carries the capability plane: every verified catalog entry is
 * a read-only capability channel, its info page keeps the manifest and the
 * session-scoped enable/disable control, and the tools/invoke/admin surfaces
 * stay reachable from the profile tab. This module is the only place where the
 * community UI touches `CapabilityBridge`, so feature screens never see Host
 * routes.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { isInitialRequest } from '../api.js';
import { ManifestInfo } from '../components/catalog.js';
import { SecretsSection } from '../components/secrets.js';
import { InvokeSection } from '../components/invoke.js';
import { ErrorBlock } from '../components/primitives.js';
import { SkeletonBlocks, SkeletonFeed } from '../components/skeleton.js';
import { ToolsSection } from '../components/tools.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import { initials } from './model.js';
import type { ImInfoTab, ImRoute } from './nav.js';
import type { CatalogEntry } from '../types.js';
import {
  ChipTabs,
  EmptyState,
  IconButton,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
} from './primitives.js';
import { InfoNote, SettingsPageShell } from './settings/shared.js';

/** Chat id under which a verified catalog entry appears in the conversation list. */
export function capabilityChatId(entry: CatalogEntry): string {
  const node = entry.nodeAlias ?? 'local';
  const version = String(entry.manifest.version ?? '');
  return `cap:${node}:${entry.manifest.id}@${version}`;
}

/** Resolve the catalog entry behind a `cap:` chat id. */
export function capabilityEntry(entries: CatalogEntry[], chatId: string): CatalogEntry | undefined {
  return entries.find((entry) => capabilityChatId(entry) === chatId);
}

/** Capability links shown on a profile/settings surface. */
export function CapabilityLinks({ current }: { current?: ImRoute['name'] }): ReactNode {
  const { t, ui, capability } = useImApp();
  if (isInitialRequest(capability.status)) {
    return (
      <Section title={t('Commons')}>
        <SkeletonFeed t={t} count={3} />
      </Section>
    );
  }
  const configured = capability.status.data?.configured === true;
  const adminAvailable = configured || capability.admin?.enabled === true;
  const controlAvailable = capability.status.data?.control?.version === 1;
  if (!adminAvailable && !controlAvailable) return null;
  return (
    <Section title={t('Commons')}>
      {configured && (
        <>
          <ListRow
            icon="sparkle"
            tone="accent"
            title={t('Session tools')}
            subtitle={t('Choose what the assistant can use in this chat')}
            current={current === 'tools'}
            chevron
            onClick={() => ui.push({ name: 'tools' })}
          />
          <ListRow
            icon="send"
            tone="success"
            title={t('Run a capability')}
            subtitle={t('Send a request to another node and see the result')}
            current={current === 'invoke'}
            chevron
            onClick={() => ui.push({ name: 'invoke' })}
          />
        </>
      )}
      {adminAvailable && (
        <ListRow
          icon="shield"
          tone="idle"
          title={t('Manage node')}
          subtitle={t('Choose a node to manage access, trust and publishing')}
          current={current === 'admin'}
          chevron
          onClick={() => ui.push({ name: 'admin' })}
        />
      )}
      {configured && (
        <ListRow
          icon="key"
          tone="warn"
          title={t('Admin token')}
          subtitle={t('Set the token for the local node')}
          current={current === 'secrets'}
          chevron
          onClick={() => ui.push({ name: 'secrets' })}
        />
      )}
      {controlAvailable && (
        <ListRow
          icon="sparkle"
          tone="accent"
          title={t('AI control')}
          subtitle={t('Review assistant requests and operation results')}
          current={current === 'control'}
          chevron
          onClick={() => ui.push({ name: 'control' })}
        />
      )}
    </Section>
  );
}

/** Read-only conversation view of one verified capability channel. */
export function CapabilityChatScreen({ chatId }: { chatId: string }): ReactNode {
  const { t, ui, capability } = useImApp();
  const entry = capabilityEntry(capability.entries, chatId);
  const loadingCatalog =
    isInitialRequest(capability.status) || isInitialRequest(capability.catalog);
  if (entry === undefined) {
    return (
      <Screen
        header={
          <ScreenHeader
            title={t('Channel')}
            onBack={() => ui.back()}
            actions={
              <IconButton icon="more" label={t('Channel details')} onClick={() => ui.back()} />
            }
          />
        }
      >
        {loadingCatalog ? (
          <SkeletonBlocks t={t} count={1} />
        ) : (
          <EmptyState
            icon="channel"
            title={t('This capability channel is no longer published.')}
            text={t('Refresh the catalog to see the current channels.')}
            action={<PrimaryButton label={t('Refresh')} onClick={() => capability.refresh()} />}
          />
        )}
      </Screen>
    );
  }
  const manifest = entry.manifest;
  const title = String(manifest.title ?? manifest.id);
  const provider = String(manifest.provider?.id ?? entry.nodeAlias ?? 'peer');
  const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes : [];
  const nodeIsLocal =
    entry.nodeAlias === undefined || entry.nodeAlias === capability.status.data?.node?.alias;
  const sessionActive = capability.sessionId !== undefined;
  const changingTool = capability.busy !== '' || capability.tools.phase === 'loading';
  const enabled = capability.enabledTools.find(
    (tool) =>
      tool.node === entry.nodeAlias &&
      tool.capabilityId === manifest.id &&
      tool.version === manifest.version,
  );
  const published = String(manifest.publishedAt ?? '').slice(0, 10);
  return (
    <Screen
      header={
        <ScreenHeader
          title={title}
          subtitle={entry.nodeAlias}
          avatar={
            <span className="dshc-im-avatar dshc-im-avatar--sm">
              <span className="dshc-im-avatar__text">{initials(title)}</span>
            </span>
          }
          onBack={() => ui.back()}
          onTitleClick={() => ui.push({ name: 'info', chatId, tab: 'function' })}
          actions={
            <>
              <IconButton
                icon="search"
                label={t('Search')}
                onClick={() => ui.push({ name: 'search', mode: 'chat', chatId })}
              />
              <IconButton
                icon="more"
                label={t('Channel details')}
                onClick={() => ui.push({ name: 'info', chatId })}
              />
            </>
          }
        />
      }
      footer={
        <div className="dshc-im-readonly">
          <Icon name="channel" size={16} />
          <span>{t('Channel posts are published by the provider.')}</span>
        </div>
      }
    >
      <div className="dshc-im-post">
        <div className="dshc-im-post__author">
          <span className="dshc-im-post__name">{provider}</span>
          <span className="dshc-im-verified" aria-hidden="true">
            <Icon name="check" size={12} />
          </span>
          <span className="dshc-im-muted">{published}</span>
        </div>
        <p className="dshc-im-post__text">
          {String(manifest.description ?? t('No description published for this capability.'))}
        </p>
        <div className="dshc-im-post__chips">
          <span className="dshc-im-badge dshc-im-badge--accent">{`${manifest.id}@${manifest.version}`}</span>
          {scopes.map((scope) => (
            <span className="dshc-im-badge" key={scope}>
              {scope}
            </span>
          ))}
        </div>
      </div>
      <div className="dshc-im-post__action">
        {nodeIsLocal ? (
          <span className="dshc-im-muted">
            {t('Local capabilities cannot be invoked by this node; browse only.')}
          </span>
        ) : !sessionActive ? (
          <span className="dshc-im-muted">{t('Enable needs a live session.')}</span>
        ) : enabled === undefined ? (
          <PrimaryButton
            label={t('Enable for this session')}
            disabled={changingTool}
            onClick={() => capability.enable(manifest)}
          />
        ) : (
          <PrimaryButton
            label={t('Disable for this session')}
            tone="danger"
            disabled={changingTool}
            onClick={() => capability.disable(enabled.toolName)}
          />
        )}
      </div>
      {capability.actionError === null ? null : (
        <div className="dshc-im-errorbox">
          <span className="dshc-im-errorbox__code">{capability.actionError.code}</span>
          <p className="dshc-im-errorbox__message">{capability.actionError.message}</p>
        </div>
      )}
    </Screen>
  );
}

/** Info page of one capability channel: manifest, media, files and links. */
export function CapabilityInfoScreen({
  chatId,
  tab,
}: {
  chatId: string;
  tab?: ImInfoTab;
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const [active, setActive] = useState(
    tab === 'media' || tab === 'files' || tab === 'links' ? tab : 'function',
  );
  const [muted, setMuted] = useState(false);
  const entry = capabilityEntry(capability.entries, chatId);
  const loadingCatalog =
    isInitialRequest(capability.status) || isInitialRequest(capability.catalog);
  if (entry === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Channel details')} onBack={() => ui.back()} />}>
        {loadingCatalog ? (
          <SkeletonBlocks t={t} />
        ) : (
          <EmptyState icon="channel" title={t('This capability channel is no longer published.')} />
        )}
      </Screen>
    );
  }
  const manifest = entry.manifest;
  const title = String(manifest.title ?? manifest.id);
  const localAlias = capability.status.data?.node?.alias;
  const nodeIsLocal = entry.nodeAlias === undefined || entry.nodeAlias === localAlias;
  const enabled = capability.enabledTools.find(
    (tool) =>
      tool.node === entry.nodeAlias &&
      tool.capabilityId === manifest.id &&
      tool.version === manifest.version,
  );
  return (
    <Screen header={<ScreenHeader title={t('Channel details')} onBack={() => ui.back()} />} fixed>
      <div className="dshc-im-channelhero">
        <span className="dshc-im-avatar dshc-im-avatar--hero">
          <span className="dshc-im-avatar__text">{initials(title)}</span>
        </span>
        <h2 className="dshc-im-channelhero__title">
          {title}
          <span className="dshc-im-verified" aria-hidden="true">
            <Icon name="check" size={12} />
          </span>
        </h2>
        <span className="dshc-im-muted">{`${entry.nodeAlias ?? 'local'} · ${manifest.id}@${manifest.version}`}</span>
      </div>
      <div className="dshc-im-channelactions">
        <button
          type="button"
          className="dshc-im-channelaction"
          onClick={() => ui.push({ name: 'chat', chatId })}
        >
          <Icon name="chats" size={20} />
          <span>{t('Messages')}</span>
        </button>
        <button
          type="button"
          className={
            muted ? 'dshc-im-channelaction dshc-im-channelaction--on' : 'dshc-im-channelaction'
          }
          onClick={() => {
            setMuted((current) => !current);
            ui.toast(muted ? t('Unmuted') : t('Muted'));
          }}
          aria-pressed={muted}
        >
          <Icon name={muted ? 'bell-off' : 'bell'} size={20} />
          <span>{muted ? t('Unmute') : t('Mute')}</span>
        </button>
        <button
          type="button"
          className="dshc-im-channelaction"
          onClick={() => ui.push({ name: 'search', mode: 'chat', chatId })}
        >
          <Icon name="search" size={20} />
          <span>{t('Search')}</span>
        </button>
      </div>
      <ChipTabs
        label={t('Channel detail tabs')}
        value={active}
        onChange={(next) => setActive(next)}
        options={[
          { value: 'function', label: t('Function') },
          { value: 'media', label: t('Media') },
          { value: 'files', label: t('Files') },
          { value: 'links', label: t('Links') },
        ]}
      />
      <div className="dshc-im-channelbody">
        {active === 'function' ? (
          <ManifestInfo
            t={t}
            nodeIsLocal={nodeIsLocal}
            entry={entry}
            detail={capability.detail}
            enable={(m) => capability.enable(m)}
            disable={(toolName) => capability.disable(toolName)}
            busy={capability.busy}
            enabledTools={capability.enabledTools}
            sessionId={capability.sessionId}
          />
        ) : null}
        {active === 'media' || active === 'files' || active === 'links' ? (
          <EmptyState
            icon={active === 'media' ? 'image' : active === 'files' ? 'file' : 'link'}
            title={
              active === 'media'
                ? t('No media shared in this channel.')
                : active === 'files'
                  ? t('No files shared in this channel.')
                  : t('No links shared in this channel.')
            }
            text={t('The capability catalog carries no shared content in the MVP.')}
          />
        ) : null}
        {active !== 'function' && enabled !== undefined ? (
          <p className="dshc-im-muted dshc-im-pad">{t('Enabled for this session')}</p>
        ) : null}
      </div>
    </Screen>
  );
}

/** The tools the assistant can use and capability channels the user can open. */
export function ToolsScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  const { catalog, entries, status } = capability;
  return (
    <Screen header={<ScreenHeader title={t('Session tools')} onBack={() => ui.back()} />}>
      <div className="dshc-im-pane">
        <ToolsSection />
        {status.data?.configured === true ? (
          <Section title={t('Browse capabilities')}>
            {isInitialRequest(catalog) ? (
              <SkeletonFeed t={t} count={3} />
            ) : catalog.error !== null && catalog.data === null ? null : entries.length === 0 ? (
              <InfoNote>{t('This node published no capabilities.')}</InfoNote>
            ) : (
              entries.map((entry) => (
                <ListRow
                  key={capabilityChatId(entry)}
                  icon="channel"
                  title={entry.manifest.title ?? entry.manifest.id}
                  subtitle={entry.manifest.description}
                  chevron
                  onClick={() => ui.push({ name: 'chat', chatId: capabilityChatId(entry) })}
                />
              ))
            )}
            {catalog.error !== null ? (
              <div className="dshc-im-pad">
                <ErrorBlock
                  t={t}
                  failure={catalog.error}
                  onRetry={() => capability.loadCatalog()}
                />
              </div>
            ) : null}
          </Section>
        ) : null}
      </div>
    </Screen>
  );
}

/** Capability invocation screen. */
export function InvokeScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  const peers = capability.nodes.filter((node) => node.local !== true);
  return (
    <Screen header={<ScreenHeader title={t('Run a capability')} onBack={() => ui.back()} />}>
      {isInitialRequest(capability.status) ? (
        <SkeletonBlocks t={t} />
      ) : peers.length === 0 ? (
        <EmptyState
          icon="send"
          title={t('No remote nodes available')}
          text={t('Connect this Commons installation to another node before running a capability.')}
        />
      ) : (
        <div className="dshc-im-pane dshc-im-pad--legacy">
          <InvokeSection t={t} peers={peers} />
        </div>
      )}
    </Screen>
  );
}

/** Credential settings for node management. */
export function SecretsScreen(): ReactNode {
  const { t, capability } = useImApp();
  return (
    <SettingsPageShell title={t('Admin token')}>
      <Section>
        <SecretsSection t={t} onChanged={() => capability.refresh()} />
      </Section>
    </SettingsPageShell>
  );
}
