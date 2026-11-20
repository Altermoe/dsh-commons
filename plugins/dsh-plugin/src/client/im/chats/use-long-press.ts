/**
 * Long-press gesture for list rows.
 *
 * Chat rows open their action sheet on long press, on right click and through
 * the trailing ⋮ button; the pointer timer here covers the first one. The hook
 * also reports a consumed click so the release after a long press does not also
 * navigate into the conversation.
 * @module
 */

import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/** Which gestures the row should react to. */
export interface LongPressBinding {
  /** Pointer handlers for the row's main button. */
  pressHandlers: {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerLeave: () => void;
    onPointerCancel: () => void;
  };
  /** Clear a pending timer, e.g. before opening the menu from another control. */
  cancel: () => void;
  /** `true` when the click that just fired belongs to a completed long press. */
  consumeClick: () => boolean;
}

/** Duration of a long press in milliseconds (Android default is 500). */
export const LONG_PRESS_MS = 450;

/** Wire a long-press timer to a row button. */
export function useLongPress(onLongPress: () => void, delay = LONG_PRESS_MS): LongPressBinding {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      // Secondary mouse buttons open the context menu instead.
      if (event.button !== 0) return;
      fired.current = false;
      cancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        fired.current = true;
        onLongPress();
      }, delay);
    },
    [cancel, delay, onLongPress],
  );

  const consumeClick = useCallback(() => {
    if (!fired.current) return false;
    fired.current = false;
    return true;
  }, []);

  return {
    pressHandlers: {
      onPointerDown,
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
    },
    cancel,
    consumeClick,
  };
}
