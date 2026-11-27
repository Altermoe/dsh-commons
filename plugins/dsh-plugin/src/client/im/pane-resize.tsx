import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode, Ref } from 'react';
import { SECTION_NAV_WIDTH } from '../layout.js';

function maximumWidth(panelWidth: number): number {
  return Math.max(SECTION_NAV_WIDTH.min, Math.min(panelWidth / 2, SECTION_NAV_WIDTH.max));
}

interface SectionNavigationProps {
  label: string;
  paneRef: Ref<HTMLDivElement>;
  children: ReactNode;
}

export function SectionNavigation({ label, paneRef, children }: SectionNavigationProps): ReactNode {
  const paneId = useId();
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const [width, setWidth] = useState<number>(SECTION_NAV_WIDTH.initial);
  const [maximum, setMaximum] = useState<number>(SECTION_NAV_WIDTH.max);
  const { min } = SECTION_NAV_WIDTH;
  const visibleWidth = Math.min(width, maximum);

  useLayoutEffect(() => {
    const panel = handle.current?.closest('.dshc-root');
    if (!panel) return;
    setMaximum(maximumWidth(panel.getBoundingClientRect().width));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setMaximum(maximumWidth(entry.contentRect.width));
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  function resize(nextWidth: number): void {
    setWidth(Math.max(min, Math.min(nextWidth, maximum)));
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>): void {
    if (!event.isPrimary || event.button !== 0 || drag.current !== null) return;
    const target = event.currentTarget;
    const pane = target.parentElement;
    if (!pane) return;
    event.preventDefault();
    target.focus({ preventScroll: true });
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    if (!target.hasPointerCapture(event.pointerId)) return;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      width: pane.getBoundingClientRect().width,
    };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>): void {
    const start = drag.current;
    if (start?.pointerId === event.pointerId) resize(start.width + event.clientX - start.x);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? 32 : 8;
    let nextWidth: number;
    switch (event.key) {
      case 'ArrowLeft':
        nextWidth = visibleWidth - step;
        break;
      case 'ArrowRight':
        nextWidth = visibleWidth + step;
        break;
      case 'Home':
        nextWidth = min;
        break;
      case 'End':
        nextWidth = maximum;
        break;
      default:
        return;
    }
    event.preventDefault();
    resize(nextWidth);
  }

  return (
    <div
      className="dshc-im-section-nav"
      id={paneId}
      ref={paneRef}
      style={{ '--dshc-im-section-width': `${width}px` } as CSSProperties}
    >
      {children}
      <div
        ref={handle}
        className="dshc-im-section-resize"
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-controls={paneId}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={maximum}
        aria-valuenow={visibleWidth}
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={resizeWithKeyboard}
      />
    </div>
  );
}
