import { useCallback, useEffect, useRef, useState } from 'react';
import { failureOf, ImOperationPending, submitImCommand, transportIsCurrent } from '../api.js';
import type { Failure, StatusPayload } from '../types.js';
import type { ImCommand, ImCommandReceipt } from './commands.js';
import type { ImBootstrap } from './types.js';

const versioned = new Set<string>([
  'im.community.policy',
  'im.channel.update',
  'im.channel.move',
  'im.channel.archive',
  'im.channel.delete',
  'im.channel.slowmode',
  'im.messages.pin',
  'im.messages.clear',
]);
const reads = new Set<string>([
  'im.discovery.export-sites',
  'im.account.sessions',
  'im.account.credentials',
  'im.account.recovery-codes',
  'im.community.list-invites',
]);

type PendingCommand = {
  command: ImCommand;
  key: string;
  resolve: (receipt: ImCommandReceipt | null) => void;
  current: () => boolean;
};

export function useImCommands(
  reloadStatus: () => Promise<StatusPayload | null>,
  bootstrap: ImBootstrap | null | undefined,
  invalidateHistory: (command: ImCommand) => void,
) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const mounted = useRef(false);
  const pending = useRef(false);
  const reloadPending = useRef(false);
  const operation = useRef<PendingCommand | null>(null);
  const [checking, setChecking] = useState(false);
  const snapshot = useRef(bootstrap);
  snapshot.current = bootstrap;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      operation.current?.resolve(null);
      operation.current = null;
    };
  }, []);

  const readBack = useCallback(
    async (current: () => boolean, committed?: ImCommand) => {
      if (committed) invalidateHistory(committed);
      const status = await reloadStatus().catch(() => null);
      if (current()) {
        reloadPending.current = status?.community === undefined;
        setNeedsReload(reloadPending.current);
      }
    },
    [invalidateHistory, reloadStatus],
  );

  const submit = useCallback(
    async (command: ImCommand): Promise<ImCommandReceipt | null> => {
      if (pending.current || reloadPending.current || operation.current) return null;
      const sameTransport = transportIsCurrent();
      const current = () => mounted.current && sameTransport();
      pending.current = true;
      setBusy(true);
      setFailure(null);
      const currentSnapshot = snapshot.current;
      const expectedVersion =
        currentSnapshot?.features && versioned.has(command.action)
          ? 'chatId' in command
            ? currentSnapshot.chats.find((room) => room.id === command.chatId)?.version
            : 'communityId' in command
              ? currentSnapshot.communities.find((space) => space.id === command.communityId)
                  ?.version
              : undefined
          : undefined;
      const intent = expectedVersion === undefined ? command : { ...command, expectedVersion };
      const key = crypto.randomUUID();
      try {
        const receipt = await submitImCommand(intent, key);
        if (!current()) return null;
        if (!reads.has(command.action)) await readBack(current, command);
        return current() ? receipt : null;
      } catch (error) {
        if (current()) {
          const failure = failureOf(error);
          setFailure(failure);
          if (error instanceof ImOperationPending) {
            setChecking(true);
            return new Promise((resolve) => {
              operation.current = { command: intent, key, current, resolve };
            });
          }
          if (failure.code === 'IM_CONFLICT') await readBack(current);
        }
        return null;
      } finally {
        pending.current = false;
        if (current()) setBusy(false);
      }
    },
    [readBack],
  );

  const retry = useCallback(async () => {
    if (pending.current || (!reloadPending.current && !operation.current)) return;
    const sameTransport = transportIsCurrent();
    const current = () => mounted.current && sameTransport();
    pending.current = true;
    setBusy(true);
    try {
      const saved = operation.current;
      let receipt: ImCommandReceipt | null = null;
      if (saved) {
        try {
          if (saved.current()) receipt = await submitImCommand(saved.command, saved.key, true);
          if (current()) setFailure(null);
        } catch (error) {
          if (current()) setFailure(failureOf(error));
          if (error instanceof ImOperationPending) return;
        }
        operation.current = null;
        if (current()) setChecking(false);
      }
      await readBack(current, receipt ? saved?.command : undefined);
      saved?.resolve(saved.current() ? receipt : null);
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }, [readBack]);

  return { busy, failure, needsReload, checking, submit, retry, dismiss: () => setFailure(null) };
}
