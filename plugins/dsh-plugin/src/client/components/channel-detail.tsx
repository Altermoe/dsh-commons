/**
 * Channel detail page reached from the chat header.
 *
 * Telegram's group-info layout: identity, quick actions and a horizontal tab
 * strip. The capability manifest - previously shown directly by the channel
 * list - now lives in its own 功能 tab, so the list can lead to a conversation.
 * Only host tokens and the shared `dshc-u-*` shortcuts are used.
 * @module
 */
import * as Tabs from '@radix-ui/react-tabs';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type {
  CatalogEntry,
  CatalogPayload,
  Manifest,
  NodeHealth,
  RequestState,
  ToolEntry,
  Translate,
} from '../types.js';
import { Chip, initials, ListEmpty } from './chat-row.js';
import { ManifestInfo } from './catalog.js';
import { BackGlyph, MoreGlyph } from './nav-icons.js';

/** The detail page's tab values; kept literal for the preview and tests. */
export type DetailTab = 'members' | 'function' | 'media' | 'files' | 'links';

/** Props of the detail page header, rendered above the scrolling content. */
export interface ChannelDetailHeaderProps {
  t: Translate;
  onBack: () => void;
  onFunction: () => void;
}

/** Header: back to the conversation, page title, jump to the function tab. */
export function ChannelDetailHeader({
  t,
  onBack,
  onFunction,
}: ChannelDetailHeaderProps): ReactNode {
  return (
    <header className="dshc-u-detailappbar">
      <button
        type="button"
        className="dshc-u-chatheadicon"
        onClick={onBack}
        aria-label={t('Back')}
        title={t('Back')}
      >
        <BackGlyph />
      </button>
      <span className="dshc-u-detailappbar-title">{t('Channel details')}</span>
      <button
        type="button"
        className="dshc-u-chatheadicon"
        onClick={onFunction}
        aria-label={t('Function')}
        title={t('Function')}
      >
        <MoreGlyph />
      </button>
    </header>
  );
}

/** Props of the channel detail page. */
export interface ChannelDetailProps {
  t: Translate;
  entry: CatalogEntry;
  detail: RequestState<CatalogPayload>;
  nodes: NodeHealth[];
  tab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onOpenChat: () => void;
  nodeIsLocal: boolean;
  enable: (manifest: Manifest) => void;
  disable: (toolName: string) => void;
  busy: string;
  enabledTools: ToolEntry[];
  sessionId?: string;
}

/** Channel profile, quick actions, and the tabbed detail body. */
export function ChannelDetail({
  t,
  entry,
  detail,
  nodes,
  tab,
  onTabChange,
  onOpenChat,
  nodeIsLocal,
  enable,
  disable,
  busy,
  enabledTools,
  sessionId,
}: ChannelDetailProps): ReactNode {
  const [muted, setMuted] = useState(false);
  const [leaveHint, setLeaveHint] = useState(false);
  const manifest = detail.data?.manifest ?? entry.manifest;
  const title = String(manifest.title ?? manifest.id ?? '?');
  const provider = String(manifest.provider?.id ?? entry.nodeAlias ?? 'peer');
  const members = [
    {
      key: 'owner',
      name: provider,
      glyph: initials(provider),
      status: t('Owner'),
      badge: t('Provider'),
      online: true,
    },
    ...nodes.map((node) => {
      const name = node.name ?? node.alias;
      return {
        key: node.alias,
        name,
        glyph: initials(name),
        status:
          node.online === true ? t('online') : node.online === false ? t('offline') : t('none'),
        badge: node.local === true ? t('local') : undefined,
        online: node.online === true,
      };
    }),
  ];

  return (
    <div className="dshc-u-chatpage">
      <div className="dshc-u-channelprofile">
        <span className="dshc-u-channelavatar" aria-hidden="true">
          {initials(title)}
        </span>
        <h4 className="dshc-u-channelname">{title}</h4>
        <span className="dshc-u-channelcount">
          {t('{count} members', { count: members.length })}
        </span>
      </div>
      <div className="dshc-u-channelactions">
        <button type="button" className="dshc-u-channelaction" onClick={onOpenChat}>
          <span aria-hidden="true">
            <BackGlyph />
          </span>
          <span>{t('Messages')}</span>
        </button>
        <button
          type="button"
          className={
            muted ? 'dshc-u-channelaction dshc-u-channelaction-on' : 'dshc-u-channelaction'
          }
          onClick={() => setMuted((current) => !current)}
          aria-pressed={muted}
        >
          <span aria-hidden="true">{muted ? '■' : '●'}</span>
          <span>{muted ? t('Unmute') : t('Mute')}</span>
        </button>
        <button
          type="button"
          className="dshc-u-channelaction"
          onClick={() => setLeaveHint(true)}
          aria-expanded={leaveHint}
        >
          <span aria-hidden="true">↪</span>
          <span>{t('Leave')}</span>
        </button>
      </div>
      {leaveHint ? (
        <p className="dshc-u-muted dshc-u-channelcount">
          {t('Leaving needs the host; preview only.')}
        </p>
      ) : null}
      <Tabs.Root
        className="dshc-u-chatpage"
        value={tab}
        onValueChange={(next) => onTabChange(next as DetailTab)}
      >
        <Tabs.List className="dshc-u-detailtabs" aria-label={t('Channel detail tabs')}>
          <Tabs.Trigger className="dshc-u-detailtab" value="members">
            {t('Members')}
          </Tabs.Trigger>
          <Tabs.Trigger className="dshc-u-detailtab" value="function">
            {t('Function')}
          </Tabs.Trigger>
          <Tabs.Trigger className="dshc-u-detailtab" value="media">
            {t('Media')}
          </Tabs.Trigger>
          <Tabs.Trigger className="dshc-u-detailtab" value="files">
            {t('Files')}
          </Tabs.Trigger>
          <Tabs.Trigger className="dshc-u-detailtab" value="links">
            {t('Links')}
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content className="dshc-u-scroll" value="members">
          <div className="dshc-u-memberlist">
            {members.map((member) => (
              <div key={member.key} className="dshc-u-member">
                <span className="dshc-u-memberavatar" aria-hidden="true">
                  {member.glyph}
                </span>
                <span className="dshc-u-memberbody">
                  <span className="dshc-u-membername">{member.name}</span>
                  <span className="dshc-u-memberstatus">{member.status}</span>
                </span>
                {member.badge === undefined ? null : <Chip text={member.badge} strong />}
              </div>
            ))}
            {members.length === 1 ? (
              <ListEmpty text={t('No other members published for this channel.')} />
            ) : null}
          </div>
        </Tabs.Content>
        <Tabs.Content className="dshc-u-scroll" value="function">
          <ManifestInfo
            t={t}
            nodeIsLocal={nodeIsLocal}
            entry={entry}
            detail={detail}
            enable={enable}
            disable={disable}
            busy={busy}
            enabledTools={enabledTools}
            sessionId={sessionId}
          />
        </Tabs.Content>
        <Tabs.Content className="dshc-u-scroll" value="media">
          <div className="dshc-u-liststate">
            <ListEmpty text={t('No media shared in this channel.')} />
          </div>
        </Tabs.Content>
        <Tabs.Content className="dshc-u-scroll" value="files">
          <div className="dshc-u-liststate">
            <ListEmpty text={t('No files shared in this channel.')} />
          </div>
        </Tabs.Content>
        <Tabs.Content className="dshc-u-scroll" value="links">
          <div className="dshc-u-liststate">
            <ListEmpty text={t('No links shared in this channel.')} />
          </div>
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
