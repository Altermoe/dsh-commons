import { useState } from 'react';
import type { ReactNode } from 'react';
import { AVATAR_COLORS } from './content.js';
import { useImApp } from './context.js';
import { canCreateRoom, localId } from './model.js';
import type { ImCreateKind } from './nav.js';
import type { ImChatKind, ImFolder } from './types.js';
import {
  Avatar,
  CheckRow,
  EmptyState,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextField,
} from './primitives.js';
import { AvatarColorPicker, InfoNote, SettingsFooter } from './settings/shared.js';

export interface CreateScreenProps {
  kind: ImCreateKind;
  folderId?: string;
  communityId?: string;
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

function SharedCreatePage({
  kind,
  communityId,
}: {
  kind: Exclude<ImCreateKind, 'folder'>;
  communityId?: string;
}): ReactNode {
  const { t, state, ui, commands } = useImApp();
  const packages = state.permissions.createPackages;
  const [packageId, setPackageId] = useState(packages[0]?.id ?? '');
  const [linkedCommunityId, setLinkedCommunityId] = useState(communityId ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(AVATAR_COLORS[0] ?? state.me.color);
  const [isPublic, setIsPublic] = useState(false);
  const allowedCommunities = state.communities.filter((entry) => canCreateRoom(state, entry));
  const target = allowedCommunities.find(({ id }) => id === linkedCommunityId);
  const selectedPackage = target?.packageId ?? packageId;
  const allowed =
    canCreateRoom(state) &&
    (linkedCommunityId === '' || target !== undefined) &&
    packages.some(({ id }) => id === selectedPackage);
  const heading =
    kind === 'group' ? t('New group') : kind === 'channel' ? t('New channel') : t('New community');
  const label =
    kind === 'group'
      ? t('Group name')
      : kind === 'channel'
        ? t('Channel name')
        : t('Community name');
  const submitLabel =
    kind === 'group'
      ? t('Create group')
      : kind === 'channel'
        ? t('Create channel')
        : t('Create community');

  const create = async () => {
    if (!allowed || title.trim() === '') return;
    const fields = { packageId: selectedPackage, title, description, color };
    const result = await commands.submit(
      kind === 'community'
        ? { action: 'im.community.create', ...fields }
        : { action: 'im.channel.create', ...fields, kind, isPublic, communityId: target?.id },
    );
    if (result?.id === undefined) return;
    ui.toast(
      kind === 'group'
        ? t('Group created')
        : kind === 'channel'
          ? t('Channel created')
          : t('Community created'),
    );
    ui.replace(
      kind === 'community'
        ? { name: 'community', communityId: result.id }
        : { name: 'chat', chatId: result.id },
    );
  };

  const header = <ScreenHeader title={heading} onBack={ui.back} />;
  if (!canCreateRoom(state)) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="lock"
          title={t('You do not have permission for this community action.')}
        />
      </Screen>
    );
  }
  return (
    <Screen
      header={header}
      footer={
        <SettingsFooter>
          <PrimaryButton
            label={submitLabel}
            onClick={() => void create()}
            disabled={!allowed || title.trim() === '' || commands.busy}
          />
        </SettingsFooter>
      }
    >
      <div className="dshc-im-createpreview">
        <Avatar name={title.trim() || heading} color={color} size="hero" />
      </div>
      <Section title={t('Details')}>
        <TextField label={label} value={title} onChange={setTitle} maxLength={80} />
        <TextField
          label={t('Description')}
          value={description}
          onChange={setDescription}
          multiline
          maxLength={200}
        />
        {kind !== 'community' && allowedCommunities.length > 0 ? (
          <SelectField
            label={t('Community')}
            value={linkedCommunityId}
            onChange={setLinkedCommunityId}
            options={[{ id: '', title: t('No community') }, ...allowedCommunities]}
          />
        ) : null}
        <SelectField
          label={t('Service package')}
          value={selectedPackage}
          onChange={setPackageId}
          options={packages}
          disabled={target !== undefined || packages.length === 1}
        />
      </Section>
      <Section title={t('Avatar colour')}>
        <AvatarColorPicker value={color} onChange={setColor} label={t('Avatar colour')} />
      </Section>
      {kind === 'community' ? null : (
        <Section title={t('Visibility')}>
          <CheckRow
            title={kind === 'group' ? t('Public group') : t('Public channel')}
            checked={isPublic}
            onChange={setIsPublic}
          />
        </Section>
      )}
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
    { kind: 'saved', label: t('Saved Messages') },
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

export function CreateScreen({ kind, folderId, communityId }: CreateScreenProps): ReactNode {
  return kind === 'folder' ? (
    <FolderCreatePage folderId={folderId} />
  ) : (
    <SharedCreatePage key={kind} kind={kind} communityId={communityId} />
  );
}
