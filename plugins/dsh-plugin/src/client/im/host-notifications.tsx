import type { ReactNode } from 'react';
import { isInitialRequest, jsonText } from '../api.js';
import { SkeletonFeed } from '../components/skeleton.js';
import type { Translate } from '../types.js';
import { useImApp } from './context.js';
import { addressHost } from './discovery.js';
import type { HostNotice } from './host-notices.js';
import { Icon } from './icons.js';
import { EmptyState, IconButton, Screen, ScreenHeader, TextButton } from './primitives.js';

/** The referenced settings and account screens are also available without a chat open. */
interface NoticeCopy {
  title: string;
  remedy: string;
  destination?: 'settings' | 'accounts';
}

const NODE_REMEDY =
  'Check the node address in Plugin settings and ask its administrator to confirm the node is running. Then retry.';
const KEY_REMEDY =
  'In Plugin settings, check that the node signing key points to a file the DSH Host can read.';
const NODE_REMEDIES = new Map([
  ['PEER_UNREACHABLE', NODE_REMEDY],
  [
    'PEER_OUTBOUND_DENIED',
    'Confirm the node address with its administrator and ask them to check the outbound access policy.',
  ],
  [
    'CATALOG_SIGNATURE_INVALID',
    'Verify the node’s public key with its administrator, then correct the peer key in Plugin settings.',
  ],
]);

function siteCopy(code?: string): NoticeCopy {
  switch (code) {
    case 'IM_AUTH_EXPIRED':
    case 'IM_COMMUNITY_SIGN_IN_REQUIRED':
      return {
        title: 'The community site needs you to sign in',
        remedy: 'Open Community accounts, sign in to this site and complete verification.',
        destination: 'accounts',
      };
    case 'IM_COMMUNITY_UNVERIFIED':
      return {
        title: 'The community site could not be verified',
        remedy: 'Confirm the site address and identity with the organizer before connecting again.',
      };
    case 'IM_COMMUNITY_OFFLINE':
      return {
        title: 'The community site is offline',
        remedy:
          'Check your connection and ask the site administrator to restore service. Then retry.',
      };
    default:
      return {
        title: 'Could not load this community site',
        remedy:
          'Retry the connection. If it still fails, send the error code to the site administrator.',
      };
  }
}

function noticeCopy(notice: HostNotice): NoticeCopy {
  switch (notice.kind) {
    case 'unsupported':
      return {
        title: 'This Host does not provide community chats',
        remedy:
          'In Plugin settings, turn on “Enable community discovery and chats” and save. If it is already on, ask the Host administrator to check the Commons plugin.',
        destination: 'settings',
      };
    case 'configuration':
      return {
        title: 'Commons needs a configuration change',
        remedy: ['COMMONS_PLUGIN_KEY_UNAVAILABLE', 'COMMONS_PLUGIN_NOT_CONFIGURED'].includes(
          notice.code ?? '',
        )
          ? KEY_REMEDY
          : 'Open Plugin settings, correct the configuration reported in the error and save your changes.',
        destination: 'settings',
      };
    case 'community':
      return {
        title: 'Could not load community chats',
        remedy:
          'Retry to reload the chats. If the error persists, ask the Host administrator to check the community service using the error details.',
      };
    case 'node':
    case 'catalog':
      return {
        title:
          notice.kind === 'node' ? 'The node is unavailable' : 'Could not load capability channels',
        remedy:
          NODE_REMEDIES.get(notice.code ?? '') ??
          (notice.kind === 'node'
            ? NODE_REMEDY
            : 'Check the node address in Plugin settings. If the catalog still fails to load, send the error details to the node administrator.'),
        destination: 'settings',
      };
    case 'verification':
      return {
        title: '{count} entries dropped by verification',
        remedy:
          'Ask the publisher to check the manifest and signing key, then refresh the catalog.',
      };
    case 'site':
      return siteCopy(notice.code);
    case 'session':
      return {
        title: 'Session tools are unavailable',
        remedy:
          'Open the DSH chat where you want to use the tool, open Commons from that chat and enable the tool again.',
      };
    case 'status':
      return {
        title: 'Could not read the DSH Host status',
        remedy:
          'Check your connection to DSH and retry. If the Host still does not respond, ask its administrator to check that Commons is running.',
      };
  }
}

function noticeTitle(t: Translate, notice: HostNotice, copy: NoticeCopy): string {
  const title = t(copy.title, { count: notice.count });
  return notice.source ? `${title} · ${addressHost(notice.source)}` : title;
}

export function HostNoticeBanner({
  notices,
  onOpen,
  onDismiss,
}: {
  notices: readonly HostNotice[];
  onOpen: () => void;
  onDismiss: () => void;
}): ReactNode {
  const { t } = useImApp();
  const first = notices[0];
  if (!first) return null;
  return (
    <header className="dshc-im-notice-banner" aria-live="polite">
      <button type="button" className="dshc-im-notice-banner__open" onClick={onOpen}>
        <Icon name="warning" size={17} />
        <span className="dshc-im-notice-banner__summary">
          {noticeTitle(t, first, noticeCopy(first))}
          {notices.length > 1 && <> · {t('{count} notices', { count: notices.length })}</>}
        </span>
        <span className="dshc-im-notice-banner__link">{t('View solutions')}</span>
      </button>
      <IconButton icon="close" size="sm" label={t('Dismiss banner')} onClick={onDismiss} />
    </header>
  );
}

function HostNoticeRow({ notice }: { notice: HostNotice }): ReactNode {
  const { t, ui, capability } = useImApp();
  const copy = noticeCopy(notice);
  return (
    <li className="dshc-im-notice">
      <h3>{noticeTitle(t, notice, copy)}</h3>
      <p>{t(copy.remedy)}</p>
      {(notice.code || notice.message || notice.details !== undefined) && (
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          {notice.code && <code>{notice.code}</code>}
          {notice.message && <p>{notice.message}</p>}
          {notice.details !== undefined && (
            <pre className="dshc-u-json">{jsonText(notice.details)}</pre>
          )}
        </details>
      )}
      <div className="dshc-im-notice__actions">
        {copy.destination === 'settings' && (
          <TextButton
            label={t('Plugin settings')}
            onClick={() => ui.push({ name: 'settings', page: 'plugin' })}
          />
        )}
        {copy.destination === 'accounts' && (
          <TextButton
            label={t('Community accounts')}
            onClick={() => ui.push({ name: 'community-accounts', origin: notice.source })}
          />
        )}
        {notice.kind !== 'session' && (
          <TextButton label={t('Retry')} onClick={() => capability.refresh()} />
        )}
      </div>
    </li>
  );
}

export function HostNotificationsScreen({
  notices,
}: {
  notices: readonly HostNotice[];
}): ReactNode {
  const { t, ui, capability } = useImApp();
  const loading = isInitialRequest(capability.status) || isInitialRequest(capability.catalog);
  return (
    <Screen header={<ScreenHeader title={t('Notification center')} onBack={ui.back} />}>
      {notices.length === 0 ? (
        loading ? (
          <SkeletonFeed t={t} count={3} />
        ) : (
          <EmptyState icon="bell" title={t('No active notifications')} />
        )
      ) : (
        <ul className="dshc-im-notices">
          {notices.map((notice) => (
            <HostNoticeRow key={notice.id} notice={notice} />
          ))}
        </ul>
      )}
    </Screen>
  );
}
