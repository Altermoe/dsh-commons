/**
 * Creation flows for groups, channels, communities, contacts and folders.
 *
 * Each flow owns a local form draft and commits one reducer action when the form
 * is valid. Ids and timestamps come from `model.ts`, so the reducer stays pure.
 * Group/channel/community creation returns to the chat list and opens the new
 * chat; contact and folder creation return to the page that opened the form.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { AVATAR_COLORS } from './content.js';
import { useImApp } from './context.js';
import { localId, newMessage, nowIso } from './model.js';
import type { ImCreateKind } from './nav.js';
import type { ImChat, ImChatKind, ImCommunity, ImFolder, ImUser } from './types.js';
import {
  Avatar,
  CheckRow,
  EmptyState,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  TextField,
} from './primitives.js';
import { AvatarColorPicker, InfoNote, SettingsFooter } from './settings/shared.js';

/** Props of the creation screen. */
export interface CreateScreenProps {
  kind: ImCreateKind;
  folderId?: string;
}

/** Folder glyph choices; picker content, not payload data. */
const FOLDER_EMOJI: readonly string[] = [
  '📁',
  '👥',
  '📣',
  '💬',
  '⭐',
  '📰',
  '🎵',
  '📷',
  '💼',
  '🎮',
];

/** First palette colour, tolerating an empty palette at the type level. */
function defaultColor(fallback: string): string {
  return AVATAR_COLORS[0] ?? fallback;
}

/** Group and channel creation share one form; only the copy and counters differ. */
function ChatCreatePage({ kind }: { kind: 'group' | 'channel' }): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(defaultColor(state.me.color));
  const [isPublic, setIsPublic] = useState(false);
  const group = kind === 'group';
  const trimmed = title.trim();
  const heading = group ? t('New group') : t('New channel');
  const create = (): void => {
    if (trimmed === '') return;
    const id = localId('chat');
    const at = nowIso();
    const chat: ImChat = {
      id,
      kind,
      title: trimmed,
      description: description.trim() === '' ? undefined : description.trim(),
      color,
      memberIds: [state.me.id],
      memberCount: 1,
      createdAt: at,
      ...(kind === 'channel' ? { subscriberCount: 1 } : {}),
    };
    const welcome = newMessage({
      chatId: id,
      senderId: '',
      at,
      content: {
        type: 'service',
        text: group
          ? t('{name} created the group', { name: state.me.name })
          : t('{name} created the channel', { name: state.me.name }),
        emoji: group ? '👥' : '📣',
      },
    });
    dispatch({ type: 'create-chat', chat, welcome });
    ui.toast(group ? t('Group created') : t('Channel created'));
    ui.reset('chats');
    ui.push({ name: 'chat', chatId: id });
  };
  return (
    <Screen
      header={<ScreenHeader title={heading} onBack={() => ui.back()} />}
      footer={
        <SettingsFooter>
          <PrimaryButton
            label={group ? t('Create group') : t('Create channel')}
            disabled={trimmed === ''}
            onClick={create}
          />
        </SettingsFooter>
      }
    >
      <div className="dshc-im-createpreview">
        <Avatar name={trimmed === '' ? heading : trimmed} color={color} size="hero" />
        <h2 className="dshc-im-createpreview__title">{trimmed === '' ? heading : trimmed}</h2>
        <span className="dshc-im-createpreview__meta">{group ? t('Group') : t('Channel')}</span>
      </div>
      <Section title={t('Details')}>
        <TextField
          label={group ? t('Group name') : t('Channel name')}
          value={title}
          onChange={setTitle}
          placeholder={group ? t('Group name') : t('Channel name')}
          maxLength={80}
        />
        <TextField
          label={t('Description')}
          value={description}
          onChange={setDescription}
          placeholder={t('What is this about?')}
          multiline
          maxLength={200}
        />
      </Section>
      <Section title={t('Avatar colour')}>
        <AvatarColorPicker value={color} onChange={setColor} label={t('Avatar colour')} />
      </Section>
      <Section title={t('Visibility')}>
        <CheckRow
          title={group ? t('Public group') : t('Public channel')}
          checked={isPublic}
          onChange={setIsPublic}
        />
      </Section>
      <InfoNote>
        {t('Public visibility is not federated in the MVP; the switch stays local to this form.')}
      </InfoNote>
    </Screen>
  );
}

