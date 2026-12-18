import { describe, expect, it } from 'vitest';
import { foldAt } from '../kds.tsx';

// An order column's items, by bottom edge from the top of the list (gap 8 between items), as large text draws them at 320 px.
const ITEMS = [120, 272, 374];

describe("an order column's More below strip", () => {
  it('no strip while every item fits the area whole', () => {
    expect(foldAt(380, ITEMS)).toBeUndefined();
  });

  it('the next item shows whenever it fits whole above the strip', () => {
    // 340 px of area: the second item ends at 272, under 340 - 40, so it shows; the third does not fit.
    expect(foldAt(340, ITEMS)).toEqual({ height: 272, total: 374 });
  });

  it('the strip shows only when the next item truly does not fit, and the list stops at the last whole item', () => {
    // 300 px: the second item would end at 272, past 300 - 40, so the list stops after the first.
    expect(foldAt(300, ITEMS)).toEqual({ height: 120, total: 374 });
  });

  it('nothing measured yet: no strip', () => {
    expect(foldAt(0, ITEMS)).toBeUndefined();
  });
});
