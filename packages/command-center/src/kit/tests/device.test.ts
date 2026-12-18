import { describe, expect, it } from 'vitest';
import { isPhone } from '../device.ts';

describe('isPhone', () => {
  it('is a phone when the screen is phone-size, whatever points at it', () => {
    for (const coarse of [true, false]) for (const anyFine of [true, false]) expect(isPhone({ narrow: true, coarse, anyFine })).toBe(true);
  });

  it('is a phone when a finger is all that points at a wide screen (a tablet held alone)', () => {
    expect(isPhone({ narrow: false, coarse: true, anyFine: false })).toBe(true);
  });

  it('is no phone on a wide screen with a mouse or trackpad: a computer, or a tablet with one attached', () => {
    expect(isPhone({ narrow: false, coarse: false, anyFine: true })).toBe(false);
    expect(isPhone({ narrow: false, coarse: true, anyFine: true })).toBe(false);
    expect(isPhone({ narrow: false, coarse: false, anyFine: false })).toBe(false);
  });
});
