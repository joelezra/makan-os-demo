import { minutesBetween, startOfDateAt, type Instant } from '@makan/contracts';
import type { GrossTurnoverSelection, Machines, TenderCode } from './commands.ts';
import type { TenderCodeMap } from './events.ts';
import type { DayFigures, StationDay, TenderScheme } from './figures.ts';
import { render, type Rendered, type TangentDay, type TangentHour } from './formats/tangent-saleshourly-2.6.ts';
import { grossTurnoverOf } from './turnover.ts';

/** The terms of a landlord a submission is built with. */
export interface SubmissionTerms {
  readonly tenderCodes: TenderCodeMap;
  readonly grossTurnover: GrossTurnoverSelection;
}

/** What of an outlet's feed a submission is built with. */
export interface SubmissionFeed {
  readonly machines: Machines;
  readonly fromDay: string;
}

/** One business day's gross turnover for one machine id, by hour: what a transmission carries whole. */
export interface Submission extends TangentDay {
  readonly machineId: string;
  readonly billCount: number;
}

/** The tender code a landlord reports a tender scheme under: the card's, the named wallet's, any other wallet's, or cashback's. */
export function tenderCodeOf(scheme: TenderScheme, codes: TenderCodeMap): TenderCode {
  switch (scheme.kind) {
    case 'card':
      return codes.cards[scheme.scheme];
    case 'wallet': {
      const name = scheme.walletName?.trim().toUpperCase();
      return codes.wallets.find((wallet) => wallet.walletName === name)?.code ?? codes.anyOtherWallet;
    }
    case 'cashback':
      return codes.cashback;
  }
}

/** The batch id of a business day: its ordinal since the feed's first day, which is 1 (the Z report number, with no counter to keep). */
export function batchIdOf(fromDay: string, businessDay: string): number {
  const at = (date: string): Instant => startOfDateAt(date, 0);
  return Math.round(minutesBetween(at(fromDay), at(businessDay)) / 1440) + 1;
}

/** What a submission needs to know of the outlet's stations: which are unattended, where pax is 1 per bill (fnb-pos mvp rule: a kiosk counts no guests, so each order is one). */
export interface StationFacts {
  readonly unattended: ReadonlySet<string>;
}

/** Hours of one or more stations as one, each tender in its landlord's column at the landlord's gross turnover: the columns sum to the hour by construction. */
function hoursOf(stations: readonly StationDay[], terms: SubmissionTerms, facts: StationFacts): TangentHour[] {
  const byHour = new Map<number, { receipts: number; pax: number; tax: number; discount: number; serviceCharge: number; tenders: Partial<Record<TenderCode, number>> }>();
  for (const station of stations) {
    for (const hour of station.hours) {
      const into = byHour.get(hour.hour) ?? { receipts: 0, pax: 0, tax: 0, discount: 0, serviceCharge: 0, tenders: {} };
      into.receipts += hour.bills;
      // The entered cover at a cashier station is not captured yet: 0, Tangent's value for not captured.
      if (facts.unattended.has(station.stationId)) into.pax += hour.bills;
      into.tax += hour.tax;
      into.discount += hour.discounts;
      into.serviceCharge += hour.serviceCharge;
      for (const tender of hour.tenders) {
        const code = tenderCodeOf(tender.scheme, terms.tenderCodes);
        into.tenders[code] = (into.tenders[code] ?? 0) + grossTurnoverOf(tender, terms.grossTurnover);
      }
      byHour.set(hour.hour, into);
    }
  }
  return [...byHour.entries()]
    .sort(([a], [b]) => a - b)
    .map(([hour, figures]) => ({
      hour,
      receipts: figures.receipts,
      grossTurnover: Object.values(figures.tenders).reduce((sum, amount) => sum + amount, 0),
      tax: figures.tax,
      discount: figures.discount,
      serviceCharge: figures.serviceCharge,
      pax: figures.pax,
      tenders: figures.tenders,
    }));
}

/**
 * An outlet's business day as its submissions, one per machine id: the
 * outlet's whole day under one id, or each station's under its own, with
 * the sales of any station given no id (and, later, ordering-site bills)
 * under the default machine id, so the ids always sum to the outlet's day.
 */
export function submissionsOf(day: DayFigures, terms: SubmissionTerms, feed: SubmissionFeed, facts: StationFacts): readonly Submission[] {
  const batchId = batchIdOf(feed.fromDay, day.businessDay);
  const submission = (machineId: string, stations: readonly StationDay[]): Submission => {
    const hours = hoursOf(stations, terms, facts);
    return { machineId, businessDay: day.businessDay, batchId, grossTurnover: hours.reduce((sum, hour) => sum + hour.grossTurnover, 0), billCount: hours.reduce((sum, hour) => sum + hour.receipts, 0), hours };
  };
  const { machines } = feed;
  if (machines.kind === 'outlet') return [submission(machines.machineId, day.stations)];
  const machineOf = new Map<string, string>(machines.stations.map((station) => [station.stationId, station.machineId]));
  const ids = [...new Set(machines.stations.map((station) => station.machineId as string))];
  return ids.map((machineId) => submission(machineId, day.stations.filter((station) => (machineOf.get(station.stationId) ?? machines.defaultMachineId) === machineId)));
}

/**
 * The exact bytes a landlord would receive for one business day, never sent
 * (a sample for the landlord's IT, or for any past date): one rendering per
 * machine id, in the landlord's format.
 */
export function landlordSample(day: DayFigures, terms: SubmissionTerms, feed: SubmissionFeed, facts: StationFacts, taxRegistered: boolean): readonly (Rendered & { readonly machineId: string })[] {
  return submissionsOf(day, terms, feed, facts).map((submission) => ({ machineId: submission.machineId, ...render({ machineId: submission.machineId, taxRegistered, days: [submission] }) }));
}
