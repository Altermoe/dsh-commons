/**
 * Capability-plane screens inside the community shell.
 *
 * The IM metaphor carries the capability plane: every verified catalog entry is
 * a read-only subscriber channel, its info page keeps the manifest and the
 * session-scoped enable/disable control, and the tools/invoke/admin surfaces
 * stay reachable from the profile tab. This module is the only place where the
 * community UI touches `CapabilityBridge`, so feature screens never see Host
 * routes.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { ManifestInfo } from '../components/catalog.js';
import { AdminSection, SecretsSection } from '../components/admin.js';
import { InvokeSection } from '../components/invoke.js';
import { ToolsSection } from '../components/tools.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import { initials } from './model.js';
import type { ImInfoTab } from './nav.js';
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
export function CapabilityLinks(): ReactNode {
  const { t, ui, capability } = useImApp();
  const tools = capability.enabledTools.length;
  return (
    <Section
      title={t('Commons')}
      footnote={t('Capabilities are reachable without leaving the messenger.')}
    >
      <ListRow
        icon="sparkle"
        tone="accent"
        title={t('Capability channels')}
        subtitle={t('{count} verified channels', { count: capability.entries.length })}
        right={t('{count} enabled', { count: tools })}
        chevron
        onClick={() => ui.push({ name: 'tools' })}
      />
      <ListRow
        icon="send"
        tone="success"
        title={t('Invoke a peer capability')}
        subtitle={t('Call a capability with a signed request.')}
        chevron
        onClick={() => ui.push({ name: 'invoke' })}
      />
      <ListRow
        icon="settings"
        tone="idle"
        title={t('Administration')}
        subtitle={t('Grants, peers, audit and publishing.')}
        chevron
        onClick={() => ui.push({ name: 'admin' })}
      />
      <ListRow
        icon="lock"
        tone="warn"
        title={t('Admin token')}
        subtitle={
          capability.admin?.tokenConfigured === true ? t('Token configured') : t('Token missing')
        }
        chevron
        onClick={() => ui.push({ name: 'secrets' })}
      />
    </Section>
  );
}

/** Read-only conversation view of one verified capability channel. */
export function CapabilityChatScreen({ chatId }: { chatId: string }): ReactNode {
  const { t, ui, capability } = useImApp();
  const entry = capabilityEntry(capability.entries, chatId);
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
        <EmptyState
          icon="channel"
          title={t('This capability channel is no longer published.')}
          text={t('Refresh the catalog to see the current channels.')}
          action={<PrimaryButton label={t('Refresh')} onClick={() => capability.refresh()} />}
        />
      </Screen>
    );
  }
  const manifest = entry.manifest;
  const title = String(manifest.title ?? manifest.id);
  const provider = String(manifest.provider?.id ?? entry.nodeAlias ?? 'peer');
  const scopes = Array.isArray(manifest.requiredScopes) ? manifest.requiredScopes : [];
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
          subtitle={t('{count} members', { count: capability.nodes.length + 1 })}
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
        <div className="dshc-im-post__footer">
          <span className="dshc-im-muted">
            {t('{count} members', { count: capability.nodes.length + 1 })}
          </span>
        </div>
      </div>
      <div className="dshc-im-post__action">
        {enabled === undefined ? (
          <PrimaryButton
            label={t('Enable for this session')}
            disabled={capability.busy !== '' || capability.sessionId === undefined}
            onClick={() => capability.enable(manifest)}
          />
        ) : (
          <PrimaryButton
            label={t('Disable for this session')}
            tone="danger"
            disabled={capability.busy !== ''}
            onClick={() => capability.disable(enabled.toolName)}
          />
        )}
        <span className="dshc-im-muted">
          {enabled === undefined
            ? t('Enabling registers one tool in this session.')
            : t('Enabled for this session')}
        </span>
      </div>
      {capability.actionError === null ? null : (
        <div className="dshc-im-errorbox">
          <span className="dshc-im-errorbox__code">{capability.actionError.code}</span>
          <p className="dshc-im-errorbox__message">{capability.actionError.message}</p>
        </div>
      )}
      <div className="dshc-im-post">
        <p className="dshc-im-post__text">
          {t('Channel history is provided by the capability catalog in the MVP.')}
        </p>
      </div>
    </Screen>
  );
}

