/**
 * Header shown while selecting messages.
 *
 * Replaces the conversation header with a close action, the selected count and
 * the three batch actions (copy, forward, delete). The screen owns the selected
 * ids; this component is presentational.
 * @module
 */

import type { ReactNode } from 'react';
import type { Translate } from '../../types.js';
import { IconButton } from '../primitives.js';

/** Props of `<SelectionBar>`. */
export interface SelectionBarProps {
  t: Translate;
  count: number;
  onClose: () => void;
  onCopy: () => void;
  onForward: () => void;
  onDelete: () => void;
}

/** Batch-action header of the message selection mode. */
export function SelectionBar({
  t,
  count,
  onClose,
  onCopy,
  onForward,
  onDelete,
}: SelectionBarProps): ReactNode {
  return (
    <header className="dshc-im-chat__selbar">
      <IconButton icon="close" label={t('Close')} onClick={onClose} />
      <span className="dshc-im-chat__selcount" aria-live="polite">
        {t('{count} selected', { count })}
      </span>
      <span className="dshc-im-chat__selactions">
        <IconButton icon="copy" label={t('Copy')} onClick={onCopy} />
        <IconButton icon="forward" label={t('Forward')} onClick={onForward} />
        <IconButton icon="trash" label={t('Delete')} tone="danger" onClick={onDelete} />
      </span>
    </header>
  );
}
