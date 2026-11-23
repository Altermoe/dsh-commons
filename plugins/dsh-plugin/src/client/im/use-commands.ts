import { useCallback, useEffect, useRef, useState } from 'react';
import { failureOf, submitImCommand, transportIsCurrent } from '../api.js';
import type { Failure, StatusPayload } from '../types.js';
import type { ImCommand, ImCommandReceipt } from './commands.js';

export function useImCommands(reloadStatus: () => Promise<StatusPayload | null>) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const mounted = useRef(false);
  const pending = useRef(false);
  const reloadPending = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const readBack = useCallback(
    async (current: () => boolean) => {
      const status = await reloadStatus().catch(() => null);
      if (current()) {
        reloadPending.current = status?.community === undefined;
        setNeedsReload(reloadPending.current);
      }
    },
    [reloadStatus],
  );

  const submit = useCallback(
    async (command: ImCommand): Promise<ImCommandReceipt | null> => {
      if (pending.current || reloadPending.current) return null;
      const sameTransport = transportIsCurrent();
      const current = () => mounted.current && sameTransport();
      pending.current = true;
      setBusy(true);
      setFailure(null);
      try {
        const receipt = await submitImCommand(command);
        if (!current()) return null;
        await readBack(current);
        return current() ? receipt : null;
      } catch (error) {
        if (current()) setFailure(failureOf(error));
        return null;
      } finally {
        pending.current = false;
        if (current()) setBusy(false);
      }
    },
    [readBack],
  );

  const retry = useCallback(async () => {
    if (pending.current || !reloadPending.current) return;
    const sameTransport = transportIsCurrent();
    const current = () => mounted.current && sameTransport();
    pending.current = true;
    setBusy(true);
    try {
      await readBack(current);
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }, [readBack]);

  return { busy, failure, needsReload, submit, retry, dismiss: () => setFailure(null) };
}