/** Community creation: a hub that groups several chats. */
function CommunityCreatePage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(defaultColor(state.me.color));
  const trimmed = title.trim();
  const create = (): void => {
    if (trimmed === '') return;
    const community: ImCommunity = {
      id: localId('community'),
      title: trimmed,
      description: description.trim(),
      color,
      memberCount: 1,
      ownerId: state.me.id,
      chatIds: [],
      isMember: true,
      canAddChats: true,
    };
    dispatch({ type: 'create-community', community });
    ui.toast(t('Community created'));
    ui.reset('chats');
    ui.push({ name: 'community', communityId: community.id });
  };
  return (
    <Screen
      header={<ScreenHeader title={t('New community')} onBack={() => ui.back()} />}
      footer={
        <SettingsFooter>
          <PrimaryButton label={t('Create community')} disabled={trimmed === ''} onClick={create} />
        </SettingsFooter>
      }
    >
      <div className="dshc-im-createpreview">
        <Avatar name={trimmed === '' ? t('New community') : trimmed} color={color} size="hero" />
        <h2 className="dshc-im-createpreview__title">
          {trimmed === '' ? t('New community') : trimmed}
        </h2>
        <span className="dshc-im-createpreview__meta">{t('Links chats under one hub')}</span>
      </div>
      <Section title={t('Details')}>
        <TextField
          label={t('Community name')}
          value={title}
          onChange={setTitle}
          placeholder={t('Community name')}
          maxLength={80}
        />
        <TextField
          label={t('Description')}
          value={description}
          onChange={setDescription}
          placeholder={t('What is this community about?')}
          multiline
          maxLength={200}
        />
      </Section>
      <Section title={t('Avatar colour')}>
        <AvatarColorPicker value={color} onChange={setColor} label={t('Avatar colour')} />
      </Section>
      <InfoNote>
        {t('You become the owner; linked chats can be added from the community page.')}
      </InfoNote>
    </Screen>
  );
}

/** Contact creation: a local address-book row. */
function ContactCreatePage(): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [color, setColor] = useState(defaultColor(state.me.color));
  const trimmedName = name.trim();
  const create = (): void => {
    if (trimmedName === '') return;
    const handle = username.trim().replace(/^@/, '');
    const number = phone.trim();
    const user: ImUser = {
      id: localId('user'),
      name: trimmedName,
      color,
      online: false,
      isContact: true,
      ...(handle === '' ? {} : { username: handle }),
      ...(number === '' ? {} : { phone: number }),
    };
    dispatch({ type: 'add-user', user });
    ui.toast(t('Contact added'));
    ui.back();
  };
  return (
    <Screen
      header={<ScreenHeader title={t('New contact')} onBack={() => ui.back()} />}
      footer={
        <SettingsFooter>
          <PrimaryButton label={t('Add contact')} disabled={trimmedName === ''} onClick={create} />
        </SettingsFooter>
      }
    >
      <div className="dshc-im-createpreview">
        <Avatar
          name={trimmedName === '' ? t('New contact') : trimmedName}
          color={color}
          size="hero"
        />
        <h2 className="dshc-im-createpreview__title">
          {trimmedName === '' ? t('New contact') : trimmedName}
        </h2>
        <span className="dshc-im-createpreview__meta">{t('Contact')}</span>
      </div>
      <Section title={t('Details')}>
        <TextField
          label={t('Name')}
          value={name}
          onChange={setName}
          placeholder={t('Name')}
          maxLength={64}
        />
        <TextField
          label={t('Username')}
          value={username}
          onChange={setUsername}
          placeholder={t('@username')}
          hint={t('Optional in the MVP.')}
          maxLength={32}
        />
        <TextField
          label={t('Phone')}
          value={phone}
          onChange={setPhone}
          placeholder={t('Phone number')}
          hint={t('Optional in the MVP.')}
          maxLength={32}
        />
      </Section>
      <Section title={t('Avatar colour')}>
        <AvatarColorPicker value={color} onChange={setColor} label={t('Avatar colour')} />
      </Section>
      <InfoNote>
        {t('The contact is stored in this client; no invitation is sent in the MVP.')}
      </InfoNote>
    </Screen>
  );
}

/** Chat-filter kinds offered by the folder form. */
function folderKindOptions(
  t: (key: string) => string,
): readonly { kind: ImChatKind; label: string }[] {
  return [
    { kind: 'group', label: t('Groups') },
    { kind: 'channel', label: t('Channels') },
    { kind: 'bot', label: t('Bots') },
    { kind: 'dm', label: t('Private chats') },
  ];
}

