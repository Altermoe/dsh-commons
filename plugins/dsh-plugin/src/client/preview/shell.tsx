/**
 * Developer preview shell.
 *
 * The page has two halves: a state inspector and a resizable stage. The stage
 * renders the real `CommonsPanel` component tree inside a bezel; the inspector
 * only chooses *which* state that tree is in, which node it shows, and how wide
 * the column is. Nothing here ships: `preview.tsx` is the entry and
 * `src/client/index.tsx` never imports this directory.
 *
 * The inspector owns every demo-only switch, including the target node. The
 * stage must read like the product: no control there may exist only for the
 * preview. A debug affordance added to the panel is a bug, not a shortcut.
 *
 * The stage is a stand-in for DSH's resizable right column, so its size is the
 * panel's own content box — the same box the container queries in `layout.ts`
 * measure. It can be dragged by the right edge (width), the bottom edge
 * (height) or the bottom-right corner (both), and every change is mirrored into
 * the query string so a reviewer can hand over an exact reproduction
 * (`?scene=offline&theme=dark&lang=zh&frame=300&height=900&session=off`).
 *
 * The grabbed edge must stay exactly under the pointer, so the drag maps the
 * pointer to the edge and inverts the stage's centred layout
 * (`outerSizeForEdge`): a centred frame grows symmetrically, which would
 * otherwise move the edge at half speed. While a drag is in flight the page
 * pins the axis cursor on a full-viewport drag shield and takes the panel out
 * of hit testing — content reflowing under the pointer would otherwise make the
 * cursor flicker between whatever controls happen to pass below it.
 * @module
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import { setTransport } from '../api.js';
import { CommonsPanel } from '../components/panel.js';
import { panelBand } from '../layout.js';
import type { PanelBand } from '../layout.js';
import { ZH } from '../locale.js';
import {
  ALUMNI_SOURCE,
  ASSOCIATION_SOURCE,
  ASTRO_SITE,
  FIRST_INVITE,
  OFFLINE_SITE,
} from '../mock/discovery-fixtures.js';
import type { MockSourceResponse } from '../mock/discovery-fixtures.js';
import { createMockTransport, initialState } from '../mock/fixtures.js';
import type { MockState, PreviewScenario } from '../mock/fixtures.js';
import type { Translate, TranslateParams } from '../types.js';
import {
  DEFAULT_TARGET,
  FRAME_LIMITS,
  FRAME_WIDTH_PRESETS,
  PREVIEW_TARGETS,
  SCENARIOS,
  clampFrameHeight,
  clampFrameWidth,
  outerSizeForEdge,
  readFrameHeight,
  readFrameWidth,
  readTarget,
} from './scenarios.js';
import type { ScenarioMeta, PreviewTarget } from './scenarios.js';

/** Panel language; the inspector stays Chinese either way. */
type Locale = 'zh' | 'en';

/** Theme applied to the host-token shim and to the inspector. */
type Theme = 'light' | 'dark';
type PreviewClient = 'pv-client-home' | 'pv-client-work';

/** Which borders the current pointer drag is moving. */
type ResizeAxis = 'width' | 'height' | 'both';

/** One in-flight pointer drag; kept in a ref so moves never read stale state. */
interface DragSession {
  axis: ResizeAxis;
  pointerId: number;
  /** Pointer offset from the frame's right/bottom outer edge at pointerdown. */
  grabX: number;
  grabY: number;
  /** Outer frame size minus the inline content size: the decorative bezel. */
  bezelW: number;
  bezelH: number;
  /** Caption band under the frame; part of the centred box's vertical extent. */
  band: number;
  /** Stage padding totals and the content-origin position on screen. */
  padX: number;
  padY: number;
  originX: number;
  originY: number;
  /** Live scroll container: its client box shrinks when a scrollbar appears. */
  stage: HTMLElement;
  /** Size at pointerdown, restored when Esc cancels the drag. */
  startWidth: number;
  startHeight: number;
}

/** Chinese names for the layout bands; preview copy, not product strings. */
const BAND_LABELS: Record<PanelBand, string> = {
  mini: '迷你',
  compact: '窄',
  regular: '常规',
  wide: '宽',
  expanded: '扩展',
};

