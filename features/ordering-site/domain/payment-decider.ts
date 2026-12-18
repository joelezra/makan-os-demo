import {
  CalendarDate,
  GROUP_ROW,
  ReceiptNumber,
  accept,
  addSeconds,
  businessDayAt,
  deciderFor,
  marketAt,
  minutesBetween,
  recordIdOf,
  refuse,
  row,
  type Decider,
  type Instant,
  type ProjectionRowEntry,
} from '@makan/contracts';
import { legalEntityKeyOn, taxIdentityOn } from '../../bill-and-receipt/domain/index.ts';
import { legalEntities, market, outlets, type OutletRow } from '../../organisation/domain/index.ts';
import type { OrderingSiteSettings, PaymentAnswer } from './commands.ts';
import { CheckoutOpened, OnlineBillIssued, OnlineDraftEnded, OnlineOrderSentToKitchen, ReturnedFromCheckout, SharePaymentCaptured, SharePaymentDeclined, SharePaymentHeld, SharePaymentReleased } from './events.ts';
import type { declared } from './manifest.ts';
import { onlineDraftPayments, onlineReceiptCounters, openOnlineDrafts, orderingSiteSettings, sharePayments, type MoneyPayment, type OnlineDraftPaymentsRow, type OnlineReceiptCounterRow, type OpenOnlineDraft, type SettingsRow } from './projections.ts';
import { DRAFT_IDLE_HOURS, ONLINE_RECEIPT_LETTERS, READY_BASES } from './values.ts';

const { on } = deciderFor<typeof declared>();

type MarketRow = ReturnType<typeof market.apply> | undefined;
type Locked = NonNullable<OnlineDraftPaymentsRow['locked']>;
type Held = Extract<PaymentAnswer, { readonly answer: 'held' }>;
type CountedLines = OnlineDraftPaymentsRow['diners'][number]['lines']['drinks'];

const SECONDS_PER_MINUTE = 60;

function dayAt(outlet: OutletRow, at: Instant, groupMarket: MarketRow) {
  const local = marketAt(outlet, groupMarket?.market);
  return businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour });
}

function atOutlet(outlet: OutletRow, at: Instant, groupMarket: MarketRow) {
  return { outletId: outlet.outletId, businessDay: dayAt(outlet, at, groupMarket) };
}

const ofPayment = (draft: OnlineDraftPaymentsRow, payment: MoneyPayment) => ({ paymentId: payment.paymentId, draftId: draft.draftId, payer: payment.payer });

function everyShareHeld(draft: OnlineDraftPaymentsRow, locked: Locked, paymentId: string): boolean {
  const heldShares = new Set(draft.payments.filter((payment) => payment.paymentId === paymentId || payment.state === 'held' || payment.state === 'captured').flatMap((payment) => payment.shares));
  return locked.shares.every((share) => heldShares.has(share.dinerId));
}

function nextNumber(counter: OnlineReceiptCounterRow | undefined, businessDate: string): number {
  return counter?.businessDate === businessDate ? counter.last + 1 : 1;
}

function dueOf(draft: OnlineDraftPaymentsRow, placedAt: Instant, current: SettingsRow | undefined, queueDepth: number) {
  const { when } = draft;
  if (when.kind === 'slot') return { basis: READY_BASES[1], at: when.slotStart };
  const deliveryTarget = draft.fulfilment === 'delivery' ? (current?.deliveryTargetMinutes ?? null) : null;
  const lead = deliveryTarget ?? current?.settings?.pickupSlots?.leadMinutes;
  if (lead === undefined) return null;
  return { basis: READY_BASES[0], at: addSeconds(placedAt, lead * SECONDS_PER_MINUTE), quotedMinutes: lead, queueDepth };
}

const inconsistent = (draftId: string, what: string): never => {
  throw new Error(`online draft ${draftId} was locked without ${what}: the lock prices every bowl, drink and snack line by its own id, so this is a defect`);
};

function kitchenOf(draft: OnlineDraftPaymentsRow, locked: Locked) {
  const lineOf = new Map(locked.lines.map((line) => [line.lineId, line]));
  const pickOf = (lineId: Locked['lines'][number]['lineId']) => lineOf.get(lineId) ?? inconsistent(draft.draftId, `the line ${lineId}`);
  const bowls = draft.diners.flatMap((diner, dinerIndex) =>
    diner.lines.bowls.map((bowl) => {
      const line = pickOf(bowl.bowlId);
      if (line.quantity.kind !== 'portions') return inconsistent(draft.draftId, `bowl ${bowl.bowlId} priced by portions`);
      return {
        bowlId: bowl.bowlId,
        dinerIndex,
        base: { itemId: line.itemId, listingId: bowl.base },
        spice: bowl.spice === null ? null : { itemId: bowl.spice, listingId: bowl.spice },
        fill: line.quantity.fill.map(({ itemId, listingId, portions, grams }) => ({ itemId, listingId, portions, grams })),
        choices: bowl.choices,
        grams: line.quantity.grams,
      };
    }),
  );
  const counted = (lines: CountedLines) => lines.map((each) => ({ itemId: pickOf(each.lineId).itemId, listingId: each.listing, lineId: each.lineId, choices: each.choices, count: each.count }));
  return { bowls, drinks: draft.diners.flatMap((diner) => counted(diner.lines.drinks)), snacks: draft.diners.flatMap((diner) => counted(diner.lines.snacks)) };
}

