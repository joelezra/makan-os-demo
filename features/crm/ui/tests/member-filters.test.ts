import { afterEach, describe, expect, it, vi } from 'vitest';
import { MARKETS } from '@makan/contracts/client';
import { marketFormat } from '@makan/command-center/kit';
import { sheetOf, type GroupOutlets, type MemberRow, type Held } from '../member-filters.ts';
import type { Exported } from '../reveal.ts';

/**
 * The export's file as rows (sheetOf): what a manager's `export members`
 * answered goes in the Phone and Birthday cells. Read by column name, so a
 * column added later moves nothing here.
 */
const format = marketFormat(MARKETS.MY);
/** A `members` row as the wire brings it, plain JSON: the brands are the projection's schema's to give, which a page's test does not load (R21). */
const row = (memberId: string, more: { readonly [K in keyof MemberRow]?: unknown } = {}): MemberRow =>
  ({ memberId, memberNumber: 100001, joinedAt: '2026-11-04T02:00:00.000Z', source: 'poster-a', consent: null, vouchers: 0, redeemed: 0, erasedAt: null, visits: 0, lastVisit: null, visitsByOutlet: {}, identity: { phone: '+6012****789', name: 'Aina Test' }, ...more }) as MemberRow;
const exported = (more: Partial<Exported>): Exported => ({ phone: '+60123456789', gender: 'female', yearOfBirth: 1990, birthMonth: 3, birthDay: 14, ...more });

/** The data rows as objects keyed by the header row's column names. */
function cellsOf(members: readonly MemberRow[], answered: ReadonlyMap<string, Exported>, held: ReadonlyMap<string, Held> = new Map(), outlets: GroupOutlets = new Map()): readonly Readonly<Record<string, unknown>>[] {
  const [head = [], ...body] = sheetOf(members, format, answered, outlets, held);
  return body.map((cells) => Object.fromEntries(head.map((name, at) => [String(name), cells[at]])));
}

