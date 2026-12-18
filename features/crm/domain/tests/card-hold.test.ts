import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { rebuild } from '@makan/contracts';
import { feature as crm } from '../index.ts';
import { BrandSet, OutletSet, StationBound, feature as organisation } from '../../../organisation/domain/index.ts';
import { DRAFT_END_REASONS } from '../../../bill-and-receipt/domain/values.ts';
import { RedeemCardAtPayment } from '../commands.ts';
import { cardHoldSchedule } from '../process.ts';
import { printRuns } from '../projections.ts';
import { CARD_RELEASE_REASONS, UNKNOWN_CARD_LIMIT } from '../values.ts';
import { groupId, t } from './fixtures.ts';

/**
 * A cash voucher card at an unattended station (fnb-pos
 * docs/spec/cash-voucher-cards.md, section 4): the station asks to hold the
 * card for its draft, releases it when the order ends unpaid, and redeems it
 * when the order is confirmed. The decider never sees a card's code: the
 * cloud swaps it for the card's print run and serial first, so every command
 * here names the card the way the cloud would have filled it in.
 * The tests run on 19 October 2026 (fixtures' `t`), at the TRX outlet.
 */
const kc = '0192a1b2-0000-7000-8000-00000000f1c0';
const run1 = '0192a1b2-0000-7000-8000-00000000f7c1';
const rm50 = '0192a1b2-0000-7000-8000-00000000f0c1';
const brand = '0192a1b2-0000-7000-8000-00000000fb01';
const trxOutlet = '0192a1b2-0000-7000-8000-00000000fa01';
const orchardOutlet = '0192a1b2-0000-7000-8000-00000000fa02';
const otherBrand = '0192a1b2-0000-7000-8000-00000000fb02';
const draft1 = '0192a1b2-0000-7000-8000-00000000fd01';
const draft2 = '0192a1b2-0000-7000-8000-00000000fd02';
const trx = { outletId: trxOutlet, businessDay: { date: '2026-10-19', timezone: 'Asia/Kuala_Lumpur', reportingHour: 4 } };

const rm50Terms = { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null };
const byCard = { name: 'Pre-opening cash voucher', distribution: { kind: 'by card' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
const keysOf = (count: number) => Array.from({ length: count }, (_, n) => `a${String(n).padStart(3, '0')}`.padEnd(64, '0'));
const printed = (over: Record<string, unknown> = {}): FixtureEvent => ({
  kind: 'cards printed',
  payload: {
    printRunId: run1,
    campaignId: kc,
    prefix: 'KM-CV-',
    digits: 4,
    kind: 'cash voucher card',
    firstDay: '2026-10-19',
    lastDay: '2027-03-31',
    orderTypes: ['dine in'],
    keyId: 1,
    ranges: [{ from: 1, to: 3, offerId: rm50, label: null }],
    cards: [],
    cashCards: keysOf(3).map((codeKey, at) => ({ serial: at + 1, codeKey })),
    ...over,
  },
  at: t('09:00'),
});
const setUp: FixtureEvent[] = [
  { kind: BrandSet.kind, payload: { brandId: brand, name: 'Kampong Mala' } },
  { kind: OutletSet.kind, payload: { outletId: trxOutlet, brandId: brand, name: 'TRX', reportingHour: 4 } },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'trx-kiosk-1', outletId: trxOutlet, name: 'Kiosk 1', role: 'unattended', tokenHash: '1'.repeat(64) }) },
  { kind: OutletSet.kind, payload: { outletId: orchardOutlet, brandId: brand, name: 'Orchard', reportingHour: 4 } },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'orchard-kiosk', outletId: orchardOutlet, name: 'Orchard kiosk', role: 'unattended', tokenHash: '4'.repeat(64) }) },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'trx-kiosk-2', outletId: trxOutlet, name: 'Kiosk 2', role: 'unattended', tokenHash: '2'.repeat(64) }) },
  { kind: StationBound.kind, payload: StationBound.upcast[1]?.({ stationId: 'trx-front', outletId: trxOutlet, name: 'Front cashier', role: 'cashier', tokenHash: '3'.repeat(64) }) },
  { kind: 'offer published', payload: { offerId: rm50, revision: 1, name: 'RM50 Cash Voucher', terms: rm50Terms }, at: t('08:00') },
  { kind: 'campaign set', payload: { campaignId: kc, revision: 1, campaign: byCard, offers: [{ offer: { offerId: rm50, revision: 1 }, name: 'RM50 Cash Voucher', terms: rm50Terms }] }, at: t('08:30') },
];
const env = (events: FixtureEvent[] = [printed()]) => given(crm, groupId, organisation).events([...setUp, ...events]);
const atKiosk = (hhmm: string, stationId = 'trx-kiosk-1') => ({ actor: { kind: 'device', stationId }, at: t(hhmm), station: stationId });
const card = (serial: number) => ({ printRunId: run1, serial });
const hold = (over: Record<string, unknown> = {}) => ({ kind: 'hold card', body: { draftId: draft1, orderType: 'dine in', card: card(2), ...over } });
/** The offer published again with other terms: a card uses the revision in force when it is scanned. */
const republished = (over: Record<string, unknown>): FixtureEvent => ({ kind: 'offer published', payload: { offerId: rm50, revision: 2, name: 'RM50 Cash Voucher', terms: { ...rm50Terms, ...over } }, at: t('08:45') });
/** A scan at a kiosk on another day. */
const onDay = (date: string, hhmm: string, stationId = 'trx-kiosk-1') => ({ ...atKiosk(hhmm, stationId), at: `${date}T${hhmm}:00+08:00` });
const voided = (firstSerial: number, lastSerial: number, hhmm = '10:00'): FixtureEvent => ({ kind: 'cards voided', payload: { printRunId: run1, firstSerial, lastSerial }, at: t(hhmm) });

