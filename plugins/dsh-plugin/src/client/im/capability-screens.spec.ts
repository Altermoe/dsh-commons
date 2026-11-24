import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../types.js';
import {
  CapabilityChatScreen,
  CapabilityInfoScreen,
  capabilityChatId,
} from './capability-screens.js';
import { CapabilitySection } from './chats/capability-section.js';
import { Attachment } from './chat/attachment.js';
import { ImAppContext } from './context.js';
import type { ImAppContextValue } from './nav.js';
import { createImState } from './reducer.js';
import { ProfileScreen } from './profile-screen.js';
import { CommonsPanel } from '../components/panel.js';
import { ChatsScreen } from './chats-screen.js';

describe('verified capability channels without community data', () => {
  afterEach(() => vi.unstubAllGlobals());

  const entry: CatalogEntry = {
    nodeAlias: 'b',
    manifest: { id: 'echo.echo', version: '1.0.0', requiredScopes: ['echo.read'] },
  };
  const chatId = capabilityChatId(entry);
  const ready = { phase: 'ready', data: null, error: null } as const;
  const noop = () => {};
  const app: ImAppContextValue = {
    t: (key, params) => key.replace('{count}', String(params?.count ?? '')),
    state: createImState(),
    dispatch: noop,
    commands: { busy: false, submit: async () => null },
    ui: {
      push: noop,
      replace: noop,
      back: noop,
      reset: noop,
      sheet: noop,
      toast: noop,
      openMedia: noop,
      compose: noop,
      setFolder: noop,
      toggleCommunity: noop,
    },
    capability: {
      entries: [entry],
      dropped: [],
      nodes: [{ alias: 'b', name: 'Peer B', online: true }],
      enabledTools: [],
      status: { ...ready, data: { configured: true } },
      catalog: ready,
      tools: ready,
      detail: ready,
      busy: '',
      actionError: null,
      admin: null,
      refresh: noop,
      loadCatalog: noop,
      viewManifest: noop,
      enable: noop,
      disable: noop,
    },
    tab: 'chats',
    route: { name: 'tabs', tab: 'chats' },
    folderId: 'all',
    expandedCommunities: [],
  };

  it('shows catalog scope counts and keeps node health out of community membership', () => {
    // The unit project's JSX transform expects React in scope at render time.
    vi.stubGlobal('React', React);
    const html = renderToStaticMarkup(
      React.createElement(
        ImAppContext.Provider,
        { value: app },
        React.createElement(CapabilitySection),
        React.createElement(CapabilityChatScreen, { chatId }),
        React.createElement(CapabilityInfoScreen, { chatId, tab: 'members' }),
      ),
    );
    expect(html).toContain('Scopes (1)');
    expect(html).toContain('dshc-im-header__subtitle">b<');
    expect(html).toContain('echo.read');
    expect(html).toContain('>Function</button>');
    expect(html).not.toContain('subscribers');
    expect(html).not.toContain('>Members</button>');
    expect(html).not.toContain('Peer B');
  });

  it('keeps account demos out of a panel without community data', () => {
    vi.stubGlobal('React', React);
    const html = renderToStaticMarkup(
      React.createElement(
        ImAppContext.Provider,
        { value: app },
        React.createElement(ProfileScreen),
      ),
    );
    expect(html).toContain('Session tools');
    expect(html).toContain('Run a capability');
    expect(html).toContain('Plugin settings');
    expect(html).not.toContain('Edit profile');
    expect(html).not.toContain('Profile photo and passkeys');
  });

  it('renders navigation before the first Host response and offers settings when both services are absent', () => {
    vi.stubGlobal('React', React);
    const first = renderToStaticMarkup(React.createElement(CommonsPanel, { t: app.t }));
    expect(first).toContain('aria-label="Main navigation"');
    expect(first).toContain('aria-label="My profile"');
    const context = {
      ...app,
      capability: {
        ...app.capability,
        entries: [],
        status: { ...ready, data: { configured: false } },
      },
    };
    const empty = renderToStaticMarkup(
      React.createElement(
        ImAppContext.Provider,
        { value: context },
        React.createElement(ChatsScreen),
      ),
    );
    expect(empty).toContain('Plugin settings');
    expect(empty).not.toContain('cordis.patch.yml');
  });

  it('exposes native playback and authenticated downloads for real attachments', () => {
    vi.stubGlobal('React', React);
    const url = '/api/dsh-commons/im/media?chat=test-room&media=test-file';
    const html = renderToStaticMarkup(
      React.createElement(Attachment, {
        file: { id: 'test-file', name: 'voice.wav', url, size: 64, kind: 'audio' },
      }),
    );
    expect(html).toContain('<audio');
    expect(html).toContain('controls');
    expect(html).toContain('download="voice.wav"');
    expect(html).toContain('chat=test-room&amp;media=test-file&amp;download=1');
  });
});
