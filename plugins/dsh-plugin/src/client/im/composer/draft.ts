export type DraftPart = { type: 'text'; text: string } | { type: 'media'; id: string; file: File };

export const MAX_DRAFT_MEDIA = 4;
export const MAX_DRAFT_TEXT = 8000;

export function draftText(parts: readonly DraftPart[]): string {
  return parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

export function textDraft(text: string): DraftPart[] {
  return text ? [{ type: 'text', text }] : [];
}
