import { useState } from 'react';
import type { ReactNode } from 'react';
import { clearSharedHistoryItem, confirmAction } from '../chats/sheets.js';
import type { ImCommand } from '../commands.js';
import { useImApp } from '../context.js';
import { PersonRow } from '../info/shared.js';
import {
  canManageChat,
  chatKindLabel,
  chatMembers,
  chatTitle,
  communityForChat,
  communityOperations,
} from '../model.js';
import type { ImSheetItem } from '../nav.js';
import {
  ChipTabs,
  EmptyState,
  ListRow,
  PageFeedback,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextButton,
  TextField,
} from '../primitives.js';
import { AvatarColorPicker } from '../settings/shared.js';
import type { ImAuditEntry, ImChat, ImRoomKind } from '../types.js';
import { useImView, withView } from '../use-view.js';

const AUDIT_LABELS: Partial<Record<ImCommand['action'], string>> = {
  'im.channel.create': 'Room created',
  'im.channel.update': 'Room details updated',
  'im.channel.move': 'Community link updated',
  'im.channel.archive': 'Shared archive updated',
  'im.channel.delete': 'Room deleted',
  'im.channel.slowmode': 'Slow mode updated',
  'im.members.add': 'Member added',
  'im.members.remove': 'Member removed',
  'im.members.role': 'Member role updated',
  'im.members.ban': 'Member banned',
  'im.messages.announce': 'Announcement published',
  'im.messages.pin': 'Shared pin updated',
  'im.messages.delete': 'Shared messages deleted',
  'im.messages.clear': 'Shared history cleared',
};

function AuditList({ entries }: { entries: ImAuditEntry[] }): ReactNode {
  const { t } = useImApp();
  if (entries.length === 0) {
    return <p className="dshc-im-emptyinline">{t('No operations recorded yet.')}</p>;
  }
  return (
    <ul className="dshc-im-ops-audit">
      {entries.map((entry) => (
        <li key={entry.id} className="dshc-im-ops-audit__entry">
          <strong>{t(AUDIT_LABELS[entry.action as ImCommand['action']] ?? entry.action)}</strong>
          <span title={entry.chatId}>
            {entry.chatTitle} · {entry.chatId}
          </span>
          <span title={entry.actorId}>
            {entry.actorName} ·{' '}
            <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
          </span>
        </li>
      ))}
    </ul>
  );
}

function RoomDetails({ chat }: { chat: ImChat }): ReactNode {
  const { t, state, commands } = useImApp();
  const [title, setTitle] = useState(chat.title ?? '');
  const [description, setDescription] = useState(chat.description ?? '');
  const [kind, setKind] = useState<ImRoomKind>(chat.kind === 'channel' ? 'channel' : 'group');
  const [color, setColor] = useState(chat.color);
  const [destination, setDestination] = useState<string | null>(null);
  const currentCommunity = communityForChat(state, chat.id);
  const currentId = currentCommunity?.id ?? '';
  const targetId = destination ?? currentId;
  const canMove =
    currentCommunity === undefined ||
    (chat.site
      ? (currentCommunity.canManageRooms ?? currentCommunity.canManage)
      : currentCommunity.canAddChats);
  const destinations = state.communities.filter(
    (entry) => entry.canAddChats && (!chat.site || entry.site === chat.site),
  );
  const editable =
    title.trim() !== '' &&
    (title.trim() !== chat.title ||
      description.trim() !== (chat.description ?? '') ||
      kind !== chat.kind ||
      color !== chat.color);
  return (
    <>
      <Section title={t('Room details')}>
        <TextField label={t('Name')} value={title} onChange={setTitle} maxLength={80} />
        <TextField
          label={t('Description')}
          value={description}
          onChange={setDescription}
          multiline
          maxLength={200}
        />
        <SelectField
          label={t('Room type')}
          value={kind}
          options={[
            { id: 'group', title: t('Group') },
            { id: 'channel', title: t('Channel') },
          ]}
          onChange={(value) => setKind(value === 'channel' ? 'channel' : 'group')}
        />
        <div className="dshc-im-pad">
          <AvatarColorPicker label={t('Avatar colour')} value={color} onChange={setColor} />
        </div>
        <div className="dshc-im-pad">
          <PrimaryButton
            label={t('Save room details')}
            disabled={!editable || commands.busy}
            onClick={() =>
              void commands.submit({
                action: 'im.channel.update',
                chatId: chat.id,
                title,
                description,
                kind,
                color,
              })
            }
          />
        </div>
      </Section>
      {canMove && (currentCommunity !== undefined || destinations.length > 0) ? (
        <Section title={t('Community link')}>
          <SelectField
            label={t('Community')}
            value={targetId}
            onChange={setDestination}
            options={[{ id: '', title: t('No community') }, ...destinations]}
          />
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Save community link')}
              disabled={
                targetId === currentId ||
                commands.busy ||
                (targetId !== '' && !destinations.some(({ id }) => id === targetId))
              }
              onClick={() =>
                void commands
                  .submit({
                    action: 'im.channel.move',
                    chatId: chat.id,
                    communityId: targetId || null,
                  })
                  .then((receipt) => {
                    if (receipt !== null) setDestination(null);
                  })
              }
            />
          </div>
        </Section>
      ) : currentCommunity === undefined ? null : (
        <Section title={t('Linked community')}>
          <p className="dshc-im-emptyinline">{currentCommunity.title}</p>
        </Section>
      )}
    </>
  );
}

