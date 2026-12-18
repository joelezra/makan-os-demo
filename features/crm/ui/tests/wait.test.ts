import { describe, expect, it } from 'vitest';
import { CRM_STRINGS } from '../strings.ts';
import { waitOf } from '@makan/command-center/kit';

describe('the wait behind too many codes: a phone out of codes or tries waits up to a day, so a wait of an hour and a half or more is said in hours, to the nearest, and a shorter one in minutes, rounded up (61 minutes is never 2 hours)', () => {
  const { en, zh, ms } = CRM_STRINGS;

  it('says a wait under an hour and a half in minutes, rounded up', () => {
    expect(en.join.tooManyCodes(30)).toBe('Too many codes for this number. Try again in 1 minute.');
    expect(en.join.tooManyCodes(9 * 60 + 1)).toBe('Too many codes for this number. Try again in 10 minutes.');
    expect(zh.join.tooManyCodes(9 * 60 + 1)).toBe('此号码请求的验证码过多，请 10 分钟后再试。');
    expect(ms.join.tooManyCodes(9 * 60 + 1)).toBe('Terlalu banyak kod telah diminta untuk nombor ini. Sila cuba lagi dalam 10 minit.');
    expect(en.join.tooManyCodes(60 * 60)).toBe('Too many codes for this number. Try again in 60 minutes.');
    expect(en.join.tooManyCodes(61 * 60)).toBe('Too many codes for this number. Try again in 61 minutes.');
    expect(en.join.tooManyCodes(89 * 60)).toBe('Too many codes for this number. Try again in 89 minutes.');
  });

  it('says a wait of an hour and a half or more in hours, to the nearest', () => {
    expect(en.join.tooManyCodes(90 * 60)).toBe('Too many codes for this number. Try again in 2 hours.');
    expect(en.join.tooManyCodes(149 * 60)).toBe('Too many codes for this number. Try again in 2 hours.');
    expect(en.join.tooManyCodes(810 * 60)).toBe('Too many codes for this number. Try again in 14 hours.');
    expect(en.join.tooManyCodes(14 * 3600 + 20 * 60)).toBe('Too many codes for this number. Try again in 14 hours.');
    expect(zh.join.tooManyCodes(810 * 60)).toBe('此号码请求的验证码过多，请 14 小时后再试。');
    expect(ms.join.tooManyCodes(810 * 60)).toBe('Terlalu banyak kod telah diminta untuk nombor ini. Sila cuba lagi dalam 14 jam.');
  });

  it("is the kit's one wait, which the network wait says too", () => {
    expect(waitOf(61 * 60)).toEqual({ minutes: 61 });
    expect(waitOf(90 * 60)).toEqual({ hours: 2 });
    expect(waitOf(810 * 60)).toEqual({ hours: 14 });
  });

  it('says a few minutes when the answer names no wait', () => {
    expect(en.join.tooManyCodes(null)).toBe('Too many codes for this number. Try again in a few minutes.');
  });
});
