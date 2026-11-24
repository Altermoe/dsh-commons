/**
 * Folder capsule bar under the chats header.
 *
 * The bar is the folder filter of the list: one capsule per visible folder with
 * its aggregated unread count, plus a trailing edit capsule that opens the
 * folder manager in settings. Folder names come from the payload, so they are
 * translated by their own value and fall back to the payload text.
 * @module
 */

import type { ReactNode } from 'react';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { visibleFolders } from '../model.js';
import { ChipRadios } from '../primitives.js';
import { folderUnread } from './rows.js';

/** Folder filter capsules plus the manage-folder action. */
export function FolderBar(): ReactNode {
  const { t, state, ui, folderId } = useImApp();
  const folders = visibleFolders(state);
  const options = folders.map((folder) => ({
    value: folder.id,
    label:
      `${folder.emoji === undefined ? '' : `${folder.emoji} `}${t(folder.name)}`.trim() ||
      t('All chats'),
    badge: folderUnread(state, folder),
  }));
  const editLabel = t('Edit folders');
  return (
    <div className="dshc-im-folderbar">
      <ChipRadios
        label={t('Chat folders')}
        value={options.some((option) => option.value === folderId) ? folderId : 'all'}
        options={options}
        onChange={(next) => ui.setFolder(next)}
      />
      <button
        type="button"
        className="dshc-im-folderbar__edit"
        aria-label={editLabel}
        title={editLabel}
        onClick={() => ui.push({ name: 'settings', page: 'folders' })}
      >
        <Icon name="add" size={17} />
      </button>
    </div>
  );
}
