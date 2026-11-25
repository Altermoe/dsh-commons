/** Only these milestones cross the Host boundary. */
export const GUIDE_VERSION = 1;
export const GUIDE_BRANCHES = ['practice', 'hosting-demo', 'hosting-live'] as const;
export const PRACTICE_CHECKPOINTS = [
  'source',
  'discovery',
  'community',
  'chat',
  'complete',
] as const;
export const HOSTING_STEPS = ['prepare', 'ready', 'package', 'operations', 'admin'] as const;

export type GuideBranch = (typeof GUIDE_BRANCHES)[number];
export type PracticeCheckpoint = (typeof PRACTICE_CHECKPOINTS)[number];
export type HostingStep = (typeof HOSTING_STEPS)[number];

export interface GuideProgress {
  version: typeof GUIDE_VERSION;
  branch?: GuideBranch;
  practice: PracticeCheckpoint;
  demo: HostingStep;
  hosting: HostingStep;
  skipped: boolean;
}

export interface GuideStatus {
  eligible: boolean;
  persistent: boolean;
  progress: GuideProgress;
}

export type GuideUpdate =
  | { action: 'select'; branch: GuideBranch }
  | { action: 'skip' }
  | { action: 'practice'; step: PracticeCheckpoint }
  | { action: 'demo' | 'hosting'; step: HostingStep };

export const initialGuideProgress: GuideProgress = {
  version: GUIDE_VERSION,
  practice: 'source',
  demo: 'prepare',
  hosting: 'prepare',
  skipped: false,
};

function later<T>(steps: readonly T[], current: T, step: T): T {
  return steps.indexOf(step) > steps.indexOf(current) ? step : current;
}

export function advanceGuide(progress: GuideProgress, update: GuideUpdate): GuideProgress {
  switch (update.action) {
    case 'select':
      return { ...progress, branch: update.branch };
    case 'skip':
      return { ...progress, skipped: true };
    case 'practice':
      return { ...progress, practice: later(PRACTICE_CHECKPOINTS, progress.practice, update.step) };
    case 'demo':
    case 'hosting':
      return {
        ...progress,
        [update.action]: later(HOSTING_STEPS, progress[update.action], update.step),
      };
  }
}
