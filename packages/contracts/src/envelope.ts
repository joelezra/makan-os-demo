import { z } from 'zod';
import { Actor } from './actor.ts';
import { BrandId, CommandId, EventId, GroupId, Instant, LegalEntityId, OutletId, Sequence, StationId, StreamId } from './ids.ts';

/**
 * The envelope of ADR 0005 Decision A.3, fixed here once. Which fields an
 * event carries is decided by its kind's traits, not per row: a group-scoped
 * kind has no outlet id, a kind no station raises has no station id, a kind
 * off the sale path has no snapshot. The TypeScript type is derived from the
 * traits so a missing or stray field is a compile error (type-system-discipline,
 * spec rule 7 "nothing is nullable-by-default").
 */

export const Scope = z.enum(['group', 'outlet']);
export type Scope = z.infer<typeof Scope>;

export interface KindTraits {
  /** Group-scoped kinds carry group id only; outlet-scoped carry outlet id and business day. */
  readonly scope: Scope;
  /** True for kinds a station raises: station id present. */
  readonly stationRaised: boolean;
  /** True for sale-path kinds: tax identity snapshot present (spec rule 8). */
  readonly salePath: boolean;
  /** True for kinds that carry money: money-rules version present (ADR 0002 rule 10). */
  readonly money: boolean;
}

/**
 * The common traits of a cloud-written, group-scoped kind (every CRM kind at
 * the pilot). Literal, not widened to `KindTraits`, so `Emitted` for these
 * kinds resolves to "no outlet id, no business day, no station id".
 */
export const GROUP_KIND = { scope: 'group', stationRaised: false, salePath: false, money: false } as const satisfies KindTraits;

/** A cloud-written kind about one outlet: it carries the outlet id and the business day it belongs to. */
export const OUTLET_KIND = { scope: 'outlet', stationRaised: false, salePath: false, money: false } as const satisfies KindTraits;

/** Business day with the timezone and reporting hour in force (ADR 0005 A.3). */
export const BusinessDay = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timezone: z.string().min(1),
  reportingHour: z.number().int().min(0).max(23),
});
export type BusinessDay = z.infer<typeof BusinessDay>;

/**
 * The tax identity of the legal entity a sale was made under, as it stood on
 * the sale's business day: its name, SSM number (the 12-digit form, and the
 * older form printed beside it, null when it holds none), TIN, SST
 * registration number (null unless its registration covers that day), brand
 * and outlet.
 */
export const TaxIdentitySnapshot = z.object({
  legalEntityId: LegalEntityId,
  legalEntityName: z.string(),
  ssmNumber: z.string(),
  oldSsmNumber: z.string().nullable(),
  tin: z.string(),
  sstRegistration: z.string().nullable(),
  brandId: BrandId,
  outletId: OutletId,
});
export type TaxIdentitySnapshot = z.infer<typeof TaxIdentitySnapshot>;

export const MoneyRulesVersion = z.number().int().positive().brand<'MoneyRulesVersion'>();
export type MoneyRulesVersion = z.infer<typeof MoneyRulesVersion>;

type OutletFields<T extends KindTraits> = T['scope'] extends 'outlet'
  ? { readonly outletId: OutletId; readonly businessDay: BusinessDay }
  : { readonly outletId?: never; readonly businessDay?: never };
type StationFields<T extends KindTraits> = T['stationRaised'] extends true
  ? { readonly stationId: StationId }
  : { readonly stationId?: never };
type SaleFields<T extends KindTraits> = T['salePath'] extends true
  ? { readonly snapshot: TaxIdentitySnapshot }
  : { readonly snapshot?: never };
type MoneyFields<T extends KindTraits> = T['money'] extends true
  ? { readonly moneyRulesVersion: MoneyRulesVersion }
  : { readonly moneyRulesVersion?: never };

/**
 * What a decider emits: kind, version, payload, and the trait-derived scope
 * fields it alone can know (an outlet-scoped kind names its outlet). No ids,
 * no actor, no clock: the executor stamps those from the issued command.
 */
export type Emitted<K extends string, V extends number, P, T extends KindTraits> = {
  readonly kind: K;
  readonly kindVersion: V;
  readonly payload: P;
} & OutletFields<T> & SaleFields<T> & MoneyFields<T>;

/** An event with its envelope, before the store assigned a sequence and a recorded time. */
export type NewEvent<K extends string = string, V extends number = number, P = unknown, T extends KindTraits = KindTraits> =
  Emitted<K, V, P, T> & {
    readonly eventId: EventId;
    readonly streamId: StreamId;
    readonly commandId: CommandId;
    readonly groupId: GroupId;
    readonly actor: Actor;
    readonly eventTime: Instant;
  } & StationFields<T>;

/** An event as the store holds it. `recordedTime` is the server's clock at insert (ADR 0012 D4). */
export type StoredEvent<K extends string = string, V extends number = number, P = unknown, T extends KindTraits = KindTraits> =
  NewEvent<K, V, P, T> & {
    readonly sequence: Sequence;
    readonly recordedTime: Instant;
  };

/**
 * The trading stamp a station's own outlet-scoped event carries (kit/station.ts
 * `TradingStamp`), as the wire holds it: the cloud checks it against the
 * trading mode the station's outlet was set with, and keeps it with the
 * event (fnb-pos station-stream-epoch.md 10.2).
 */
export const TradingStampWire = z.discriminatedUnion('mode', [z.object({ mode: z.literal('live') }), z.object({ mode: z.literal('test'), epoch: z.number().int().positive() })]);

/**
 * Wire schema of a stored event, for the ingest endpoint and the CLI's JSON
 * output. Parsed into the typed envelope above behind the boundary; never the
 * public API of a module (boundary-discipline).
 */
export const StoredEventWire = z.object({
  eventId: EventId,
  streamId: StreamId,
  sequence: Sequence,
  kind: z.string().min(1),
  kindVersion: z.number().int().positive(),
  commandId: CommandId,
  groupId: GroupId,
  outletId: OutletId.optional(),
  stationId: StationId.optional(),
  businessDay: BusinessDay.optional(),
  actor: Actor,
  eventTime: Instant,
  recordedTime: Instant,
  snapshot: TaxIdentitySnapshot.optional(),
  moneyRulesVersion: MoneyRulesVersion.optional(),
  trading: TradingStampWire.optional(),
  payload: z.unknown(),
});
export type StoredEventWire = z.infer<typeof StoredEventWire>;