function tendersOf(draft: OnlineDraftPaymentsRow, answered: MoneyPayment, answer: Held) {
  const paid = draft.payments.filter((payment) => payment.paymentId !== answered.paymentId && (payment.state === 'held' || payment.state === 'captured'));
  const heldNow = { ...answered, tender: { rail: answer.rail, family: answer.family, scheme: answer.scheme, matchingKey: answer.matchingKey } };
  return [...paid, heldNow].map((payment) => {
    const tender = payment.tender ?? inconsistent(draft.draftId, `the tender of the held payment ${payment.paymentId}`);
    return {
      payer: payment.payer,
      memberId: payment.payer === draft.host ? draft.memberId : null,
      tender: { kind: 'rail' as const, rail: tender.rail, family: tender.family, scheme: tender.scheme, paymentId: payment.paymentId, matchingKey: tender.matchingKey, amount: payment.amount },
    };
  });
}

function endingOf(draft: OpenOnlineDraft, settings: OrderingSiteSettings | null | undefined, now: Instant): 'idle' | 'unpaid' | null {
  const idleMinutes = draft.lockedAt === null ? (settings?.untouchedMinutes ?? DRAFT_IDLE_HOURS * 60) : DRAFT_IDLE_HOURS * 60;
  if (minutesBetween(draft.touchedAt, now) >= idleMinutes) return 'idle';
  if (draft.lockedAt === null || settings === null || settings === undefined) return null;
  const payBy = draft.payBy ?? addSeconds(draft.lockedAt, settings.payWindowMinutes * SECONDS_PER_MINUTE);
  const until = draft.inFlight.length > 0 ? addSeconds(payBy, settings.lateShareMinutes * SECONDS_PER_MINUTE) : payBy;
  return minutesBetween(until, now) >= 0 ? 'unpaid' : null;
}

