import type { DraftPart } from './composer/draft.js';
import type { ImBootstrap, ImFolder, ImProfileDraft, ImSettings } from './types.js';

/** View transitions and per-panel preferences. Shared writes return a snapshot. */
export type ImAction =
  | { type: 'snapshot'; bootstrap: ImBootstrap | null; me?: Partial<ImBootstrap['me']> }
  | { type: 'message-sent'; chatId: string; draft: DraftPart[] }
  | { type: 'react'; chatId: string; messageId: string; emoji: string }
  | { type: 'vote'; pollId: string; optionId: string }
  | { type: 'set-draft'; chatId: string; draft: DraftPart[] }
  | { type: 'read'; chatId: string; expectedLastId?: string | null }
  | { type: 'mark-unread'; chatId: string }
  | { type: 'set-profile'; draft: ImProfileDraft }
  | { type: 'create-folder' | 'update-folder'; folder: ImFolder }
  | { type: 'delete-folder'; folderId: string }
  | { type: 'set-setting'; key: keyof ImSettings; value: ImSettings[keyof ImSettings] }
  | { type: 'block-user'; userId: string; blocked: boolean }
  | { type: 'remember-search'; query: string }
  | { type: 'clear-search-history' };
