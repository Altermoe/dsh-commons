import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  CommunityGovernance,
  CommunityGovernanceDetail,
  CommunityGovernanceProposal,
} from '@dsh-commons/protocol/community';
import { failureOf, request, transportIsCurrent } from '../api.js';
import type { Failure, StatusPayload } from '../types.js';
import { useImApp } from './context.js';
import {
  avatarDataUrl,
  governancePath,
  writeGovernance,
  type GovernanceWrite,
} from './governance-client.js';
import { AvatarProposalForm, ChannelGovernanceSettings } from './governance-forms.js';
import { chatById, chatTitle } from './model.js';
import {
  Avatar,
  EmptyState,
  IconButton,
  ListRow,
  PageFeedback,
  Screen,
  ScreenHeader,
  Section,
  TextButton,
} from './primitives.js';
import type { ImChat } from './types.js';

const statusLabels: Record<CommunityGovernanceProposal['status'], string> = {
  voting: 'Voting is open',
  rejected: 'Voting closed without a majority',
  pending: 'Passed · Waiting for the channel Agent',
  approved: 'Approved · Waiting for the site to apply the avatar',
  denied: 'Rejected by the channel Agent',
  applied: 'Temporary avatar applied',
  restored: 'Original avatar restored',
  superseded: 'The channel already has a newer avatar',
  expired: 'The temporary avatar period ended before it could be applied',
  invalidated: 'The rule, delegation, or avatar changed. Ask the owner before proposing again.',
};

const failureMessages: Record<string, string> = {
  IM_INVALID_INPUT:
    'The site rejected the request. Check the image, text, and times, then try again.',
  IM_MEDIA_TYPE_UNSUPPORTED:
    'The site could not use this picture. Choose a different picture and try again.',
  IM_CONFLICT: 'The proposal or avatar changed. Review the latest status before trying again.',
  IM_FORBIDDEN:
    'Your account cannot perform this action. Ask the channel owner to check your role.',
  IM_OPERATOR_REQUIRED:
    'Verify operator access for the channel’s site in Commons Accounts, then try again.',
  IM_COMMUNITY_SIGN_IN_REQUIRED:
    'Sign in to the channel’s site in Commons Accounts, then reopen this page.',
  IM_COMMUNITY_OFFLINE: 'The site is offline. Try refreshing when it is available again.',
  IM_ROOM_ARCHIVED:
    'This channel is archived. Ask the channel owner to reopen it before making changes.',
  IM_NOT_FOUND:
    'This channel or proposal is unavailable. Reopen the channel and check your access.',
};

const blockedMessages: Record<NonNullable<CommunityGovernance['writeBlockedBy']>, string> = {
  archived: 'This channel is archived. Ask the channel owner to reopen it before making changes.',
  'inactive-package':
    'The channel’s service package is paused or retired. Ask the site operator whether it can be reopened, then refresh proposals.',
};

const responseTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

type ReloadStatus = (signal?: AbortSignal) => Promise<StatusPayload | null>;

