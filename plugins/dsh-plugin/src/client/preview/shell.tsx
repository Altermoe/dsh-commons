/**
 * Developer preview shell.
 *
 * The page has two halves: a state inspector and a phone-sized stage. The stage
 * renders the real `CommonsPanel` component tree; the inspector only chooses
 * *which* state that tree is in. Nothing here ships: `preview.tsx` is the entry
 * and `src/client/index.tsx` never imports this directory.
 *
 * State is mirrored into the query string so a reviewer can hand over an exact
 * reproduction (`?scene=offline&theme=dark&lang=zh&frame=320&session=off`).
 * @module
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { setTransport } from '../api.js';
import { CommonsPanel } from '../components/panel.js';
import { ZH } from '../locale.js';
import { createMockTransport, initialState } from '../mock/fixtures.js';
import type { PreviewScenario } from '../mock/fixtures.js';
import type { Translate, TranslateParams, Transport } from '../types.js';
import { FRAME_WIDTHS, SCENARIOS } from './scenarios.js';
import type { FrameWidth, ScenarioMeta } from './scenarios.js';

/** Panel language; the inspector stays Chinese either way. */
type Locale = 'zh' | 'en';

/** Theme applied to the host-token shim and to the inspector. */
type Theme = 'light' | 'dark';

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
const INITIAL_WIDTH: FrameWidth =
  FRAME_WIDTHS.find((width) => String(width) === param('frame')) ?? 390;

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
  runId,
  locale,
  session,
}: {
  scenario: PreviewScenario;
  runId: number;
  locale: Locale;
  session: boolean;
}): ReactNode {
  const installed = useRef<{ key: string; transport: Transport } | null>(null);
  const key = `${scenario}:${runId}`;
  if (installed.current === null || installed.current.key !== key) {
    installed.current = { key, transport: createMockTransport(initialState(), { scenario }) };
    setTransport(installed.current.transport);
  }
  const t = useMemo(() => translate(locale === 'zh'), [locale]);
  return <CommonsPanel t={t} sessionId={session ? 'preview-session' : undefined} />;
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

/** The preview page: inspector on the left, one phone frame on the right. */
export function PreviewShell(): ReactNode {
  const [scenario, setScenario] = useState<PreviewScenario>(INITIAL_SCENARIO);
  const [locale, setLocale] = useState<Locale>(INITIAL_LOCALE);
  const [theme, setTheme] = useState<Theme>(INITIAL_THEME);
  const [session, setSession] = useState(INITIAL_SESSION);
  const [width, setWidth] = useState<FrameWidth>(INITIAL_WIDTH);
  const [runId, setRunId] = useState(0);
  const [resetFlash, setResetFlash] = useState(false);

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

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    params.set('scene', scenario);
    params.set('theme', theme);
    params.set('lang', locale);
    params.set('frame', String(width));
    params.set('session', session ? 'on' : 'off');
    try {
      history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
    } catch {
      // file:// pages refuse replaceState; the URL just stops tracking state.
    }
  }, [scenario, theme, locale, width, session]);

  const meta: ScenarioMeta =
    SCENARIOS.find((entry) => entry.id === scenario) ?? (SCENARIOS[0] as ScenarioMeta);

  return (
    <div className="pv-app">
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
                onClick={() => setScenario(entry.id)}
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
          <Segmented
            label="画幅宽度"
            value={width}
            options={FRAME_WIDTHS.map((option) => ({
              value: option,
              label: `${option}`,
            }))}
            onChange={setWidth}
          />
        </section>

        <section className="pv-section">
          <button
            type="button"
            className="pv-reset"
            onClick={() => {
              setRunId((n) => n + 1);
              setResetFlash(true);
            }}
          >
            {resetFlash ? '已重置' : '重置 mock 数据'}
          </button>
          <p className="pv-note">
            启用/停用、调用、授权都会改写内存状态。重置会重新挂载面板，回到初始数据。
          </p>
        </section>

        <footer className="pv-footer">
          <code>pnpm --filter @dsh-commons/dsh-plugin preview</code>
          <span>无节点、无 DSH 宿主、无网络请求</span>
        </footer>
      </aside>

      <main className="pv-stage" aria-label="预览画布">
        <div className="pv-frame" style={{ width }}>
          <div className="pv-frame-screen">
            <PanelMount
              key={`${scenario}:${String(runId)}:${session ? 'on' : 'off'}`}
              scenario={scenario}
              runId={runId}
              locale={locale}
              session={session}
            />
          </div>
        </div>
        <p className="pv-caption">
          <span className="pv-captiondot" aria-hidden="true" />
          <span>{meta.name}</span>
          <span className="pv-captionsep">·</span>
          <span title="设计画幅；实际高度随窗口缩放">{width} × 844</span>
          <span className="pv-captionsep">·</span>
          <span>
            {locale === 'zh' ? '中文' : 'English'} · {theme} · {session ? 'session' : 'no session'}
          </span>
        </p>
      </main>
    </div>
  );
}
