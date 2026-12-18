import { describe, expect, it } from 'vitest';
import { echoTagOf } from '../tender-decider.ts';

/**
 * The echo tag rides the cashier field and is the only key, beside the
 * command, an answer heard late binds by (T11). The adapter keeps unbound
 * answers across restarts and replugs (T7), so tags must rarely repeat: they
 * use the whole [0-9A-Z] alphabet over the attempt id's random tail, not four
 * hex digits (review 2 finding 4).
 */
const id = (tail: number) => `0192a1b2-0000-7000-8000-${tail.toString(16).padStart(12, '0')}`;

describe('bill-and-receipt echo tag', () => {
  it('is four characters of [0-9A-Z], the same for the same attempt', () => {
    expect(echoTagOf(id(0xa7c1))).toMatch(/^[0-9A-Z]{4}$/);
    expect(echoTagOf(id(0xa7c1))).toBe(echoTagOf(id(0xa7c1)));
  });

  it('draws on more than the last four hex digits: ids alike in those differ in their tags', () => {
    const tags = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((high) => echoTagOf(id(high * 0x1_0000 + 0xa7c1))));
    expect(tags.size).toBe(8);
  });

  it('uses letters past F', () => {
    const tags = Array.from({ length: 2000 }, (_, n) => echoTagOf(id(n * 7919 + 13))).join('');
    expect(tags).toMatch(/[G-Z]/);
  });
});