/** `card held` as the decider wrote it for this scan: the fixture a later command sees. */
const held = (hhmm: string, over: Record<string, unknown> = {}, stationId = 'trx-kiosk-1'): FixtureEvent => {
  const decision = given(crm, groupId, organisation).events([...setUp, printed()]).when(hold(over), atKiosk(hhmm, stationId)).decision;
  if (decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(decision)}`);
  return { kind: 'card held', payload: decision.events[0]?.payload, at: t(hhmm), outlet: trx };
};
const release = (over: Record<string, unknown> = {}) => ({ kind: 'give card back', body: { card: card(2), draftId: draft1, reason: 'removed', ...over } });
const redeem = (over: Record<string, unknown> = {}) => ({ kind: 'redeem card at payment', body: { card: card(2), draftId: draft1, receiptNumber: 'U1-20261019-0123', discountSen: 1610, ...over } });
/** The events a later command sees, as the decider wrote them for `command` on top of `before`. */
const after = (before: FixtureEvent[], command: { kind: string; body: Record<string, unknown> }, hhmm: string, stationId = 'trx-kiosk-1'): FixtureEvent[] => {
  const decision = given(crm, groupId, organisation).events([...setUp, ...before]).when(command, atKiosk(hhmm, stationId)).decision;
  if (decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(decision)}`);
  return [...before, ...decision.events.map((event): FixtureEvent => ({ kind: event.kind, payload: event.payload, at: t(hhmm), outlet: trx }))];
};
const heldByDraft1 = () => [printed(), held('12:00')];
const redeemedByDraft1 = () => after(heldByDraft1(), redeem(), '12:10');

describe('crm decider: hold card', () => {
  it('holds an unused card for the draft and answers its terms: the serial as printed, the offer, its face value and how long the hold stands', () => {
    expect(env().when(hold(), atKiosk('12:00'))).toAccept([
      {
        kind: 'card held',
        payload: {
          printRunId: run1,
          serial: 2,
          serialText: 'KM-CV-0002',
          draftId: draft1,
          stationId: 'trx-kiosk-1',
          orderType: 'dine in',
          offer: { offerId: rm50, revision: 1 },
          offerName: 'RM50 Cash Voucher',
          faceSen: 5000,
          minSpendSen: null,
          foodOnly: false,
          holdSeconds: 330,
        },
      },
    ]);
  });

  it("stamps the hold with the station's outlet and its business day, from the binding", () => {
    const held = env().when(hold(), atKiosk('12:00')).decision;
    expect(held).toMatchObject({ outcome: 'accepted', events: [{ kind: 'card held', outletId: trx.outletId, businessDay: trx.businessDay }] });
    // Before the outlet's reporting hour (04:00) a scan still belongs to the day before.
    const early = env().when(hold(), { ...atKiosk('12:00'), at: '2026-10-20T03:30:00+08:00' }).decision;
    expect(early).toMatchObject({ events: [{ businessDay: { date: '2026-10-19' } }] });
  });

  it('changes nothing when the same draft asks again: a resend from the station is safe', () => {
    expect(env([printed(), held('12:00')]).when(hold(), atKiosk('12:01'))).toAccept([]);
  });

  it('refuses another draft while the first holds the card, at the same station or another, and holds a different card for it', () => {
    const taken = env([printed(), held('12:00')]);
    expect(taken.when(hold({ draftId: draft2 }), atKiosk('12:05', 'trx-kiosk-2'))).toRefuse('held on another order', { stationId: 'trx-kiosk-1', draftId: draft1 });
    expect(taken.when(hold({ draftId: draft2 }), atKiosk('12:05'))).toRefuse('held on another order', { stationId: 'trx-kiosk-1', draftId: draft1 });
    expect(taken.when(hold({ draftId: draft2, card: card(3) }), atKiosk('12:05', 'trx-kiosk-2')).decision.outcome).toBe('accepted');
  });

  it('is refused anywhere but an unattended station: a cashier station, or no station', () => {
    expect(env().when(hold(), atKiosk('12:00', 'trx-front'))).toRefuse('not at an unattended station');
    expect(env().when(hold(), { actor: { kind: 'device', stationId: 'nowhere' }, at: t('12:00'), station: 'nowhere' })).toRefuse('not at an unattended station');
  });
});

