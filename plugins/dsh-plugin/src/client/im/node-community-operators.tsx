import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isInitialRequest, useRequest } from '../api.js';
import { SkeletonBlocks } from '../components/skeleton.js';
import {
  grantNodeCommunityOperator,
  isNodeCredentialFailure,
  nodeCommunityOperatorFailure,
  readNodeCommunityMembers,
  readNodeCommunitySpaces,
  type ManagedNodeTarget,
} from '../managed-nodes.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import { ListRow, Section, TextButton, TextField } from './primitives.js';
import { InfoNote } from './settings/shared.js';

type DirectoryPage<Item> = { items: Item[]; next?: string };
type DirectoryQuery = { q?: string; cursor?: string };
type Community = Awaited<ReturnType<typeof readNodeCommunitySpaces>>['items'][number];
type Member = Awaited<ReturnType<typeof grantNodeCommunityOperator>>;

function useDirectory<Item extends { id: string }>(
  read: (query: DirectoryQuery) => Promise<DirectoryPage<Item>>,
) {
  const [text, setText] = useState('');
  const q = text.trim() || undefined;
  const [state, run] = useRequest<DirectoryPage<Item>>(true, q);
  const search = useCallback(
    (cursor?: string, previous: Item[] = []) =>
      run(async () => {
        const result = await read({ q, cursor });
        return { ...result, items: [...previous, ...result.items] };
      }),
    [q, read, run],
  );
  useEffect(() => {
    const timer = setTimeout(() => void search(), q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [q, search]);

  const { data } = state;
  return {
    text,
    setText,
    state,
    reload: () => void search(),
    loadMore: data?.next ? () => void search(data.next, data.items) : undefined,
    replace(item: Item) {
      if (data) {
        const items = data.items.map((entry) => (entry.id === item.id ? item : entry));
        void run(async () => ({ ...data, items }));
      }
    },
  };
}

type DirectoryProps = { target: ManagedNodeTarget; onCredentialRejected: () => void };

function DirectoryFailure({
  failure,
  onRetry,
  onCredentialRejected,
}: {
  failure: Failure;
  onRetry?: () => void;
  onCredentialRejected: () => void;
}): ReactNode {
  const { t } = useImApp();
  const rejected = isNodeCredentialFailure(failure);
  const { code, message } = nodeCommunityOperatorFailure(t, failure);
  return (
    <>
      <InfoNote role="alert">
        {code} · {message}
      </InfoNote>
      {rejected ? (
        <TextButton label={t('Return to node list')} onClick={onCredentialRejected} />
      ) : onRetry ? (
        <TextButton label={t('Retry')} onClick={onRetry} />
      ) : null}
    </>
  );
}

function Directory<Item extends { id: string }>({
  directory,
  label,
  empty,
  row,
  onCredentialRejected,
}: {
  directory: ReturnType<typeof useDirectory<Item>>;
  label: string;
  empty: string;
  row: (entry: Item) => ReactNode;
  onCredentialRejected: () => void;
}): ReactNode {
  const { t } = useImApp();
  const { state, reload, loadMore } = directory;
  const failed = state.phase === 'error';
  return (
    <>
      <TextField
        label={label}
        value={directory.text}
        onChange={directory.setText}
        maxLength={120}
        autoComplete="off"
      />
      {isInitialRequest(state) && <SkeletonBlocks t={t} count={1} />}
      {state.data?.items.map(row)}
      {state.phase === 'ready' && state.data?.items.length === 0 && <InfoNote>{empty}</InfoNote>}
      {failed && state.error && (
        <DirectoryFailure
          failure={state.error}
          onRetry={reload}
          onCredentialRejected={onCredentialRejected}
        />
      )}
      {loadMore && !failed && (
        <TextButton
          label={t('Load more')}
          disabled={state.phase === 'loading'}
          onClick={loadMore}
        />
      )}
    </>
  );
}

function CommunityPicker({
  target,
  onSelect,
  onCredentialRejected,
}: DirectoryProps & { onSelect: (community: Community) => void }): ReactNode {
  const { t } = useImApp();
  const read = useCallback(
    (query: DirectoryQuery) => readNodeCommunitySpaces(target, query),
    [target],
  );
  const directory = useDirectory(read);
  return (
    <Directory
      directory={directory}
      label={t('Search communities')}
      empty={t('No matching communities on this node.')}
      onCredentialRejected={onCredentialRejected}
      row={(community) => (
        <ListRow
          key={community.id}
          title={community.title}
          icon="community"
          chevron
          disabled={directory.state.phase !== 'ready'}
          onClick={() => onSelect(community)}
        />
      )}
    />
  );
}

const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;

function MemberPicker({
  target,
  community,
  onChangeCommunity,
  onCredentialRejected,
}: DirectoryProps & { community: Community; onChangeCommunity: () => void }): ReactNode {
  const { t, ui } = useImApp();
  const read = useCallback(
    (query: DirectoryQuery) => readNodeCommunityMembers(target, community.id, query),
    [target, community.id],
  );
  const directory = useDirectory(read);
  const [grantRevision, setGrantRevision] = useState(0);
  const [granting, grant] = useRequest<Member>(false, String(grantRevision));
  const busy = granting.phase === 'loading';
  const credentialRejected = granting.error && isNodeCredentialFailure(granting.error);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const authorize = (member: Member) => {
    const account = t('Account ending in {suffix}', { suffix: member.id.slice(-8) });
    ui.sheet({
      title: t('Grant community management'),
      subtitle: t(
        'Grant {member} ({account}) access to discovery settings and invitations for {community}?',
        {
          member: member.displayName,
          account,
          community: community.title,
        },
      ),
      items: [
        {
          id: 'grant-community-management',
          icon: 'shield',
          label: t('Grant access'),
          onSelect: () => {
            if (!mounted.current) {
              ui.toast(
                t('The community selection changed. Choose the community and member again.'),
              );
              return;
            }
            void grant(() => grantNodeCommunityOperator(target, community.id, member.id)).then(
              (authorized) => {
                if (!authorized) return;
                directory.replace(authorized);
                ui.toast(
                  t('Community management granted to {member}.', {
                    member: authorized.displayName,
                  }),
                );
              },
            );
          },
        },
      ],
    });
  };

  return (
    <>
      <fieldset className="dshc-im-commons-fields" disabled={busy || !!credentialRejected}>
        <ListRow
          title={community.title}
          icon="community"
          right={<TextButton label={t('Change community')} onClick={onChangeCommunity} />}
        />
        <Directory
          directory={directory}
          label={t('Search members by display name')}
          empty={t('No active members match your search.')}
          onCredentialRejected={onCredentialRejected}
          row={(member) => {
            const description = [
              t(ROLE_LABELS[member.role]),
              t('Account ending in {suffix}', { suffix: member.id.slice(-8) }),
              ...(member.canManage ? [t('Already authorized')] : []),
            ].join(' · ');
            return (
              <ListRow
                key={member.id}
                title={member.displayName}
                subtitle={description}
                ariaDescription={description}
                icon={member.canManage ? 'shield' : 'profile'}
                disabled={member.canManage || directory.state.phase !== 'ready'}
                onClick={() => authorize(member)}
              />
            );
          }}
        />
      </fieldset>
      {busy && <InfoNote role="status">{t('Granting community management…')}</InfoNote>}
      {granting.error && (
        <DirectoryFailure
          failure={granting.error}
          onRetry={() => {
            setGrantRevision((revision) => revision + 1);
            directory.reload();
          }}
          onCredentialRejected={onCredentialRejected}
        />
      )}
    </>
  );
}

export function NodeCommunityOperators(props: DirectoryProps): ReactNode {
  const { t } = useImApp();
  const [community, setCommunity] = useState<Community>();
  return (
    <Section title={t('Community operator grants')}>
      <InfoNote>
        {t(
          'Grant an active member access to discovery settings and invitations for one community. The member must verify their Passkey in Community accounts.',
        )}
      </InfoNote>
      {community ? (
        <MemberPicker
          key={community.id}
          {...props}
          community={community}
          onChangeCommunity={() => setCommunity(undefined)}
        />
      ) : (
        <CommunityPicker {...props} onSelect={setCommunity} />
      )}
    </Section>
  );
}