/** The share payment's answers from the payment rail and the clock: what the checkout opened, what the rail said, the page's return, and the windows that ran out. */
export const paymentDecider = {
  'return from checkout': on('return from checkout', {
    load: (command) => ({ draft: row(onlineDraftPayments, command.body.diner?.draftId ?? ''), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({ outlet: row(outlets, state.draft?.outletId ?? '') }),
    decide(state, command) {
      const { diner, paymentId } = command.body;
      const { draft, outlet } = state;
      if (diner === null || diner === undefined || draft === undefined || outlet === undefined || !draft.diners.some((each) => each.dinerId === diner.dinerId)) return refuse('unknown diner');
      const payment = draft.payments.find((each) => each.paymentId === paymentId && each.payer === diner.dinerId);
      if (payment === undefined) return refuse('unknown payment');
      if (payment.state === 'held' || payment.state === 'captured' || payment.state === 'released') return accept([]);
      return accept([ReturnedFromCheckout.emit(ofPayment(draft, payment), atOutlet(outlet, command.issuedAt, state.market))]);
    },
  }),

  'record checkout opened': on('record checkout opened', {
    load: (command) => ({ index: row(sharePayments, command.body.paymentId), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({ draft: row(onlineDraftPayments, state.index?.draftId ?? ''), outlet: row(outlets, state.index?.outletId ?? '') }),
    decide(state, command) {
      const { paymentId, railRef, checkout } = command.body;
      const { draft, outlet } = state;
      const payment = draft?.payments.find((each) => each.paymentId === paymentId);
      if (draft === undefined || outlet === undefined || payment === undefined) return refuse('unknown payment');
      if (payment.state !== 'started') return accept([]);
      return accept([CheckoutOpened.emit({ ...ofPayment(draft, payment), railRef, checkout }, atOutlet(outlet, command.issuedAt, state.market))]);
    },
  }),

  'record payment answer': on('record payment answer', {
    load: (command) => ({ index: row(sharePayments, command.body.paymentId), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => ({
      draft: row(onlineDraftPayments, state.index?.draftId ?? ''),
      outlet: row(outlets, state.index?.outletId ?? ''),
      settings: row(orderingSiteSettings, state.index?.outletId ?? ''),
      counter: row(onlineReceiptCounters, state.index?.outletId ?? ''),
    }),
    lastLoad: (state, command) => ({ legalEntity: row(legalEntities, legalEntityKeyOn(state.outlet, state.outlet === undefined ? undefined : dayAt(state.outlet, command.issuedAt, state.market).date)) }),
    decide(state, command) {
      const { paymentId, answer } = command.body;
      const { draft, outlet } = state;
      const payment = draft?.payments.find((each) => each.paymentId === paymentId);
      if (draft === undefined || outlet === undefined || payment === undefined) return refuse('unknown payment');
      if ('railRef' in answer && payment.railRef !== null && payment.railRef !== answer.railRef) return refuse('unknown payment');
      const where = atOutlet(outlet, command.issuedAt, state.market);
      const of = ofPayment(draft, payment);
      switch (answer.answer) {
        case 'failed':
          return payment.state === 'started' || payment.state === 'opened' ? accept([SharePaymentDeclined.emit({ ...of, reason: answer.reason }, where)]) : accept([]);
        case 'captured':
          return payment.state === 'held' ? accept([SharePaymentCaptured.emit({ ...of, matchingKey: answer.matchingKey }, where)]) : accept([]);
        case 'released':
          return payment.state === 'captured' || payment.state === 'released' ? accept([]) : accept([SharePaymentReleased.emit(of, where)]);
        case 'held': {
          if (payment.state !== 'started' && payment.state !== 'opened' && payment.state !== 'declined') return accept([]);
          if (draft.state !== 'locked' || draft.locked === null) return accept([]);
          const { railRef, rail, family, scheme, releaseIs, matchingKey } = answer;
          const held = SharePaymentHeld.emit({ ...of, railRef, rail, family, scheme, releaseIs, matchingKey }, where);
          if (!everyShareHeld(draft, draft.locked, paymentId)) return accept([held]);
          const snapshot = taxIdentityOn(outlet, state.legalEntity, where.businessDay.date, { mode: outlet.trading ?? 'live' }, outlet.outletId);
          if (snapshot === null) return accept([held]);
          const { counter } = state;
          const number = nextNumber(counter, where.businessDay.date);
          const queueDepth = counter?.businessDate === where.businessDay.date ? counter.open.length : 0;
          const businessDate = CalendarDate.parse(where.businessDay.date);
          const receipt = { number: ReceiptNumber.parse(`${ONLINE_RECEIPT_LETTERS}-${businessDate.replaceAll('-', '')}-${String(number).padStart(4, '0')}`), businessDate, counter: number };
          const callNumber = { kind: 'online' as const, number };
          const due = dueOf(draft, command.issuedAt, state.settings, queueDepth);
          const { lines, discounts, serviceCharge, totals, offers, moneyRulesVersion } = draft.locked;
          const bill = OnlineBillIssued.emit(
            {
              billId: recordIdOf(command.commandId, 1),
              draftId: draft.draftId,
              host: draft.host,
              receipt,
              callNumber,
              placedAt: command.issuedAt,
              fulfilment: draft.fulfilment,
              when: draft.when,
              due,
              lines,
              discounts,
              serviceCharge,
              totals,
              offers,
              tenders: tendersOf(draft, payment, answer),
            },
            { ...where, snapshot, moneyRulesVersion },
          );
          const kitchen = OnlineOrderSentToKitchen.emit({ orderId: draft.draftId, draftId: draft.draftId, callNumber, fulfilment: draft.fulfilment, due, ...kitchenOf(draft, draft.locked) }, where);
          return accept([held, bill, kitchen]);
        }
      }
    },
  }),

  'advance online drafts': on('advance online drafts', {
    load: () => ({ open: row(openOnlineDrafts, GROUP_ROW), market: row(market, GROUP_ROW) }),
    thenLoad: (state) => {
      const outletIds = [...new Set((state.open?.drafts ?? []).map((draft) => draft.outletId))];
      return Object.fromEntries(
        outletIds.flatMap((outletId) => [
          [`outlet ${outletId}`, row(outlets, outletId)],
          [`settings ${outletId}`, row(orderingSiteSettings, outletId)],
        ]),
      ) as Record<`outlet ${string}`, ProjectionRowEntry<typeof outlets>> & Record<`settings ${string}`, ProjectionRowEntry<typeof orderingSiteSettings>>;
    },
    decide(state, command) {
      const now = command.issuedAt;
      return accept(
        (state.open?.drafts ?? []).flatMap((draft) => {
          const outlet = state[`outlet ${draft.outletId}`];
          const reason = endingOf(draft, state[`settings ${draft.outletId}`]?.settings, now);
          if (reason === null || outlet === undefined) return [];
          return [OnlineDraftEnded.emit({ draftId: draft.draftId, host: draft.host, reason }, atOutlet(outlet, now, state.market))];
        }),
      );
    },
  }),
} satisfies Partial<Decider<typeof declared, never>>;