describe('crm decider: hold card refuses a card that cannot be used on this order, and takes no hold', () => {
  it('refuses a voided card as `voided`, and still holds the cards outside the voided range', () => {
    const stock = env([printed(), voided(2, 2)]);
    expect(stock.when(hold(), atKiosk('12:00'))).toRefuse('voided', { voidedAt: t('10:00') });
    expect(stock.when(hold({ card: card(1) }), atKiosk('12:00')).decision.outcome).toBe('accepted');
  });

  it("works through the run's last day and is refused `expired` from the next: 31 March 2027 accepted, 1 April refused", () => {
    expect(env().when(hold(), onDay('2027-03-31', '12:00')).decision.outcome).toBe('accepted');
    expect(env().when(hold(), onDay('2027-04-01', '12:00'))).toRefuse('expired', { lastDay: '2027-03-31', setBy: 'run' });
    // The day is the outlet's business day: before 04:00 on 1 April it is still 31 March.
    expect(env().when(hold(), onDay('2027-04-01', '03:30')).decision.outcome).toBe('accepted');
  });

  it("ends on the earlier of the run's last day and the offer's end date, and ignores an offer good for a number of days", () => {
    const ending = env([printed({ lastDay: '2026-11-30' }), republished({ validity: { kind: 'until', date: '2026-11-20' } })]);
    expect(ending.when(hold(), onDay('2026-11-20', '12:00')).decision.outcome).toBe('accepted');
    expect(ending.when(hold(), onDay('2026-11-21', '12:00'))).toRefuse('expired', { lastDay: '2026-11-20', setBy: 'offer' });
    // A bearer card is issued to nobody, so "30 days from issue" has no day to count from.
    const inDays = env([printed(), republished({ validity: { kind: 'days', days: 30 } })]);
    expect(inDays.when(hold(), onDay('2027-03-31', '12:00')).decision.outcome).toBe('accepted');
    expect(inDays.when(hold(), onDay('2027-04-01', '12:00'))).toRefuse('expired', { lastDay: '2027-03-31', setBy: 'run' });
  });

  it("starts on the later of the run's first day and the offer's start day, and is refused `not valid yet` before it", () => {
    expect(env([printed({ firstDay: '2026-10-25' })]).when(hold(), atKiosk('12:00'))).toRefuse('not valid yet', { firstDay: '2026-10-25', setBy: 'run' });
    expect(env([printed({ firstDay: '2026-10-25' })]).when(hold(), onDay('2026-10-25', '12:00')).decision.outcome).toBe('accepted');
    const later = env([printed(), republished({ startsOn: '2026-11-01' })]);
    expect(later.when(hold(), atKiosk('12:00'))).toRefuse('not valid yet', { firstDay: '2026-11-01', setBy: 'offer' });
    expect(later.when(hold(), onDay('2026-11-01', '12:00')).decision.outcome).toBe('accepted');
  });

  it("is refused `another outlet` away from the offer's outlets and `another brand` away from its brands", () => {
    const orchardOnly = env([printed(), republished({ outlets: [{ outletId: orchardOutlet, name: 'Orchard' }] })]);
    expect(orchardOnly.when(hold(), atKiosk('12:00'))).toRefuse('another outlet', { outlets: 'Orchard' });
    expect(orchardOnly.when(hold(), atKiosk('12:00', 'orchard-kiosk')).decision.outcome).toBe('accepted');
    const otherBrandOnly = env([printed(), republished({ brands: [{ brandId: otherBrand, name: 'Other Brand' }] })]);
    expect(otherBrandOnly.when(hold(), atKiosk('12:00'))).toRefuse('another brand', { brands: 'Other Brand' });
    expect(env([printed(), republished({ brands: [{ brandId: brand, name: 'Kampong Mala' }] })]).when(hold(), atKiosk('12:00')).decision.outcome).toBe('accepted');
  });

  it('is refused `another dining mode` on an order of a type its run does not name: a dine in only card on a takeaway order, then held on a dine in order', () => {
    const dineInOnly = env([printed({ orderTypes: ['dine in'] })]);
    expect(dineInOnly.when(hold({ orderType: 'takeaway' }), atKiosk('12:00'))).toRefuse('another dining mode', { orderTypes: 'dine in', orderType: 'takeaway' });
    expect(dineInOnly.when(hold({ orderType: 'dine in' }), atKiosk('12:01')).decision.outcome).toBe('accepted');
    expect(dineInOnly.when(hold({ orderType: 'dine in' }), atKiosk('12:01', 'trx-kiosk-2')).decision.outcome).toBe('accepted');
    const takeawayOnly = env([printed({ orderTypes: ['takeaway'] })]);
    expect(takeawayOnly.when(hold({ orderType: 'dine in' }), atKiosk('12:00'))).toRefuse('another dining mode', { orderTypes: 'takeaway', orderType: 'dine in' });
    expect(takeawayOnly.when(hold({ orderType: 'takeaway' }), atKiosk('12:00')).decision.outcome).toBe('accepted');
    const both = env([printed({ orderTypes: ['dine in', 'takeaway'] })]);
    expect(both.when(hold({ orderType: 'dine in' }), atKiosk('12:00')).decision.outcome).toBe('accepted');
    expect(both.when(hold({ orderType: 'takeaway' }), atKiosk('12:00')).decision.outcome).toBe('accepted');
  });

  it("is refused `outside its days and hours` outside the offer's days and hours", () => {
    // 19 October 2026 is a Monday.
    const lunch = env([printed(), republished({ window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '12:00', until: '14:00' } } })]);
    expect(lunch.when(hold(), atKiosk('12:30')).decision.outcome).toBe('accepted');
    expect(lunch.when(hold(), atKiosk('15:00'))).toRefuse('outside its days and hours', { weekdays: 'mon tue wed thu fri', from: '12:00', until: '14:00' });
    expect(lunch.when(hold(), onDay('2026-10-24', '12:30'))).toRefuse('outside its days and hours', { weekdays: 'mon tue wed thu fri', from: '12:00', until: '14:00' });
  });

  it('names one reason when several apply, in a fixed order: voided, not valid yet, expired, another outlet, another brand, another dining mode, outside its days and hours, held on another order', () => {
    const terms = { outlets: [{ outletId: orchardOutlet, name: 'Orchard' }], brands: [{ brandId: otherBrand, name: 'Other Brand' }], window: { weekdays: ['sun'], hours: null } };
    const all = (events: FixtureEvent[] = []) => env([printed(), republished(terms), held('11:30', { draftId: draft2 }), ...events]);
    const takeaway = hold({ orderType: 'takeaway' });
    expect(all([voided(2, 2)]).when(takeaway, onDay('2027-04-01', '12:00'))).toRefuse('voided');
    expect(all().when(takeaway, onDay('2027-04-01', '12:00'))).toRefuse('expired');
    expect(all().when(takeaway, atKiosk('12:00'))).toRefuse('another outlet');
    expect(all().when(takeaway, atKiosk('12:00', 'orchard-kiosk'))).toRefuse('another brand');
    const noBrand = (over: Record<string, unknown>) => env([printed(), republished({ window: terms.window, ...over }), held('11:58', { draftId: draft2 })]);
    expect(noBrand({}).when(takeaway, atKiosk('12:00'))).toRefuse('another dining mode');
    expect(noBrand({}).when(hold(), atKiosk('12:00'))).toRefuse('outside its days and hours');
    expect(noBrand({ window: null }).when(hold(), atKiosk('12:00'))).toRefuse('held on another order');
  });
});

