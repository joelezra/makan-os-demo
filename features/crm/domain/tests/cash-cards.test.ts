import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { rebuild } from '@makan/contracts';
import { feature as crm } from '../index.ts';
import { cardCodeOf } from '../decider.ts';
import { printRuns } from '../projections.ts';
import { CardsPrinted } from '../events.ts';
import { cashCardSheet } from '../values.ts';
import { groupId, t } from './fixtures.ts';

/**
 * A print run of cash voucher cards: the kind, the days and the order types
 * are set when the run is made; the cards carry the keyed hashes the
 * cloud made, never a code; and nothing that claims a card by its code finds
 * one of these. Given events, when command, then decision, as decider.test.ts.
 * The tests run on 19 October 2026 (fixtures' `t`).
 */
const kc = '0192a1b2-0000-7000-8000-00000000e1c0';
const run1 = '0192a1b2-0000-7000-8000-00000000e7c1';
const run2 = '0192a1b2-0000-7000-8000-00000000e7c2';
const rm50 = '0192a1b2-0000-7000-8000-00000000e0c1';
const soup = '0192a1b2-0000-7000-8000-00000000e0c2';
const staff = (hhmm: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: t(hhmm) });
const customer = (hhmm: string) => ({ actor: { kind: 'customer' }, at: t(hhmm) });

