import { useRef, type ReactNode } from 'react';
import type { HostingStep } from '../../onboarding.js';
import { useImApp } from '../im/context.js';
import { PrimaryButton, TextButton } from '../im/primitives.js';
import type { StatusPayload } from '../types.js';
import { HostingIntro, HostingScreen } from './hosting.js';
import { PracticeScreen } from './practice.js';
import { GuideScreen } from './shared.js';
import type { GuideSession } from './use-guide.js';

export type GuidePage =
  | 'start'
  | 'practice'
  | 'real'
  | 'hosting'
  | 'hosting-demo'
  | 'hosting-live'
  | 'passkeys';

function GuideChoices({ guide, card = false }: { guide: GuideSession; card?: boolean }): ReactNode {
  const { t, ui } = useImApp();
  const { branch, practice } = guide.progress;
  const resumePractice =
    practice !== 'complete' && (practice !== 'source' || branch === 'practice');
  return (
    <>
      <PrimaryButton
        label={t(
          resumePractice
            ? 'Resume practice'
            : practice === 'complete'
              ? 'Review the practice'
              : 'Practice joining a community',
        )}
        onClick={() => {
          guide.update({ action: 'select', branch: 'practice' });
          ui.push({ name: 'onboarding', page: 'practice' });
        }}
      />
      <TextButton
        label={t('Learn to host a community')}
        onClick={() => ui.push({ name: 'onboarding', page: 'hosting' })}
      />
      {branch === 'hosting-demo' || branch === 'hosting-live' ? (
        <TextButton
          label={t('Resume hosting guide')}
          onClick={() => ui.push({ name: 'onboarding', page: branch })}
        />
      ) : null}
      <TextButton
        label={t('Discover & join')}
        onClick={() => ui.push(card ? { name: 'discovery' } : { name: 'onboarding', page: 'real' })}
      />
    </>
  );
}

export function FirstRunCard({ guide }: { guide: GuideSession }): ReactNode {
  const { t } = useImApp();
  const card = useRef<HTMLElement>(null);
  return (
    <section
      className="dshc-im-guide-card dshc-im-guide-focus"
      aria-label={t('Beginner guide')}
      ref={card}
    >
      <h2 className="dshc-im-guide__heading">{t('Beginner guide')}</h2>
      <p>{t('Send a first message in a sample community, or learn to run your own site.')}</p>
      <div className="dshc-im-guide-card__actions">
        <GuideChoices guide={guide} card />
        <TextButton
          label={t('Skip for now')}
          onClick={() => {
            card.current
              ?.closest('.dshc-im-screen')
              ?.querySelector<HTMLButtonElement>('.dshc-im-chats__search')
              ?.focus();
            guide.update({ action: 'skip' });
          }}
        />
      </div>
    </section>
  );
}

function RealCommunityGuide(): ReactNode {
  const { t, state, ui } = useImApp();
  return (
    <GuideScreen
      title={t('Beginner guide')}
      heading={t('Join a real community')}
      stepKey="real"
      onBack={ui.back}
    >
      <p>{t('Your next message in a real group will be visible to its members.')}</p>
      <p>
        {t(
          'In Discover & join, choose a recommended index or add an HTTPS index from the organizer. Use Paste an invitation link for an invitation or Browse by domain for a site address.',
        )}
      </p>
      <p>
        {t(
          'Check the site and joining conditions on the community card. Sign in or create a site account, then confirm joining and choose a group where you can speak.',
        )}
      </p>
      <PrimaryButton
        label={t('Discover & join')}
        onClick={() => ui.exitGuide({ name: 'discovery' })}
      />
      {!state.discovery && (
        <p>
          {t('Enable community discovery and chats in Plugin settings to use real communities.')}
        </p>
      )}
    </GuideScreen>
  );
}

function PasskeysLesson(): ReactNode {
  const { t, ui } = useImApp();
  return (
    <GuideScreen
      title={t('Beginner guide')}
      heading={t('Passkeys and one-time recovery codes')}
      stepKey="passkeys"
      onBack={ui.back}
    >
      <p>
        {t(
          'A passkey uses your device’s fingerprint, face or screen-lock code to verify your identity.',
        )}
      </p>
      <p>
        {t(
          'On a new computer, sign in to your existing account on the same site. In My profile → Account, choose the site and Show signed-in devices. If you lose a device, revoke its session from another signed-in device.',
        )}
      </p>
      <p>
        {t(
          'Keep your one-time recovery codes offline in a place you can find again. Each code can be used once.',
        )}
      </p>
      <PrimaryButton
        label={t('Community accounts')}
        onClick={() => ui.push({ name: 'community-accounts' })}
      />
    </GuideScreen>
  );
}

export function OnboardingScreen({
  page,
  step,
  guide,
  reloadStatus,
}: {
  page: GuidePage;
  step?: HostingStep;
  guide: GuideSession;
  reloadStatus: (signal?: AbortSignal) => Promise<StatusPayload | null>;
}): ReactNode {
  const { t, ui } = useImApp();
  if (page === 'practice') return <PracticeScreen guide={guide} />;
  if (page === 'hosting') return <HostingIntro guide={guide} />;
  if (page === 'hosting-demo' || page === 'hosting-live') {
    return (
      <HostingScreen
        key={page}
        guide={guide}
        step={step}
        demo={page === 'hosting-demo'}
        reloadStatus={reloadStatus}
      />
    );
  }
  if (page === 'real') return <RealCommunityGuide />;
  if (page === 'passkeys') return <PasskeysLesson />;
  return (
    <GuideScreen
      title={t('Commons')}
      heading={t('Beginner guide')}
      stepKey="start"
      onBack={ui.back}
    >
      <GuideChoices guide={guide} />
      <TextButton
        label={t('Passkeys and one-time recovery codes')}
        onClick={() => ui.push({ name: 'onboarding', page: 'passkeys' })}
      />
    </GuideScreen>
  );
}
