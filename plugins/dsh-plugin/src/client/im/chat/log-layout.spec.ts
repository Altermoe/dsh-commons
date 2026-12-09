import { describe, expect, it } from 'vitest';
import { logLayout, logRange, rowAt, type LogItem } from './log-layout.js';

describe('message log layout', () => {
  it('uses measured heights and finds the row containing the first visible pixel', () => {
    const items: LogItem[] = [
      { kind: 'day', key: 'today' },
      { kind: 'message', key: 'photo' },
      { kind: 'message', key: 'text' },
    ];
    const layout = logLayout(items, new Map([['photo', 246]]));
    expect(layout.offsets).toEqual([0, 32, 278, 350]);
    expect(layout.indices.get('text')).toBe(2);
    expect(rowAt(layout.offsets, -20)).toBe(0);
    expect(rowAt(layout.offsets, 277.5)).toBe(1);
    expect(rowAt(layout.offsets, 278)).toBe(2);
    expect(rowAt(layout.offsets, 400)).toBe(2);
  });

  it('mounts a bounded slice covering the viewport and both overscan regions', () => {
    const items = Array.from({ length: 200 }, (_, index): LogItem => ({
      key: String(index),
      kind: 'message',
    }));
    const { offsets } = logLayout(items, new Map());
    const range = logRange(offsets, 7200, 500);
    expect(range).toEqual({ start: 95, end: 112 });
    expect(logRange(offsets, 0, 500).start).toBe(0);
    expect(logRange(offsets, 14399, 500).end).toBe(items.length);
    expect(logRange([0], -64, 500)).toEqual({ start: 0, end: 0 });
  });
});