describe('the members export sheet', () => {
  it('writes the full phone and the birthday as year-month-day, never the masked phone', () => {
    const [aina] = cellsOf([row('a')], new Map([['a', exported({})]]));
    expect(aina).toMatchObject({ Name: 'Aina Test', Phone: '+60123456789', 'Year of birth': 1990, Birthday: '1990-03-14' });
    expect(aina).not.toHaveProperty('Birthday month');
  });

  it('pads a single-digit day and month', () => {
    expect(cellsOf([row('a')], new Map([['a', exported({ yearOfBirth: 1988, birthMonth: 7, birthDay: 9 })]]))[0]).toMatchObject({ Birthday: '1988-07-09' });
  });

  it('writes the day and the month name for a member with no year on record, never a made-up date', () => {
    expect(cellsOf([row('a')], new Map([['a', exported({ yearOfBirth: null })]]))[0]).toMatchObject({ 'Year of birth': null, Birthday: '14 March' });
  });

  describe('in each page language', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.resetModules();
    });

    it.each([
      { lang: 'en', column: 'Birthday', noYear: '14 March' },
      { lang: 'zh', column: '生日', noYear: '3月14日' },
      { lang: 'ms', column: 'Tarikh lahir', noYear: '14 Mac' },
    ])('writes the no-year birthday in the order $lang reads it, and the full one as year-month-day', async ({ lang, column, noYear }) => {
      vi.stubGlobal('window', {});
      vi.stubGlobal('location', { search: `?lang=${lang}` });
      vi.stubGlobal('navigator', { language: 'en' });
      vi.stubGlobal('localStorage', { getItem: () => null });
      vi.resetModules();
      const page = await import('../member-filters.ts');
      const [head = [], withYear = [], withoutYear = []] = page.sheetOf(
        [row('a'), row('b')],
        format,
        new Map([
          ['a', exported({})],
          ['b', exported({ yearOfBirth: null })],
        ]),
        new Map(),
        new Map(),
      );
      const at = head.indexOf(column);
      expect(at).toBeGreaterThan(-1);
      expect(withYear[at]).toBe('1990-03-14');
      expect(withoutYear[at]).toBe(noYear);
    });
  });

  it('leaves the birthday blank when the member gave none', () => {
    expect(cellsOf([row('a')], new Map([['a', exported({ birthMonth: null, birthDay: null })]]))[0]).toMatchObject({ Birthday: null });
  });

  it("keeps an erased member's row with blank personal cells, even if an answer named them", () => {
    const [gone] = cellsOf([row('a', { erasedAt: '2026-11-05T02:00:00.000Z', identity: { phone: null, name: null } })], new Map([['a', exported({})]]));
    expect(gone).toMatchObject({ 'Member no.': 100001, Name: 'Erased', Phone: null, Gender: null, 'Year of birth': null, Birthday: null, Country: null });
  });

  it('leaves the personal cells blank for a member the export did not answer for', () => {
    expect(cellsOf([row('a')], new Map())[0]).toMatchObject({ Name: 'Aina Test', Phone: null, Gender: null, Birthday: null });
  });

  it("writes the member's level and the cashback they hold, as a number in ringgit under a header that names the currency", () => {
    const [aina] = cellsOf([row('a')], new Map(), new Map([['a', { tier: 'Gold', cashbackSen: 1250 }]]));
    expect(aina).toMatchObject({ 'Membership level': 'Gold', 'Cashback (RM)': 12.5 });
  });

  it('leaves level and cashback blank for a member whose standing was not read, and for an erased member', () => {
    const held = new Map([['b', { tier: 'Silver', cashbackSen: 300 }]]);
    const [unread, gone] = cellsOf([row('a'), row('b', { erasedAt: '2026-11-05T02:00:00.000Z', identity: { phone: null, name: null } })], new Map(), held);
    expect(unread).toMatchObject({ 'Membership level': null, 'Cashback (RM)': null });
    expect(gone).toMatchObject({ 'Membership level': null, 'Cashback (RM)': null });
  });

  it('keeps one Source column, the tag every member has, and no UTM source column', () => {
    const [head = []] = sheetOf([row('a', { utm: { source: 'poster-a', medium: 'qr', campaign: 'poster-a' } })], format, new Map(), new Map(), new Map());
    expect(head).toContain('Source');
    expect(head).not.toContain('UTM source');
  });

  describe('the recruitment store', () => {
    /** An outlet row as the wire brings it, plain JSON (as `row`). */
    type Outlet = GroupOutlets extends ReadonlyMap<string, infer O> ? O : never;
    const outlet = (name: string, addedAt: string, more: { readonly trading?: 'test' } = {}) => ({ name, addedAt, ...more }) as Outlet;
    /** Aina joined on 4 November 2026 (row's joinedAt). */
    const TRX = outlet('TRX', '2026-03-01T02:00:00.000Z');
    const ORCHARD = outlet('Orchard', '2026-06-01T02:00:00.000Z');
    const storeOf = (member: MemberRow, outlets: GroupOutlets) => cellsOf([member], new Map(), new Map(), outlets)[0]?.['Recruitment store'];

    it('writes the outlet the join recorded, right after the UTM campaign', () => {
      const [head = []] = sheetOf([], format, new Map(), new Map(), new Map());
      expect(head.indexOf('Recruitment store')).toBe(head.indexOf('UTM campaign') + 1);
      expect(storeOf(row('a', { recruitedAt: 'orchard' }), new Map([['trx', TRX], ['orchard', ORCHARD]]))).toBe('Orchard');
    });

    it('leaves it blank for a member whose join recorded none, even in a group of one outlet', () => {
      expect(storeOf(row('a', { recruitedAt: null }), new Map([['trx', TRX]]))).toBeNull();
    });

    it("writes the group's only outlet for a member who joined before it was recorded", () => {
      expect(storeOf(row('a'), new Map([['trx', TRX]]))).toBe('TRX');
    });

    it('leaves it blank for a member who joined before it was recorded, when the group had two outlets then', () => {
      expect(storeOf(row('a'), new Map([['trx', TRX], ['orchard', ORCHARD]]))).toBeNull();
    });

    it('keeps the only outlet at the join for such a member, though a second was added after', () => {
      expect(storeOf(row('a'), new Map([['trx', TRX], ['bangsar', outlet('Bangsar', '2026-11-20T02:00:00.000Z')]]))).toBe('TRX');
    });

    it('leaves a test outlet out', () => {
      expect(storeOf(row('a'), new Map([['trx', TRX], ['km-test', outlet('KM Test', '2026-01-01T02:00:00.000Z', { trading: 'test' })]]))).toBe('TRX');
    });
  });
});
