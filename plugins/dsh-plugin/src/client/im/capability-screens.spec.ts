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

  function renderChats(context: ImAppContextValue): string {
    vi.stubGlobal('React', React);
    return renderToStaticMarkup(
      React.createElement(
        ImAppContext.Provider,
        { value: context },
        React.createElement(ChatsScreen),
      ),
    );
  }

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
        React.createElement(ProfileScreen, { routes: [app.route] }),
      ),
    );
    expect(html).toContain('Session tools');
    expect(html).toContain('Run a capability');
    expect(html).toContain('Plugin settings');
    expect(html).not.toContain('Edit profile');
    expect(html).not.toContain('Profile photo and passkeys');
  });

  it('renders navigation and waits for the first Host response before offering discovery', () => {
    vi.stubGlobal('React', React);
    const first = renderToStaticMarkup(React.createElement(CommonsPanel, { t: app.t }));
    expect(first).toContain('aria-label="Main navigation"');
    expect(first).toContain('aria-label="Favorites"');
    expect(first).toContain('aria-label="My profile"');
    expect(first).toContain('Loading…');
    expect(first).not.toContain('Discover &amp; join');
    const empty = renderChats({
      ...app,
      capability: {
        ...app.capability,
        entries: [],
        status: { ...ready, data: { configured: false } },
      },
    });
    expect(empty).toContain('Discover &amp; join');
    expect(empty).not.toContain('This Host does not provide');
    expect(empty).not.toContain('Plugin settings');
    expect(empty).not.toContain('cordis.patch.yml');
  });

  it('shows discovery and verified tools when saved messages are the only conversation', () => {
    const savedOnly = createImState();
    savedOnly.chats.push({ id: 'saved', kind: 'saved', color: '', myRole: 'owner' });
    const html = renderChats({
      ...app,
      state: savedOnly,
      capability: {
        ...app.capability,
        dropped: [{ id: 'invalid-tool' }],
        status: { ...ready, data: { configured: true, community: savedOnly } },
      },
    });
    expect(html).not.toContain('Saved Messages');
    expect(html).toContain('echo.echo');
    expect(html).toContain('Discover &amp; join');
    expect(html).not.toContain('entries dropped');
  });

  it('keeps errors out of the list and distinguishes an empty folder from no available sites', () => {
    const failure = { code: 'PEER_UNREACHABLE', message: 'Could not reach site A' };
    const failed = { phase: 'error', data: null, error: failure } as const;
    const capability = { ...app.capability, status: failed, catalog: failed, entries: [] };
    const empty = renderChats({ ...app, capability });
    expect(empty).toContain('Discover &amp; join');
    expect(empty).not.toContain(failure.code);
    expect(empty).not.toContain(failure.message);
    expect(empty).not.toContain('Capability channels');
    const state = createImState();
    state.chats.push({
      id: 'site-b-room',
      title: 'Group on site B',
      kind: 'group',
      color: '',
      myRole: 'member',
    });
    state.discovery = {
      accounts: [
        { origin: 'https://a.test', signedIn: false, operator: false, issue: failure.code },
        { origin: 'https://b.test', signedIn: true, operator: false },
      ],
      sources: [],
      recommendedSources: [],
      verified: {},
    };
    const partial = {
      ...app,
      state,
      capability: {
        ...capability,
        status: { ...ready, data: { configured: true, community: state } },
      },
    };
    const all = renderChats(partial);
    expect(all).toContain('Group on site B');
    expect(all).not.toContain('Discover &amp; join');
    expect(all).not.toContain(failure.message);
    const filtered = renderChats({ ...partial, folderId: 'channels' });
    expect(filtered).toContain('No chats in this folder');
    expect(filtered).not.toContain('Discover &amp; join');
  });

  it('offers discovery for public previews but hides the button after joining an empty community', () => {
    const state = createImState();
    state.chats.push({
      id: 'preview-room',
      kind: 'group',
      color: '',
      isPublic: true,
      canJoin: true,
    });
    expect(renderChats({ ...app, state })).toContain('Discover &amp; join');

    state.communities.push({
      id: 'empty-community',
      packageId: 'club',
      title: 'Quiet club',
      description: '',
      color: '',
      memberCount: 1,
      ownerId: 'owner',
      chatIds: [],
      isMember: true,
      canAddChats: false,
    });
    const joined = renderChats({ ...app, state });
    expect(joined).toContain('Quiet club');
    expect(joined).not.toContain('Discover &amp; join');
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