/** Read one query parameter; absent and unknown values fall back at the call site. */
function param(name: string): string | null {
  return new URLSearchParams(location.search).get(name);
}

/** Bound translator mirroring the Host locale service, with {name} interpolation. */
function translate(zh: boolean): Translate {
  return (key: string, params?: TranslateParams): string => {
    const template = zh ? (ZH[key] ?? key) : key;
    if (params === undefined) return template;
    return template.replace(/\{\w+\}/g, (match) => {
      const name = match.slice(1, -1);
      return name in params ? String(params[name]) : match;
    });
  };
}

/** Initial state from the query string, so a link reproduces one review case. */
const INITIAL_LOCALE: Locale = param('lang') === 'en' ? 'en' : 'zh';
const INITIAL_THEME: Theme = param('theme') === 'dark' ? 'dark' : 'light';
const INITIAL_SCENARIO: PreviewScenario =
  SCENARIOS.find((entry) => entry.id === param('scene'))?.id ?? 'ready';
const INITIAL_SESSION = param('session') !== 'off';
const INITIAL_TARGET = readTarget(param('target'));
const INITIAL_WIDTH = readFrameWidth(param('frame'));
const INITIAL_HEIGHT = readFrameHeight(param('height'));

/** The panel body, memoized: its props are stable while a drag only moves pixels. */
const StablePanel = memo(function StablePanel({
  t,
  sessionId,
  target,
}: {
  t: Translate;
  sessionId: string | undefined;
  target?: PreviewTarget;
}) {
  return <CommonsPanel t={t} sessionId={sessionId} target={target} />;
});

/**
 * Mount the real panel against a mock transport.
 *
 * The transport is installed during render, not in an effect: the panel kicks
 * off its first `status` request from a child effect, and React flushes child
 * effects before this component's own. An effect here would be one commit late
 * and the panel would hit the real network instead of the mock.
 */
function PanelMount({
  scenario,
  client,
  sourceResponse,
  locale,
  session,
  target,
}: {
  scenario: PreviewScenario;
  client: PreviewClient;
  sourceResponse: MockSourceResponse;
  locale: Locale;
  session: boolean;
  target: PreviewTarget;
}): ReactNode {
  const shared = useRef<MockState | null>(null);
  const installed = useRef<PreviewClient>();
  if (shared.current === null) shared.current = initialState();
  shared.current.sourceResponse = sourceResponse;
  if (installed.current !== client) {
    setTransport(
      createMockTransport(shared.current, {
        scenario,
        clientId: client,
        ...(scenario === 'mvp' ? {} : { contract: 'v1' }),
      }),
    );
    installed.current = client;
  }
  const t = useMemo(() => translate(locale === 'zh'), [locale]);
  return (
    <StablePanel
      key={`${client}:${session ? 'on' : 'off'}:${target}`}
      t={t}
      sessionId={session ? 'preview-session' : undefined}
      target={target === DEFAULT_TARGET ? undefined : target}
    />
  );
}

