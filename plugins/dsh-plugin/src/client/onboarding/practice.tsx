import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { PRACTICE_CHECKPOINTS, type PracticeCheckpoint } from '../../onboarding.js';
import { useImApp } from '../im/context.js';
import { ListRow, PrimaryButton, TextButton, TextField } from '../im/primitives.js';
import {
  EXAMPLE_CODE,
  EXAMPLE_INDEX,
  PRACTICE_MESSAGE_LIMIT,
  practiceBack,
  practiceReducer,
  startPractice,
  type PracticePage,
  type PracticeState,
} from './practice-model.js';
import { GuideDiagram, GuideScreen, GuideSteps } from './shared.js';
import type { GuideSession } from './use-guide.js';

const tasks = ['Subscribe to an index', 'Join the community', 'Join a group', 'Send a message'];

const pages: Record<PracticePage, { heading: string; task: number }> = {
  welcome: { heading: 'Join your first community', task: 0 },
  source: { heading: 'Add a community source', task: 0 },
  'source-preview': { heading: 'Source preview', task: 0 },
  discovery: { heading: 'Discover & join', task: 1 },
  card: { heading: 'Weekend Garden', task: 1 },
  verification: { heading: 'Simulated site verification', task: 1 },
  'confirm-community': { heading: 'Weekend Garden', task: 1 },
  community: { heading: 'Weekend Garden', task: 2 },
  announcement: { heading: 'Garden Announcements', task: 2 },
  group: { heading: 'Seedling Lounge', task: 2 },
  chat: { heading: 'Seedling Lounge', task: 3 },
  complete: { heading: 'Practice complete', task: -1 },
};

function PracticeFinished(): ReactNode {
  const { t, ui } = useImApp();
  return (
    <>
      <p>{t('Your next message in a real group will be visible to its members.')}</p>
      <PrimaryButton
        label={t('Join a real community')}
        onClick={() => ui.replace({ name: 'onboarding', page: 'real' })}
      />
      <TextButton
        label={t('Learn to host a community')}
        onClick={() => ui.replace({ name: 'onboarding', page: 'hosting' })}
      />
      <TextButton label={t('Finish')} onClick={() => ui.exitGuide()} />
    </>
  );
}

function PracticeChat({
  state,
  onSend,
}: {
  state: PracticeState;
  onSend: (text: string) => void;
}): ReactNode {
  const { t } = useImApp();
  const [draft, setDraft] = useState('');
  const own = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (state.message !== undefined) own.current?.focus();
  }, [state.message]);

  return (
    <>
      <GuideDiagram kind="chat" />
      <div className="dshc-im-guide__messages">
        {state.message === undefined ? null : (
          <div className="dshc-im-guide__bubble dshc-im-guide__bubble--own" ref={own} tabIndex={-1}>
            <strong>{t('You')}</strong>
            <p>{state.message}</p>
            <small>{t(state.replied ? 'Sent' : 'Sending…')}</small>
          </div>
        )}
        <div role="status" aria-atomic="true">
          {state.replied ? (
            <div className="dshc-im-guide__bubble">
              <strong>{t('Sprout · Practice helper')}</strong>
              <p>{t('Got it! Welcome to Seedling Lounge.')}</p>
            </div>
          ) : null}
        </div>
      </div>
      {state.message === undefined ? (
        <form
          className="dshc-im-guide__form"
          onSubmit={(event) => {
            event.preventDefault();
            onSend(draft);
            setDraft('');
          }}
        >
          <TextField
            label={t('Message to Seedling Lounge (practice)')}
            value={draft}
            onChange={setDraft}
            maxLength={PRACTICE_MESSAGE_LIMIT}
          />
          <TextButton
            label={t('Fill in a greeting')}
            onClick={() => setDraft(t('Hi everyone, I’m new here!'))}
          />
          <PrimaryButton type="submit" label={t('Send')} disabled={draft.trim() === ''} />
        </form>
      ) : null}
      {state.replied ? (
        <>
          <h3 className="dshc-im-guide__subheading">{t('Practice complete')}</h3>
          <PracticeFinished />
        </>
      ) : null}
    </>
  );
}

