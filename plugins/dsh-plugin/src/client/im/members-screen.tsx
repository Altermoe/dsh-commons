/** Member directory. */
import { useState, type ReactNode } from 'react';
import { isInitialRequest } from '../api.js';
import { useImApp } from './context.js';
import { addressHost } from './discovery.js';
import type { ImUser } from './types.js';
import { canCreateRoom, groupUsersByLetter, memberDirectory, presenceText } from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  PageFeedback,
  Screen,
  SearchField,
  Section,
  SelectField,
  TextButton,
} from './primitives.js';
import { useImView } from './use-view.js';

/** One directory row: avatar with presence, name and handle. */
function MemberRow({ user }: { user: ImUser }): ReactNode {
  const { t, ui } = useImApp();
  const subtitle = user.username === undefined ? presenceText(user, t) : `@${user.username}`;
  return (
    <button
      type="button"
      className="dshc-im-row"
      onClick={() => ui.push({ name: 'user', userId: user.id })}
    >
      <Avatar
        name={user.name}
        src={user.avatarUrl}
        color={user.color}
        online={user.online}
        size="lg"
      />
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{user.name}</span>
        {subtitle ? <span className="dshc-im-row__subtitle">{subtitle}</span> : null}
      </span>
    </button>
  );
}

/** Members root tab. */
export function MembersScreen(): ReactNode {
  const { t, state, ui, capability } = useImApp();
  const [selectedSite, selectSite] = useState('');
  const [query, setQuery] = useState('');
  const accounts = (state.discovery?.accounts ?? []).filter((account) => account.directoryRef);
  const site = accounts.find((account) => account.origin === selectedSite) ?? accounts[0];
  const directory = useImView('directory', site?.directoryRef ?? '', !!site, {
    query: query.trim().slice(0, 120),
  });
  const loadingMembers = isInitialRequest(capability.status) || directory.loading;
  const members = state.features ? (directory.page?.items ?? []) : memberDirectory(state);
  const sections = groupUsersByLetter(members);
  const canCreate = canCreateRoom(state);
  return (
    <Screen
      header={
        site || canCreate ? (
          <header className="dshc-im-tabhead">
            <div className="dshc-im-tabhead__row">
              {site ? (
                <SearchField
                  value={query}
                  onChange={setQuery}
                  placeholder={t('Search members')}
                  maxLength={120}
                />
              ) : null}
              {canCreate ? (
                <IconButton icon="compose" label={t('Create')} onClick={() => ui.compose()} />
              ) : null}
            </div>
          </header>
        ) : undefined
      }
    >
      <Section>
        {accounts.length > 1 && site ? (
          <SelectField
            label={t('Community site')}
            value={site.origin}
            options={accounts.map(({ origin }) => ({ id: origin, title: addressHost(origin) }))}
            onChange={selectSite}
          />
        ) : null}
        <PageFeedback {...directory} busy={loadingMembers} />
        {members.length === 0 ? (
          loadingMembers || (!directory.page && directory.failure) ? null : (
            <div className="dshc-im-emptywrap">
              <EmptyState
                icon="contacts"
                title={t(query.trim() ? 'No results' : 'No members yet')}
                text={
                  query.trim() ? undefined : t('Members of your groups and channels appear here.')
                }
              />
            </div>
          )
        ) : (
          sections.map((section) => (
            <div className="dshc-im-contactgroup" key={section.key}>
              <h4 className="dshc-im-letter">{section.key}</h4>
              {section.users.map((user) => (
                <MemberRow key={user.id} user={user} />
              ))}
            </div>
          ))
        )}
        {directory.more ? (
          <TextButton
            label={t('Load more members')}
            onClick={directory.more}
            disabled={directory.busy}
          />
        ) : null}
      </Section>
    </Screen>
  );
}
