import { describe, expect, it } from 'vitest';
import { memberNumberOf } from '../member-number.values.ts';

describe('a member number as staff type it', () => {
  it('takes six or seven digits that do not start with 0', () => {
    expect(memberNumberOf('100001')).toBe(100001);
    expect(memberNumberOf(' 1000001 ')).toBe(1000001);
  });

  it('leaves a phone number, in any form, to be read as one', () => {
    for (const typed of ['0123456789', '+60123456789', '91234567', '012345', '12345', 'abc123']) expect(memberNumberOf(typed)).toBeNull();
  });
});
