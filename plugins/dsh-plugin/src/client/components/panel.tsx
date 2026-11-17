/**
 * The Commons tab body: status, targets, catalog, invoke, tools, admin, and the
 * admin-token form. Session-scoped actions are disabled when the tab was not
 * opened from a conversation.
 * @module
 */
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
import { ErrorBlock, Loading } from './primitives.js';
import { SetupBanner, StatusBar, TargetPicker } from './status.js';
import { ToolsSection } from './tools.js';
import { InvokeSection } from './invoke.js';

/** Props the Host passes to a right-sidebar tab body. */
export interface CommonsPanelProps {
  t?: Translate;
  sessionId?: string;
}

/** The right-sidebar panel: status, targets, catalog, invoke, tools, admin, token. */
export function CommonsPanel(props: CommonsPanelProps): ReactNode {
  const t: Translate = typeof props.t === 'function' ? props.t : (key) => key;
  const sessionId =
    typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined;
  const [status, runStatus] = useRequest<StatusPayload>();
  const [catalog, runCatalog] = useRequest<CatalogPayload>();
  const [detail, runDetail] = useRequest<CatalogPayload>();
  const [tools, runTools] = useRequest<ToolsPayload>();
  const [selectedNode, setSelectedNode] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CatalogEntry | null>(null);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState<Failure | null>(null);
  const refreshStatus = useCallback(() => void runStatus(() => getJson('status')), [runStatus]);
  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);
  const statusData = status.data;
  const configured = statusData?.configured === true;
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
  const selectedInfo = nodes.find((node) => node.alias === selectedNode) ?? null;
  useEffect(() => {
    if (!configured || nodes.length === 0) return;
    setSelectedNode((current) =>
      nodes.some((node) => node.alias === current) ? current : (nodes[0]?.alias ?? ''),
    );
  }, [configured, nodes]);
  const loadCatalog = useCallback(() => {
    if (selectedInfo === null) return;
    setSelected(null);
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
  const entries: CatalogEntry[] = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
  const dropped = Array.isArray(catalog.data?.dropped) ? catalog.data.dropped : [];
  const enabledTools = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
  const view = useCallback(
    (entry: CatalogEntry) => {
      setSelected(entry);
      if (selectedInfo !== null) {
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
  return (
    <div className="dshc-root">
      <style dangerouslySetInnerHTML={{ __html: PANEL_CSS }} />
      <StatusBar t={t} status={status} onRefresh={refreshStatus} />
      <div className="dshc-scroll">
        {actionError === null ? null : <ErrorBlock t={t} failure={actionError} />}
        {configured === false && statusData !== null && statusData !== undefined ? (
          <SetupBanner t={t} failure={failureOf(statusData.error)} onRetry={refreshStatus} />
        ) : null}
        {status.phase === 'error' && status.error !== null ? (
          <ErrorBlock t={t} failure={status.error} onRetry={refreshStatus} />
        ) : null}
        {sessionId === undefined ? (
          <p className="dshc-muted">
            {t('This panel needs a conversation session for session-scoped actions.')}
          </p>
        ) : null}
        {status.phase === 'loading' ? <Loading t={t} /> : null}
        {statusData === null || statusData === undefined ? null : (
          <TargetPicker t={t} nodes={nodes} selected={selectedNode} onSelect={setSelectedNode} />
        )}
        {configured ? (
          <CatalogSection
            t={t}
            catalog={catalog}
            entries={entries}
            dropped={dropped}
            search={search}
            setSearch={setSearch}
            refresh={loadCatalog}
            selected={selected}
            detail={detail}
            view={view}
            back={() => setSelected(null)}
            enable={(manifest) => void enable(manifest)}
            disable={(toolName) => void disable(toolName)}
            busy={busy}
            enabledTools={enabledTools}
            sessionId={sessionId}
            nodeIsLocal={selectedInfo?.local === true}
          />
        ) : null}
        {configured ? (
          <ToolsSection
            t={t}
            tools={tools}
            disable={(toolName) => void disable(toolName)}
            sessionActive={sessionId !== undefined}
          />
        ) : null}
        {configured && peers.length > 0 ? <InvokeSection t={t} peers={peers} /> : null}
        {configured ? <SecretsSection t={t} /> : null}
        {configured && admin?.enabled === true ? <AdminSection t={t} admin={admin} /> : null}
      </div>
    </div>
  );
}
