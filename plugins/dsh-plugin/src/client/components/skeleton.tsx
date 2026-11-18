/**
 * Skeleton surfaces for the panel's loading states.
 *
 * A skeleton is geometry, not decoration: it holds the list's rhythm while the
 * first Host route is in flight, so data lands without the view jumping. Every
 * shape is inert (`aria-hidden`); the only thing assistive technology hears is
 * the status text. The shimmer is cancelled by the panel's reduced-motion rule.
 * @module
 */
import type { ReactNode } from 'react';
import type { Translate } from '../types.js';

/** One inert bar; width and height are layout, so they stay inline. */
export function SkeletonBar({
  width,
  height = 9,
  delay = 0,
  pill = false,
}: {
  width: number | string;
  height?: number;
  delay?: number;
  /** Rounded ends, for chip- and pill-shaped placeholders. */
  pill?: boolean;
}): ReactNode {
  return (
    <span
      className={pill ? 'dshc-u-skelpill' : 'dshc-u-skel'}
      aria-hidden="true"
      style={{ width, height, animationDelay: `${delay}ms` }}
    />
  );
}

/** Title-bar widths, cycled so the feed does not read as a repeated pattern. */
const TITLE_WIDTHS = ['48%', '38%', '56%', '42%', '50%', '36%'];

/** Excerpt widths, paired with {@link TITLE_WIDTHS}. */
const LINE_WIDTHS = ['82%', '68%', '90%', '74%', '86%', '62%'];

/**
 * Feed skeleton: the dense-list row shape (avatar rail, two text bars, a
 * trailing timestamp bar) repeated `count` times.
 */
export function SkeletonFeed({ t, count = 6 }: { t: Translate; count?: number }): ReactNode {
  return (
    <div className="dshc-u-list" role="status" aria-live="polite">
      <span className="dshc-u-sr">{t('Loading…')}</span>
      {Array.from({ length: count }, (_, index) => {
        const delay = index * 80;
        return (
          <div className="dshc-u-skelrow" key={`skeleton-row-${index}`} aria-hidden="true">
            <span className="dshc-u-skelavatar" style={{ animationDelay: `${delay}ms` }} />
            <span className="dshc-u-skelbody">
              <SkeletonBar
                width={TITLE_WIDTHS[index % TITLE_WIDTHS.length] ?? '44%'}
                height={10}
                delay={delay}
              />
              <SkeletonBar
                width={LINE_WIDTHS[index % LINE_WIDTHS.length] ?? '78%'}
                height={8}
                delay={delay + 40}
              />
            </span>
            <SkeletonBar width={24} height={8} delay={delay} />
          </div>
        );
      })}
    </div>
  );
}

/** Card skeleton: one inset block with two stacked bars, used by forms and tools. */
export function SkeletonBlocks({ t, count = 2 }: { t: Translate; count?: number }): ReactNode {
  return (
    <div className="dshc-u-skelstatus" role="status" aria-live="polite">
      <span className="dshc-u-sr">{t('Loading…')}</span>
      {Array.from({ length: count }, (_, index) => {
        const delay = index * 100;
        return (
          <div className="dshc-u-skelcard" key={`skeleton-block-${index}`} aria-hidden="true">
            <SkeletonBar width="38%" height={10} delay={delay} />
            <SkeletonBar width="76%" height={8} delay={delay + 40} />
          </div>
        );
      })}
    </div>
  );
}

/**
 * Catalog skeleton used before `configured` is known: the search pill, the node
 * rail and the feed keep their final geometry, so the first status response does
 * not shove the list down.
 */
export function SkeletonCatalog({ t, count = 6 }: { t: Translate; count?: number }): ReactNode {
  return (
    <div className="dshc-u-catalog">
      <div className="dshc-u-cataloghead">
        <div className="dshc-u-searchwrap">
          <div className="dshc-u-search" aria-hidden="true">
            <SkeletonBar width="46%" height={9} />
          </div>
        </div>
        <div className="dshc-u-targetbar" aria-hidden="true">
          <SkeletonBar width={86} height={22} pill />
          <SkeletonBar width={78} height={22} delay={40} pill />
          <SkeletonBar width={92} height={22} delay={80} pill />
        </div>
      </div>
      <SkeletonFeed t={t} count={count} />
    </div>
  );
}