const terms = (benefit: object, validity: object = { kind: 'no end' }) => ({ benefit, window: null, minSpendSen: null, foodOnly: false, validity, startsOn: null, orderTypes: ['dine in', 'takeaway'] });
const offered = [
  { offer: { offerId: rm50, revision: 1 }, name: 'RM50 Cash Voucher', terms: terms({ kind: 'amount off', sen: 5000 }) },
  { offer: { offerId: soup, revision: 1 }, name: 'Free soup', terms: terms({ kind: 'free item', item: 'Soup' }) },
];
const byCard = { name: 'Pre-opening cash voucher', distribution: { kind: 'by card' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
const setUp: FixtureEvent[] = [
  ...offered.map((o): FixtureEvent => ({ kind: 'offer published', payload: { offerId: o.offer.offerId, revision: 1, name: o.name, terms: o.terms }, at: t('08:00') })),
  { kind: 'campaign set', payload: { campaignId: kc, revision: 1, campaign: byCard, offers: offered }, at: t('08:30') },
];

/** Keys as the cloud would have made them: the decider only ever sees these. */
const keysOf = (count: number, seed = 'a') => Array.from({ length: count }, (_, n) => `${seed}${String(n).padStart(3, '0')}`.padEnd(64, '0'));
const cash = (over: Record<string, unknown> = {}, commandId = run1) => ({
  kind: 'print cards',
  body: { campaignId: kc, prefix: 'KM-CV-', digits: 4, ranges: [{ count: 3, offerId: rm50 }], kind: 'cash voucher card', lastDay: '2027-03-31', orderTypes: ['dine in'], codes: { keyId: 1, keys: keysOf(3) }, ...over },
  commandId,
});
/** A body with one field left out, as a caller who never sent it. */
const without = (body: Record<string, unknown>, field: string) => Object.fromEntries(Object.entries(body).filter(([name]) => name !== field));
const printing = (over: Record<string, unknown> = {}, commandId = run1) => given(crm, groupId).events(setUp).when(cash(over, commandId), staff('09:00'));
const payloadOf = (d: { decision: { outcome: string; events?: readonly { payload: unknown }[] } }) => {
  if (d.decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(d.decision)}`);
  return d.decision.events?.[0]?.payload as Record<string, unknown>;
};
const printed = (over: Record<string, unknown> = {}, commandId = run1): FixtureEvent => ({ kind: 'cards printed', payload: payloadOf(printing(over, commandId)), at: t('09:00') });

describe('crm decider: a print run of cash voucher cards', () => {
  it('holds the kind, the days, the order types its cards work for and a keyed hash per card, and no code and no secret', () => {
    const payload = payloadOf(printing());
    expect(payload).toEqual({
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
    });
    expect(JSON.stringify(payload)).not.toMatch(/"code"|secret/);
  });

  it('takes the first day from the print day unless the owner names one', () => {
    expect(payloadOf(printing())).toMatchObject({ firstDay: '2026-10-19' });
    expect(payloadOf(printing({ firstDay: '2026-11-01' }))).toMatchObject({ firstDay: '2026-11-01', lastDay: '2027-03-31' });
  });

  it('works for dine in, for takeaway or for both, as named, and keeps them in one order however they were sent', () => {
    expect(payloadOf(printing({ orderTypes: ['takeaway'] }))).toMatchObject({ orderTypes: ['takeaway'] });
    expect(payloadOf(printing({ orderTypes: ['dine in', 'takeaway'] }))).toMatchObject({ orderTypes: ['dine in', 'takeaway'] });
    expect(payloadOf(printing({ orderTypes: ['takeaway', 'dine in'] }))).toMatchObject({ orderTypes: ['dine in', 'takeaway'] });
  });

  it('is invalid when it names no order type, the same one twice or one that is neither: there is no default', () => {
    const sending = (body: object) => () => given(crm, groupId).events(setUp).when({ kind: 'print cards', body, commandId: run1 }, staff('09:00'));
    expect(sending(without(cash().body, 'orderTypes'))).toThrow();
    expect(sending({ ...cash().body, orderTypes: [] })).toThrow();
    expect(sending({ ...cash().body, orderTypes: ['dine in', 'dine in'] })).toThrow();
    expect(sending({ ...cash().body, orderTypes: ['delivery'] })).toThrow();
    // The term this replaced names nothing now: sent alone, the run still names no order type.
    expect(sending({ ...without(cash().body, 'orderTypes'), dineInOnly: true })).toThrow();
  });

  it('numbers the cards range by range from the first serial, the nth key on the nth card', () => {
    const payload = payloadOf(printing({ first: 101, ranges: [{ count: 2, offerId: rm50, label: 'Launch' }, { count: 1, offerId: rm50 }], codes: { keyId: 2, keys: keysOf(3, 'b') } }));
    expect(payload).toMatchObject({ keyId: 2, ranges: [{ from: 101, to: 102, label: 'Launch' }, { from: 103, to: 103, label: null }] });
    expect(payload['cashCards']).toEqual([101, 102, 103].map((serial, at) => ({ serial, codeKey: keysOf(3, 'b')[at] })));
  });

  it('refuses a run whose codes the cloud did not make: none, too few or too many', () => {
    expect(given(crm, groupId).events(setUp).when({ ...cash(), body: without(cash().body, 'codes') }, staff('09:00'))).toRefuse('codes not made');
    expect(printing({ codes: { keyId: 1, keys: keysOf(2) } })).toRefuse('codes not made');
    expect(printing({ codes: { keyId: 1, keys: keysOf(4) } })).toRefuse('codes not made');
  });

  it('refuses days that cannot work: a last day before the first, and a last day already past', () => {
    expect(printing({ firstDay: '2026-12-01', lastDay: '2026-11-30' })).toRefuse('last day before first day');
    expect(printing({ lastDay: '2026-10-18' })).toRefuse('last day passed');
    expect(printing({ lastDay: '2026-10-19' }).decision.outcome).toBe('accepted');
    expect(printing({ firstDay: '2026-12-01', lastDay: '2026-12-01' }).decision.outcome).toBe('accepted');
  });

  it('refuses a voucher that is not a fixed amount off: a cash voucher card is worth a sum of money', () => {
    expect(printing({ ranges: [{ count: 3, offerId: soup }] })).toRefuse('not a fixed amount');
    expect(printing({ ranges: [{ count: 2, offerId: rm50 }, { count: 1, offerId: soup }] })).toRefuse('not a fixed amount');
  });

  it('keeps the refusals of every print run: an unknown or ended campaign, one that does not give by card, an offer it does not give', () => {
    expect(given(crm, groupId).events([]).when(cash(), staff('09:00'))).toRefuse('unknown campaign');
    expect(given(crm, groupId).events([...setUp, { kind: 'campaign ended', payload: { campaignId: kc }, at: t('08:45') }]).when(cash(), staff('09:00'))).toRefuse('campaign ended');
    expect(printing({ ranges: [{ count: 3, offerId: kc }] })).toRefuse('offer not in campaign');
  });

  it('is invalid with a secret, and a claim card run is invalid with days, order types, or no secret', () => {
    const secret = 's'.repeat(40);
    const claim = { campaignId: kc, prefix: 'KM-TRX-', digits: 4, ranges: [{ count: 3, offerId: rm50 }] };
    const sending = (body: object) => () => given(crm, groupId).events(setUp).when({ kind: 'print cards', body, commandId: run1 }, staff('09:00'));
    expect(sending({ ...cash().body, secret })).toThrow();
    expect(sending(without(cash().body, 'lastDay'))).toThrow();
    expect(sending(claim)).toThrow();
    expect(sending({ ...claim, secret, lastDay: '2027-03-31' })).toThrow();
    expect(sending({ ...claim, secret, orderTypes: ['dine in'] })).toThrow();
    expect(sending({ ...claim, secret, kind: 'gift card' })).toThrow();
  });
});

describe('crm decider: a claim card print run, as before', () => {
  const secret = 's'.repeat(40);
  const claim = { kind: 'print cards', body: { campaignId: kc, prefix: 'KM-TRX-', digits: 4, ranges: [{ count: 2, offerId: soup }], secret }, commandId: run2 };

  it('is a claim card run when no kind is named, with a code per card from the secret and no key', () => {
    const payload = payloadOf(given(crm, groupId).events(setUp).when(claim, staff('09:00')));
    expect(payload).toMatchObject({ kind: 'claim card', firstDay: null, lastDay: null, orderTypes: null, keyId: null, cashCards: [] });
    expect(payload['cards']).toEqual([1, 2].map((serial) => ({ serial, code: cardCodeOf(secret, serial) })));
  });

  it('reads a run printed before kinds existed as a claim card run', () => {
    const older = { printRunId: run2, campaignId: kc, prefix: 'KM-TRX-', digits: 4, ranges: [{ from: 1, to: 1, offerId: soup, label: null }], cards: [{ serial: 1, code: cardCodeOf(secret, 1) }] };
    expect(CardsPrinted.upcast[1]?.(older)).toEqual({ ...older, kind: 'claim card', firstDay: null, lastDay: null, orderTypes: null, keyId: null, cashCards: [] });
  });

  it('reads a claim card run printed while a run had a dine in only term as one with no order types', () => {
    const older = { printRunId: run2, campaignId: kc, prefix: 'KM-TRX-', digits: 4, kind: 'claim card', firstDay: null, lastDay: null, dineInOnly: false, keyId: null, ranges: [{ from: 1, to: 1, offerId: soup, label: null }], cards: [{ serial: 1, code: cardCodeOf(secret, 1) }], cashCards: [] };
    expect(CardsPrinted.upcast[2]?.(older)).toEqual({ ...without(older, 'dineInOnly'), orderTypes: null });
  });
});

describe('crm: a cash voucher run printed while a run had a dine in only term', () => {
  const older = (dineInOnly: boolean) => ({ printRunId: run1, campaignId: kc, prefix: 'KM-CV-', digits: 4, kind: 'cash voucher card', firstDay: '2026-11-14', lastDay: '2027-03-31', dineInOnly, keyId: 1, ranges: [{ from: 1, to: 3, offerId: rm50, label: null }], cards: [], cashCards: keysOf(3).map((codeKey, at) => ({ serial: at + 1, codeKey })) });

  it('reads as dine in alone when the term was on, and as dine in and takeaway when it was off', () => {
    expect(CardsPrinted.upcast[2]?.(older(true))).toEqual({ ...without(older(true), 'dineInOnly'), orderTypes: ['dine in'] });
    expect(CardsPrinted.upcast[2]?.(older(false))).toEqual({ ...without(older(false), 'dineInOnly'), orderTypes: ['dine in', 'takeaway'] });
  });

  it('reads as the run it is today once upcast: the payload a run printed now carries', () => {
    expect(CardsPrinted.kindVersion).toBe(3);
    expect(CardsPrinted.payload.parse(CardsPrinted.upcast[2]?.(older(true)))).toMatchObject({ kind: 'cash voucher card', orderTypes: ['dine in'] });
    expect(CardsPrinted.payload.parse(payloadOf(printing()))).toEqual(payloadOf(printing()));
    expect(() => CardsPrinted.payload.parse({ ...payloadOf(printing()), orderTypes: [] })).toThrow();
  });
});

describe('crm: a cash voucher card is no claim card', () => {
  const secret = 's'.repeat(40);
  // What a holder might try: the code of a claim card the same serial would have had, and any ten characters.
  const guesses = [cardCodeOf(secret, 1), '7K2M9QX4TB'];

  it('signs nobody up and gives no voucher when its print run is named with a code on the join page', () => {
    for (const card of guesses) {
      const asked = given(crm, groupId).events([...setUp, printed()]).when({ kind: 'start sign-up', body: { phone: '+60123456789', source: 'km-trx', printRun: run1, card } }, customer('10:00'));
      const events = asked.decision.outcome === 'accepted' ? asked.decision.events : [];
      expect(events.map((event) => event.kind)).toEqual(['sign-up code requested']);
      expect(events[0]?.payload).toMatchObject({ card: null });
    }
  });

  it('records no scan for a code opened against a cash run', () => {
    for (const card of guesses) expect(given(crm, groupId).events([...setUp, printed()]).when({ kind: 'open join page', body: { source: 'km-trx', printRun: run1, card } }, customer('10:00'))).toRefuse('unknown card');
  });
});

describe('print-runs: a cash voucher run', () => {
  const rowOf = (events: readonly FixtureEvent[]) => rebuild(printRuns, fixtureStream(crm, groupId, events)).get(run1);

  it('shows its kind, days and order types, and each card by its serial, with no code and no key', () => {
    const row = rowOf([...setUp, printed()]);
    expect(row).toMatchObject({ printRunId: run1, kind: 'cash voucher card', firstDay: '2026-10-19', lastDay: '2027-03-31', orderTypes: ['dine in'], cards: {}, ranges: [{ from: 1, to: 3, voided: 0 }] });
    expect(row?.cashCards).toEqual([1, 2, 3].map((serial) => ({ serial, voidedAt: null })));
    for (const key of keysOf(3)) expect(JSON.stringify(row)).not.toContain(key);
  });

  it('marks the cards of a voided serial range, once', () => {
    const voided = (firstSerial: number, lastSerial: number): FixtureEvent => ({ kind: 'cards voided', payload: { printRunId: run1, firstSerial, lastSerial }, at: t('11:00') });
    const row = rowOf([...setUp, printed(), voided(2, 3), voided(3, 3)]);
    expect(row?.cashCards.map((card) => card.voidedAt !== null)).toEqual([false, true, true]);
    expect(row?.ranges[0]).toMatchObject({ voided: 2 });
  });

  it('shows a claim card run as before, with its kind', () => {
    const secret = 's'.repeat(40);
    const claim: FixtureEvent = { kind: 'cards printed', payload: payloadOf(given(crm, groupId).events(setUp).when({ kind: 'print cards', body: { campaignId: kc, prefix: 'KM-TRX-', digits: 4, ranges: [{ count: 2, offerId: soup }], secret }, commandId: run1 }, staff('09:00'))), at: t('09:00') };
    const row = rowOf([...setUp, claim]);
    expect(row).toMatchObject({ kind: 'claim card', firstDay: null, lastDay: null, orderTypes: null, cashCards: [] });
    expect(Object.keys(row?.cards ?? {})).toEqual([1, 2].map((serial) => cardCodeOf(secret, serial)));
  });
});

describe('cashCardSheet: the file for the printer', () => {
  it('has a line per card: its serial as printed, and the text of its QR code, the prefix and the code, never a link', () => {
    const sheet = cashCardSheet({ prefix: 'KM-CV-', digits: 4, first: 1, lastDay: '2027-03-31' }, ['7K2M9QX4TB', 'P0D3HZ8W5N']);
    expect(sheet).toBe('serial,qr_text,last_day\nKM-CV-0001,KMV-7K2M9QX4TB,2027-03-31\nKM-CV-0002,KMV-P0D3HZ8W5N,2027-03-31\n');
    expect(sheet).not.toMatch(/https?:/);
  });

  it('counts the serials from the first of the run', () => {
    expect(cashCardSheet({ prefix: 'KM-CV-', digits: 3, first: 98, lastDay: '2027-03-31' }, ['7K2M9QX4TB', 'P0D3HZ8W5N', '4RVA61JECY']).split('\n').slice(1, 4).map((line) => line.split(',')[0])).toEqual(['KM-CV-098', 'KM-CV-099', 'KM-CV-100']);
  });
});