/** Info page of one capability channel: members, manifest, media/files/links. */
export function CapabilityInfoScreen({
  chatId,
  tab,
}: {
  chatId: string;
  tab?: ImInfoTab;
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const [active, setActive] = useState(tab ?? 'function');
  const [muted, setMuted] = useState(false);
  const entry = capabilityEntry(capability.entries, chatId);
  if (entry === undefined) {
    return (
      <Screen header={<ScreenHeader title={t('Channel details')} onBack={() => ui.back()} />}>
        <EmptyState icon="channel" title={t('This capability channel is no longer published.')} />
      </Screen>
    );
  }
  const manifest = entry.manifest;
  const title = String(manifest.title ?? manifest.id);
  const provider = String(manifest.provider?.id ?? entry.nodeAlias ?? 'peer');
  const localAlias = capability.status.data?.node?.alias;
  const nodeIsLocal = entry.nodeAlias === undefined || entry.nodeAlias === localAlias;
  const enabled = capability.enabledTools.find(
    (tool) =>
      tool.node === entry.nodeAlias &&
      tool.capabilityId === manifest.id &&
      tool.version === manifest.version,
  );
  const members = [
    { id: 'provider', name: provider, status: t('Provider'), badge: t('Owner') },
    ...capability.nodes.map((node) => ({
      id: node.alias,
      name: node.name ?? node.alias,
      status: node.online === true ? t('online') : node.online === false ? t('offline') : t('none'),
      badge: node.local === true ? t('local') : undefined,
    })),
  ];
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
          { value: 'members', label: t('Members') },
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
        {active === 'members' ? (
          <div className="dshc-im-members">
            {members.map((member) => (
              <ListRow
                key={member.id}
                title={member.name}
                subtitle={member.status}
                right={
                  member.badge === undefined ? undefined : (
                    <span className="dshc-im-badge">{member.badge}</span>
                  )
                }
              />
            ))}
          </div>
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

/** Settings page listing the capability-plane surfaces. */
export function CommonsSettingsScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  const status = capability.status.data;
  return (
    <Screen header={<ScreenHeader title={t('Commons')} onBack={() => ui.back()} />}>
      <Section title={t('Connection')}>
        <ListRow
          icon="profile"
          tone="accent"
          title={t('Local node')}
          subtitle={status?.node?.endpoint ?? t('not configured')}
          right={status?.node?.online === true ? t('online') : t('offline')}
        />
        <ListRow
          icon="users"
          tone="success"
          title={t('Peers')}
          subtitle={t('{count} trusted nodes', { count: status?.peers?.length ?? 0 })}
          right={`${status?.peers?.length ?? 0}`}
        />
        <ListRow
          icon="shield"
          tone="warn"
          title={t('Administration')}
          subtitle={status?.admin?.enabled === true ? t('admin: on') : t('admin: off')}
          right={
            status?.admin?.tokenConfigured === true ? t('Token configured') : t('Token missing')
          }
        />
      </Section>
      <CapabilityLinks />
      <Section title={t('Channel catalog')}>
        <ListRow
          icon="channel"
          tone="neutral"
          title={t('Verified channels')}
          subtitle={t('{count} entries dropped by verification', {
            count: capability.dropped.length,
          })}
          right={`${capability.entries.length}`}
        />
      </Section>
      <div className="dshc-im-pad">
        <PrimaryButton label={t('Refresh')} onClick={() => capability.refresh()} />
      </div>
    </Screen>
  );
}

/** Enabled-tools screen. */
export function ToolsScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  return (
    <Screen header={<ScreenHeader title={t('Tools')} onBack={() => ui.back()} />}>
      <div className="dshc-im-pad dshc-im-pad--legacy">
        <ToolsSection
          t={t}
          tools={capability.tools}
          disable={(toolName) => capability.disable(toolName)}
          sessionActive={capability.sessionId !== undefined}
        />
      </div>
    </Screen>
  );
}

/** Capability invocation screen. */
export function InvokeScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  const peers = capability.nodes.filter((node) => node.local !== true);
  return (
    <Screen header={<ScreenHeader title={t('Invoke')} onBack={() => ui.back()} />}>
      <div className="dshc-im-pad dshc-im-pad--legacy">
        {peers.length === 0 ? (
          <EmptyState icon="send" title={t('No peer configured.')} />
        ) : (
          <InvokeSection t={t} peers={peers} />
        )}
      </div>
    </Screen>
  );
}

/** Admin token + administration screens. */
export function AdminScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  return (
    <Screen header={<ScreenHeader title={t('Administration')} onBack={() => ui.back()} />}>
      <div className="dshc-im-pad dshc-im-pad--legacy">
        <SecretsSection t={t} />
        {capability.admin?.enabled === true ? (
          <AdminSection t={t} admin={capability.admin} />
        ) : null}
      </div>
    </Screen>
  );
}
