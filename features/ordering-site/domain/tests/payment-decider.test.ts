import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { CommandId, recordIdOf } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { atTrx, base, bowlId, checkoutOpened, draftId, draftStarted, groupId, held, heldAnswer, host, lines, lockedAt, offers, outletId, paying, paymentId, railRef, rice, settings, spice, system, tea, teaLine, totals, trx } from './fixtures.ts';

const on = (events: readonly object[]) => given(feature, groupId, organisation).events([...trx, settings(), ...events] as Parameters<ReturnType<typeof given>['events']>[0]);
const answerId = '01a20000-0000-7000-8000-00000000aa02';
const answer = (body: object) => ({ kind: 'record payment answer', commandId: answerId, body: { paymentId, ...body } });
const paidAt = '2026-12-08T12:11:00+08:00';
const of = { paymentId, draftId, payer: host };

const billIssued = (billOf: string, number: number) => ({
  kind: 'online bill issued',
  outlet: atTrx,
  at: '2026-12-08T11:00:00+08:00',
  payload: {
    billId: '01a20000-0000-7000-8000-00000000e999',
    draftId: billOf,
    host,
    receipt: { number: `ONLINE-20261208-${String(number).padStart(4, '0')}`, businessDate: '2026-12-08', counter: number },
    callNumber: { kind: 'online', number },
    placedAt: '2026-12-08T11:00:00+08:00',
    fulfilment: 'pickup',
    when: { kind: 'asap' },
    due: null,
    lines,
    discounts: [],
    serviceCharge: { rateBp: 0, taxBase: 'outside' },
    totals,
    offers,
    tenders: [{ payer: host, memberId: null, tender: { kind: 'rail', rail: 'emulator', family: 'card', scheme: 'visa', paymentId, matchingKey: 'pay_emulated_1', amount: 1250 } }],
  },
});

describe('record checkout opened', () => {
  const opened = { kind: 'record checkout opened', body: { paymentId, railRef, checkout: checkoutOpened.payload.checkout } };

  it('records the checkout of a payment just started', () => {
    expect(on(paying()).when(opened, system(lockedAt))).toAccept([{ kind: 'checkout opened', payload: checkoutOpened.payload }]);
  });

  it('records nothing for a payment already past it, and refuses a payment it does not know', () => {
    expect(on([...paying(), checkoutOpened]).when(opened, system(lockedAt))).toAccept([]);
    expect(on([]).when(opened, system(lockedAt))).toRefuse('unknown payment');
  });
});

