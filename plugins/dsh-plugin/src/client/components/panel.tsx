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
import { failureOf, getJson, postJson, useRequest } from '../api.js';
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
import { ErrorBlock } from './primitives.js';
import { SkeletonCatalog } from './skeleton.js';
import { SetupBanner } from './status.js';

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
  const [catalogRequest, runCatalog] = useRequest<CatalogPayload & { sourceAlias: string }>();
  const [detail, runDetail] = useRequest<CatalogPayload>();
  const [tools, runTools] = useRequest<ToolsPayload>();
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState<Failure | null>(null);
  const requestedTarget =
    typeof props.target === 'string' && props.target !== '' ? props.target : undefined;
  const statusRequest = useRef<Promise<StatusPayload | null> | null>(null);
  const reloadStatus = useCallback(() => {
    const request = runStatus(() => getJson('status?imVersion=1'));
    statusRequest.current = request;
    void request.then(() => {
      if (statusRequest.current === request) statusRequest.current = null;
    });
    return request;
  }, [runStatus]);
  const refreshStatus = useCallback(() => {
    if (!statusRequest.current) void reloadStatus();
  }, [reloadStatus]);
  useEffect(() => {
    void reloadStatus();
  }, [reloadStatus]);
  const statusData = status.data;
  const liveCommunity = statusData?.community?.features?.version === 1;
  const authorizing =
    statusData?.community?.discovery?.accounts?.some(
      (entry) => entry.verification !== undefined,
    ) === true;
  useEffect(() => {
    if (!liveCommunity) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') refreshStatus();
    };
    const timer = setInterval(refresh, authorizing ? 2_000 : 20_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [authorizing, liveCommunity, refreshStatus]);
  const configured = statusData?.configured === true;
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
  const selectedInfo =
    nodes.find((node) => node.alias === requestedTarget) ?? nodes.find((node) => node.local);
  const selectedAlias = selectedInfo?.alias;
  const selectedLocal = selectedInfo?.local === true;
  const catalog = useMemo(() => {
    if (selectedAlias === undefined) return { phase: 'ready', data: null, error: null } as const;
    if (catalogRequest.data && catalogRequest.data.sourceAlias !== selectedAlias) {
      return { phase: 'loading', data: null, error: null } as const;
    }
    return catalogRequest;
  }, [catalogRequest, selectedAlias]);
  const loadCatalog = useCallback(() => {
    if (selectedAlias === undefined) return;
    const body = selectedLocal ? { action: 'local' } : { action: 'peer', node: selectedAlias };
    void runCatalog(async () => {
      const data = await postJson<CatalogPayload>('catalog', body);
      return {
        ...data,
        sourceAlias: selectedAlias,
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
      setActionError(null);
      void (async () => {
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
      })();
    },
    [selectedInfo, sessionId, loadTools],
  );
  const disable = useCallback(
    (toolName: string) => {
      if (sessionId === undefined) return;
      setBusy('disable');
      setActionError(null);
      void (async () => {
        try {
          await postJson('tools', { action: 'disable', sessionId, toolName });
          loadTools();
        } catch (error) {
          setActionError(failureOf(error));
        } finally {
          setBusy('');
        }
      })();
    },
    [sessionId, loadTools],
  );
  const bridge: CapabilityBridge = useMemo(
    () => ({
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
  const shell = (content: ReactNode): ReactNode => (
    <div className="dshc-root">
      <style dangerouslySetInnerHTML={{ __html: PANEL_CSS }} />
      {content}
    </div>
  );
  if (!configured && statusData?.community === undefined) {
    if (statusLoading) {
      return shell(<SkeletonCatalog t={t} />);
    }
    // A status *route* failure is a broken bridge (error block); a status body
    // with `configured:false` is the documented setup path (banner with the
    // config example). Keeping the two apart is what makes the unconfigured
    // profile actionable instead of a dead end.
    if (status.phase === 'error' && status.error !== null) {
      return shell(
        <div className="dshc-u-global">
          <ErrorBlock t={t} failure={status.error} onRetry={refreshStatus} />
        </div>,
      );
    }
    if (statusData?.configured === false) {
      return shell(
        <div className="dshc-u-global">
          <SetupBanner t={t} failure={failureOf(statusData.error)} onRetry={refreshStatus} />
        </div>,
      );
    }
    if (statusData?.error !== undefined) {
      return shell(
        <div className="dshc-u-global">
          <ErrorBlock t={t} failure={failureOf(statusData.error)} onRetry={refreshStatus} />
        </div>,
      );
    }
    return shell(
      <div className="dshc-u-global">
        <SetupBanner t={t} failure={failureOf(undefined)} onRetry={refreshStatus} />
      </div>,
    );
  }
  return shell(
    <ImApp
      t={t}
      bootstrap={statusData?.community ?? null}
      capability={bridge}
      me={me}
      reloadStatus={reloadStatus}
    />,
  );
}