/** Folder create/edit: name, icon, kind filter and unread-only flag. */
function FolderCreatePage({ folderId }: { folderId?: string }): ReactNode {
  const { t, state, dispatch, ui } = useImApp();
  const existing =
    folderId === undefined ? undefined : state.folders.find((folder) => folder.id === folderId);
  const [name, setName] = useState(existing?.name ?? '');
  const [emoji, setEmoji] = useState<string | undefined>(existing?.emoji);
  const [kinds, setKinds] = useState<readonly ImChatKind[]>(existing?.kinds ?? []);
  const [unreadOnly, setUnreadOnly] = useState(existing?.unreadOnly === true);
  const trimmed = name.trim();
  const heading = existing === undefined ? t('New folder') : t('Edit folder');
  const toggleKind = (kind: ImChatKind): void => {
    setKinds((current) =>
      current.includes(kind) ? current.filter((entry) => entry !== kind) : [...current, kind],
    );
  };
  const save = (): void => {
    if (trimmed === '') return;
    const folder: ImFolder = {
      id: existing?.id ?? localId('folder'),
      name: trimmed,
      // Explicit undefined clears a previously stored icon/filter on edit: the
      // `update-folder` reducer shallow-merges, so omitted keys would persist.
      emoji,
      kinds: kinds.length === 0 ? undefined : [...kinds],
      unreadOnly,
    };
    if (existing === undefined) dispatch({ type: 'create-folder', folder });
    else dispatch({ type: 'update-folder', folder });
    ui.toast(existing === undefined ? t('Folder created') : t('Folder updated'));
    ui.back();
  };
  if (existing !== undefined && existing.builtin === true) {
    return (
      <Screen header={<ScreenHeader title={t('Chat folders')} onBack={() => ui.back()} />}>
        <EmptyState
          icon="folder"
          title={t('Built-in folders cannot be edited.')}
          text={existing.name}
        />
      </Screen>
    );
  }
  return (
    <Screen
      header={<ScreenHeader title={heading} onBack={() => ui.back()} />}
      footer={
        <SettingsFooter>
          <PrimaryButton
            label={existing === undefined ? t('Create folder') : t('Save folder')}
            disabled={trimmed === ''}
            onClick={save}
          />
        </SettingsFooter>
      }
    >
      <div className="dshc-im-createpreview">
        <span className="dshc-im-createpreview__glyph" aria-hidden="true">
          {emoji ?? '📁'}
        </span>
        <h2 className="dshc-im-createpreview__title">{trimmed === '' ? heading : trimmed}</h2>
        <span className="dshc-im-createpreview__meta">{t('Chat folder')}</span>
      </div>
      <Section title={t('Details')}>
        <TextField
          label={t('Folder name')}
          value={name}
          onChange={setName}
          placeholder={t('Folder name')}
          maxLength={48}
        />
      </Section>
      <Section title={t('Icon')}>
        <div className="dshc-im-emojirow" role="group" aria-label={t('Icon')}>
          {FOLDER_EMOJI.map((glyph) => (
            <button
              key={glyph}
              type="button"
              aria-label={glyph}
              aria-pressed={emoji === glyph}
              className={
                emoji === glyph
                  ? 'dshc-im-emojirow__item dshc-im-emojirow__item--on'
                  : 'dshc-im-emojirow__item'
              }
              onClick={() => setEmoji(emoji === glyph ? undefined : glyph)}
            >
              {glyph}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('Include chats')}>
        {folderKindOptions(t).map((option) => (
          <CheckRow
            key={option.kind}
            title={option.label}
            checked={kinds.includes(option.kind)}
            onChange={() => toggleKind(option.kind)}
          />
        ))}
        <CheckRow title={t('Only unread chats')} checked={unreadOnly} onChange={setUnreadOnly} />
      </Section>
      <InfoNote>{t('A folder matches chats by kind and unread state.')}</InfoNote>
    </Screen>
  );
}

/** Creation drill-in: dispatches to the flow for the requested kind. */
export function CreateScreen({ kind, folderId }: CreateScreenProps): ReactNode {
  const { t, ui } = useImApp();
  switch (kind) {
    case 'group':
      return <ChatCreatePage kind="group" />;
    case 'channel':
      return <ChatCreatePage kind="channel" />;
    case 'community':
      return <CommunityCreatePage />;
    case 'contact':
      return <ContactCreatePage />;
    case 'folder':
      return <FolderCreatePage folderId={folderId} />;
    default:
      return (
        <Screen header={<ScreenHeader title={t('New message')} onBack={() => ui.back()} />}>
          <EmptyState icon="warning" title={t('This creation flow is unavailable.')} />
        </Screen>
      );
  }
}
