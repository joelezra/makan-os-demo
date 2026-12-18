import { describe, expect, it } from 'vitest';
import type { ProgrammeShown } from '../../domain/values.ts';
import { laterProgramme } from '../standing-of.ts';

const at = (revision: number): ProgrammeShown => ({ live: { programmeId: 'p', revision, currency: 'MYR', rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: [] }, ladders: [], former: [] });
const unpublished: ProgrammeShown = { live: null, ladders: [], former: [] };

describe('the programme a page holds as answers come in', () => {
  it('moves on to a later revision, the first publish too', () => {
    const [second, third] = [at(2), at(3)];
    expect(laterProgramme(second, third)).toBe(third);
    expect(laterProgramme(unpublished, second)).toBe(second);
  });

  it('is not overwritten by a late answer of an older revision, the same one, or one before the first publish', () => {
    const third = at(3);
    expect([at(2), at(3), unpublished].map((late) => laterProgramme(third, late))).toEqual([third, third, third]);
    expect(laterProgramme(third, at(2))).toBe(third);
  });
});
