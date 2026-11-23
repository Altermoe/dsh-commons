import type { ImBootstrap, ImFolder, ImProfileDraft, ImSettings, ImStoryItem } from './types.js';

/** View transitions and per-panel preferences. Shared writes return a snapshot. */
export type ImAction =
  | { type: 'snapshot'; bootstrap: ImBootstrap | null; me?: Partial<ImBootstrap['me']> }
  | { type: 'message-sent'; chatId: string; draft: string }
  | { type: 'react'; chatId: string; messageId: string; emoji: string }
  | { type: 'vote'; pollId: string; optionId: string }
  | { type: 'set-draft'; chatId: string; text: string }
  | { type: 'read' | 'mark-unread'; chatId: string }
  | { type: 'see-story'; storyId: string; itemId?: string }
  | { type: 'add-story'; item: ImStoryItem }
  | { type: 'delete-story'; storyId: string }
  | { type: 'set-profile'; draft: ImProfileDraft }
  | { type: 'create-folder' | 'update-folder'; folder: ImFolder }
  | { type: 'delete-folder'; folderId: string }
  | { type: 'set-setting'; key: keyof ImSettings; value: ImSettings[keyof ImSettings] }
  | { type: 'block-user'; userId: string; blocked: boolean }
  | { type: 'remember-search'; query: string }
  | { type: 'clear-search-history' };
