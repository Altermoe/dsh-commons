/**
 * The Commons tab body: a community-IM client for this capability network.
 *
 * The panel is a data loader and a bootstrap surface. It keeps the existing
 * Host-route calls (status, catalog, tools, invoke, admin) and hands them to
 * `ImApp` as one `CapabilityBridge`; the app itself is the Telegram-style
 * community shell with capability channels folded into the conversation list.
 *
 * The community dataset (conversations, communities and members) arrives as
 * the optional `StatusPayload.community` field. The capability and community
 * planes can each run independently.
 * @module
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { failureOf, isInitialRequest, readPanelStatus, postJson, useRequest } from '../api.js';
import { SETTINGS_CHANGED } from '../constants.js';
import { ImApp } from '../im/app.js';
import type { CapabilityBridge } from '../im/nav.js';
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

/** Props the Host passes to a right-sidebar tab body. */
export interface CommonsPanelProps {
  t?: Translate;
  sessionId?: string;
  /**
   * Node alias from the sidebar opener or the developer preview. When omitted,
   * the panel starts with the local node if one is configured.
   */
  target?: string;
}

/** The right-sidebar panel: bootstrap states plus the community shell. */
export function CommonsPanel(props: CommonsPanelProps): ReactNode {
  const t: Translate = typeof props.t === 'function' ? props.t : (key) => key;
  const sessionId =
    typeof props.sessionId === 'string' && props.sessionId !== '' ? props.sessionId : undefined;
  const [status, runStatus] = useRequest<StatusPayload>(true);
  const [detail, runDetail] = useRequest<CatalogPayload>();
  const [busy, setBusy] = useState('');
  const [actionFailure, setActionFailure] = useState<{ sessionId: string; error: Failure } | null>(
    null,
  );
  const actionError =
    actionFailure && actionFailure.sessionId === sessionId ? actionFailure.error : null;
  const [simulatingGuide, setSimulatingGuide] = useState(false);
  const requestedTarget =
    typeof props.target === 'string' && props.target !== '' ? props.target : undefined;
  const statusRequest = useRef<Promise<StatusPayload | null> | null>(null);
  const reloadStatus = useCallback(
    (signal?: AbortSignal, health: 'cached' | 'fresh' = 'cached') => {
      const request = runStatus(() => readPanelStatus(signal, health), signal);
      statusRequest.current = request;
      void request.then(() => {
        if (statusRequest.current === request) statusRequest.current = null;
      });
      return request;
    },
    [runStatus],
  );
  const refreshStatus = useCallback(() => {
    if (!statusRequest.current) void reloadStatus();
  }, [reloadStatus]);
  useEffect(() => {
    void reloadStatus();
  }, [reloadStatus]);
  const startupRetries = useRef(0);
  useEffect(() => {
    if (status.data) {
      startupRetries.current = 0;
      return;
    }
    const http = status.error?.status;
    if (
      !status.error ||
      startupRetries.current >= 3 ||
      (http && ![404, 502, 503, 504].includes(http))
    )
      return;
    // The web bundle can become visible before the Host registers its routes.
    const timer = setTimeout(
      () => {
        startupRetries.current++;
        refreshStatus();
      },
      500 * 2 ** startupRetries.current,
    );
    return () => clearTimeout(timer);
  }, [status.data, status.error, refreshStatus]);
  const statusData = status.data;
  const liveCommunity = statusData?.community?.features?.version === 1;
  const authorizing =
    statusData?.community?.discovery?.accounts?.some(
      (entry) => entry.verification !== undefined,
    ) === true;
  useEffect(() => {
    if (simulatingGuide || (!liveCommunity && !statusData?.healthPending)) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') refreshStatus();
    };
    const timer = setInterval(refresh, authorizing || statusData?.healthPending ? 2_000 : 20_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [authorizing, liveCommunity, refreshStatus, simulatingGuide, statusData?.healthPending]);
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
  const selectedInfo =
    nodes.find((node) => node.alias === requestedTarget) ?? nodes.find((node) => node.local);
  const selectedAlias = selectedInfo?.alias;
  const selectedLocal = selectedInfo?.local === true;
  const catalogScope = JSON.stringify([selectedAlias, selectedInfo?.endpoint, selectedLocal]);
  const [catalogRequest, runCatalog] = useRequest<CatalogPayload>(true, catalogScope);
  const [toolsRequest, runTools] = useRequest<ToolsPayload>(
    true,
    configured ? sessionId : undefined,
  );
  const loadingStatus = isInitialRequest(status);
  const catalog = useMemo(() => {
    if (selectedAlias !== undefined || loadingStatus) return catalogRequest;
    return { phase: 'ready', data: null, error: null } as const;
  }, [catalogRequest, loadingStatus, selectedAlias]);
  const tools = useMemo(() => {
    if (sessionId !== undefined && (configured || loadingStatus)) return toolsRequest;
    return { phase: 'ready', data: null, error: null } as const;
  }, [configured, loadingStatus, sessionId, toolsRequest]);
  const loadCatalog = useCallback(() => {
    if (selectedAlias === undefined) return;
    const body = selectedLocal ? { action: 'local' } : { action: 'peer', node: selectedAlias };
    void runCatalog(async () => {
      const data = await postJson<CatalogPayload>('catalog', body);
      return {
        ...data,
        entries: Array.isArray(data?.entries)
          ? data.entries.map((entry) => ({
              ...entry,
              nodeAlias: entry.nodeAlias ?? selectedAlias,
            }))
          : undefined,
      };
    });
  }, [selectedAlias, selectedLocal, runCatalog]);
  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);
  const loadTools = useCallback(() => {
    if (!configured || sessionId === undefined) return;
    return runTools(() => postJson('tools', { action: 'list', sessionId }));
  }, [configured, sessionId, runTools]);
  useEffect(() => {
    void loadTools();
  }, [loadTools]);
  const refreshAll = useCallback(() => {
    if (simulatingGuide) return;
    void reloadStatus(undefined, 'fresh');
    loadCatalog();
    void loadTools();
  }, [reloadStatus, loadCatalog, loadTools, simulatingGuide]);
  useEffect(() => {
    window.addEventListener(SETTINGS_CHANGED, refreshAll);
    return () => window.removeEventListener(SETTINGS_CHANGED, refreshAll);
  }, [refreshAll]);
  const entries: CatalogEntry[] = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
  const dropped = Array.isArray(catalog.data?.dropped) ? catalog.data.dropped : [];
  const enabledTools = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
  const viewManifest = useCallback(
    (entry: CatalogEntry) => {
      if (!selectedInfo || entry.nodeAlias !== selectedInfo.alias) return;
      void runDetail(() =>
        postJson('catalog', {
          action: 'manifest',
          node: selectedInfo.alias,
          capabilityId: entry.manifest.id,
          version: entry.manifest.version,
        }),
      );
    },
    [runDetail, selectedInfo],
  );
  const enable = useCallback(
    (manifest: Manifest) => {
      if (sessionId === undefined || !selectedInfo) return;
      setBusy('enable');
      setActionFailure(null);
      void (async () => {
        try {
          await postJson('tools', {
            action: 'enable',
            sessionId,
            node: selectedInfo.alias,
            capabilityId: manifest.id,
            version: manifest.version,
          });
          await loadTools();
        } catch (error) {
          setActionFailure({ sessionId, error: failureOf(error) });
        } finally {
          setBusy('');
        }
      })();
    },
    [selectedInfo, sessionId, loadTools],
  );
  const disable = useCallback(
    (toolName: string) => {
      if (sessionId === undefined) return;
      setBusy('disable');
      setActionFailure(null);
      void (async () => {
        try {
          await postJson('tools', { action: 'disable', sessionId, toolName });
          await loadTools();
        } catch (error) {
          setActionFailure({ sessionId, error: failureOf(error) });
        } finally {
          setBusy('');
        }
      })();
    },
    [sessionId, loadTools],
  );
  const bridge: CapabilityBridge = useMemo(
    () => ({
      catalogAlias: selectedAlias,
      entries,
      dropped,
      nodes,
      enabledTools,
      status,
      catalog,
      tools,
      detail,
      sessionId,
      busy,
      actionError,
      admin,
      refresh: refreshAll,
      loadCatalog,
      viewManifest,
      enable,
      disable,
    }),
    [
      selectedAlias,
      entries,
      dropped,
      nodes,
      enabledTools,
      status,
      catalog,
      tools,
      detail,
      sessionId,
      busy,
      actionError,
      admin,
      refreshAll,
      loadCatalog,
      viewManifest,
      enable,
      disable,
    ],
  );
  const me = useMemo(
    () => ({
      name:
        typeof statusData?.subject === 'string' && statusData.subject !== ''
          ? statusData.subject
          : 'You',
      username: statusData?.identity?.nodeId ?? 'you',
    }),
    [statusData],
  );
  return (
    <div className="dshc-root">
      <style dangerouslySetInnerHTML={{ __html: PANEL_CSS }} />
      <ImApp
        t={t}
        bootstrap={statusData?.community ?? null}
        capability={bridge}
        me={me}
        reloadStatus={reloadStatus}
        showGuide
        target={requestedTarget}
        onGuideSimulation={setSimulatingGuide}
      />
    </div>
  );
}
