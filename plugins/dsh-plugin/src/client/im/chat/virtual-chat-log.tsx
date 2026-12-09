import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, Ref } from 'react';
import { logLayout, logRange, rowAt, type LogItem } from './log-layout.js';

export interface ChatLogHandle {
  scrollToBottom(): void;
  scrollToKey(key: string): boolean;
}

interface VirtualChatLogProps<T extends LogItem> {
  items: readonly T[];
  renderItem: (item: T) => ReactNode;
  handleRef: Ref<ChatLogHandle>;
  label: string;
  before?: ReactNode;
  empty?: ReactNode;
  onBottomChange: (atBottom: boolean) => void;
  onVisibleMessage?: (firstId: string, lastId: string) => void;
  onLoadEarlier?: () => void;
  onLoadLater?: () => void;
  hasLater?: boolean;
}

/** Render just the visible slice, preserving a message and its offset while the timeline changes. */
export function VirtualChatLog<T extends LogItem>({
  items,
  renderItem,
  handleRef,
  label,
  before,
  empty,
  onBottomChange,
  onVisibleMessage,
  onLoadEarlier,
  onLoadLater,
  hasLater = !!onLoadLater,
}: VirtualChatLogProps<T>): ReactNode {
  const viewport = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const beforeRef = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<string, number>());
  const width = useRef(0);
  const [revision, setRevision] = useState(0);
  const layout = useMemo(() => logLayout(items, sizes.current), [items, revision]);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const anchor = useRef<{ key: string; inset: number } | null>(null); // null follows the bottom
  const lastScroll = useRef(0);
  const lastBottom = useRef(true);
  const lastVisible = useRef<{ first?: string; last?: string }>({});
  const pendingDirection = useRef<'earlier' | 'later'>();

  const sync = useCallback(
    (remember: boolean) => {
      const box = viewport.current;
      const list = log.current;
      if (!box || !list || !box.clientHeight) return;
      const top = box.scrollTop - list.offsetTop;
      const next = logRange(layout.offsets, top, box.clientHeight);
      setRange((old) => (old.start === next.start && old.end === next.end ? old : next));
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 56;
      const row = rowAt(layout.offsets, top);
      // A date divider can move to the head of a prepended page. Use the first message instead.
      let first = row;
      while (items[first] && items[first]?.kind !== 'message') first++;
      const key = items[first]?.key;
      if (remember) {
        anchor.current =
          (atBottom && !hasLater) || !key ? null : { key, inset: top - layout.offsets[first]! };
      }
      if (atBottom !== lastBottom.current) {
        lastBottom.current = atBottom;
        onBottomChange(atBottom);
      }
      let last = rowAt(layout.offsets, top + box.clientHeight - 1);
      while (last > first && items[last]?.kind !== 'message') last--;
      const lastKey = items[last]?.key;
      if (
        key &&
        lastKey &&
        (key !== lastVisible.current.first || lastKey !== lastVisible.current.last)
      ) {
        lastVisible.current = { first: key, last: lastKey };
        onVisibleMessage?.(key, lastKey);
      }
      lastScroll.current = box.scrollTop;
    },
    [items, layout, hasLater, onBottomChange, onVisibleMessage],
  );

  const restore = useCallback(() => {
    const box = viewport.current;
    const list = log.current;
    if (!box || !list) return;
    const saved = anchor.current;
    if (saved) {
      const index = layout.indices.get(saved.key);
      if (index !== undefined)
        box.scrollTop = list.offsetTop + layout.offsets[index]! + saved.inset;
    } else {
      box.scrollTop = box.scrollHeight;
    }
    sync(!!saved && !layout.indices.has(saved.key));
  }, [layout, sync]);

  useImperativeHandle(
    handleRef,
    () => ({
      scrollToBottom() {
        anchor.current = null;
        restore();
      },
      scrollToKey(key: string) {
        if (!layout.indices.has(key)) return false;
        anchor.current = { key, inset: -8 };
        restore();
        return true;
      },
    }),
    [layout, restore],
  );

  useLayoutEffect(() => {
    for (const key of sizes.current.keys()) {
      if (!layout.indices.has(key)) sizes.current.delete(key);
    }
  }, [layout]);

  useLayoutEffect(() => {
    const box = viewport.current;
    const visible = windowRef.current;
    if (!box || !visible) return;
    // Measure synchronously on mount as well as on resize, so the first paint is positioned.
    const measure = () => {
      if (!box.clientWidth || !box.clientHeight) return;
      let changed = false;
      if (width.current !== box.clientWidth) {
        sizes.current.clear();
        width.current = box.clientWidth;
        changed = true;
      }
      const gap = parseFloat(getComputedStyle(visible).rowGap) || 0;
      for (const [index, element] of Array.from(visible.children).entries()) {
        const item = items[range.start + index];
        if (!item) continue;
        const style = getComputedStyle(element);
        const height =
          element.getBoundingClientRect().height +
          parseFloat(style.marginTop) +
          parseFloat(style.marginBottom) +
          gap;
        if (sizes.current.get(item.key) !== height) {
          sizes.current.set(item.key, height);
          changed = true;
        }
      }
      if (changed) setRevision((value) => value + 1);
      restore();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (beforeRef.current) observer.observe(beforeRef.current);
    for (const row of visible.children) observer.observe(row);
    return () => observer.disconnect();
  }, [items, range, restore]);

  const loadEdge = useCallback(
    (edge: 'earlier' | 'later') => {
      pendingDirection.current = undefined;
      const earlier = edge === 'earlier';
      const box = viewport.current;
      if (!box) return;
      const load = earlier ? onLoadEarlier : onLoadLater;
      const distance = earlier
        ? box.scrollTop
        : box.scrollHeight - box.scrollTop - box.clientHeight;
      if (distance > 160) return;
      if (!load) {
        // The reader may reach an edge while the host is refreshing the current page.
        pendingDirection.current = edge;
        return;
      }
      load();
    },
    [onLoadEarlier, onLoadLater],
  );

  useEffect(() => {
    if (pendingDirection.current) loadEdge(pendingDirection.current);
  }, [loadEdge]);

  return (
    <div
      className="dshc-im-chat__scroll"
      ref={viewport}
      role="log"
      aria-label={label}
      onScroll={() => {
        const top = viewport.current?.scrollTop ?? 0;
        if (lastScroll.current === top) return;
        const earlier = top < lastScroll.current;
        sync(true);
        loadEdge(earlier ? 'earlier' : 'later');
      }}
      onWheel={(event) => {
        if (event.deltaY !== 0) loadEdge(event.deltaY < 0 ? 'earlier' : 'later');
      }}
    >
      <div ref={beforeRef} className="dshc-im-chat__history-controls">
        {before}
      </div>
      {items.length ? (
        <div className="dshc-im-chat__log" ref={log} style={{ height: layout.height }}>
          <div
            className="dshc-im-chat__window"
            ref={windowRef}
            style={{ top: layout.offsets[range.start] ?? 0 }}
          >
            {items.slice(range.start, range.end).map(renderItem)}
          </div>
        </div>
      ) : (
        empty
      )}
    </div>
  );
}
