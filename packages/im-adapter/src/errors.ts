export type ImErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'unauthorized'
  | 'unsupported'
  | 'unavailable'
  | 'invalid_response';

export class ImError extends Error {
  constructor(
    message: string,
    readonly code: ImErrorCode,
    readonly status?: number,
    readonly remoteCode?: string,
  ) {
    super(message);
    this.name = 'ImError';
  }
}