describe('record payment answer', () => {
  it('a held share payment that pays every share issues the online bill and sends the order to the kitchen', () => {
    const { decision } = on([...paying(), checkoutOpened]).when(answer({ answer: heldAnswer }), system(paidAt));
    expect({ decision }).toAccept([
      { kind: 'share payment held', payload: held.payload },
      {
        kind: 'online bill issued',
        payload: {
          billId: recordIdOf(CommandId.parse(answerId), 1),
          draftId,
          host,
          receipt: { number: 'ONLINE-20261208-0001', businessDate: '2026-12-08', counter: 1 },
          callNumber: { kind: 'online', number: 1 },
          placedAt: '2026-12-08T12:11:00+08:00',
          fulfilment: 'pickup',
          when: { kind: 'asap' },
          due: { basis: 'kitchen load', at: '2026-12-08T12:31:00.000+08:00', quotedMinutes: 20, queueDepth: 0 },
          lines,
          discounts: [],
          serviceCharge: { rateBp: 0, taxBase: 'outside' },
          totals,
          offers,
          tenders: [{ payer: host, memberId: null, tender: { kind: 'rail', rail: 'emulator', family: 'card', scheme: 'visa', paymentId, matchingKey: 'pay_emulated_1', amount: 1250 } }],
        },
      },
      {
        kind: 'online order sent to kitchen',
        payload: {
          orderId: draftId,
          draftId,
          callNumber: { kind: 'online', number: 1 },
          fulfilment: 'pickup',
          due: { basis: 'kitchen load', at: '2026-12-08T12:31:00.000+08:00', quotedMinutes: 20, queueDepth: 0 },
          bowls: [{ bowlId, dinerIndex: 0, base: { itemId: base, listingId: base }, spice: { itemId: spice, listingId: spice }, fill: [{ itemId: rice, listingId: rice, portions: 6, grams: 300 }], choices: [], grams: 300 }],
          drinks: [{ itemId: tea, listingId: tea, lineId: teaLine, choices: [], count: 1 }],
          snacks: [],
        },
      },
    ]);
    const bill = decision.outcome === 'accepted' ? (decision.events[1] as { readonly snapshot?: { readonly legalEntityName: string }; readonly moneyRulesVersion?: number; readonly outletId?: string }) : undefined;
    expect(bill).toMatchObject({ outletId, snapshot: { legalEntityName: 'KM Demo Sdn. Bhd.' }, moneyRulesVersion: 1 });
  });

  it("numbers the outlet's online bills on from the last of its business day, and quotes the paid orders not yet collected", () => {
    const earlierBill = billIssued('01a20000-0000-7000-8000-00000000e998', 4);
    const earlierStarted = { ...draftStarted(), payload: { ...draftStarted().payload, draftId: earlierBill.payload.draftId } };
    const { decision } = on([earlierStarted, earlierBill, ...paying()]).when(answer({ answer: heldAnswer }), system(paidAt));
    const bill = decision.outcome === 'accepted' ? (decision.events[1]?.payload as { readonly receipt: object; readonly callNumber: object; readonly due: object }) : undefined;
    expect(bill).toMatchObject({ receipt: { number: 'ONLINE-20261208-0005', counter: 5 }, callNumber: { kind: 'online', number: 5 }, due: { queueDepth: 1 } });
  });

  it('dues a slot order at its slot start, and an asap order of an outlet with no lead time at no time', () => {
    const slotStart = '2026-12-08T12:45:00.000+08:00';
    const slot = on([...paying({ kind: 'slot', slotStart })]).when(answer({ answer: heldAnswer }), system(paidAt)).decision;
    expect(slot.outcome === 'accepted' ? slot.events[1]?.payload : undefined).toMatchObject({ due: { basis: 'slot start', at: slotStart } });
    const noLead = given(feature, groupId, organisation).events([...trx, settings(null), ...paying()] as Parameters<ReturnType<typeof given>['events']>[0]).when(answer({ answer: heldAnswer }), system(paidAt)).decision;
    expect(noLead.outcome === 'accepted' ? noLead.events[1]?.payload : undefined).toMatchObject({ due: null });
  });

  it('quotes delivery the pickup lead time until a delivery target is set, then the target; a pickup order keeps the lead time', () => {
    const targetSet = { kind: 'delivery target set', outlet: atTrx, at: '2026-12-08T11:00:00+08:00', payload: { minutes: 25, was: null } };
    const delivery = paying().map((event) => (event.kind === 'online draft started' ? { ...event, payload: { ...event.payload, fulfilment: 'delivery' } } : event));
    const dueOf = (events: readonly object[]) => {
      const { decision } = on(events).when(answer({ answer: heldAnswer }), system(paidAt));
      return decision.outcome === 'accepted' ? decision.events[1]?.payload : undefined;
    };
    expect(dueOf(delivery)).toMatchObject({ fulfilment: 'delivery', due: { basis: 'kitchen load', at: '2026-12-08T12:31:00.000+08:00', quotedMinutes: 20 } });
    expect(dueOf([targetSet, ...delivery])).toMatchObject({ fulfilment: 'delivery', due: { basis: 'kitchen load', at: '2026-12-08T12:36:00.000+08:00', quotedMinutes: 25 } });
    expect(dueOf([targetSet, ...paying()])).toMatchObject({ fulfilment: 'pickup', due: { basis: 'kitchen load', at: '2026-12-08T12:31:00.000+08:00', quotedMinutes: 20 } });
  });

  it('holds the payment but issues no bill at a live outlet that trades under no legal entity', () => {
    const noEntity = given(feature, groupId, organisation).events([trx[0], settings(), ...paying()] as Parameters<ReturnType<typeof given>['events']>[0]);
    expect(noEntity.when(answer({ answer: heldAnswer }), system(paidAt))).toAccept([{ kind: 'share payment held', payload: held.payload }]);
  });

  it('a repeat, a held after captured or released, and a held after the draft ended change nothing', () => {
    expect(on([...paying(), held]).when(answer({ answer: heldAnswer }), system(paidAt))).toAccept([]);
    expect(on([...paying(), { kind: 'share payment released', outlet: atTrx, payload: of }]).when(answer({ answer: heldAnswer }), system(paidAt))).toAccept([]);
    expect(on([...paying(), { kind: 'online draft ended', outlet: atTrx, payload: { draftId, host, reason: 'unpaid' } }]).when(answer({ answer: heldAnswer }), system(paidAt))).toAccept([]);
  });

  it('a held after a failed attempt on the same checkout is the payer retrying, and holds', () => {
    const declined = { kind: 'share payment declined', outlet: atTrx, payload: { ...of, reason: 'declined' } };
    const { decision } = on([...paying(), checkoutOpened, declined]).when(answer({ answer: heldAnswer }), system(paidAt));
    expect(decision.outcome === 'accepted' ? decision.events.map((event) => event.kind) : []).toEqual(['share payment held', 'online bill issued', 'online order sent to kitchen']);
  });

  it('records a failed checkout as declined, once, and ignores a failed attempt once the payment is held', () => {
    expect(on([...paying(), checkoutOpened]).when(answer({ answer: { answer: 'failed', reason: 'declined' } }), system(paidAt))).toAccept([{ kind: 'share payment declined', payload: { ...of, reason: 'declined' } }]);
    expect(on(paying()).when(answer({ answer: { answer: 'failed', reason: 'not opened' } }), system(paidAt))).toAccept([{ kind: 'share payment declined', payload: { ...of, reason: 'not opened' } }]);
    expect(on([...paying(), held]).when(answer({ answer: { answer: 'failed', reason: 'declined' } }), system(paidAt))).toAccept([]);
  });

  it('records a held payment captured once, and released unless it was captured', () => {
    const captured = { answer: 'captured', railRef, matchingKey: 'pay_emulated_1' };
    expect(on([...paying(), held]).when(answer({ answer: captured }), system(paidAt))).toAccept([{ kind: 'share payment captured', payload: { ...of, matchingKey: 'pay_emulated_1' } }]);
    expect(on([...paying(), held, { kind: 'share payment captured', outlet: atTrx, payload: { ...of, matchingKey: 'pay_emulated_1' } }]).when(answer({ answer: captured }), system(paidAt))).toAccept([]);
    expect(on([...paying(), checkoutOpened]).when(answer({ answer: captured }), system(paidAt))).toAccept([]);
    expect(on([...paying(), held]).when(answer({ answer: { answer: 'released', railRef } }), system(paidAt))).toAccept([{ kind: 'share payment released', payload: of }]);
    expect(on([...paying(), held, { kind: 'share payment captured', outlet: atTrx, payload: { ...of, matchingKey: 'pay_emulated_1' } }]).when(answer({ answer: { answer: 'released', railRef } }), system(paidAt))).toAccept([]);
  });

  it('refuses a payment it does not know, and an answer about another checkout of the rail', () => {
    expect(on([]).when(answer({ answer: heldAnswer }), system(paidAt))).toRefuse('unknown payment');
    expect(on([...paying(), checkoutOpened]).when(answer({ answer: { ...heldAnswer, railRef: 'emu-order-9' } }), system(paidAt))).toRefuse('unknown payment');
  });
});

