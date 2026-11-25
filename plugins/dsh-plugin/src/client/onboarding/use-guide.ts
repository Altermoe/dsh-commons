import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  advanceGuide,
  GUIDE_VERSION,
  initialGuideProgress,
  type GuideProgress,
  type GuideUpdate,
} from '../../onboarding.js';
import { request } from '../api.js';
import type { RequestState, StatusPayload } from '../types.js';

export const LOCAL_COMMUNITY_ORIGIN = 'http://localhost:18090';

interface HostingAttempt {
  address: string;
  readyOrigin?: string;
  packageId?: string;
}

const initialHostingAttempt: HostingAttempt = { address: LOCAL_COMMUNITY_ORIGIN };

export interface GuideSession {
  progress: GuideProgress;
  showCard: boolean;
  saveWarning: boolean;
  update: (event: GuideUpdate) => void;
  hosting: HostingAttempt;
  setHosting: Dispatch<SetStateAction<HostingAttempt>>;
}

export function useGuide(
  enabled: boolean,
  target: string | undefined,
  status: RequestState<StatusPayload>,
  mode: 'initial' | 'replay' | undefined,
): GuideSession | undefined {
  const reported = status.data?.onboarding;
  const host = reported?.progress?.version === GUIDE_VERSION ? reported : undefined;
  const persistent = host?.persistent;
  const [local, setLocal] = useState(initialGuideProgress);
  const [saveFailed, setSaveFailed] = useState(false);
  const [replayProgress, setReplayProgress] = useState(initialGuideProgress);
  const [hosting, setHosting] = useState(initialHostingAttempt);
  useLayoutEffect(() => {
    if (mode !== undefined) return;
    setHosting(initialHostingAttempt);
    setReplayProgress(initialGuideProgress);
  }, [mode]);
  const queue = useRef(Promise.resolve());
  const replay = mode === 'replay';
  const update = useCallback(
    (event: GuideUpdate) => {
      if (replay) {
        setReplayProgress((progress) => advanceGuide(progress, event));
        return;
      }
      setLocal((progress) => advanceGuide(progress, event));
      if (persistent === false) return;
      queue.current = queue.current.then(async () => {
        try {
          await request('onboarding', {
            method: 'POST',
            body: JSON.stringify(event),
            signal: AbortSignal.timeout(5_000),
            keepalive: true,
          });
        } catch {
          setSaveFailed(true);
        }
      });
    },
    [persistent, replay],
  );
  return useMemo(() => {
    if (!enabled) return undefined;
    const saved = host?.progress ?? initialGuideProgress;
    let progress = advanceGuide(saved, { action: 'practice', step: local.practice });
    progress = advanceGuide(progress, { action: 'demo', step: local.demo });
    progress = advanceGuide(progress, { action: 'hosting', step: local.hosting });
    progress.branch = local.branch ?? saved.branch;
    progress.skipped ||= local.skipped;
    return {
      progress: replay ? replayProgress : progress,
      showCard:
        target === undefined &&
        status.error === null &&
        status.data?.communityError === undefined &&
        host?.eligible === true &&
        !progress.skipped &&
        (progress.practice !== 'complete' || progress.branch?.startsWith('hosting') === true),
      saveWarning:
        !replay &&
        (saveFailed ||
          persistent === false ||
          (host === undefined && ['ready', 'error'].includes(status.phase))),
      update,
      hosting,
      setHosting,
    };
  }, [
    enabled,
    host,
    hosting,
    local,
    persistent,
    replay,
    replayProgress,
    saveFailed,
    status.data?.communityError,
    status.error,
    status.phase,
    target,
    update,
  ]);
}
