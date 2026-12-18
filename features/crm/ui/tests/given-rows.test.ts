import { describe, expect, it } from 'vitest';
import { MARKETS } from '@makan/contracts/client';
import { marketFormat } from '@makan/command-center/kit';
import { NO_GIVEN_FILTERS, givenMatches, givenRowsOf, givenSheetOf, type GivenReads } from '../given-rows.ts';

const format = marketFormat(MARKETS.MY);
const MEMBER = '01900000-0000-7000-8000-000000000001';
const CAMPAIGN = '01900000-0000-7000-8000-0000000000c1';
const RUN = '01900000-0000-7000-8000-0000000000r1';
const USED = '01900000-0000-7000-8000-0000000000v1';
const USABLE = '01900000-0000-7000-8000-0000000000v2';

const plainJsonReads = (more: Partial<Record<keyof GivenReads, readonly unknown[]>> = {}): GivenReads =>
  ({
    vouchers: [
      {
        voucherId: USED,
        reference: 'A1B2C3D4',
        memberId: MEMBER,
        campaignId: CAMPAIGN,
        campaignName: 'Welcome RM5',
        why: { kind: 'joined' },
        issuedAt: '2026-12-01T02:00:00.000Z',
        expiresAt: '2026-12-31T15:59:59.000Z',
        status: 'redeemed',
        redeemed: { outletId: 'trx', at: '2026-12-02T04:00:00.000Z' },
      },
      { voucherId: USABLE, reference: 'ZZ99ZZ99', memberId: MEMBER, campaignId: CAMPAIGN, campaignName: 'Welcome RM5', why: { kind: 'game' }, issuedAt: '2026-12-03T02:00:00.000Z', expiresAt: null, status: 'usable', redeemed: null },
    ],
    histories: [
      {
        voucherId: USED,
        memberId: MEMBER,
        steps: [
          { kind: 'redeemed', at: '2026-12-02T04:00:00.000Z', outletId: 'trx', stationId: 'k1', receiptNumber: 'R-0042', discountSen: 500, again: false },
          { kind: 'issued', at: '2026-12-01T02:00:00.000Z' },
        ],
      },
      {
        voucherId: USABLE,
        memberId: MEMBER,
        steps: [
          { kind: 'issued', at: '2026-12-03T02:00:00.000Z' },
          { kind: 'held', at: '2026-12-03T03:00:00.000Z', outletId: 'trx', stationId: 'k1', draftId: 'd1' },
        ],
      },
    ],
    members: [{ memberId: MEMBER, memberNumber: 100001, erasedAt: null, identity: { phone: '+6012****789', name: 'Aina Test' } }],
    runs: [
      {
        printRunId: RUN,
        campaignId: CAMPAIGN,
        prefix: 'KMV-',
        digits: 4,
        kind: 'cash voucher card',
        lastDay: '2026-12-10',
        madeAt: '2026-11-20T02:00:00.000Z',
        heldSerials: [],
        cards: {},
        cashCards: [
          { serial: 1, voidedAt: null },
          { serial: 2, voidedAt: '2026-11-21T02:00:00.000Z' },
          { serial: 3, voidedAt: null },
        ],
      },
    ],
    cards: [{ printRunId: RUN, serial: 1, steps: [{ kind: 'redeemed', at: '2026-11-25T05:00:00.000Z', outletId: 'trx', stationId: 'k2', receiptNumber: 'R-0007', discountSen: 5000, again: false }] }],
    campaigns: [{ campaignId: CAMPAIGN, campaign: { name: 'Cash cards Nov' } }],
    ...more,
  }) as GivenReads;

const rowsAt = (today: string, more?: Parameters<typeof plainJsonReads>[0]) => givenRowsOf(plainJsonReads(more), format, today);