function useGovernance(chatId: string, enabled: boolean, reloadStatus: ReloadStatus) {
  const [governance, setGovernance] = useState<CommunityGovernance>();
  const [readFailure, setReadFailure] = useState<Failure>();
  const [writeFailure, setWriteFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const reading = useRef<AbortController>();
  const pending = useRef(false);
  const mounted = useRef(false);
  const knownAvatars = useRef<string>();

  const refresh = useCallback(async () => {
    if (!enabled || pending.current || reading.current) return;
    const abort = new AbortController();
    const current = transportIsCurrent();
    reading.current = abort;
    try {
      const result = await request<CommunityGovernance>(governancePath(chatId), {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
      });
      if (abort.signal.aborted || !current()) return;
      setGovernance(result);
      setReadFailure(undefined);
      const receipts = JSON.stringify(
        result.proposals
          .filter(({ status }) => ['applied', 'restored', 'superseded'].includes(status))
          .map(({ id, status }) => [id, status]),
      );
      if (knownAvatars.current !== undefined && knownAvatars.current !== receipts) {
        void reloadStatus().catch(() => null);
      }
      knownAvatars.current = receipts;
    } catch (error) {
      if (!abort.signal.aborted && current()) setReadFailure(failureOf(error));
    } finally {
      if (reading.current === abort) reading.current = undefined;
    }
  }, [chatId, enabled, reloadStatus]);

  useEffect(() => {
    if (!enabled) return;
    mounted.current = true;
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 5_000);
    return () => {
      mounted.current = false;
      reading.current?.abort();
      reading.current = undefined;
      window.clearInterval(interval);
    };
  }, [enabled, refresh]);

  const updateProposal = useCallback((proposal: CommunityGovernanceProposal) => {
    setGovernance((previous) => {
      if (!previous) return previous;
      const exists = previous.proposals.some(({ id }) => id === proposal.id);
      return {
        ...previous,
        proposals: exists
          ? previous.proposals.map((row) => (row.id === proposal.id ? proposal : row))
          : [proposal, ...previous.proposals],
      };
    });
  }, []);

  const write: GovernanceWrite = async <T,>(
    view: Parameters<GovernanceWrite>[0],
    body: unknown,
    proposalId?: string,
  ) => {
    if (pending.current) return undefined;
    const current = transportIsCurrent();
    pending.current = true;
    reading.current?.abort();
    reading.current = undefined;
    setBusy(true);
    setWriteFailure(undefined);
    try {
      const result = await writeGovernance<T>(chatId, view, body, proposalId);
      if (!mounted.current || !current()) return undefined;
      if (view === 'avatar') void reloadStatus().catch(() => null);
      return result;
    } catch (error) {
      if (mounted.current && current()) {
        const failure = failureOf(error);
        setWriteFailure(failure);
        if (failure.code === 'IM_CONFLICT' || failure.code === 'IM_ROOM_ARCHIVED')
          void reloadStatus().catch(() => null);
      }
      return undefined;
    } finally {
      pending.current = false;
      if (mounted.current && current()) {
        setBusy(false);
        void refresh();
      }
    }
  };
  return { governance, busy, readFailure, writeFailure, refresh, updateProposal, write };
}

function VoteClock({ deadline }: { deadline: string }): ReactNode {
  const { t } = useImApp();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1_000));
  if (seconds === 0) return <p>{t('Awaiting the site’s final tally.')}</p>;
  const [hours, minutes, rest] = [
    Math.floor(seconds / 3_600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ];
  return (
    <p aria-hidden="true">
      {t('Time left {time}', {
        time: [hours, minutes, rest].map((part) => String(part).padStart(2, '0')).join(':'),
      })}
    </p>
  );
}

