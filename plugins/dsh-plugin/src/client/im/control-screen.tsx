import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { failureOf, isInitialRequest, jsonText, request, useRequest } from '../api.js';
import { Button } from '../components/primitives.js';
import { SkeletonFeed } from '../components/skeleton.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import { httpsAddress } from './discovery.js';
import { EmptyState, Screen, ScreenHeader, TextButton, TextField } from './primitives.js';

type ControlState = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled';
type Decision = 'confirm' | 'cancel';

interface ControlOperation {
  id: string;
  action: string;
  state: ControlState;
  target?: string;
  revision?: string;
  expiresAt: string;
  current?: unknown;
  proposed?: unknown;
  requiresSecret?: boolean;
  result?: unknown;
  error?: Pick<Failure, 'code' | 'message'>;
}

const actionCopy: Record<string, readonly [title: string, impact: string]> = {
  'settings.write': [
    'Save plugin settings',
    'Apply the proposed configuration to this DSH profile.',
  ],
  'node.connect': [
    'Connect a node',
    'Change which node this profile uses and which key signs requests.',
  ],
  'admin-token.set': ['Save an admin token', 'Store an administration credential in this profile.'],
  'admin-token.clear': [
    'Clear the admin token',
    'Remove the administration credential saved in this profile.',
  ],
  'site.forget': [
    'Forget a community site',
    'Remove the local connection and session for this site.',
  ],
  'sign-in.start': ['Sign in to a community site', 'Start verification on the community site.'],
  'sign-in.complete': [
    'Complete community sign-in',
    'Check the verification result and save the approved session.',
  ],
  'operator.step-up': [
    'Verify operating permissions',
    'Start verification for the site’s operating permissions.',
  ],
  'package.bootstrap': [
    'Open a service package',
    'Assign the new service package to the selected site account.',
  ],
  'community.seed': [
    'Set up a sample community',
    'Create the proposed community, rooms and any sample message on the site.',
  ],
};

const stateLabels: Record<ControlState, string> = {
  pending: 'Awaiting confirmation',
  running: 'Applying change…',
  succeeded: 'Operation completed',
  failed: 'Operation failed',
  cancelled: 'Operation cancelled',
};
const retryableCodes = new Set([
  'IM_AUTH_PENDING',
  'IM_BACKEND_UNAVAILABLE',
  'IM_COMMUNITY_OFFLINE',
  'PEER_UNREACHABLE',
]);

function controlUrl(value: string, target?: string): URL | null {
  const uri = httpsAddress(value);
  const site = target ? httpsAddress(target) : null;
  return uri && site && uri.origin === site.origin ? uri : null;
}

function resultState(result: unknown): unknown {
  return typeof result === 'object' && result !== null && 'state' in result
    ? result.state
    : undefined;
}

function OperationFailure({ failure }: { failure: Pick<Failure, 'code' | 'message'> }): ReactNode {
  const { t } = useImApp();
  return (
    <div role="alert" className="dshc-im-errorbox">
      <span className="dshc-im-errorbox__code">{failure.code}</span>
      <p className="dshc-im-errorbox__message">{t(failure.message)}</p>
    </div>
  );
}

function OperationDetails({ label, value }: { label: string; value: unknown }): ReactNode {
  if (value === undefined || value === null) return null;
  return (
    <details className="dshc-im-commons-details">
      <summary>{label}</summary>
      <pre className="dshc-u-json">{jsonText(value)}</pre>
    </details>
  );
}

function OperationResult({ operation }: { operation: ControlOperation }): ReactNode {
  const { t, ui } = useImApp();
  const result = operation.result;
  if (typeof result !== 'object' || result === null || !('state' in result)) {
    return <OperationDetails label={t('Operation result')} value={result} />;
  }
  if (result.state !== 'verification-required') {
    return <OperationDetails label={t('Operation result')} value={result} />;
  }
  const uri =
    'verificationUri' in result && typeof result.verificationUri === 'string'
      ? controlUrl(result.verificationUri, operation.target)
      : null;
  const userCode =
    'userCode' in result && typeof result.userCode === 'string' ? result.userCode : null;
  const origin = operation.target ? httpsAddress(operation.target)?.origin : undefined;
  const accounts = (
    <TextButton
      label={t('Community accounts')}
      onClick={() => ui.push({ name: 'community-accounts', origin })}
    />
  );
  if (!uri || !userCode) {
    return (
      <>
        <p>{t('Open Community accounts to continue verification on the site you selected.')}</p>
        {accounts}
      </>
    );
  }
  if (
    'expiresAt' in result &&
    typeof result.expiresAt === 'string' &&
    Date.parse(result.expiresAt) <= Date.now()
  ) {
    return (
      <>
        <p>{t('The verification code expired. Request a new one in Community accounts.')}</p>
        {accounts}
      </>
    );
  }
  return (
    <>
      <p>
        {t('Open the verification page and enter this code.')} <strong>{userCode}</strong>
      </p>
      <div className="dshc-im-notice__actions">
        <a href={uri.href} target="_blank" rel="noopener noreferrer" className="dshc-u-btn">
          {t('Open verification page')}
        </a>
        {accounts}
      </div>
    </>
  );
}

