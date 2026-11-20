/**
 * The Commons tab body in Telegram's information architecture.
 *
 * A fixed status header, a segmented navigation (Radix Tabs), and per-view
 * dense lists that drill into detail. Sections are no longer stacked into one
 * endless scroll: each view owns one focused list, and the detail pane replaces
 * the list when a row is selected. Skin stays entirely on host `--dsw-*` tokens.
 * @module
 */
import * as Tabs from '@radix-ui/react-tabs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { failureOf, getJson, postJson, useRequest } from '../api.js';
import { PANEL_CSS } from '../styles.js';
import type {
  AdminStatus,
  CatalogEntry,
  CatalogPayload,
  Failure,
  Manifest,
  NodeHealth,
  StatusPayload,
  ToolsPayload,
  Translate,
} from '../types.js';
import { AdminSection, SecretsSection } from './admin.js';
import { CatalogSection } from './catalog.js';
import { ChatHeader, ChatView } from './chat.js';
import { ChannelDetail, ChannelDetailHeader, type DetailTab } from './channel-detail.js';
import { ChannelsGlyph, InvokeGlyph, ManageGlyph, ToolsGlyph } from './nav-icons.js';
import { ErrorBlock } from './primitives.js';
import { SkeletonBlocks, SkeletonCatalog } from './skeleton.js';
import { AppBar, SetupBanner } from './status.js';
import { ToolsSection } from './tools.js';
import { InvokeSection } from './invoke.js';

/** Props the Host passes to a right-sidebar tab body. */
export interface CommonsPanelProps {
  t?: Translate;
  sessionId?: string;
  /**
   * Node alias whose catalogue the panel shows. The developer preview supplies
   * it; the Host half does not wire it yet, so a shipped panel shows the local
   * node. There is deliberately no in-panel target switch: selecting a node is
   * demo chrome, not a business control, so it lives in the preview's own left
   * console instead.
   */
  target?: string;
}

/** Tab values; kept literal so the contract and locale stay stable. */
type ViewId = 'catalog' | 'tools' | 'invoke' | 'admin';

