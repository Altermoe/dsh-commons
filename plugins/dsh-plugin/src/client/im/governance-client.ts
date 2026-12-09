import { request } from '../api.js';

export function governancePath(chatId: string, view?: string, proposalId?: string): string {
  const query = new URLSearchParams({ chat: chatId });
  if (view !== undefined) query.set('view', view);
  if (proposalId !== undefined) query.set('proposal', proposalId);
  return `im/governance?${query}`;
}

export type GovernanceWrite = <T>(
  view: 'rule' | 'agent' | 'avatar' | 'proposal' | 'vote',
  body: unknown,
  proposalId?: string,
) => Promise<T | undefined>;

export function writeGovernance<T>(
  chatId: string,
  view: string,
  body: unknown,
  proposalId?: string,
) {
  return request<T>(governancePath(chatId, view, proposalId), {
    method: view === 'proposal' ? 'POST' : 'PUT',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
}

export function avatarDataUrl(image: string): string {
  return `data:image/png;base64,${image}`;
}