function RoomMembers({ chat }: { chat: ImChat }): ReactNode {
  const base = useImApp();
  const directory = useImView('members', chat.id, !!chat.allowedActions?.manage);
  const app = { ...base, state: withView(base.state, directory.page) };
  const { t, state, ui, commands } = app;
  const [candidate, setCandidate] = useState('');
  const members = chatMembers(state, state.chats.find((item) => item.id === chat.id) ?? chat);
  const owner = chat.allowedActions?.role ?? chat.myRole === 'owner';
  const banned = chat.bannedUserIds ?? [];
  const people = chat.memberCandidates ?? [];
  const candidates = people.filter(
    ({ id }) => !chat.memberIds?.includes(id) && !banned.includes(id),
  );

  const memberActions = (member: (typeof members)[number]) => {
    const items: ImSheetItem[] = [];
    if (owner && member.role !== 'owner') {
      const admin = member.role === 'admin';
      items.push({
        id: 'role',
        icon: 'shield',
        label: admin ? t('Revoke admin role') : t('Make admin'),
        onSelect: () =>
          void commands.submit({
            action: 'im.members.role',
            chatId: chat.id,
            userId: member.id,
            role: admin ? 'member' : 'admin',
          }),
      });
    }
    if (member.role === 'member') {
      for (const ban of [false, true]) {
        const label = ban ? t('Ban member') : t('Remove member');
        items.push({
          id: ban ? 'ban' : 'remove',
          icon: 'lock',
          label,
          danger: true,
          onSelect: () =>
            confirmAction(app, {
              title: chatTitle(chat),
              subtitle: member.name,
              label,
              onConfirm: () =>
                void commands.submit({
                  action: ban ? 'im.members.ban' : 'im.members.remove',
                  chatId: chat.id,
                  userId: member.id,
                }),
            }),
        });
      }
    }
    ui.sheet({ title: member.name, items });
  };

  return (
    <>
      {chat.allowedActions?.manage ? (
        <Section title={t('Add member')}>
          <TextField
            label={t('Community account ID')}
            value={candidate}
            maxLength={36}
            onChange={setCandidate}
          />
          <PrimaryButton
            label={t('Add member')}
            disabled={commands.busy || candidate.trim().length !== 36}
            onClick={() =>
              void commands
                .submit({ action: 'im.members.add', chatId: chat.id, accountId: candidate.trim() })
                .then((receipt) => {
                  if (receipt) setCandidate('');
                })
            }
          />
        </Section>
      ) : null}
      {candidates.length === 0 ? null : (
        <Section title={t('Add member')}>
          <SelectField
            label={t('Member')}
            value={candidate}
            onChange={setCandidate}
            options={[
              { id: '', title: t('Choose a member') },
              ...candidates.map(({ id, name }) => ({ id, title: name })),
            ]}
          />
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Add member')}
              disabled={commands.busy || !candidates.some(({ id }) => id === candidate)}
              onClick={() =>
                void commands
                  .submit({ action: 'im.members.add', chatId: chat.id, userId: candidate })
                  .then((receipt) => {
                    if (receipt !== null) setCandidate('');
                  })
              }
            />
          </div>
        </Section>
      )}
      <Section title={t('Members')}>
        <PageFeedback {...directory} busy={directory.loading && members.length === 0} />
        {members.map((member) => (
          <PersonRow
            key={member.id}
            user={member}
            role={member.role}
            onClick={
              !commands.busy && (member.role === 'member' || (owner && member.role === 'admin'))
                ? () => memberActions(member)
                : undefined
            }
          />
        ))}
        {directory.more ? (
          <TextButton
            label={t('Load more members')}
            disabled={directory.busy}
            onClick={directory.more}
          />
        ) : null}
      </Section>
      {banned.length === 0 ? null : (
        <Section title={t('Banned members')}>
          {people
            .filter(({ id }) => banned.includes(id))
            .map((person) => (
              <PersonRow key={person.id} user={person} />
            ))}
        </Section>
      )}
    </>
  );
}