/** The right-sidebar panel organised as a segmented, drill-in workspace. */
export function CommonsPanel(props: CommonsPanelProps): ReactNode {
  const t: Translate = typeof props.t === 'function' ? props.t : (key) => key;
  const sessionId =
    typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined;
  const [status, runStatus] = useRequest<StatusPayload>();
  const [catalog, runCatalog] = useRequest<CatalogPayload>();
  const [detail, runDetail] = useRequest<CatalogPayload>();
  const [tools, runTools] = useRequest<ToolsPayload>();
  const [view, setView] = useState<ViewId>('catalog');
  const requestedTarget =
    typeof props.target === 'string' && props.target !== '' ? props.target : undefined;
  const [selectedNode, setSelectedNode] = useState(requestedTarget ?? '');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CatalogEntry | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>('members');
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState<Failure | null>(null);
  const refreshStatus = useCallback(() => void runStatus(() => getJson('status')), [runStatus]);
  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);
  const statusData = status.data;
  const configured = statusData?.configured === true;
  // The first status call is the panel's own skeleton: nothing else can render
  // until `configured` is known, so the tab body holds the list geometry.
  const statusLoading = status.phase === 'loading' || status.phase === 'idle';
  const admin: AdminStatus | null = statusData?.admin ?? null;
  const nodes = useMemo<NodeHealth[]>(() => {
    if (!configured) return [];
    const local = statusData?.node ? [{ ...statusData.node, local: true }] : [];
    const peers = Array.isArray(statusData?.peers)
      ? statusData.peers.map((peer) => ({ ...peer, local: false }))
      : [];
    return [...local, ...peers];
  }, [configured, statusData]);
  const peers = nodes.filter((node) => node.local === false);
  const memberCount = nodes.length + 1;
  const selectedInfo = nodes.find((node) => node.alias === selectedNode) ?? null;
  useEffect(() => {
    if (!configured || nodes.length === 0) return;
    // Follow a Host-bound target when it names a known node; otherwise keep the
    // current choice and fall back to the local node (always first).
    setSelectedNode((current) => {
      const known = (alias: string): boolean => nodes.some((node) => node.alias === alias);
      if (requestedTarget !== undefined && known(requestedTarget)) return requestedTarget;
      return known(current) ? current : (nodes[0]?.alias ?? '');
    });
  }, [configured, nodes, requestedTarget]);
  const loadCatalog = useCallback(() => {
    if (selectedInfo === null) return;
    setSelected(null);
    setDetailOpen(false);
    const body =
      selectedInfo.local === true
        ? { action: 'local' }
        : { action: 'peer', node: selectedInfo.alias };
    void runCatalog(() => postJson('catalog', body));
  }, [selectedInfo, runCatalog]);
  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);
  const loadTools = useCallback(() => {
    if (!configured || sessionId === undefined) return;
    void runTools(() => postJson('tools', { action: 'list', sessionId }));
  }, [configured, sessionId, runTools]);
  useEffect(() => {
    loadTools();
  }, [loadTools]);
  const refreshAll = useCallback(() => {
    refreshStatus();
    loadCatalog();
    loadTools();
  }, [refreshStatus, loadCatalog, loadTools]);
  const entries: CatalogEntry[] = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
  const dropped = Array.isArray(catalog.data?.dropped) ? catalog.data.dropped : [];
  const enabledTools = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
  const viewChat = useCallback(
    (entry: CatalogEntry) => {
      setSelected(entry);
      setDetailOpen(false);
      setDetailTab('members');
      if (selectedInfo !== null) {
        // Load the manifest once; the detail page's 功能 tab consumes it.
        void runDetail(() =>
          postJson('catalog', {
            action: 'manifest',
            node: selectedInfo.alias,
            capabilityId: entry.manifest.id,
            version: entry.manifest.version,
          }),
        );
      }
    },
    [runDetail, selectedInfo],
  );
  const backToList = useCallback(() => {
    setSelected(null);
    setDetailOpen(false);
  }, []);
  const openDetail = useCallback(() => {
    setDetailTab('members');
    setDetailOpen(true);
  }, []);
  const closeDetail = useCallback(() => setDetailOpen(false), []);
  const openChatFromDetail = useCallback(() => setDetailOpen(false), []);
  const openFunctionTab = useCallback(() => setDetailTab('function'), []);
  const enable = async (manifest: Manifest): Promise<void> => {
    if (sessionId === undefined || selectedInfo === null) return;
    setBusy('enable');
    setActionError(null);
    try {
      await postJson('tools', {
        action: 'enable',
        sessionId,
        node: selectedInfo.alias,
        capabilityId: manifest.id,
        version: manifest.version,
      });
      loadTools();
    } catch (error) {
      setActionError(failureOf(error));
    } finally {
      setBusy('');
    }
  };
  const disable = async (toolName: string): Promise<void> => {
    if (sessionId === undefined) return;
    setBusy('disable');
    setActionError(null);
    try {
      await postJson('tools', { action: 'disable', sessionId, toolName });
      loadTools();
    } catch (error) {
      setActionError(failureOf(error));
    } finally {
      setBusy('');
    }
  };
  const hasNotices =
    actionError !== null ||
    (configured === false && statusData !== null && statusData !== undefined) ||
    (status.phase === 'error' && status.error !== null) ||
    sessionId === undefined;
  const globalNotices = !hasNotices ? null : (
    <div className="dshc-u-global">
      {actionError === null ? null : <ErrorBlock t={t} failure={actionError} />}
      {configured === false && statusData !== null && statusData !== undefined ? (
        <SetupBanner t={t} failure={failureOf(statusData.error)} onRetry={refreshStatus} />
      ) : null}
      {status.phase === 'error' && status.error !== null ? (
        <ErrorBlock t={t} failure={status.error} onRetry={refreshStatus} />
      ) : null}
      {sessionId === undefined ? (
        <p className="dshc-u-muted">
          {t('This panel needs a conversation session for session-scoped actions.')}
        </p>
      ) : null}
    </div>
  );
  return (
    <div className="dshc-root">
      <style dangerouslySetInnerHTML={{ __html: PANEL_CSS }} />
      {selected === null ? (
        <AppBar t={t} status={status} onRefresh={refreshAll} />
      ) : detailOpen ? (
        <ChannelDetailHeader t={t} onBack={closeDetail} onFunction={openFunctionTab} />
      ) : (
        <ChatHeader
          t={t}
          entry={selected}
          memberCount={memberCount}
          onBack={backToList}
          onOpenDetail={openDetail}
        />
      )}
      <Tabs.Root
        className="dshc-u-tabsroot"
        value={view}
        onValueChange={(next) => setView(next as ViewId)}
      >
        {globalNotices}
        <Tabs.Content
          className={
            selected === null ? 'dshc-u-tabpanel dshc-u-tabpanel-flush' : 'dshc-u-chatpanel'
          }
          value="catalog"
        >
          {configured && selected === null ? (
            <CatalogSection
              t={t}
              catalog={catalog}
              entries={entries}
              dropped={dropped}
              search={search}
              setSearch={setSearch}
              refresh={loadCatalog}
              view={viewChat}
              enabledTools={enabledTools}
            />
          ) : null}
          {configured && selected !== null && detailOpen ? (
            <ChannelDetail
              t={t}
              entry={selected}
              detail={detail}
              nodes={nodes}
              tab={detailTab}
              onTabChange={setDetailTab}
              onOpenChat={openChatFromDetail}
              nodeIsLocal={selectedInfo?.local === true}
              enable={(manifest) => void enable(manifest)}
              disable={(toolName) => void disable(toolName)}
              busy={busy}
              enabledTools={enabledTools}
              sessionId={sessionId}
            />
          ) : null}
          {configured && selected !== null && !detailOpen ? (
            <ChatView
              key={`${selected.manifest.id}@${selected.manifest.version}`}
              t={t}
              entry={selected}
            />
          ) : null}
          {configured ? null : statusLoading ? <SkeletonCatalog t={t} /> : null}
        </Tabs.Content>
        <Tabs.Content className="dshc-u-tabpanel" value="tools">
          {configured ? (
            <ToolsSection
              t={t}
              tools={tools}
              disable={(toolName) => void disable(toolName)}
              sessionActive={sessionId !== undefined}
            />
          ) : null}
          {configured ? null : statusLoading ? <SkeletonBlocks t={t} count={2} /> : null}
        </Tabs.Content>
        <Tabs.Content className="dshc-u-tabpanel" value="invoke">
          {configured && peers.length > 0 ? <InvokeSection t={t} peers={peers} /> : null}
          {configured && peers.length === 0 ? (
            <p className="dshc-u-muted">{t('No peer configured.')}</p>
          ) : null}
          {configured ? null : statusLoading ? <SkeletonBlocks t={t} count={2} /> : null}
        </Tabs.Content>
        <Tabs.Content className="dshc-u-tabpanel" value="admin">
          {configured ? <SecretsSection t={t} /> : null}
          {configured && admin?.enabled === true ? <AdminSection t={t} admin={admin} /> : null}
          {configured ? null : statusLoading ? <SkeletonBlocks t={t} count={2} /> : null}
        </Tabs.Content>
        {selected === null ? (
          <Tabs.List className="dshc-u-tabbar" aria-label={t('Commons views')}>
            <Tabs.Trigger className="dshc-u-tab" value="catalog">
              <span className="dshc-u-tabicon">
                <ChannelsGlyph />
                {entries.length === 0 ? null : (
                  <span
                    className="dshc-u-tabcount"
                    title={t('{count} channels', { count: entries.length })}
                  >
                    {entries.length}
                  </span>
                )}
              </span>
              <span className="dshc-u-tablabel">{t('Channels')}</span>
            </Tabs.Trigger>
            <Tabs.Trigger className="dshc-u-tab" value="tools">
              <span className="dshc-u-tabicon">
                <ToolsGlyph />
              </span>
              <span className="dshc-u-tablabel">{t('Tools')}</span>
            </Tabs.Trigger>
            <Tabs.Trigger className="dshc-u-tab" value="invoke">
              <span className="dshc-u-tabicon">
                <InvokeGlyph />
              </span>
              <span className="dshc-u-tablabel">{t('Invoke')}</span>
            </Tabs.Trigger>
            <Tabs.Trigger className="dshc-u-tab" value="admin" disabled={!configured}>
              <span className="dshc-u-tabicon">
                <ManageGlyph />
              </span>
              <span className="dshc-u-tablabel">{t('Manage')}</span>
            </Tabs.Trigger>
          </Tabs.List>
        ) : null}
      </Tabs.Root>
    </div>
  );
}
