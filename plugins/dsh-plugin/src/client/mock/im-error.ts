import type { ImErrorCode } from '../im/commands.js';
import { DISCOVERY_ERRORS } from '../im/discovery.js';

const ERROR_INFO = {
  ...DISCOVERY_ERRORS,
  IM_FORBIDDEN: [403, 'You do not have permission for this community action.'],
  IM_NOT_FOUND: [404, 'This community resource is no longer available.'],
  IM_INVALID_INPUT: [400, 'Review the fields and try again.'],
  IM_CONFLICT: [409, 'This change conflicts with the current community state.'],
  IM_ROOM_ARCHIVED: [409, 'This room is archived and read-only.'],
  IM_SLOWMODE: [429, 'Slow mode is active. Try again in {seconds}s.'],
} as const satisfies Record<ImErrorCode, readonly [number, string]>;

export class MockImError extends Error {
  readonly status: number;

  constructor(
    readonly code: ImErrorCode,
    readonly details?: { seconds: number },
  ) {
    const [status, message] = ERROR_INFO[code];
    super(message);
    this.status = status;
  }
}
