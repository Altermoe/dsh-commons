import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useImApp } from '../im/context.js';
import { Screen, ScreenHeader } from '../im/primitives.js';

export function GuideScreen({
  title,
  heading,
  stepKey,
  onBack,
  children,
}: {
  title: string;
  heading: string;
  stepKey: string;
  onBack: () => void;
  children: ReactNode;
}): ReactNode {
  const { t, guide } = useImApp();
  const focus = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const heading = focus.current;
    if (!heading) return;
    heading.closest('.dshc-im-screen__scroll')?.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  }, [stepKey]);

  return (
    <Screen header={<ScreenHeader title={title} onBack={onBack} />}>
      <div className="dshc-im-guide">
        <h2 className="dshc-im-guide__heading" ref={focus} tabIndex={-1} data-dshc-im-page-focus>
          {heading}
        </h2>
        {guide?.saveWarning ? (
          <p className="dshc-im-guide__note" role="status">
            {t('You can continue here. Progress is unavailable the next time you open Commons.')}
          </p>
        ) : null}
        {children}
      </div>
    </Screen>
  );
}

export function GuideSteps({
  labels,
  current,
  completed,
}: {
  labels: readonly string[];
  current: number;
  completed: number;
}): ReactNode {
  const { t } = useImApp();
  return (
    <details className="dshc-im-guide__details">
      <summary>
        {t('Steps and progress')} · {t('{count} steps left', { count: labels.length - completed })}
      </summary>
      <ol className="dshc-im-guide__steps">
        {labels.map((label, index) => (
          <li key={label} aria-current={index === current ? 'step' : undefined}>
            {t(label)}{' '}
            <span>
              · {t(index === current ? 'Current step' : index < completed ? 'Done' : 'To do')}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function GuideDiagram({ kind }: { kind: 'discovery' | 'chat' | 'hosting' }): ReactNode {
  const { t } = useImApp();
  const captions = {
    discovery: 'An index recommends a community. Join a group in that community to chat.',
    chat: 'Send a message in Seedling Lounge. Sprout, the practice helper, replies in the same group.',
    hosting:
      'The package owner manages the service package. The root administrator manages the node.',
  } as const;
  return (
    <figure className="dshc-im-guide__diagram">
      <svg
        width="180"
        height="46"
        viewBox="0 0 180 46"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {kind === 'discovery' ? (
          <path d="M5 8h36v30H5z M12 16h22m-22 7h22m-22 7h14 M48 23h15l-4-4m4 4-4 4 M72 19l18-11 18 11v19H72z M85 38V26h10v12 M115 23h15l-4-4m4 4-4 4 M139 8h36v23h-19l-8 7v-7h-9z M146 18h22m-22 6h14" />
        ) : kind === 'chat' ? (
          <path d="M93 2h75a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5h-3v5l-7-5H93a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z M100 11h62 M12 24h70a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H24l-7 2v-2h-5a5 5 0 0 1-5-5v-9a5 5 0 0 1 5-5z M20 33h55" />
        ) : (
          <path d="M74 4h32v16H74z M80 12h20 M90 20v8H30v4m60-4h60v4 M9 33h42v11H9z M129 33h42v11h-42z M18 38h24m96 0h24" />
        )}
      </svg>
      <figcaption>{t(captions[kind])}</figcaption>
    </figure>
  );
}
