import { z } from 'zod';
import { NAMED_OWNER_ONLY, OutletId, RecordId, StationId, defineCommand, type EventOf } from '@makan/contracts';
import type { PaymentConfirmed } from '../../bill-and-receipt/domain/index.ts';
import { LANDLORD_PROTOCOLS } from '../../../seams/landlord-endpoint/port/index.ts';
import { CARD_SCHEMES, COUNTS_IN, DEFAULT_CORRECTION_DAYS, DEFAULT_DEADLINE_HOURS, DEFAULT_SEND_AT, DEFAULT_WINDOW_DAYS, END_REASON_MOST, GROSS_TURNOVER_RUNGS, MOST_CORRECTION_DAYS, MOST_DEADLINE_HOURS, MOST_WINDOW_DAYS, REFUND_RULES, TANGENT_TENDER_CODES } from './values.ts';

/** The card scheme bill-and-receipt names a card by on `payment confirmed`. */
export type BillCardScheme = Extract<EventOf<typeof PaymentConfirmed>['payload']['approval']['payer'], { readonly kind: 'card' }>['scheme'];

export const CalendarDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).brand<'CalendarDate'>();
export type CalendarDate = z.infer<typeof CalendarDate>;

/** A time of day in the outlet's zone, `HH:MM`. */
export const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).brand<'TimeOfDay'>();
export type TimeOfDay = z.infer<typeof TimeOfDay>;

/** The mall operator's name, as the owner knows it: TRX. */
export const LandlordName = z.string().trim().min(1).max(60).brand<'LandlordName'>();
export type LandlordName = z.infer<typeof LandlordName>;

export const LandlordProtocol = z.enum(LANDLORD_PROTOCOLS);

/** The landlord's code for the premises or terminal it gave us (Tangent: 8 digits). Its form per protocol is the decider's (`machine id not in the landlord's form`). */
export const MachineId = z.string().trim().regex(/^[A-Za-z0-9-]{1,32}$/).brand<'MachineId'>();
export type MachineId = z.infer<typeof MachineId>;

/** Every scheme is one bill-and-receipt names (`satisfies`); the fold assigns each of its schemes to this type, so a scheme it adds fails tsc there. */
export const CardScheme = z.enum(CARD_SCHEMES satisfies readonly BillCardScheme[]);
export type CardScheme = z.infer<typeof CardScheme>;

/** A wallet as the terminal names it on the payment's answer (TNGWALLET), compared in capitals. */
export const NamedWallet = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9 &'()+,./-]{0,19}$/).brand<'NamedWallet'>();
export type NamedWallet = z.infer<typeof NamedWallet>;

/** A landlord's tender code: Tangent's tender columns. */
export const TenderCode = z.enum(TANGENT_TENDER_CODES);
export type TenderCode = z.infer<typeof TenderCode>;

/**
 * Tender codes as an owner gives them: a code per card scheme, per named
 * wallet, for any other wallet and for cashback. The decider refuses a
 * missing one by name (`tender code missing`), so a landlord is never set
 * with a tender scheme it cannot report.
 */
const GivenTenderCodes = z.object({
  cards: z.partialRecord(CardScheme, TenderCode),
  wallets: z.array(z.object({ walletName: NamedWallet, code: TenderCode })).max(20),
  anyOtherWallet: TenderCode.optional(),
  cashback: TenderCode.optional(),
});

/** Which figure is gross turnover for the landlord: a rung of the money ladder, and whether service charge and rounding count and refunds come off. Voids always come off. */
export const GrossTurnoverSelection = z.object({
  from: z.enum(GROSS_TURNOVER_RUNGS),
  serviceCharge: z.enum(COUNTS_IN),
  rounding: z.enum(COUNTS_IN),
  refunds: z.enum(REFUND_RULES),
});
export type GrossTurnoverSelection = z.infer<typeof GrossTurnoverSelection>;

/** The landlord's upload cut-off for a business day, counted from the day's end (fnb-pos mvp landlord feed rule 4). */
export const Deadline = z.object({ hoursAfterDayEnds: z.number().int().min(1).max(MOST_DEADLINE_HOURS) });

export const SetLandlord = defineCommand({
  kind: 'set landlord',
  intent:
    "Add a landlord the group's outlets report gross turnover to, or change its terms: its name, protocol, the tender code of every tender scheme, which figure is gross turnover, when the daily send goes (outlet time), the landlord's deadline, how many business days each send carries and how far back a day may still be revised. Every outlet in that mall shares it. A tender scheme with no code is refused by name.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({
    landlordId: RecordId.optional(),
    name: LandlordName,
    protocol: LandlordProtocol,
    tenderCodes: GivenTenderCodes,
    grossTurnover: GrossTurnoverSelection,
    sendAt: TimeOfDay.default(TimeOfDay.parse(DEFAULT_SEND_AT)),
    deadline: Deadline.default({ hoursAfterDayEnds: DEFAULT_DEADLINE_HOURS }),
    windowDays: z.number().int().min(1).max(MOST_WINDOW_DAYS).default(DEFAULT_WINDOW_DAYS),
    correctionDays: z.number().int().min(1).max(MOST_CORRECTION_DAYS).default(DEFAULT_CORRECTION_DAYS),
  }),
});

/** Which machine id an outlet's sales go under: one for the outlet, or one per station where the landlord issues one per terminal. */
export const Machines = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('outlet'), machineId: MachineId }),
  z
    .object({
      kind: z.literal('per station'),
      stations: z.array(z.object({ stationId: StationId, machineId: MachineId })).min(1).max(20),
      /** One of the stations' machine ids, designated the outlet's default: sales with no station (ordering-site bills), and a station given none, go under it (fnb-pos mvp landlord feed rule 1). */
      defaultMachineId: MachineId,
    })
    .refine((machines) => machines.stations.some((station) => station.machineId === machines.defaultMachineId), { message: "the default machine id is one of the stations' machine ids", path: ['defaultMachineId'] })
    .refine((machines) => new Set(machines.stations.map((station) => station.stationId)).size === machines.stations.length, { message: 'each station is listed once' }),
]);
export type Machines = z.infer<typeof Machines>;

export const SetLandlordSalesFeed = defineCommand({
  kind: 'set landlord sales feed',
  intent:
    "Start or change an outlet's landlord sales feed: the landlord it reports to, the machine id (or one per station) the landlord gave it, and the first business day it reports, which is also day 1 of the batch number.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ outletId: OutletId, landlordId: RecordId, machines: Machines, fromDay: CalendarDate }),
});

/** Why an owner ends a feed, as typed: the decider refuses a blank one (`reason required`). */
const EndReason = z.string().max(END_REASON_MOST).brand<'EndReason'>();

export const EndLandlordSalesFeed = defineCommand({
  kind: 'end landlord sales feed',
  intent: "End an outlet's landlord sales feed after its last business day (the outlet left the mall, or the lease changed), with a reason. Days after it are never sent.",
  actorKinds: ['staff'],
  staff: NAMED_OWNER_ONLY,
  schema: z.object({ outletId: OutletId, lastDay: CalendarDate, reason: EndReason }),
});

export const commands = [SetLandlord, SetLandlordSalesFeed, EndLandlordSalesFeed] as const;
