/** Pixel offsets for the resident timeline. Measurements include row margins and the flex gap. */
export interface LogItem {
  key: string;
  kind: 'message' | 'day' | 'unread';
}

export function logLayout(items: readonly LogItem[], heights: ReadonlyMap<string, number>) {
  const offsets = [0];
  const indices = new Map<string, number>();
  let height = 0;
  for (const [index, item] of items.entries()) {
    indices.set(item.key, index);
    height += heights.get(item.key) ?? (item.kind === 'message' ? 72 : 32);
    offsets.push(height);
  }
  return { offsets, indices, height };
}

/** First row whose bottom is below the given offset, or the final row at the end. */
export function rowAt(offsets: readonly number[], top: number): number {
  let low = 0;
  let high = Math.max(0, offsets.length - 2);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (offsets[middle + 1]! <= top) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function logRange(offsets: readonly number[], top: number, viewportHeight: number) {
  const count = offsets.length - 1;
  // A short conversation fits in a single page and keeps keyboard focus on all its controls.
  if (count <= 40) return { start: 0, end: count };
  const overscan = 320;
  return {
    start: rowAt(offsets, top - overscan),
    end: rowAt(offsets, top + viewportHeight + overscan) + 1,
  };
}