describe('the given vouchers list', () => {
  it('lists every member voucher and every printed cash voucher card, newest given first', () => {
    expect(rowsAt('2026-12-05').map((row) => row.reference)).toEqual(['ZZ99ZZ99', 'A1B2C3D4', 'KMV-0001', 'KMV-0002', 'KMV-0003']);
  });

  it('shows a member voucher with its member number and masked phone, where it was used and the receipt, its history in time order', () => {
    const used = rowsAt('2026-12-05').find((row) => row.reference === 'A1B2C3D4');
    expect(used).toMatchObject({ type: 'member voucher', member: { memberNumber: 100001 }, status: 'used', used: { outletId: 'trx' }, receipt: 'R-0042', validUntil: '2026-12-31' });
    expect(used?.member?.phone).toContain('*');
    expect(used?.steps.map((step) => step.kind)).toEqual(['issued', 'redeemed']);
  });

  it('reads a usable member voucher whose last step is a hold as held at a kiosk', () => {
    expect(rowsAt('2026-12-05').find((row) => row.reference === 'ZZ99ZZ99')).toMatchObject({ status: 'held', validUntil: null });
  });

  it("names a cash voucher card by its printed serial and its run's campaign, never a code, with no member", () => {
    const cards = rowsAt('2026-12-05').filter((row) => row.type === 'cash voucher card');
    expect(cards.map((row) => [row.reference, row.status, row.receipt])).toEqual([
      ['KMV-0001', 'used', 'R-0007'],
      ['KMV-0002', 'cancelled', null],
      ['KMV-0003', 'usable', null],
    ]);
    expect(cards.every((row) => row.member === null && row.campaign === 'Cash cards Nov')).toBe(true);
    expect(cards[1]?.steps.map((step) => step.kind)).toEqual(['printed', 'voided']);
  });

  it("reads an unused card past its run's last day as expired", () => {
    expect(rowsAt('2026-12-11').find((row) => row.reference === 'KMV-0003')?.status).toBe('expired');
  });

  it('finds a voucher by its reference or the member number, and filters by type, status and the date given', () => {
    const rows = rowsAt('2026-12-05');
    const found = (by: Partial<typeof NO_GIVEN_FILTERS>) => rows.filter((row) => givenMatches(row, { ...NO_GIVEN_FILTERS, ...by })).map((row) => row.reference);
    expect(found({ words: 'a1b2' })).toEqual(['A1B2C3D4']);
    expect(found({ words: '#100001' })).toEqual(['ZZ99ZZ99', 'A1B2C3D4']);
    expect(found({ words: '0003' })).toEqual(['KMV-0003']);
    expect(found({ type: 'cash voucher card', status: 'used' })).toEqual(['KMV-0001']);
    expect(found({ from: '2026-12-02', until: '2026-12-31' })).toEqual(['ZZ99ZZ99']);
  });

  it('finds the vouchers of the member a typed phone found, and none when no member has it', () => {
    const rows = rowsAt('2026-12-05');
    expect(rows.filter((row) => givenMatches(row, { ...NO_GIVEN_FILTERS, words: '+60123456789', phoneMemberId: MEMBER })).length).toBe(2);
    expect(rows.filter((row) => givenMatches(row, { ...NO_GIVEN_FILTERS, words: '+60120000000', phoneMemberId: 'none' })).length).toBe(0);
  });

  it('exports one line per voucher listed under a header, with the masked phone only', () => {
    const [head = [], ...body] = givenSheetOf(rowsAt('2026-12-05'), format, (outletId) => (outletId === 'trx' ? 'Kampong Mala TRX' : outletId));
    expect(head).toEqual(['Type', 'Reference', 'Member number', 'Phone', 'Campaign', 'How given', 'Given', 'Valid until', 'Status', 'Used at', 'Used on', 'Receipt']);
    expect(body).toHaveLength(5);
    expect(body[1]).toEqual(['Member voucher', 'A1B2C3D4', 100001, expect.stringContaining('*'), 'Welcome RM5', 'On joining', '2026-12-01', '2026-12-31', 'Used', 'Kampong Mala TRX', '2026-12-02', 'R-0042']);
  });
});