export function PracticeScreen({ guide }: { guide: GuideSession }): ReactNode {
  const { t, ui } = useImApp();
  const [state, dispatch] = useReducer(practiceReducer, guide.progress.practice, startPractice);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const reportedReply = useRef(false);
  const { update } = guide;
  const { page, message, replied } = state;
  useEffect(() => {
    if (message === undefined || replied) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dispatch({ type: 'reply' });
      return;
    }
    const timer = window.setTimeout(() => dispatch({ type: 'reply' }), 650);
    return () => window.clearTimeout(timer);
  }, [message, replied]);
  useEffect(() => {
    if (!replied || reportedReply.current) return;
    reportedReply.current = true;
    update({ action: 'practice', step: 'complete' });
  }, [replied, update]);

  const go = (page: PracticePage, checkpoint?: PracticeCheckpoint) => {
    dispatch({ type: 'go', page });
    if (checkpoint !== undefined) update({ action: 'practice', step: checkpoint });
  };
  const { heading, task } = pages[page];
  let body: ReactNode;
  switch (page) {
    case 'welcome':
      body = (
        <>
          <p>{t('Use a sample community to practice joining and sending a message.')}</p>
          <GuideDiagram kind="discovery" />
          <PrimaryButton label={t('Add a community source')} onClick={() => go('source')} />
        </>
      );
      break;
    case 'source':
      body = (
        <form
          className="dshc-im-guide__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (address.trim() === EXAMPLE_INDEX) go('source-preview');
          }}
        >
          <TextField
            label={t('Community index URL')}
            value={address}
            onChange={setAddress}
            maxLength={2_048}
            hint={t('An index is a list of communities collected by someone else.')}
          />
          <TextButton label={t('Fill in example')} onClick={() => setAddress(EXAMPLE_INDEX)} />
          {address.trim() === '' || address.trim() === EXAMPLE_INDEX ? null : (
            <>
              <p>{t('Try the sample address here. Open discovery to use your own address.')}</p>
              <TextButton
                label={t('Discover & join')}
                onClick={() => ui.replace({ name: 'onboarding', page: 'real' })}
              />
            </>
          )}
          <PrimaryButton
            type="submit"
            label={t('Preview source')}
            disabled={address.trim() !== EXAMPLE_INDEX}
          />
        </form>
      );
      break;
    case 'source-preview':
      body = (
        <>
          <ListRow icon="data" title={t('Gardeners’ Bulletin')} subtitle={EXAMPLE_INDEX} />
          <p>{t('{count} valid entries', { count: 1 })}</p>
          <PrimaryButton label={t('Subscribe')} onClick={() => go('discovery', 'discovery')} />
        </>
      );
      break;
    case 'discovery':
      body = (
        <>
          <p>{t('Recommended by Gardeners’ Bulletin')}</p>
          <ListRow
            icon="community"
            title={t('Weekend Garden')}
            chevron
            onClick={() => go('card')}
          />
        </>
      );
      break;
    case 'card':
    case 'confirm-community':
      body = (
        <>
          <p>
            {t('Hosted on {site}', { site: 'garden.example' })} · {t('Open to join')}
          </p>
          {page === 'card' ? (
            <PrimaryButton
              label={t('Create a site account')}
              onClick={() => {
                setCode('');
                go('verification');
              }}
            />
          ) : (
            <>
              <p>{t('Example account verified')}</p>
              <PrimaryButton
                label={t('Confirm join')}
                onClick={() => go('community', 'community')}
              />
            </>
          )}
        </>
      );
      break;
    case 'verification':
      body = (
        <form
          className="dshc-im-guide__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (code.trim() === EXAMPLE_CODE) go('confirm-community');
          }}
        >
          <p>{t('Enter the sample code to verify your practice account in this panel.')}</p>
          <TextField
            label={t('Example short code')}
            value={code}
            onChange={setCode}
            maxLength={32}
            hint={EXAMPLE_CODE}
          />
          <TextButton label={t('Fill in example')} onClick={() => setCode(EXAMPLE_CODE)} />
          <PrimaryButton
            type="submit"
            label={t('Verify example account')}
            disabled={code.trim() !== EXAMPLE_CODE}
          />
        </form>
      );
      break;
    case 'community':
      body = (
        <>
          <strong>{t('Joined')}</strong>
          <p>{t('Chat in a group. Read updates from the operators in a channel.')}</p>
          <ListRow
            icon="users"
            title={t('Seedling Lounge')}
            subtitle={t('Group')}
            chevron
            onClick={() => go('group')}
          />
          <ListRow
            icon="channel"
            title={t('Garden Announcements')}
            subtitle={t('Channel')}
            chevron
            onClick={() => go('announcement')}
          />
        </>
      );
      break;
    case 'announcement':
      body = (
        <>
          <p>
            {t('The garden opens at ten on Saturday. Questions are welcome in Seedling Lounge.')}
          </p>
          <PrimaryButton label={t('Go to Seedling Lounge')} onClick={() => go('group')} />
        </>
      );
      break;
    case 'group':
      body = (
        <>
          <p>{t('Join this group to send a message to the practice helper.')}</p>
          <PrimaryButton label={t('Join group')} onClick={() => go('chat', 'chat')} />
        </>
      );
      break;
    case 'chat':
      body = <PracticeChat state={state} onSend={(text) => dispatch({ type: 'send', text })} />;
      break;
    case 'complete':
      body = (
        <>
          <PracticeFinished />
          <TextButton label={t('Practice again')} onClick={() => go('welcome')} />
        </>
      );
      break;
  }

  return (
    <GuideScreen
      title={t('Practice joining a community')}
      heading={t(heading)}
      stepKey={page}
      onBack={() => (practiceBack(state) === null ? ui.back() : dispatch({ type: 'back' }))}
    >
      {body}
      <GuideSteps
        labels={tasks}
        current={replied ? -1 : task}
        completed={PRACTICE_CHECKPOINTS.indexOf(guide.progress.practice)}
      />
      {replied || page === 'complete' ? null : (
        <TextButton label={t('Leave practice for now')} onClick={() => ui.exitGuide()} />
      )}
    </GuideScreen>
  );
}