function RoomContent({ chat }: { chat: ImChat }): ReactNode {
  const app = useImApp();
  const { t, commands } = app;
  const [announcement, setAnnouncement] = useState('');
  const [interval, setIntervalText] = useState(String(chat.slowmodeSeconds ?? 0));
  const seconds = Number(interval);
  const validInterval = interval.trim() !== '' && Number.isSafeInteger(seconds) && seconds >= 0;
  const archived = chat.sharedArchived === true;
  const clear = clearSharedHistoryItem(app, chat);

  const updateArchive = () => {
    const label = archived ? t('Restore room for everyone') : t('Archive room for everyone');
    confirmAction(app, {
      title: chatTitle(chat),
      subtitle: archived
        ? t('Restore the room to the active list for all members.')
        : t('Members can read archived history. Sending and announcements will stop.'),
      label,
      icon: 'archive',
      onConfirm: () =>
        void commands.submit({
          action: 'im.channel.archive',
          chatId: chat.id,
          archived: !archived,
        }),
    });
  };
  const deleteRoom = () =>
    confirmAction(app, {
      title: chatTitle(chat),
      subtitle: t(
        'This permanently deletes the room, its memberships and its history for all members.',
      ),
      label: t('Delete room for everyone'),
      onConfirm: () => void commands.submit({ action: 'im.channel.delete', chatId: chat.id }),
    });

  return (
    <>
      {chat.kind === 'channel' && (chat.allowedActions?.announce ?? !archived) ? (
        <Section title={t('Announcement')}>
          <TextField
            label={t('Announcement text')}
            value={announcement}
            onChange={setAnnouncement}
            multiline
            maxLength={8000}
          />
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Publish announcement')}
              disabled={commands.busy || announcement.trim() === ''}
              onClick={() =>
                void commands
                  .submit({ action: 'im.messages.announce', chatId: chat.id, text: announcement })
                  .then((receipt) => {
                    if (receipt !== null)
                      setAnnouncement((current) => (current === announcement ? '' : current));
                  })
              }
            />
          </div>
        </Section>
      ) : null}
      {chat.kind === 'group' ? (
        <Section title={t('Slow mode')}>
          <TextField
            label={t('Interval in seconds')}
            value={interval}
            onChange={setIntervalText}
            hint={t('Zero disables slow mode.')}
          />
          <div className="dshc-im-pad">
            <PrimaryButton
              label={t('Save slow mode')}
              disabled={commands.busy || !validInterval || seconds === (chat.slowmodeSeconds ?? 0)}
              onClick={() =>
                void commands.submit({ action: 'im.channel.slowmode', chatId: chat.id, seconds })
              }
            />
          </div>
        </Section>
      ) : null}
      <Section title={t('For all members')}>
        <ListRow
          icon="trash"
          tone="error"
          title={clear.label}
          danger
          onClick={clear.disabled ? undefined : clear.onSelect}
        />
        <ListRow
          icon="archive"
          tone="warn"
          title={archived ? t('Restore room for everyone') : t('Archive room for everyone')}
          onClick={commands.busy ? undefined : updateArchive}
        />
        <ListRow
          icon="trash"
          tone="error"
          title={t('Delete room for everyone')}
          danger
          onClick={commands.busy ? undefined : deleteRoom}
        />
      </Section>
    </>
  );
}