function ProposalCard({
  chat,
  proposal,
  busy,
  writesBlocked,
  focus,
  vote,
}: {
  chat: ImChat;
  proposal: CommunityGovernanceProposal;
  busy: boolean;
  writesBlocked: boolean;
  focus: boolean;
  vote: (choice: CommunityGovernanceProposal['myVote']) => void;
}): ReactNode {
  const { t } = useImApp();
  const [detail, setDetail] = useState<CommunityGovernanceDetail>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  useEffect(() => {
    const abort = new AbortController();
    const current = transportIsCurrent();
    setFailed(false);
    void request<CommunityGovernanceDetail>(governancePath(chat.id, 'proposal', proposal.id), {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
    }).then(
      (result) => {
        if (!abort.signal.aborted && current()) setDetail(result);
      },
      () => {
        if (!abort.signal.aborted && current()) setFailed(true);
      },
    );
    return () => abort.abort();
  }, [attempt, chat.id, proposal.id]);
  const waiting = proposal.status === 'voting' && proposal.yes * 2 > proposal.eligible;

  return (
    <article className="dshc-im-pad dshc-im-governance-card">
      <h4 className="dshc-im-governance-title" tabIndex={-1} ref={heading}>
        {proposal.text}
      </h4>
      {detail ? (
        <div className="dshc-im-governance-gallery">
          <figure>
            {detail.originalImage ? (
              <img
                className="dshc-im-governance-avatar"
                src={avatarDataUrl(detail.originalImage)}
                alt=""
              />
            ) : (
              <Avatar name={chatTitle(chat)} color={chat.color} icon="channel" size="hero" />
            )}
            <figcaption>{t('Avatar at proposal start')}</figcaption>
          </figure>
          <figure>
            <img
              className="dshc-im-governance-avatar"
              src={avatarDataUrl(detail.candidateImage)}
              alt=""
            />
            <figcaption>{t('Candidate avatar')}</figcaption>
          </figure>
        </div>
      ) : failed ? (
        <div role="alert">
          {t('The proposal images could not be loaded. Try again.')}{' '}
          <TextButton label={t('Retry')} onClick={() => setAttempt(attempt + 1)} />
        </div>
      ) : (
        <p role="status">{t('Loading proposal images…')}</p>
      )}
      <strong role="status">
        {t(waiting ? 'Majority reached · Waiting for the deadline' : statusLabels[proposal.status])}
      </strong>
      <p>
        {t('{yes}/{eligible} in favor · {no} against', {
          yes: proposal.yes,
          no: proposal.no,
          eligible: proposal.eligible,
        })}
      </p>
      <dl className="dshc-im-governance-dates">
        <dt>{t('Eligible voters')}</dt>
        <dd>{proposal.eligible}</dd>
        <dt>{t('Voting deadline')}</dt>
        <dd>
          <time dateTime={proposal.closesAt}>
            {responseTime.format(new Date(proposal.closesAt))}
          </time>
        </dd>
        <dt>{t('Avatar restore time')}</dt>
        <dd>
          <time dateTime={proposal.restoreAt}>
            {responseTime.format(new Date(proposal.restoreAt))}
          </time>
        </dd>
        <dt>{t('Rule version')}</dt>
        <dd>{proposal.ruleVersion}</dd>
      </dl>
      {proposal.status === 'voting' ? <VoteClock deadline={proposal.closesAt} /> : null}
      {proposal.reason ? (
        <div>
          <strong>{t('Agent’s reason')}</strong>
          <p>{proposal.reason}</p>
        </div>
      ) : null}
      {proposal.receipt ? (
        <div>
          <strong>{t('Site receipt')}</strong>
          <p>{t(proposal.receipt)}</p>
        </div>
      ) : null}
      {proposal.canVote && proposal.status === 'voting' && !writesBlocked ? (
        <div className="dshc-im-governance-actions">
          <button
            type="button"
            className="dshc-im-button"
            aria-pressed={proposal.myVote === 'yes'}
            disabled={busy}
            onClick={() => vote('yes')}
          >
            {t('Vote in favor')}
          </button>
          <button
            type="button"
            className="dshc-im-button"
            aria-pressed={proposal.myVote === 'no'}
            disabled={busy}
            onClick={() => vote('no')}
          >
            {t('Vote against')}
          </button>
          {proposal.myVote ? (
            <TextButton label={t('Withdraw vote')} disabled={busy} onClick={() => vote(null)} />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function GovernanceScreen({
  chatId,
  reloadStatus,
}: {
  chatId: string;
  reloadStatus: ReloadStatus;
}): ReactNode {
  const { t, state, ui } = useImApp();
  const chat = chatById(state, chatId);
  const enabled = chat?.governance === true;
  const [selectedId, setSelectedId] = useState<string>();
  const { governance, busy, readFailure, writeFailure, refresh, updateProposal, write } =
    useGovernance(chatId, enabled, reloadStatus);
  const proposals = governance?.proposals ?? [];
  const selected = proposals.find(({ id }) => id === selectedId) ?? proposals[0];
  const blocked = governance?.writeBlockedBy ?? (chat?.sharedArchived ? 'archived' : undefined);
  const writesBlocked = blocked !== undefined;
  const refreshAvailability = () => {
    void refresh();
    void reloadStatus().catch(() => null);
  };
  const submitVote = async (choice: CommunityGovernanceProposal['myVote']) => {
    if (!selected || writesBlocked) return;
    const result = await write<{ proposal: CommunityGovernanceProposal }>(
      'vote',
      { vote: choice },
      selected.id,
    );
    if (result) updateProposal(result.proposal);
  };

  return (
    <Screen
      header={
        <ScreenHeader
          title={t('Channel governance')}
          subtitle={chat ? chatTitle(chat) : undefined}
          onBack={ui.back}
          actions={
            enabled ? (
              <IconButton
                icon="refresh"
                label={t('Refresh proposals')}
                disabled={busy}
                onClick={refreshAvailability}
              />
            ) : undefined
          }
        />
      }
    >
      {!enabled || !chat ? (
        <EmptyState
          icon="channel"
          title={t('Channel governance is unavailable. Reopen the channel and check your access.')}
        />
      ) : !governance && !readFailure ? (
        <PageFeedback busy retry={() => void refresh()} />
      ) : (
        <div className="dshc-im-pane">
          {readFailure ? (
            <div className="dshc-im-pad dshc-im-discovery-error" role="alert">
              {t(
                failureMessages[readFailure.code] ??
                  'The site did not return the latest proposals. Try refreshing.',
              )}
              <br />
              <TextButton label={t('Refresh proposals')} onClick={refreshAvailability} />
            </div>
          ) : null}
          {writeFailure ? (
            <div className="dshc-im-pad dshc-im-discovery-error" role="alert">
              {t(
                failureMessages[writeFailure.code] ??
                  'The site did not confirm the change. Refresh the proposals before trying again.',
              )}{' '}
              {writeFailure.code === 'IM_OPERATOR_REQUIRED' ||
              writeFailure.code === 'IM_COMMUNITY_SIGN_IN_REQUIRED' ? (
                <TextButton
                  label={t('Accounts')}
                  onClick={() => ui.push({ name: 'community-accounts', origin: chat.site })}
                />
              ) : null}
            </div>
          ) : null}
          {governance ? (
            <>
              {blocked ? (
                <p className="dshc-im-pad dshc-im-field__hint" role="status">
                  {t(blockedMessages[blocked])}
                </p>
              ) : null}
              <Section title={t('Avatar proposals')}>
                {selected ? (
                  <ProposalCard
                    key={selected.id}
                    chat={chat}
                    proposal={selected}
                    busy={busy}
                    writesBlocked={writesBlocked}
                    focus={selected.id === selectedId}
                    vote={(choice) => void submitVote(choice)}
                  />
                ) : (
                  <p className="dshc-im-emptyinline">{t('There are no avatar proposals yet.')}</p>
                )}
                {proposals
                  .filter(({ id }) => id !== selected?.id)
                  .map((proposal) => (
                    <ListRow
                      key={proposal.id}
                      title={proposal.text}
                      subtitle={t(statusLabels[proposal.status])}
                      chevron
                      onClick={() => setSelectedId(proposal.id)}
                    />
                  ))}
              </Section>
              {governance.rule && governance.agent ? (
                <AvatarProposalForm
                  busy={busy || writesBlocked}
                  write={write}
                  onCreated={(proposal) => {
                    updateProposal(proposal);
                    setSelectedId(proposal.id);
                  }}
                />
              ) : !writesBlocked ? (
                <p className="dshc-im-pad dshc-im-field__hint">
                  {t(
                    'Ask the channel owner to enable the avatar rule and delegate to an Agent to open new proposals.',
                  )}
                </p>
              ) : null}
              {governance.rule && chat.myRole !== 'owner' ? (
                <Section title={t('Avatar rule')}>
                  <p className="dshc-im-pad dshc-im-governance-copy">{governance.rule.text}</p>
                </Section>
              ) : null}
              {chat.myRole === 'owner' ? (
                <ChannelGovernanceSettings
                  chat={chat}
                  governance={governance}
                  busy={busy || writesBlocked}
                  write={write}
                />
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </Screen>
  );
}
