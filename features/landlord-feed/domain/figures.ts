import { z } from 'zod';
import { OutletId, RecordId, StationId, marketOfTimezone, sen, wallClockAt, type EventOf } from '@makan/contracts';
import type { BillIssued, PaymentConfirmed } from '../../bill-and-receipt/domain/index.ts';
import { allocate } from '../../money-engine/domain/values.ts';
import { CalendarDate, CardScheme } from './commands.ts';

/**
 * A tender scheme: the card scheme or wallet that paid a confirmed tender,
 * read from the rail's answer, or cashback. The grain a landlord maps tender
 * codes from. A wallet is kept by the name its answer gave (null when the
 * bill's attempt was never heard confirmed: bill-and-receipt's `apply terminal
 * check` issues the bill of a parked sale the terminal reports approved, with
 * no `payment confirmed` and so no scheme; such a card is `unknown`).
 */
export const TenderScheme = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('card'), scheme: CardScheme }),
  z.object({ kind: z.literal('wallet'), walletName: z.string().nullable() }),
  z.object({ kind: z.literal('cashback') }),
]);
export type TenderScheme = z.infer<typeof TenderScheme>;

const Sen = z.number().int();

/** One tender scheme's part of an hour: what it paid, and its share of each figure of the bills it paid (sen). */
const TenderFigures = z.object({ scheme: TenderScheme, amount: Sen, netSales: Sen, tax: Sen, serviceCharge: Sen, rounding: Sen });
type TenderFigures = z.infer<typeof TenderFigures>;

/** One clock hour (0 to 23, the outlet's zone) of one station's business day: bills, discounts, tax and service charge, and the tenders by scheme. */
const HourFigures = z.object({ hour: z.number().int().min(0).max(23), bills: z.number().int().min(0), discounts: Sen, tax: Sen, serviceCharge: Sen, tenders: z.array(TenderFigures) });
type HourFigures = z.infer<typeof HourFigures>;

/** One station's part of a business day: the hours it had a bill. */
export const StationDay = z.object({ stationId: StationId, hours: z.array(HourFigures) });
export type StationDay = z.infer<typeof StationDay>;

/**
 * One outlet's business day as the landlord sees it: per station, the hours
 * that had a bill (sparse), and the confirmed payments whose bill has not
 * arrived yet (`payment confirmed` and its `bill issued` are one append, so
 * this is empty between commits).
 */
export const DayFigures = z.object({
  outletId: OutletId,
  businessDay: CalendarDate,
  stations: z.array(StationDay),
  awaiting: z.array(z.object({ attemptId: RecordId, scheme: TenderScheme })),
});
export type DayFigures = z.infer<typeof DayFigures>;

type BillEvent = EventOf<typeof BillIssued>;
type PaymentEvent = EventOf<typeof PaymentConfirmed>;

/** The row key of an outlet's business day. */
export const dayKey = (outletId: string, businessDay: string): string => `${outletId}:${businessDay}`;

const emptyDay = (event: BillEvent | PaymentEvent): DayFigures => ({ outletId: event.outletId, businessDay: CalendarDate.parse(event.businessDay.date), stations: [], awaiting: [] });

/** The tender scheme a confirmed payment names: the card's scheme or the wallet's name. */
function schemeOfPayment(event: PaymentEvent): TenderScheme {
  const payer = event.payload.approval.payer;
  return payer.kind === 'card' ? { kind: 'card', scheme: payer.scheme } : { kind: 'wallet', walletName: String(payer.walletName) };
}

const schemeKey = (scheme: TenderScheme): string => (scheme.kind === 'card' ? `card ${scheme.scheme}` : scheme.kind === 'wallet' ? `wallet ${scheme.walletName ?? ''}` : 'cashback');

/** A payment the rail confirmed: kept until its bill arrives, for the scheme that paid it. */
export function withPayment(day: DayFigures | undefined, event: PaymentEvent): DayFigures {
  const current = day ?? emptyDay(event);
  return { ...current, awaiting: [...current.awaiting.filter((held) => held.attemptId !== event.payload.attemptId), { attemptId: event.payload.attemptId, scheme: schemeOfPayment(event) }] };
}

/** The clock hour (0 to 23) of an instant in the zone a business day names. */
function hourOf(event: BillEvent): number {
  return Math.floor(wallClockAt(event.eventTime, marketOfTimezone(event.businessDay.timezone).utcOffsetMinutes).minutes / 60);
}