function RoomOperations({ chat }: { chat: ImChat }): ReactNode {
  const { t, state, ui } = useImApp();
  const [tab, setTab] = useState<'details' | 'members' | 'content' | 'audit'>('details');
  const liveAudit = useImView('audit', chat.id, !!chat.allowedActions?.manage && tab === 'audit');
  return (
    <Screen
      header={
        <ScreenHeader
          title={chatTitle(chat)}
          subtitle={chat.sharedArchived === true ? t('Shared archive') : t('Manage room')}
          onBack={ui.back}
        />
      }
    >
      <div className="dshc-im-pad">
        <ChipTabs
          label={t('Room operations')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'details', label: t('Details') },
            { value: 'members', label: t('Members') },
            { value: 'content', label: t('Content') },
            { value: 'audit', label: t('Audit') },
          ]}
        />
      </div>
      {tab === 'details' ? <RoomDetails chat={chat} /> : null}
      {tab === 'members' ? <RoomMembers chat={chat} /> : null}
      {tab === 'content' ? <RoomContent chat={chat} /> : null}
      {tab === 'audit' ? (
        <>
          <PageFeedback {...liveAudit} busy={liveAudit.loading} />
          {liveAudit.loading || (liveAudit.failure && !liveAudit.page) ? null : (
            <AuditList
              entries={
                liveAudit.page?.items ?? state.audit.filter(({ chatId }) => chatId === chat.id)
              }
            />
          )}
          {liveAudit.more ? (
            <TextButton label={t('Load more')} onClick={liveAudit.more} disabled={liveAudit.busy} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

export function RoomOperationsScreen({ chatId }: { chatId: string }): ReactNode {
  const { t, state, ui } = useImApp();
  const chat = state.chats.find(({ id }) => id === chatId);
  if (chat !== undefined && canManageChat(state, chat)) {
    return <RoomOperations key={chat.id} chat={chat} />;
  }
  const audit =
    chat === undefined && state.permissions.credentialValid
      ? state.audit.filter((entry) => entry.chatId === chatId)
      : [];
  return (
    <Screen header={<ScreenHeader title={t('Manage room')} onBack={ui.back} />}>
      {audit.length > 0 ? (
        <Section title={t('Operations audit')}>
          <AuditList entries={audit} />
        </Section>
      ) : (
        <EmptyState
          icon={chat === undefined ? 'info' : 'lock'}
          title={t(
            chat === undefined
              ? 'This chat is no longer available.'
              : 'You do not have permission for this community action.',
          )}
        />
      )}
    </Screen>
  );
}

export function CommunityOperationsScreen({ communityId }: { communityId: string }): ReactNode {
  const { t, state, ui, commands } = useImApp();
  const operations = communityOperations(state, communityId);
  const pack = operations?.community.packageId ?? '';
  const liveAudit = useImView(
    'audit',
    pack,
    state.servicePackages?.some((item) => item.id === pack && item.owner && item.operator) === true,
  );
  const header = (
    <ScreenHeader
      title={t('Channel operations')}
      subtitle={operations?.community.title}
      onBack={ui.back}
    />
  );
  if (operations === null) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="lock"
          title={t('You do not have permission for this community action.')}
        />
      </Screen>
    );
  }
  const { canCreate, managed, audit } = operations;
  return (
    <Screen header={header}>
      {canCreate ? (
        <div className="dshc-im-pad">
          <PrimaryButton
            label={t('Create')}
            disabled={commands.busy}
            onClick={() => ui.compose(communityId)}
          />
        </div>
      ) : null}
      <Section title={t('Manageable rooms')}>
        {managed.length === 0 ? (
          <p className="dshc-im-emptyinline">{t('No rooms to manage yet.')}</p>
        ) : (
          managed.map((room) => (
            <ListRow
              key={room.id}
              icon={room.kind === 'channel' ? 'channel' : 'users'}
              title={chatTitle(room)}
              subtitle={
                room.sharedArchived === true ? t('Shared archive') : chatKindLabel(room.kind, t)
              }
              chevron
              onClick={() => ui.push({ name: 'operations', chatId: room.id })}
            />
          ))
        )}
      </Section>
      <Section title={t('Operations audit')}>
        <PageFeedback {...liveAudit} busy={liveAudit.loading} />
        {liveAudit.loading || (liveAudit.failure && !liveAudit.page) ? null : (
          <AuditList entries={liveAudit.page?.items ?? audit} />
        )}
        {liveAudit.more ? (
          <TextButton label={t('Load more')} onClick={liveAudit.more} disabled={liveAudit.busy} />
        ) : null}
      </Section>
    </Screen>
  );
}

export function PackageAuditScreen({ packageId }: { packageId: string }): ReactNode {
  const { t, state, ui } = useImApp();
  const pack = state.servicePackages?.find(
    (item) => item.id === packageId && item.owner && item.operator,
  );
  const audit = useImView('audit', packageId, pack !== undefined);
  return (
    <Screen
      header={
        <ScreenHeader title={t('Operations audit')} subtitle={pack?.title} onBack={ui.back} />
      }
    >
      {pack ? (
        <>
          <PageFeedback {...audit} busy={audit.loading} />
          {audit.page ? <AuditList entries={audit.page.items} /> : null}
          {audit.more ? (
            <TextButton label={t('Load more')} onClick={audit.more} disabled={audit.busy} />
          ) : null}
        </>
      ) : (
        <EmptyState
          icon="lock"
          title={t('You do not have permission for this community action.')}
        />
      )}
    </Screen>
  );
}
