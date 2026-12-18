import { describe, expect, it } from 'vitest';
import { GROUP_ROW } from '@makan/contracts';
import { shownTotal } from '../tally.tsx';

describe('the tally screen', () => {
  it("shows the group's total, 0 before anything was added, and nothing while the rows are read", () => {
    expect(shownTotal(new Map([[GROUP_ROW, { total: 7 }]]))).toBe(7);
    expect(shownTotal(new Map())).toBe(0);
    expect(shownTotal(undefined)).toBeUndefined();
  });
});