/**
 * `total` sen split across the tenders by what each paid, by money-engine's
 * one allocation rule (`allocate`: largest remainder, an equal remainder to the
 * earlier tender), so a landlord's tender columns sum to its gross turnover in
 * every hour. Two cases `allocate` refuses are a landlord's: a negative total
 * (a rounding of -2) splits its size and keeps its sign, and with no weight at
 * all the first tender takes everything. It refuses, before either, a total
 * that is not a whole number of sen and a split across no tender, so a
 * total never vanishes.
 */
export function splitAcrossTenders(total: number, weights: readonly number[]): number[] {
  sen(total);
  if (weights.length === 0) throw new Error('splitAcrossTenders: nothing to split across');
  if (weights.every((weight) => weight === 0)) return weights.map((_, index) => (index === 0 ? total : 0));
  const sign = total < 0 ? -1 : 1;
  return allocate(sen(Math.abs(total)), weights.map(sen)).map((share) => (share === 0 ? 0 : sign * share));
}

/**
 * A bill folded into its station's hour: the hour of its event time (the
 * outlet's zone, never the recorded time), one more bill, its discounts, tax
 * and service charge, and each of its figures split across its tenders by
 * what each paid (splitAcrossTenders), so the tenders of an hour sum to the hour.
 * A bill of RM 0.00 is no receipt for a landlord: it is left out.
 */
export function withBill(day: DayFigures | undefined, event: BillEvent): DayFigures {
  const current = day ?? emptyDay(event);
  const { totals, tenders } = event.payload;
  if (totals.collected === 0) return current;
  const rail = tenders.rail;
  const awaited = rail === null ? undefined : current.awaiting.find((held) => held.attemptId === rail.attemptId);
  const paid: { readonly scheme: TenderScheme; readonly amount: number }[] = [
    ...(tenders.cashback === null ? [] : [{ scheme: { kind: 'cashback' as const }, amount: tenders.cashback.amount }]),
    ...(rail === null ? [] : [{ scheme: awaited?.scheme ?? (rail.paidBy === 'card' ? { kind: 'card' as const, scheme: 'unknown' as const } : { kind: 'wallet' as const, walletName: null }), amount: rail.amount }]),
  ];
  const weights = paid.map((tender) => tender.amount);
  const { netSales, tax } = totals;
  const serviceCharge = totals.totalSales - netSales - tax;
  const shares = {
    netSales: splitAcrossTenders(netSales, weights),
    tax: splitAcrossTenders(tax, weights),
    serviceCharge: splitAcrossTenders(serviceCharge, weights),
    rounding: splitAcrossTenders(totals.rounding, weights),
  };
  const billTenders: TenderFigures[] = paid.map((tender, index) => ({
    scheme: tender.scheme,
    amount: tender.amount,
    netSales: shares.netSales[index] ?? 0,
    tax: shares.tax[index] ?? 0,
    serviceCharge: shares.serviceCharge[index] ?? 0,
    rounding: shares.rounding[index] ?? 0,
  }));
  const hour = hourOf(event);
  const station = current.stations.find((held) => held.stationId === event.stationId) ?? { stationId: event.stationId, hours: [] };
  const before = station.hours.find((held) => held.hour === hour) ?? { hour, bills: 0, discounts: 0, tax: 0, serviceCharge: 0, tenders: [] };
  const after: HourFigures = {
    hour,
    bills: before.bills + 1,
    discounts: before.discounts + totals.discounts,
    tax: before.tax + tax,
    serviceCharge: before.serviceCharge + serviceCharge,
    tenders: mergeTenders(before.tenders, billTenders),
  };
  const hours = [...station.hours.filter((held) => held.hour !== hour), after].sort((a, b) => a.hour - b.hour);
  const stations = [...current.stations.filter((held) => held.stationId !== event.stationId), { stationId: station.stationId, hours }].sort((a, b) => byText(a.stationId, b.stationId));
  return { ...current, stations, awaiting: rail === null ? current.awaiting : current.awaiting.filter((held) => held.attemptId !== rail.attemptId) };
}

function mergeTenders(held: readonly TenderFigures[], added: readonly TenderFigures[]): TenderFigures[] {
  const byScheme = new Map(held.map((tender) => [schemeKey(tender.scheme), tender]));
  for (const tender of added) {
    const key = schemeKey(tender.scheme);
    const was = byScheme.get(key);
    byScheme.set(
      key,
      was === undefined
        ? tender
        : { scheme: was.scheme, amount: was.amount + tender.amount, netSales: was.netSales + tender.netSales, tax: was.tax + tender.tax, serviceCharge: was.serviceCharge + tender.serviceCharge, rounding: was.rounding + tender.rounding },
    );
  }
  return [...byScheme.entries()].sort(([a], [b]) => byText(a, b)).map(([, tender]) => tender);
}

/** Code-unit order, the same on every machine: a projection rebuilds byte for byte. */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
