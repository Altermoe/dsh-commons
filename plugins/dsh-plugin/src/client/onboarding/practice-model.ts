import type { PracticeCheckpoint } from '../../onboarding.js';

export const EXAMPLE_INDEX = 'https://guide.example/index.json';
export const EXAMPLE_CODE = 'GARDEN-24';
export const PRACTICE_MESSAGE_LIMIT = 500;

const previous = {
  welcome: null,
  source: 'welcome',
  'source-preview': 'source',
  discovery: 'source-preview',
  card: 'discovery',
  verification: 'card',
  'confirm-community': 'verification',
  community: 'confirm-community',
  announcement: 'community',
  group: 'community',
  chat: 'group',
  complete: null,
} as const;

export type PracticePage = keyof typeof previous;
export type PracticeState =
  | { page: PracticePage; message?: undefined; replied?: undefined }
  | { page: 'chat'; message: string; replied: boolean };
export type PracticeEvent =
  | { type: 'go'; page: PracticePage }
  | { type: 'back' }
  | { type: 'send'; text: string }
  | { type: 'reply' };

export function startPractice(step: PracticeCheckpoint): PracticeState {
  return { page: step === 'source' ? 'welcome' : step };
}

export function practiceBack(state: PracticeState): PracticePage | null {
  return previous[state.page];
}

export function practiceReducer(state: PracticeState, event: PracticeEvent): PracticeState {
  switch (event.type) {
    case 'go':
      return { page: event.page };
    case 'back': {
      const page = practiceBack(state);
      return page === null ? state : { page };
    }
    case 'send': {
      if (state.page !== 'chat' || state.message !== undefined) return state;
      const message = event.text.trim().slice(0, PRACTICE_MESSAGE_LIMIT);
      return message === '' ? state : { page: 'chat', message, replied: false };
    }
    case 'reply':
      return state.message !== undefined && !state.replied ? { ...state, replied: true } : state;
  }
}