/** Segmented radio group used by every small choice in the inspector. */
function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}): ReactNode {
  return (
    <div className="pv-field">
      <span className="pv-fieldlabel">{label}</span>
      <div className="pv-seg" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className="pv-segbtn"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The preview page: inspector on the left, one resizable panel column on the right. */
export function PreviewShell(): ReactNode {
  const [scenario, setScenario] = useState<PreviewScenario>(INITIAL_SCENARIO);
  const [locale, setLocale] = useState<Locale>(INITIAL_LOCALE);
  const [theme, setTheme] = useState<Theme>(INITIAL_THEME);
  const [session, setSession] = useState(INITIAL_SESSION);
  const [client, setClient] = useState<PreviewClient>('pv-client-home');
  const [sourceResponse, setSourceResponse] = useState<MockSourceResponse>('ready');
  const [target, setTarget] = useState(INITIAL_TARGET);
  const [width, setWidth] = useState(INITIAL_WIDTH);
  const [height, setHeight] = useState(INITIAL_HEIGHT);
  const [resizing, setResizing] = useState<ResizeAxis | null>(null);
  const [runId, setRunId] = useState(0);
  const [resetFlash, setResetFlash] = useState(false);
  const drag = useRef<DragSession | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  const band = panelBand(width);
  const bandLabel = BAND_LABELS[band];

  // Confirm the reset: remounting alone is invisible when the mock is already
  // at its initial state.
  useEffect(() => {
    if (!resetFlash) return;
    const timer = setTimeout(() => setResetFlash(false), 1_400);
    return () => clearTimeout(timer);
  }, [resetFlash]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [theme, locale]);

  // Escape aborts a drag in flight: snap back to the size the drag started at.
  useEffect(() => {
    if (resizing === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const session = drag.current;
      if (session !== null) {
        setWidth(session.startWidth);
        setHeight(session.startHeight);
        drag.current = null;
      }
      setResizing(null);
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resizing]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    params.set('scene', scenario);
    params.set('theme', theme);
    params.set('lang', locale);
    params.set('frame', String(width));
    params.set('height', String(height));
    params.set('session', session ? 'on' : 'off');
    params.set('target', target);
    try {
      history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
    } catch {
      // file:// pages refuse replaceState; the URL just stops tracking state.
    }
  }, [scenario, theme, locale, width, height, session, target]);

  const meta: ScenarioMeta =
    SCENARIOS.find((entry) => entry.id === scenario) ?? (SCENARIOS[0] as ScenarioMeta);

  /**
   * Snapshot the geometry a drag needs. Everything that can change while the
   * pointer moves (stage client box, scroll offset) is re-read in `moveDrag`.
   */
  function measureDrag(
    axis: ResizeAxis,
    event: ReactPointerEvent<HTMLDivElement>,
  ): DragSession | null {
    const stage = stageRef.current;
    const box = boxRef.current;
    const frame = frameRef.current;
    if (stage === null || box === null || frame === null) return null;
    const stageRect = stage.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const style = getComputedStyle(stage);
    const padLeft = parseFloat(style.paddingLeft);
    const padTop = parseFloat(style.paddingTop);
    return {
      axis,
      pointerId: event.pointerId,
      grabX: event.clientX - frameRect.right,
      grabY: event.clientY - frameRect.bottom,
      bezelW: frameRect.width - width,
      bezelH: frameRect.height - height,
      band: box.getBoundingClientRect().height - frameRect.height,
      padX: padLeft + parseFloat(style.paddingRight),
      padY: padTop + parseFloat(style.paddingBottom),
      originX: stageRect.left + stage.clientLeft + padLeft,
      originY: stageRect.top + stage.clientTop + padTop,
      stage,
      startWidth: width,
      startHeight: height,
    };
  }

  /** Start a pointer drag on one border handle. */
  function beginDrag(axis: ResizeAxis, event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    const session = measureDrag(axis, event);
    if (session === null) return;
    const handle = event.currentTarget;
    // Keep the keyboard handle focused even though preventDefault blocks the
    // compatibility mouse events that would normally focus it.
    if (handle.tabIndex >= 0) handle.focus();
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // Without capture the drag shield would swallow the pointerup and leave
      // the page blocked; refuse the drag instead.
      return;
    }
    if (!handle.hasPointerCapture(event.pointerId)) return;
    drag.current = session;
    setResizing(axis);
  }

  /**
   * Keep the grabbed edge under the pointer: map the pointer to the edge, then
   * invert the stage's centred layout back to a size. The inversion is what
   * makes the pointer travel equal the edge travel; a centred frame otherwise
   * splits every size change across both edges and the grabbed one lags.
   */
  function moveDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const session = drag.current;
    if (session === null || session.pointerId !== event.pointerId) return;
    const { stage } = session;
    // Re-read the live scroll container: a scrollbar appearing mid-drag shrinks
    // its client box and must not shift the grabbed edge off the pointer.
    const contentLeft = session.originX - stage.scrollLeft;
    const contentTop = session.originY - stage.scrollTop;
    if (session.axis !== 'height') {
      const available = stage.clientWidth - session.padX;
      const edge = event.clientX - session.grabX - contentLeft;
      setWidth(clampFrameWidth(outerSizeForEdge(edge, available) - session.bezelW));
    }
    if (session.axis !== 'width') {
      const available = stage.clientHeight - session.padY - session.band;
      const edge = event.clientY - session.grabY - contentTop;
      setHeight(clampFrameHeight(outerSizeForEdge(edge, available) - session.bezelH));
    }
  }

  /** End the pointer drag (pointerup, pointercancel or a lost capture). */
  function endDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const session = drag.current;
    if (session === null || session.pointerId !== event.pointerId) return;
    drag.current = null;
    setResizing(null);
  }

  /** Reset one axis, or both for the corner handle, to the default size. */
  function resetAxis(axis: ResizeAxis): void {
    if (axis !== 'height') setWidth(FRAME_LIMITS.defaultWidth);
    if (axis !== 'width') setHeight(FRAME_LIMITS.defaultHeight);
  }

  /** Arrow/Shift/Home/End keyboard resizing for one axis. */
  function nudge(axis: 'width' | 'height', event: ReactKeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? FRAME_LIMITS.largeStep : FRAME_LIMITS.step;
    const isWidth = axis === 'width';
    const current = isWidth ? width : height;
    let next: number | null = null;
    if (isWidth && event.key === 'ArrowRight') next = current + step;
    else if (isWidth && event.key === 'ArrowLeft') next = current - step;
    else if (!isWidth && event.key === 'ArrowDown') next = current + step;
    else if (!isWidth && event.key === 'ArrowUp') next = current - step;
    else if (event.key === 'Home') next = isWidth ? FRAME_LIMITS.minWidth : FRAME_LIMITS.minHeight;
    else if (event.key === 'End') next = isWidth ? FRAME_LIMITS.maxWidth : FRAME_LIMITS.maxHeight;
    if (next === null) return;
    event.preventDefault();
    if (isWidth) setWidth(clampFrameWidth(next));
    else setHeight(clampFrameHeight(next));
  }

  /** Props shared by the right and bottom handles: pointer drag + accessible separator. */
  function separatorProps(axis: 'width' | 'height'): {
    role: 'separator';
    'aria-label': string;
    'aria-orientation': 'vertical' | 'horizontal';
    'aria-valuemin': number;
    'aria-valuemax': number;
    'aria-valuenow': number;
    'aria-valuetext': string;
    tabIndex: number;
    title: string;
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onLostPointerCapture: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onDoubleClick: () => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  } {
    const isWidth = axis === 'width';
    return {
      role: 'separator',
      'aria-label': isWidth ? '画幅宽度' : '画幅高度',
      'aria-orientation': isWidth ? 'vertical' : 'horizontal',
      'aria-valuemin': isWidth ? FRAME_LIMITS.minWidth : FRAME_LIMITS.minHeight,
      'aria-valuemax': isWidth ? FRAME_LIMITS.maxWidth : FRAME_LIMITS.maxHeight,
      'aria-valuenow': isWidth ? width : height,
      'aria-valuetext': isWidth ? `${width} 像素 · ${bandLabel}` : `${height} 像素`,
      tabIndex: 0,
      title: isWidth ? '拖拽调整宽度；双击重置' : '拖拽调整高度；双击重置',
      onPointerDown: (event) => beginDrag(axis, event),
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
      onDoubleClick: () => resetAxis(axis),
      onKeyDown: (event) => nudge(axis, event),
    };
  }

  return (
    <div className="pv-app" data-resizing={resizing ?? undefined}>
      <aside className="pv-inspector" aria-label="UI 状态面板">
        <header className="pv-brand">
          <span className="pv-brandmark" aria-hidden="true">
            C
          </span>
          <span className="pv-brandtext">
            <strong>DSH Commons</strong>
            <small>UI preview · mock transport</small>
          </span>
        </header>

        <section className="pv-section">
          <h2 className="pv-heading">
            <span>场景</span>
            <span className="pv-eyebrow">SCENE</span>
          </h2>
          <div className="pv-scenes" role="radiogroup" aria-label="UI 场景">
            {SCENARIOS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={entry.id === scenario}
                className="pv-scene"
                onClick={() => {
                  if (entry.id === scenario) return;
                  setScenario(entry.id);
                  setClient('pv-client-home');
                  setSourceResponse('ready');
                }}
              >
                <span className="pv-scenename">
                  {entry.name}
                  <code className="pv-sceneid">{entry.id}</code>
                </span>
                <span className="pv-sceneeffect">{entry.effect}</span>
              </button>
            ))}
          </div>
        </section>

        {scenario === 'discovery' ? (
          <section className="pv-section pv-discovery-controls">
            <h2 className="pv-heading">社区发现</h2>
            <Segmented<PreviewClient>
              label="同一账号的 DSH 客户端"
              value={client}
              options={[
                { value: 'pv-client-home', label: '家里 DSH' },
                { value: 'pv-client-work', label: '公司 DSH' },
              ]}
              onChange={setClient}
            />
            <Segmented<MockSourceResponse>
              label="校友会索引响应（下次刷新生效）"
              value={sourceResponse}
              options={[
                { value: 'ready', label: '正常' },
                { value: 'timeout', label: '超时' },
                { value: 'invalid', label: '损坏' },
                { value: 'unsupported', label: '版本不支持' },
                { value: 'withdrawn', label: '空清单' },
              ]}
              onChange={setSourceResponse}
            />
            {[
              ['站点地址', ASTRO_SITE],
              ['一次性邀请', FIRST_INVITE],
              ['校友会来源', ALUMNI_SOURCE],
              ['天文协会来源', ASSOCIATION_SOURCE],
              ['离线站点', OFFLINE_SITE],
            ].map(([label, url]) => (
              <label key={label} className="pv-field">
                <span className="pv-fieldlabel">{label}</span>
                <input
                  className="pv-sample-address"
                  readOnly
                  value={url}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
            ))}
          </section>
        ) : null}

        <section className="pv-section">
          <h2 className="pv-heading">
            <span>目标节点</span>
            <span className="pv-eyebrow">TARGET</span>
          </h2>
          <Segmented
            label="右侧面板展示的节点目录"
            value={target}
            options={PREVIEW_TARGETS.map((entry) => ({ value: entry.alias, label: entry.name }))}
            onChange={setTarget}
          />
          <p className="pv-note">
            {PREVIEW_TARGETS.find((entry) => entry.alias === target)?.effect ?? ''}
            。节点切换只是预览开关：面板内不再提供目标选择，右侧画幅只渲染业务控件。
          </p>
        </section>

        <section className="pv-section">
          <h2 className="pv-heading">
            <span>会话</span>
            <span className="pv-eyebrow">SESSION</span>
          </h2>
          <button
            type="button"
            role="switch"
            aria-checked={session}
            className="pv-switch"
            onClick={() => setSession((current) => !current)}
          >
            <span className="pv-switchtrack" aria-hidden="true">
              <span className="pv-switchthumb" />
            </span>
            <span className="pv-switchtext">
              <span>{session ? '会话可用' : '无会话'}</span>
              <small>{session ? 'sessionId = preview-session' : 'sessionId = undefined'}</small>
            </span>
          </button>
        </section>

        <section className="pv-section">
          <h2 className="pv-heading">
            <span>外观</span>
            <span className="pv-eyebrow">APPEARANCE</span>
          </h2>
          <Segmented
            label="面板语言"
            value={locale}
            options={[
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'EN' },
            ]}
            onChange={setLocale}
          />
          <Segmented
            label="主题"
            value={theme}
            options={[
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
            ]}
            onChange={setTheme}
          />
        </section>

        <section className="pv-section">
          <h2 className="pv-heading">
            <span>画幅</span>
            <span className="pv-eyebrow">FRAME</span>
          </h2>
          <div className="pv-field">
            <span className="pv-fieldlabel">面板内容宽度（预设）</span>
            <div className="pv-presets" role="group" aria-label="画幅宽度预设">
              {FRAME_WIDTH_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="pv-preset"
                  aria-pressed={width === preset}
                  title={`面板内容宽度 ${preset}px`}
                  onClick={() => setWidth(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <div className="pv-sizeline">
            <code className="pv-sizedim">
              {width} × {height}
            </code>
            <span className="pv-sizeband">{bandLabel}</span>
            <button type="button" className="pv-sizereset" onClick={() => resetAxis('both')}>
              重置画幅
            </button>
          </div>
          <p className="pv-note">
            拖拽画幅右边框、下边框或右下角可连续调整尺寸。宽度/高度句柄可聚焦：方向键 ±
            {FRAME_LIMITS.step}、Shift ±{FRAME_LIMITS.largeStep}、Home/End
            到边界、双击重置、拖拽中按 Esc 取消。
          </p>
        </section>

        <section className="pv-section">
          <button
            type="button"
            className="pv-reset"
            onClick={() => {
              setRunId((n) => n + 1);
              setResetFlash(true);
              setClient('pv-client-home');
              setSourceResponse('ready');
            }}
          >
            {resetFlash ? '已重置' : '重置 mock 数据'}
          </button>
          <p className="pv-note">
            启用/停用、调用、授权都会改写内存状态。重置会重新挂载面板，回到初始数据。
          </p>
        </section>

        <footer className="pv-footer">
          <code>pnpm --filter @dsh-commons/dsh-plugin dev:ui</code>
          <span>无节点、无 DSH 宿主、无网络请求</span>
        </footer>
      </aside>

      <main className="pv-stage" aria-label="预览画布" ref={stageRef}>
        <div className="pv-stagebox" ref={boxRef}>
          <div className="pv-frame-wrap">
            {resizing === null ? null : (
              // Visual confirmation only: the separator carries the accessible
              // value, and a live region would announce every pointer frame.
              <div className="pv-sizebadge" aria-hidden="true">
                {width} × {height} · {bandLabel}
              </div>
            )}
            <div className="pv-frame" ref={frameRef}>
              {/* Inline size on the screen, not the bezel: the panel must receive
                  exactly `width` content pixels for the container-query bands. */}
              <div className="pv-frame-screen" style={{ width, height }}>
                <PanelMount
                  key={scenario + ':' + runId}
                  scenario={scenario}
                  client={scenario === 'discovery' ? client : 'pv-client-home'}
                  sourceResponse={scenario === 'discovery' ? sourceResponse : 'ready'}
                  locale={locale}
                  session={session}
                  target={target}
                />
              </div>
              <div
                className="pv-handle pv-handle-x"
                data-active={resizing === 'width' || resizing === 'both' ? 'true' : undefined}
                {...separatorProps('width')}
              >
                <span className="pv-grip" aria-hidden="true" />
              </div>
              <div
                className="pv-handle pv-handle-y"
                data-active={resizing === 'height' || resizing === 'both' ? 'true' : undefined}
                {...separatorProps('height')}
              >
                <span className="pv-grip" aria-hidden="true" />
              </div>
              {/* Pointer-only convenience handle: resizes both borders at once,
                  so it stays out of the keyboard tab order on purpose. */}
              <div
                className="pv-handle pv-handle-corner"
                aria-hidden="true"
                data-active={resizing === 'both' ? 'true' : undefined}
                onPointerDown={(event) => beginDrag('both', event)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onLostPointerCapture={endDrag}
                onDoubleClick={() => resetAxis('both')}
              >
                <span className="pv-grip pv-grip-corner" aria-hidden="true" />
              </div>
            </div>
          </div>
          <p className="pv-caption">
            <span className="pv-captiondot" aria-hidden="true" />
            <span>{meta.name}</span>
            <span className="pv-captionsep">·</span>
            <span title="画幅内容尺寸（面板实际拿到的宽高）">
              {width} × {height} · {bandLabel}
            </span>
            <span className="pv-captionsep">·</span>
            <span>
              {locale === 'zh' ? '中文' : 'English'} · {theme} ·{' '}
              {session ? 'session' : 'no session'} · {target}
            </span>
          </p>
        </div>
      </main>
      {resizing === null ? null : (
        // Full-viewport shield owning the cursor for the whole drag. The handle
        // holds pointer capture, so the drag never needs this layer for events;
        // it exists because the cursor is picked by hit testing — and the frame
        // reflows under the pointer, which would otherwise let the panel's own
        // cursors (or native scrollbars and form controls) win on some frames.
        <div
          className="pv-dragshield"
          data-axis={resizing}
          aria-hidden="true"
          // Safety net if pointer capture is lost without a
          // `lostpointercapture`: releasing over the shield must always end it.
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      )}
    </div>
  );
}