describe('crm decider: release card', () => {
  it('gives the card back when the draft that holds it lets go, with the reason, and another order can then hold it', () => {
    expect(env(heldByDraft1()).when(release(), atKiosk('12:05'))).toAccept([{ kind: 'card released', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1', reason: 'removed' } }]);
    const released = after(heldByDraft1(), release({ reason: 'idle' }), '12:05');
    expect(env(released).when(hold({ draftId: draft2 }), atKiosk('12:06', 'trx-kiosk-2')).decision.outcome).toBe('accepted');
  });

  it('changes nothing, and is never refused, for a card the draft does not hold: never held, held by another draft, released already, or redeemed', () => {
    expect(env().when(release(), atKiosk('12:05'))).toAccept([]);
    expect(env(heldByDraft1()).when(release({ draftId: draft2 }), atKiosk('12:05', 'trx-kiosk-2'))).toAccept([]);
    expect(env(after(heldByDraft1(), release(), '12:05')).when(release(), atKiosk('12:06'))).toAccept([]);
    expect(env(redeemedByDraft1()).when(release(), atKiosk('12:20'))).toAccept([]);
    // The other draft's hold stands after a stranger's release.
    expect(env(heldByDraft1()).when(hold({ draftId: draft2 }), atKiosk('12:05', 'trx-kiosk-2'))).toRefuse('held on another order');
  });

  it('has a reason for every way a draft ends unpaid, in the words the draft itself uses, and for a card taken off a live order', () => {
    // Every reason a draft ends with (bill-and-receipt), and the one payments adds (fnb-pos docs/spec/payments.md: `draft ended` reason `payment not completed`).
    for (const reason of [...DRAFT_END_REASONS, 'payment not completed']) expect(CARD_RELEASE_REASONS).toContain(reason);
    // A live draft lets a card go when the customer taps Remove, or picks an e-voucher instead (R7).
    expect(CARD_RELEASE_REASONS).toEqual(expect.arrayContaining(['removed', 'e-voucher picked']));
    for (const reason of CARD_RELEASE_REASONS) expect(env(heldByDraft1()).when(release({ reason }), atKiosk('12:05'))).toAccept([{ kind: 'card released', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1', reason } }]);
    expect(() => env(heldByDraft1()).when(release({ reason: 'changed my mind' }), atKiosk('12:05'))).toThrow();
  });

  it('is refused anywhere but an unattended station', () => {
    expect(env(heldByDraft1()).when(release(), atKiosk('12:05', 'trx-front'))).toRefuse('not at an unattended station');
  });
});

describe('crm decider: redeem card at payment', () => {
  it('uses the card up for the draft that holds it, naming the receipt, the discount taken off and no member', () => {
    const redeemed = env(heldByDraft1()).when(redeem(), atKiosk('12:10'));
    expect(redeemed).toAccept([
      { kind: 'card redeemed', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-20261019-0123', offer: { offerId: rm50, revision: 1 }, faceSen: 5000, discountSen: 1610, again: false, campaignId: kc, range: { from: 1, to: 3 } } },
    ]);
    expect(redeemed.decision).toMatchObject({ events: [{ outletId: trx.outletId, businessDay: trx.businessDay }] });
    expect(JSON.stringify(redeemed.decision)).not.toMatch(/memberId/);
  });

  it('never writes a redemption without its campaign and range: a held card no range of its run holds is a broken invariant, not a v1 event', () => {
    const outsideEveryRange = printed({ ranges: [{ from: 1, to: 1, offerId: rm50, label: null }] });
    expect(() => env([outsideEveryRange, held('12:00')]).when(redeem(), atKiosk('12:10'))).toThrow("'redeem card at payment': a held card no cash voucher run's range holds");
  });

  it('changes nothing when the same draft sends the same receipt again, and refuses any other receipt as `used`', () => {
    expect(env(redeemedByDraft1()).when(redeem(), atKiosk('12:11'))).toAccept([]);
    expect(env(redeemedByDraft1()).when(redeem({ receiptNumber: 'U1-20261019-0124' }), atKiosk('12:11'))).toRefuse('used', { receiptNumber: 'U1-20261019-0123', businessDay: '2026-10-19' });
    expect(env(redeemedByDraft1()).when(redeem({ draftId: draft2, receiptNumber: 'U2-20261019-0009' }), atKiosk('12:11', 'trx-kiosk-2'))).toRefuse('used', { receiptNumber: 'U1-20261019-0123', businessDay: '2026-10-19' });
  });

  it('leaves the card used for good: every later hold is refused `used`, at any station, whatever happens to the bill', () => {
    expect(env(redeemedByDraft1()).when(hold({ draftId: draft2 }), atKiosk('13:00', 'trx-kiosk-2'))).toRefuse('used', { receiptNumber: 'U1-20261019-0123', businessDay: '2026-10-19' });
    expect(env(redeemedByDraft1()).when(hold(), atKiosk('13:00'))).toRefuse('used', { receiptNumber: 'U1-20261019-0123', businessDay: '2026-10-19' });
    // No command gives a redeemed card back (a refund or a void of the bill is no CRM command): a release changes nothing.
    expect(env(after(redeemedByDraft1(), release(), '13:01')).when(hold({ draftId: draft2 }), atKiosk('13:02'))).toRefuse('used');
  });

  it('is refused for a card the draft does not hold: `not held` when nobody holds it, `held on another order` when another draft does', () => {
    expect(env().when(redeem(), atKiosk('12:10'))).toRefuse('not held');
    expect(env(after(heldByDraft1(), release(), '12:05')).when(redeem(), atKiosk('12:10'))).toRefuse('not held');
    expect(env(heldByDraft1()).when(redeem({ draftId: draft2 }), atKiosk('12:10', 'trx-kiosk-2'))).toRefuse('held on another order', { stationId: 'trx-kiosk-1', draftId: draft1 });
  });

  it('takes the discount the money engine took off, in whole sen from 0 to the face value, and refuses more', () => {
    expect(env(heldByDraft1()).when(redeem({ discountSen: 5000 }), atKiosk('12:10')).decision.outcome).toBe('accepted');
    expect(env(heldByDraft1()).when(redeem({ discountSen: 0 }), atKiosk('12:10')).decision.outcome).toBe('accepted');
    expect(env(heldByDraft1()).when(redeem({ discountSen: 5001 }), atKiosk('12:10'))).toRefuse('discount over face value', { faceSen: 5000 });
    expect(() => env(heldByDraft1()).when(redeem({ discountSen: 1610.5 }), atKiosk('12:10'))).toThrow();
    expect(() => env(heldByDraft1()).when(redeem({ discountSen: -1 }), atKiosk('12:10'))).toThrow();
    expect(() => env(heldByDraft1()).when(redeem({ discountSen: undefined }), atKiosk('12:10'))).toThrow();
  });

  it('stands by a hold: a card voided or past its last day while the draft held it is still redeemed, since the customer already paid with it', () => {
    expect(env([...heldByDraft1(), voided(1, 3, '12:05')]).when(redeem(), atKiosk('12:10')).decision.outcome).toBe('accepted');
    // The same draft asking again for its own voided card is still a resend; once released, the card is refused `voided`.
    expect(env([...heldByDraft1(), voided(1, 3, '12:05')]).when(hold(), atKiosk('12:05'))).toAccept([]);
    expect(env(after([...heldByDraft1(), voided(1, 3, '12:05')], release(), '12:07')).when(hold(), atKiosk('12:08'))).toRefuse('voided');
    const lastDayToday = [printed({ lastDay: '2026-10-19' }), held('12:00')];
    expect(env(lastDayToday).when(redeem(), onDay('2026-10-20', '04:10')).decision.outcome).toBe('accepted');
  });

  it('names the state of a card nobody holds that can no longer be used: `voided`, `expired`', () => {
    expect(env([printed(), voided(2, 2)]).when(redeem(), atKiosk('12:10'))).toRefuse('voided');
    expect(env().when(redeem(), onDay('2027-04-01', '12:00'))).toRefuse('expired');
  });

  it('is refused anywhere but an unattended station', () => {
    expect(env(heldByDraft1()).when(redeem(), atKiosk('12:10', 'trx-front'))).toRefuse('not at an unattended station');
  });
});

/** Accepted with these events in this order, each holding at least the fields given. */
const emits = (result: { decision: { outcome: string; events?: readonly unknown[] } }, events: readonly object[]) => {
  expect(result.decision).toMatchObject({ outcome: 'accepted', events });
  expect(result.decision.events).toHaveLength(events.length);
};

describe('crm decider: a hold lapses when its station goes quiet', () => {
  const sweep = { kind: 'lapse card holds', body: {} };
  const system = (hhmm: string) => ({ actor: { kind: 'system', process: 'lapse-card-holds' }, at: t(hhmm) });
  const lapsedEvent = { kind: 'card hold lapsed', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1' } };
  const lapsed = () => after(heldByDraft1(), sweep, '12:06');
  const after = (before: FixtureEvent[], command: { kind: string; body: Record<string, unknown> }, hhmm: string, stationId?: string): FixtureEvent[] => {
    const decision = given(crm, groupId, organisation).events([...setUp, ...before]).when(command, stationId === undefined ? system(hhmm) : atKiosk(hhmm, stationId)).decision;
    if (decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(decision)}`);
    return [...before, ...decision.events.map((event): FixtureEvent => ({ kind: event.kind, payload: event.payload, at: t(hhmm), ...('outletId' in event && event.outletId !== undefined ? { outlet: trx } : {}) }))];
  };

  it('lapses a hold quiet past its 330 seconds (the group window) on the sweep, and leaves a younger one', () => {
    expect(env(heldByDraft1()).when(sweep, system('12:05'))).toAccept([]);
    expect(env(heldByDraft1()).when(sweep, system('12:06'))).toAccept([lapsedEvent]);
    const two = [...heldByDraft1(), held('12:03', { draftId: draft2, card: card(3) }, 'trx-kiosk-2')];
    expect(env(two).when(sweep, system('12:06'))).toAccept([lapsedEvent]);
    expect(env(lapsed()).when(sweep, system('12:11'))).toAccept([]);
  });

  it('makes the card usable again at every station once the hold has lapsed', () => {
    emits(env(lapsed()).when(hold({ draftId: draft2 }), atKiosk('12:07', 'trx-kiosk-2')), [{ kind: 'card held', payload: { serial: 2, draftId: draft2, stationId: 'trx-kiosk-2' } }]);
  });

  it('does not wait for the sweep: another order takes a card whose hold is past its time, and the old hold is recorded as lapsed', () => {
    expect(env(heldByDraft1()).when(hold({ draftId: draft2 }), atKiosk('12:05', 'trx-kiosk-2'))).toRefuse('held on another order');
    emits(env(heldByDraft1()).when(hold({ draftId: draft2 }), atKiosk('12:06', 'trx-kiosk-2')), [lapsedEvent, { kind: 'card held', payload: { serial: 2, draftId: draft2, stationId: 'trx-kiosk-2' } }]);
    // The same draft asking after its hold's time takes a new hold.
    emits(env(heldByDraft1()).when(hold(), atKiosk('12:06')), [lapsedEvent, { kind: 'card held', payload: { serial: 2, draftId: draft1 } }]);
  });

  it('takes a release that arrives after the lapse and changes nothing', () => {
    expect(env(lapsed()).when(release(), atKiosk('12:30'))).toAccept([]);
  });

  it('takes a redeem that arrives late, from a station that was out of reach with a paid bill: the card is used up, by the terms its hold fixed', () => {
    const late = { kind: 'card redeemed', payload: { serial: 2, draftId: draft1, receiptNumber: 'U1-20261019-0123', offer: { offerId: rm50, revision: 1 }, faceSen: 5000, discountSen: 1610, again: false } };
    emits(env(lapsed()).when(redeem(), atKiosk('12:30')), [late]);
    // Past its time but not yet swept: the same.
    emits(env(heldByDraft1()).when(redeem(), atKiosk('12:30')), [late]);
    expect(env(after(lapsed(), redeem(), '12:30', 'trx-kiosk-1')).when(hold({ draftId: draft2 }), atKiosk('12:31', 'trx-kiosk-2'))).toRefuse('used');
  });

  it('never drops a redeem of a customer who paid with the card: when another order took the card after the lapse, both redemptions are recorded, the second marked `again`', () => {
    const retaken = after(lapsed(), hold({ draftId: draft2 }), '12:07', 'trx-kiosk-2');
    // The first order's late redeem lands while the second order holds the card: that hold ends as lapsed, then the card is redeemed.
    emits(env(retaken).when(redeem(), atKiosk('12:30')), [
      { kind: 'card hold lapsed', payload: { printRunId: run1, serial: 2, draftId: draft2, stationId: 'trx-kiosk-2' } },
      { kind: 'card redeemed', payload: { draftId: draft1, receiptNumber: 'U1-20261019-0123', again: false } },
    ]);
    const first = after(retaken, redeem(), '12:30', 'trx-kiosk-1');
    // The second order then pays with it too: recorded, marked `again`, for the manager.
    const second = redeem({ draftId: draft2, receiptNumber: 'U2-20261019-0009', discountSen: 5000 });
    emits(env(first).when(second, atKiosk('12:35', 'trx-kiosk-2')), [{ kind: 'card redeemed', payload: { draftId: draft2, stationId: 'trx-kiosk-2', receiptNumber: 'U2-20261019-0009', discountSen: 5000, again: true } }]);
    const both = after(first, second, '12:35', 'trx-kiosk-2');
    expect(env(both).when(second, atKiosk('12:36', 'trx-kiosk-2'))).toAccept([]);
    expect(env(both).when(redeem(), atKiosk('12:36'))).toAccept([]);
    // The other way round: the second order redeems first, then the first order's late redeem arrives.
    const secondFirst = after(retaken, second, '12:15', 'trx-kiosk-2');
    emits(env(secondFirst).when(redeem(), atKiosk('12:30')), [{ kind: 'card redeemed', payload: { draftId: draft1, receiptNumber: 'U1-20261019-0123', again: true } }]);
    // A draft that never held the card gets nothing from this: `used`.
    expect(env(both).when(redeem({ draftId: '0192a1b2-0000-7000-8000-00000000fd03', receiptNumber: 'U1-20261019-0200' }), atKiosk('12:40'))).toRefuse('used');
  });

  it('lets the order a late redeem took the card from take another card: its hold ended, so it holds no card', () => {
    const retaken = after(lapsed(), hold({ draftId: draft2 }), '12:07', 'trx-kiosk-2');
    const takenFromUnder = after(retaken, redeem(), '12:30', 'trx-kiosk-1');
    expect(env(takenFromUnder).when(hold({ draftId: draft2, card: card(3) }), atKiosk('12:32', 'trx-kiosk-2')).decision.outcome).toBe('accepted');
    expect(env(takenFromUnder).when(redeem({ draftId: draft2, card: card(3), receiptNumber: 'U2-20261019-0010', discountSen: 5000 }), atKiosk('12:32', 'trx-kiosk-2'))).toRefuse('not held');
  });

  it('is the cloud\'s own command: no station and no staff may lapse holds', () => {
    expect(() => env(heldByDraft1()).when(sweep, atKiosk('14:01'))).toThrow();
  });

  it('is swept every 5 minutes, one command per slot of the clock, so a repeat inside a slot is a replay', () => {
    expect(cardHoldSchedule.everyMinutes).toBe(5);
    const due = (hhmmss: string) => cardHoldSchedule.commands(`2026-10-19T${hhmmss}+08:00` as Parameters<typeof cardHoldSchedule.commands>[0]);
    expect(due('14:00:00')).toMatchObject([{ kind: 'lapse card holds', body: {} }]);
    expect(due('14:00:00')[0]?.key).toBe(due('14:04:59')[0]?.key);
    expect(due('14:00:00')[0]?.key).not.toBe(due('14:05:00')[0]?.key);
  });
});

describe('crm decider: a code no card has', () => {
  const unknown = (over: Record<string, unknown> = {}) => hold({ card: null, ...over });
  /** `count` unknown codes from a station, a minute apart from `from`. */
  const guesses = (count: number, stationId = 'trx-kiosk-1', fromMinute = 0): FixtureEvent[] =>
    Array.from({ length: count }, (_, n): FixtureEvent => ({ kind: 'unrecognised card scanned', payload: { stationId, draftId: draft1, count: n + 1 }, at: `2026-10-19T12:${String(fromMinute + n).padStart(2, '0')}:00+08:00` }));

  it('holds nothing and is counted: an accepted answer with `unrecognised card scanned`, the count so far, and no card in it', () => {
    expect(env().when(unknown(), atKiosk('12:00'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 1 } }]);
    // A body with no card at all (a caller that sent no code) is the same.
    expect(env().when({ kind: 'hold card', body: { draftId: draft1, orderType: 'dine in' } }, atKiosk('12:00'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 1 } }]);
    expect(env([printed(), ...guesses(3)]).when(unknown(), atKiosk('12:05'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 4 } }]);
  });

  it('is limited per station: 10 unknown codes in 10 minutes, then every hold from that station is refused, a real card too, so the answer tells a guesser nothing', () => {
    expect(UNKNOWN_CARD_LIMIT).toEqual({ max: 10, windowMinutes: 10 });
    const nine = env([printed(), ...guesses(9)]);
    expect(nine.when(hold(), atKiosk('12:09')).decision.outcome).toBe('accepted');
    expect(nine.when(unknown(), atKiosk('12:09'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 10 } }]);
    const ten = env([printed(), ...guesses(10)]);
    // The window opened at 12:00:00 and ends at 12:10:00.
    expect(ten.when(unknown(), { ...atKiosk('12:09'), at: '2026-10-19T12:09:30+08:00' })).toRefuse('too many unknown codes', { retryAfterSeconds: 30 });
    expect(ten.when(hold(), { ...atKiosk('12:09'), at: '2026-10-19T12:09:30+08:00' })).toRefuse('too many unknown codes', { retryAfterSeconds: 30 });
  });

  it('limits one station alone, and only for the window: the other station and a later scan go on as before', () => {
    const ten = env([printed(), ...guesses(10)]);
    expect(ten.when(hold(), atKiosk('12:09', 'trx-kiosk-2')).decision.outcome).toBe('accepted');
    expect(ten.when(hold(), atKiosk('12:10')).decision.outcome).toBe('accepted');
    // A new window starts its own count.
    expect(ten.when(unknown(), atKiosk('12:10'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 1 } }]);
    expect(env([printed(), ...guesses(10), ...guesses(2, 'trx-kiosk-1', 20)]).when(unknown(), atKiosk('12:25'))).toAccept([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', draftId: draft1, count: 3 } }]);
  });

  it('is refused anywhere but an unattended station before anything is counted', () => {
    expect(env().when(unknown(), atKiosk('12:00', 'trx-front'))).toRefuse('not at an unattended station');
  });
});

describe('crm print-runs projection: a cash voucher run counts its cards in use', () => {
  const rowOf = (events: readonly FixtureEvent[]) => rebuild(printRuns, fixtureStream(crm, groupId, [...setUp, ...events], organisation)).get(run1);
  const lapse = { kind: 'card hold lapsed', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1' }, at: t('14:01') } satisfies FixtureEvent;

  it('starts with no card held and none redeemed', () => {
    expect(rowOf([printed()])).toMatchObject({ heldSerials: [], redeemedAgain: 0, ranges: [{ from: 1, to: 3, redeemed: 0 }] });
  });

  it('lists the cards held now: a card joins when held and leaves when released, lapsed or redeemed', () => {
    expect(rowOf(heldByDraft1())?.heldSerials).toEqual([2]);
    expect(rowOf([...heldByDraft1(), held('12:01', { draftId: draft2, card: card(3) }, 'trx-kiosk-2')])?.heldSerials).toEqual([2, 3]);
    expect(rowOf(after(heldByDraft1(), release(), '12:05'))?.heldSerials).toEqual([]);
    expect(rowOf([...heldByDraft1(), lapse])?.heldSerials).toEqual([]);
    expect(rowOf(redeemedByDraft1())?.heldSerials).toEqual([]);
  });

  it("counts a redeemed card once in its range, and a second redemption of the same card apart, as `redeemedAgain`", () => {
    expect(rowOf(redeemedByDraft1())).toMatchObject({ redeemedAgain: 0, ranges: [{ redeemed: 1 }] });
    const again: FixtureEvent = { kind: 'card redeemed', payload: { printRunId: run1, serial: 2, draftId: draft2, stationId: 'trx-kiosk-2', receiptNumber: 'U2-20261019-0009', offer: { offerId: rm50, revision: 1 }, faceSen: 5000, discountSen: 5000, again: true, campaignId: kc, range: { from: 1, to: 3 } }, at: t('15:05'), outlet: trx };
    expect(rowOf([...redeemedByDraft1(), again])).toMatchObject({ redeemedAgain: 1, ranges: [{ redeemed: 1 }] });
  });
});

describe('crm decider: one card per order', () => {
  const second = { printRunId: run1, serial: 2 };

  it('refuses a draft that holds one card a different card as `second card`, naming the first, and still answers the same card again as a resend', () => {
    expect(env(heldByDraft1()).when(hold({ card: card(3) }), atKiosk('12:01'))).toRefuse('second card', second);
    expect(env(heldByDraft1()).when(hold({ card: card(3) }), atKiosk('12:01', 'trx-kiosk-2'))).toRefuse('second card', second);
    expect(env(heldByDraft1()).when(hold(), atKiosk('12:01'))).toAccept([]);
  });

  it('lets a draft that gave its card back take another: the customer took the first off the order', () => {
    const givenBack = after(heldByDraft1(), release(), '12:05');
    expect(env(givenBack).when(hold({ card: card(3) }), atKiosk('12:06')).decision.outcome).toBe('accepted');
  });

  it('refuses a draft that already used one card any other card: one bill takes one card off, once', () => {
    expect(env(redeemedByDraft1()).when(hold({ card: card(3) }), atKiosk('12:11'))).toRefuse('second card', second);
    expect(env(redeemedByDraft1()).when(redeem({ card: card(3), receiptNumber: 'U1-20261019-0123' }), atKiosk('12:11'))).toRefuse('second card', second);
  });

  it('redeems one card for a draft and no more, whatever the draft sends: a second redeem naming another card is refused, held or not', () => {
    // A redeem naming a card the draft never scanned, while it holds another.
    expect(env(heldByDraft1()).when(redeem({ card: card(3) }), atKiosk('12:10'))).toRefuse('second card', second);
    // A draft whose first hold lapsed takes another card and pays with it: its late redeem of the first is refused.
    const lapse: FixtureEvent = { kind: 'card hold lapsed', payload: { printRunId: run1, serial: 2, draftId: draft1, stationId: 'trx-kiosk-1' }, at: t('14:01') };
    const tookAnother = [...heldByDraft1(), lapse, { ...held('12:00', { card: card(3) }), at: t('14:05') }];
    const paidWithIt: FixtureEvent = { kind: 'card redeemed', payload: { printRunId: run1, serial: 3, draftId: draft1, stationId: 'trx-kiosk-1', receiptNumber: 'U1-20261019-0200', offer: { offerId: rm50, revision: 1 }, faceSen: 5000, discountSen: 5000, again: false, campaignId: kc, range: { from: 1, to: 3 } }, at: t('14:10'), outlet: trx };
    expect(env(tookAnother).when(redeem(), atKiosk('14:20'))).toRefuse('second card', { printRunId: run1, serial: 3 });
    expect(env([...tookAnother, paidWithIt]).when(redeem(), atKiosk('14:20'))).toRefuse('second card', { printRunId: run1, serial: 3 });
    // The one card it paid with is redeemed once, and the same receipt again changes nothing.
    expect(env(tookAnother).when(redeem({ card: card(3), receiptNumber: 'U1-20261019-0200', discountSen: 5000 }), atKiosk('14:10')).decision.outcome).toBe('accepted');
    expect(env([...tookAnother, paidWithIt]).when(redeem({ card: card(3), receiptNumber: 'U1-20261019-0200', discountSen: 5000 }), atKiosk('14:11'))).toAccept([]);
  });

  it('redeems one card per receipt, whatever draft the station names: another draft redeeming a second card on a receipt that already took one is refused', () => {
    const draftX = '0192a1b2-0000-7000-8000-00000000fd0f';
    const xHolds3 = [...redeemedByDraft1(), { ...held('12:00', { draftId: draftX, card: card(3) }), at: t('12:11') }];
    expect(env(xHolds3).when(redeem({ draftId: draftX, card: card(3) }), atKiosk('12:12'))).toRefuse('second card', second);
    expect(env(xHolds3).when(redeem({ draftId: draftX, card: card(3), receiptNumber: 'U1-20261019-0124' }), atKiosk('12:12')).decision.outcome).toBe('accepted');
  });

  it('names who holds the card before it names a second card: a card another order holds is `held on another order`', () => {
    const both = [...heldByDraft1(), { ...held('12:00', { draftId: draft2, card: card(3) }, 'trx-kiosk-2'), at: t('12:01') }];
    expect(env(both).when(hold({ card: card(3) }), atKiosk('12:02'))).toRefuse('held on another order');
    expect(env(both).when(hold({ draftId: draft2, card: card(1) }), atKiosk('12:02', 'trx-kiosk-2'))).toRefuse('second card', { printRunId: run1, serial: 3 });
  });
});

describe('crm redeem card at payment: the receipt number as the bill prints it', () => {
  const parse = (receiptNumber: string) => RedeemCardAtPayment.schema.safeParse({ card: card(2), draftId: draft1, receiptNumber, discountSen: 1610 }).success;

  it("accepts the station prefix in either case, a long station id's included", () => {
    expect(parse('U1-20261118-0001')).toBe(true);
    expect(parse('u1-20261118-0001')).toBe(true);
    expect(parse('trx-kiosk-1-20261118-0001')).toBe(true);
  });

  it('refuses a number without the business date', () => {
    expect(parse('u1-0001')).toBe(false);
  });
});

describe("crm decider: one discount per bill, a member's voucher or a cash voucher card (Joel, 2026-11-19)", () => {
  const member = '0192a1b2-0000-7000-8000-00000000ab01';
  const voucher = '0192a1b2-0000-7000-8000-00000000ab02';
  const scan = '0192a1b2-0000-7000-8000-00000000ab03';
  const scan2 = '0192a1b2-0000-7000-8000-00000000ab04';
  const dineInOnly = { benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in'] };
  const memberScanned = (draftId: string, identificationId: string): FixtureEvent[] => [
    { kind: 'member joined', payload: { memberId: member, challengeId: '0192a1b2-0000-7000-8000-00000000ab05', memberNumber: 100001, source: 'poster-a', nameGiven: true, birthdayGiven: false }, at: t('09:30') },
    { kind: 'voucher issued', payload: { voucherId: voucher, memberId: member, campaignId: kc, campaignName: 'RM 10 Cash Voucher', offer: { offerId: rm50, revision: 1 }, terms: dineInOnly, validFrom: null, expiresAt: null, why: { kind: 'joined' }, personalisation: null, send: null, drawId: null, card: null }, at: t('09:30') },
    { kind: 'member identified', payload: { identificationId, memberId: member, memberNumber: 100001, stationId: 'trx-kiosk-1', draftId }, at: t('11:59'), outlet: trx },
  ];
  const holdVoucher = (over: Record<string, unknown> = {}) => ({ kind: 'hold voucher', body: { voucherId: voucher, draftId: draft1, identificationId: scan, orderType: 'dine in', ...over } });
  const voucherHeld = () => after([printed(), ...memberScanned(draft1, scan)], holdVoucher(), '12:00');

  it("refuses a paying keep once the hold's business day has ended, and the sweep lapses it: a payment never opens on a hold of yesterday", () => {
    // TRX's day turns at 04:00. The hold is taken at 03:58 on 20 October, on the business day of 19 October.
    const at = (hhmm: string) => ({ ...atKiosk(hhmm), at: `2026-10-20T${hhmm}:00+08:00` });
    const decision = env([printed(), ...memberScanned(draft1, scan)]).when(holdVoucher(), at('03:58')).decision;
    if (decision.outcome !== 'accepted') throw new Error(JSON.stringify(decision));
    const heldLate: FixtureEvent[] = [printed(), ...memberScanned(draft1, scan), ...decision.events.map((event): FixtureEvent => ({ kind: event.kind, payload: event.payload, at: '2026-10-20T03:58:00+08:00', outlet: trx }))];
    expect(env(heldLate).when({ kind: 'keep draft holds', body: { draftId: draft1, paying: true } }, at('04:01'))).toRefuse('day closed');
    expect(env(heldLate).when({ kind: 'keep draft holds', body: { draftId: draft1, paying: true } }, at('03:59')).decision.outcome).toBe('accepted');
    const sweep = env(heldLate).when({ kind: 'lapse voucher holds', body: {} }, { actor: { kind: 'system', process: 'lapse-voucher-holds' }, at: '2026-10-20T04:01:00+08:00' });
    emits(sweep, [{ kind: 'voucher hold lapsed', payload: { voucherId: voucher, draftId: draft1 } }]);
  });

  it("refuses a voucher whose offer names other order types: 'another dining mode'", () => {
    expect(env([printed(), ...memberScanned(draft1, scan)]).when(holdVoucher({ orderType: 'takeaway' }), atKiosk('12:00'))).toRefuse('another dining mode', { orderTypes: 'dine in', orderType: 'takeaway' });
  });

  it("refuses a card to a draft that holds a member's voucher, and a voucher to a draft that holds a card", () => {
    expect(env(voucherHeld()).when(hold(), atKiosk('12:01'))).toRefuse('not with an e-voucher');
    expect(env([...heldByDraft1(), ...memberScanned(draft1, scan)]).when(holdVoucher(), atKiosk('12:01'))).toRefuse('not with a voucher card');
  });

  it("refuses a card at payment when the draft holds a voucher, or the receipt used one, whatever draft the kiosk names", () => {
    expect(env(voucherHeld()).when(redeem(), atKiosk('12:02'))).toRefuse('not with an e-voucher');
    const receipt = 'U1-20261019-0123';
    const paid = after(voucherHeld(), { kind: 'redeem voucher at payment', body: { voucherId: voucher, draftId: draft1, receiptNumber: receipt, discountSen: 1000 } }, '12:03');
    const cardOnAnotherDraft = after([...paid, ...memberScanned(draft2, scan2).slice(2)], hold({ draftId: draft2 }), '12:04');
    expect(env(cardOnAnotherDraft).when(redeem({ draftId: draft2, receiptNumber: receipt }), atKiosk('12:05'))).toRefuse('not with an e-voucher');
    // A voucher at payment on a draft that holds a card is refused the same way.
    expect(env([...heldByDraft1(), ...memberScanned(draft1, scan)]).when({ kind: 'redeem voucher at payment', body: { voucherId: voucher, draftId: draft1, receiptNumber: 'U1-20261019-0124', discountSen: 1000 } }, atKiosk('12:05'))).toRefuse('not with a voucher card');
  });

  it('records a late redeem as again when the counter used the voucher after its hold lapsed but before the sweep', () => {
    const counterUse: FixtureEvent = {
      kind: 'voucher redeemed',
      payload: { voucherId: voucher, memberId: member, campaignId: kc, identificationId: scan2, issuedAt: t('09:30'), faceSen: 1000, stationId: 'trx-front', card: null, offer: { offerId: rm50, revision: 1 }, atPayment: null },
      at: t('12:06'),
      outlet: trx,
    };
    const late = { kind: 'redeem voucher at payment', body: { voucherId: voucher, draftId: draft1, receiptNumber: 'U1-20261019-0125', discountSen: 1000 } };
    const decision = env([...voucherHeld(), counterUse]).when(late, atKiosk('12:08')).decision;
    expect(decision.outcome).toBe('accepted');
    if (decision.outcome !== 'accepted') return;
    expect(decision.events.map((event) => event.kind)).toEqual(['voucher redeemed']);
    expect(decision.events[0]?.payload).toMatchObject({ voucherId: voucher, identificationId: scan, atPayment: { draftId: draft1, receiptNumber: 'U1-20261019-0125', discountSen: 1000, again: true } });
  });
});
