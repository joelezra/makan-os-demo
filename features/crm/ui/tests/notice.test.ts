import { describe, expect, it } from 'vitest';
import { CRM_STRINGS, type CrmStrings, type Registration } from '../strings.ts';

/**
 * No member reads a bracketed placeholder ("[postal address]"): the words of
 * every locale hold none, and the privacy notice names the group's registered
 * company and address when the group gave them, and reads whole when it did not.
 */
const PLACEHOLDER = /\[[^\]]*\]/u;

const REGISTRATION: Registration = { legalName: 'Test Mala Sdn. Bhd.', number: '202601000001', address: 'Lot 1, Jalan Contoh, 50000 Kuala Lumpur' };

/** Every plain string in a locale's words, with where it sits. */
function* stringsOf(value: unknown, at: string): Generator<readonly [string, string]> {
  if (typeof value === 'string') yield [at, value];
  else if (Array.isArray(value)) for (const [index, item] of value.entries()) yield* stringsOf(item, `${at}[${String(index)}]`);
  else if (typeof value === 'object' && value !== null) for (const [key, item] of Object.entries(value)) yield* stringsOf(item, `${at}.${key}`);
}

/** The words of the privacy notice and the join page's short notice, as a member reads them. */
function noticeOf(words: CrmStrings, registration: Registration | null): readonly string[] {
  const controller = 'Test Mala';
  return [
    words.privacy.lead(controller, registration),
    ...words.privacy.sections(controller, registration).flatMap((section) => [section.heading, ...section.paragraphs]),
    ...words.join.notice(controller),
    words.join.marketingLead(controller),
  ];
}

describe.each(Object.entries(CRM_STRINGS))('the %s words', (_locale, words) => {
  it('hold no bracketed placeholder', () => {
    expect([...stringsOf(words, 't')].filter(([, text]) => PLACEHOLDER.test(text))).toEqual([]);
  });

  it.each([
    ['with', REGISTRATION],
    ['without', null],
  ] as const)('show the privacy notice %s a registration and no placeholder', (_with, registration) => {
    expect(noticeOf(words, registration).filter((text) => PLACEHOLDER.test(text))).toEqual([]);
  });

  it("name the group's registered company, its number and its address in the notice", () => {
    const notice = noticeOf(words, REGISTRATION).join('\n');
    for (const part of Object.values(REGISTRATION)) expect(notice).toContain(part);
  });
});