describe('return from checkout', () => {
  const diner = { draftId, dinerId: host };
  const customer = { actor: { kind: 'customer' }, at: paidAt };

  it("asks the rail at once while the payment is at the checkout, and not once it is held", () => {
    expect(on([...paying(), checkoutOpened]).when({ kind: 'return from checkout', body: { diner, paymentId } }, customer)).toAccept([{ kind: 'returned from checkout', payload: of }]);
    expect(on([...paying(), checkoutOpened, held]).when({ kind: 'return from checkout', body: { diner, paymentId } }, customer)).toAccept([]);
  });

  it('refuses a key that names no diner, and a payment that is not theirs', () => {
    expect(on(paying()).when({ kind: 'return from checkout', body: { diner: null, paymentId } }, customer)).toRefuse('unknown diner');
    expect(on(paying()).when({ kind: 'return from checkout', body: { diner, paymentId: '01a20000-0000-7000-8000-00000000f999' } }, customer)).toRefuse('unknown payment');
  });
});

describe('advance online drafts', () => {
  const advance = { kind: 'advance online drafts', body: {} };
  const ended = (reason: string) => ({ kind: 'online draft ended', payload: { draftId, host, reason } });

  it('ends a draft nobody touched for 3 hours as idle, and leaves one touched since', () => {
    expect(on([draftStarted()]).when(advance, system('2026-12-08T15:00:00+08:00'))).toAccept([ended('idle')]);
    expect(on([draftStarted()]).when(advance, system('2026-12-08T14:59:00+08:00'))).toAccept([]);
  });

  it("ends a locked draft unpaid once the outlet's pay window ran out, and one with a payment still at the checkout the late-share window after", () => {
    const declined = { kind: 'share payment declined', outlet: atTrx, payload: { ...of, reason: 'declined' } };
    expect(on([...paying(), declined]).when(advance, system('2026-12-08T12:19:00+08:00'))).toAccept([]);
    expect(on([...paying(), declined]).when(advance, system('2026-12-08T12:20:00+08:00'))).toAccept([ended('unpaid')]);
    expect(on([...paying(), checkoutOpened]).when(advance, system('2026-12-08T12:20:00+08:00'))).toAccept([]);
    expect(on([...paying(), checkoutOpened]).when(advance, system('2026-12-08T12:25:00+08:00'))).toAccept([ended('unpaid')]);
  });

  it('leaves a paid draft and an ended one alone', () => {
    expect(on([...paying(), held, billIssued(draftId, 1)]).when(advance, system('2026-12-08T18:00:00+08:00'))).toAccept([]);
    expect(on([draftStarted(), ended('by host')].map((event) => ({ ...event, outlet: atTrx }))).when(advance, system('2026-12-08T18:00:00+08:00'))).toAccept([]);
  });

  it('reads both windows from the settings: longer ones end the draft later', () => {
    const longer = { ...settings(), payload: { settings: { ...settings().payload.settings, payWindowMinutes: 30, lateShareMinutes: 15 } } };
    expect(on([longer, ...paying()]).when(advance, system('2026-12-08T12:54:00+08:00'))).toAccept([]);
    expect(on([longer, ...paying()]).when(advance, system('2026-12-08T12:55:00+08:00'))).toAccept([ended('unpaid')]);
  });

  it("reads the idle time from the settings when the outlet set one, else 3 hours", () => {
    const idle = (untouchedMinutes: number) => ({ ...settings(), payload: { settings: { ...settings().payload.settings, untouchedMinutes } } });
    expect(on([idle(60), draftStarted()]).when(advance, system('2026-12-08T12:59:00+08:00'))).toAccept([]);
    expect(on([idle(60), draftStarted()]).when(advance, system('2026-12-08T13:00:00+08:00'))).toAccept([ended('idle')]);
    expect(on([idle(300), draftStarted()]).when(advance, system('2026-12-08T15:00:00+08:00'))).toAccept([]);
    expect(on([settings(), draftStarted()]).when(advance, system('2026-12-08T15:00:00+08:00'))).toAccept([ended('idle')]);
  });

  it("never ends a locked draft as idle inside its pay windows, however short the outlet's idle time", () => {
    const short = { ...settings(), payload: { settings: { ...settings().payload.settings, untouchedMinutes: 30, payWindowMinutes: 60, lateShareMinutes: 30 } } };
    expect(on([short, ...paying(), checkoutOpened]).when(advance, system('2026-12-08T12:40:00+08:00'))).toAccept([]);
    expect(on([short, ...paying(), checkoutOpened]).when(advance, system('2026-12-08T13:39:00+08:00'))).toAccept([]);
    expect(on([short, ...paying(), checkoutOpened]).when(advance, system('2026-12-08T13:40:00+08:00'))).toAccept([ended('unpaid')]);
  });
});
