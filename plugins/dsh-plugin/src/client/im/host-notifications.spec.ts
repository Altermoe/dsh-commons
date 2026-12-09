import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZH } from '../locale.js';
import type { CatalogPayload, RequestState, StatusPayload, Translate } from '../types.js';
import type { HostNotice } from './host-notices.js';
import { HostNoticeBanner, HostNotificationsScreen } from './host-notifications.js';

const app = {
  t: ((key, params) =>
    (ZH[key] ?? key).replace('{count}', String(params?.count))) satisfies Translate,
  ui: { back: vi.fn(), push: vi.fn() },
  capability: {
    refresh: vi.fn(),
    status: {
      phase: 'ready',
      data: { configured: true },
      error: null,
    } as RequestState<StatusPayload>,
    catalog: { phase: 'ready', data: { entries: [] }, error: null } as RequestState<CatalogPayload>,
  },
};
vi.mock('./context.js', () => ({ useImApp: () => app }));

const notices: HostNotice[] = [
  {
    id: 'catalog',
    kind: 'catalog',
    code: 'PEER_UNREACHABLE',
    source: 'local',
    message: 'offline',
    details: { endpoint: 'https://node.test' },
  },
  { id: 'site', kind: 'site', source: 'https://east.test', code: 'IM_COMMUNITY_SIGN_IN_REQUIRED' },
  { id: 'unsupported', kind: 'unsupported' },
];

function banner(visible: readonly HostNotice[]) {
  return renderToStaticMarkup(
    React.createElement(HostNoticeBanner, {
      notices: visible,
      onOpen: vi.fn(),
      onDismiss: vi.fn(),
    }),
  );
}

function panel(active: readonly HostNotice[]) {
  return renderToStaticMarkup(React.createElement(HostNotificationsScreen, { notices: active }));
}

describe('Host notification surfaces', () => {
  beforeEach(() => vi.stubGlobal('React', React));
  afterEach(() => vi.unstubAllGlobals());

  it('summarizes active problems in one banner and keeps diagnostics in the panel', () => {
    const html = banner(notices);
    expect(html).toContain('无法加载能力频道 · local');
    expect(html).toContain('共 3 条通知');
    expect(html).toContain('查看解决办法');
    expect(html).toContain('aria-label="关闭顶部提示"');
    expect(html).not.toContain('PEER_UNREACHABLE');
    expect(banner([])).toBe('');
  });

  it('keeps the source, original diagnostics and concrete repair steps for each problem', () => {
    const html = panel(notices);
    expect(html).toContain('通知面板');
    expect(html).toContain('PEER_UNREACHABLE');
    expect(html).toContain('offline');
    expect(html).toContain('https://node.test');
    expect(html).toContain('在插件设置中核对节点地址');
    expect(html).toContain('社区站点需要登录 · east.test');
    expect(html).toContain('登录该站点并完成验证');
    expect(html).toContain('勾选“启用社区发现与聊天”并保存');
  });

  it('waits for the Host before reporting an empty panel, then keeps it during refresh', () => {
    const { status, catalog } = app.capability;
    app.capability.status = { phase: 'loading', data: null, error: null };
    try {
      expect(panel([])).toContain('正在加载…');
      expect(panel([])).not.toContain('暂无通知');

      app.capability.status = { ...status, phase: 'loading' };
      app.capability.catalog = { ...catalog, phase: 'loading' };
      expect(panel([])).not.toContain('正在加载…');
      expect(panel([])).toContain('暂无通知');
    } finally {
      app.capability.status = status;
      app.capability.catalog = catalog;
    }
    expect(panel([])).toContain('暂无通知');
  });
});
