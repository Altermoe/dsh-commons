import { describe, expect, it } from 'vitest';
import { bootstrapCommand, readReadyResult, READY_EXAMPLE } from './hosting-model.js';
import { practiceReducer, startPractice } from './practice-model.js';

describe('onboarding state', () => {
  it('allows one send and one reply in the practice group', () => {
    const initial = startPractice('chat');
    expect(practiceReducer(initial, { type: 'reply' })).toBe(initial);
    expect(practiceReducer(initial, { type: 'send', text: ' ' })).toBe(initial);
    const sending = practiceReducer(initial, { type: 'send', text: ' hello ' });
    expect(sending).toEqual({ page: 'chat', message: 'hello', replied: false });
    expect(practiceReducer(sending, { type: 'send', text: 'second click' })).toBe(sending);
    const replied = practiceReducer(sending, { type: 'reply' });
    expect(replied).toEqual({ page: 'chat', message: 'hello', replied: true });
    expect(practiceReducer(replied, { type: 'reply' })).toBe(replied);
    expect(practiceReducer(sending, { type: 'back' })).toEqual({ page: 'group' });
    expect(startPractice('complete')).toEqual({ page: 'complete' });
  });

  it('keeps shell metacharacters out of the generated bootstrap command', () => {
    const owner = 'C1E5EC76-79D4-49A1-88C7-C12638BA35B6';
    expect(bootstrapCommand(owner)).toBe(
      'node deploy/community.mjs exec -T node node dist/cli/community.js bootstrap first-package "我的社区服务" c1e5ec76-79d4-49a1-88c7-c12638ba35b6',
    );
    expect(bootstrapCommand(owner + ' test')).toBeUndefined();
    expect(bootstrapCommand(undefined)).toBeUndefined();
  });

  it('reads the readiness JSON while leaving confirmation to the user', () => {
    expect(readReadyResult(READY_EXAMPLE)).toEqual({
      status: 'ready',
      database: 'ok',
      matrix: 'ok',
      media: 'ok',
    });
    expect(readReadyResult('[]')).toBeUndefined();
    expect(readReadyResult('not ready')).toBeUndefined();
  });
});