function ControlCard({
  operation,
  onDecided,
}: {
  operation: ControlOperation;
  onDecided: (operation: ControlOperation) => void;
}): ReactNode {
  const { t } = useImApp();
  const [busy, setBusy] = useState<Decision>();
  const [failure, setFailure] = useState<Pick<Failure, 'code' | 'message'>>();
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const focusStatus = useRef(false);
  const pending = operation.state === 'pending';
  const outcome = resultState(operation.result);
  const waitingForSite = outcome === 'pending';
  const checkAgain =
    waitingForSite ||
    outcome === 'verification-required' ||
    (operation.error && retryableCodes.has(operation.error.code));
  const stateLabel =
    outcome === 'verification-required'
      ? 'Site verification required'
      : waitingForSite
        ? 'Awaiting site confirmation'
        : stateLabels[operation.state];
  const [title, impact] = Object.hasOwn(actionCopy, operation.action)
    ? actionCopy[operation.action]!
    : [operation.action, ''];

  useEffect(() => {
    if (pending || !focusStatus.current) return;
    focusStatus.current = false;
    status.current?.focus({ preventScroll: true });
  }, [pending]);

  async function decide(decision: Decision, secret?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(decision);
    setFailure(undefined);
    form.current?.reset();
    try {
      const reply = await request<
        { operation: ControlOperation } | { error: Pick<Failure, 'code' | 'message'> }
      >('control/decision', {
        method: 'POST',
        body: JSON.stringify({ id: operation.id, decision, secret }),
        signal: AbortSignal.timeout(45_000),
      });
      if ('error' in reply) {
        setFailure(reply.error);
        return;
      }
      focusStatus.current = true;
      onDecided(reply.operation);
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      inFlight.current = false;
      setBusy(undefined);
    }
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const secret = operation.requiresSecret
      ? new FormData(event.currentTarget).get('secret')
      : null;
    void decide('confirm', typeof secret === 'string' ? secret : undefined);
  }

  const expiry = new Date(operation.expiresAt);
  return (
    <li className="dshc-im-notice" aria-busy={busy !== undefined}>
      <h3>{t(title)}</h3>
      <p ref={status} tabIndex={-1}>
        {t(stateLabel)}
      </p>
      {operation.target && <p>{t('Target: {target}', { target: operation.target })}</p>}
      {impact !== '' && <p>{t(impact)}</p>}
      {operation.revision && <p>{t('Revision: {revision}', { revision: operation.revision })}</p>}
      {pending && Number.isFinite(expiry.getTime()) && (
        <p>{t('Confirm by {time}', { time: expiry.toLocaleString() })}</p>
      )}
      <OperationDetails label={t('Current values')} value={operation.current} />
      <OperationDetails label={t('Proposed changes')} value={operation.proposed} />
      {operation.error && <OperationFailure failure={operation.error} />}
      {failure && (
        <>
          <OperationFailure failure={failure} />
          <p>{t('Refresh the request to check its result. If it is still pending, try again.')}</p>
        </>
      )}
      {pending && (
        <form ref={form} onSubmit={confirm}>
          {operation.requiresSecret && (
            <TextField
              label={t('New admin token')}
              name="secret"
              type="password"
              autoComplete="new-password"
              required
            />
          )}
          <div className="dshc-im-notice__actions">
            <Button
              type="submit"
              label={t(
                busy === 'confirm'
                  ? 'Applying change…'
                  : checkAgain
                    ? 'Check operation'
                    : 'Confirm',
              )}
              disabled={busy !== undefined}
              primary
              small
            />
            <Button
              label={t(busy === 'cancel' ? 'Cancelling…' : 'Cancel')}
              disabled={busy !== undefined}
              onClick={() => void decide('cancel')}
              small
            />
          </div>
        </form>
      )}
      <OperationResult operation={operation} />
    </li>
  );
}

export function ControlScreen(): ReactNode {
  const { t, ui, capability } = useImApp();
  const [list, runList] = useRequest<{ operations: ControlOperation[] }>(true);
  const [receipts, setReceipts] = useState<Record<string, ControlOperation>>({});
  const loading = useRef(false);
  const reload = useCallback(
    async (signal?: AbortSignal) => {
      if (loading.current) return;
      loading.current = true;
      try {
        const timeout = AbortSignal.timeout(12_000);
        await runList(
          () =>
            request('control', {
              signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            }),
          signal,
        );
      } finally {
        loading.current = false;
      }
    },
    [runList],
  );
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload(controller.signal);
    };
    void reload(controller.signal);
    const timer = setInterval(refresh, 3_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);
  function onDecided(operation: ControlOperation) {
    setReceipts((previous) => ({ ...previous, [operation.id]: operation }));
    if (operation.state === 'succeeded') capability.refresh();
    void reload();
  }
  const operations = list.data?.operations ?? [];
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('AI control')}
          onBack={ui.back}
          actions={<TextButton label={t('Refresh')} onClick={() => void reload()} />}
        />
      }
    >
      {list.error && (
        <div className="dshc-im-pad">
          <p role="alert">
            {t(
              'Could not load AI control requests. Refresh the list. If the issue persists, ask your DSH administrator to check the Commons plugin.',
            )}
          </p>
        </div>
      )}
      {isInitialRequest(list) ? (
        <SkeletonFeed t={t} count={2} />
      ) : operations.length > 0 ? (
        <ul className="dshc-im-notices">
          {operations.map((operation) => (
            <ControlCard
              key={operation.id}
              operation={
                operation.state === 'pending' ? (receipts[operation.id] ?? operation) : operation
              }
              onDecided={onDecided}
            />
          ))}
        </ul>
      ) : (
        list.data && (
          <EmptyState
            icon="sparkle"
            title={t('No operation requests')}
            text={t('Requests from the assistant will appear here for you to review.')}
          />
        )
      )}
    </Screen>
  );
}
