import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';

/**
 * Branded identifiers. A GroupId is not a MemberId is not a StationId at the
 * type level, so a swapped argument fails to compile (type-system-discipline).
 * Every id is minted by a shell (cloud runtime, station, CLI), never by domain
 * code: domain validates shape and carries ids, it does not generate them.
 */

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Event id: UUIDv7, writer-generated, globally unique, time-ordered (ADR 0012 D1). */
export const EventId = z.string().regex(UUID_V7).brand<'EventId'>();
export type EventId = z.infer<typeof EventId>;

/** Command id: issuer-generated. The executor dedupes accepted commands on it. */
export const CommandId = z.string().regex(UUID_V7).brand<'CommandId'>();
export type CommandId = z.infer<typeof CommandId>;

export const GroupId = z.uuid().brand<'GroupId'>();
export type GroupId = z.infer<typeof GroupId>;

export const OutletId = z.uuid().brand<'OutletId'>();
export type OutletId = z.infer<typeof OutletId>;

/** Station id: short, human-readable, assigned at binding (`u1`, `kds-1`). */
export const StationId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/).brand<'StationId'>();
export type StationId = z.infer<typeof StationId>;

export const StaffId = z.uuid().brand<'StaffId'>();
export type StaffId = z.infer<typeof StaffId>;

/**
 * A stock location: an outlet's stock, or a warehouse (fnb-pos docs/spec/wms.md 2.1;
 * warehouses come with board task #368). The location names its legal
 * entity, never the reverse: an outlet will name its legal entity once the
 * organisation declares that record (board task #76); an outlet's stock
 * location then takes its outlet's, and wms keeps no copy. So wms reads the
 * organisation and the organisation never names a stock location.
 */
export const StockLocationId = z.uuid().brand<'StockLocationId'>();
export type StockLocationId = z.infer<typeof StockLocationId>;

/** A brand the group trades under: an outlet sells as one, and its receipt and offers show it. Owned by the organisation. */
export const BrandId = z.uuid().brand<'BrandId'>();
export type BrandId = z.infer<typeof BrandId>;

/** A company in the group, with its registration and tax numbers: an outlet's and a stock location's books are its books. Owned by the organisation. */
export const LegalEntityId = z.uuid().brand<'LegalEntityId'>();
export type LegalEntityId = z.infer<typeof LegalEntityId>;

/** A thing the group sells, in every edition: a bill's line names one, and a WMS recipe or a sales import points at one. Owned by the menu item list. */
export const MenuItemId = z.uuid().brand<'MenuItemId'>();
export type MenuItemId = z.infer<typeof MenuItemId>;

/** A bill, from its draft to its refund. Owned by bill-and-receipt; others hold only the id. */
export const BillId = z.uuid().brand<'BillId'>();
export type BillId = z.infer<typeof BillId>;

/** A CRM member. Owned by crm; a bill holds only the id. */
export const MemberId = z.uuid().brand<'MemberId'>();
export type MemberId = z.infer<typeof MemberId>;

/** A crew member: someone who works duties at an outlet and signs in to the staff app, never to the command center (fnb-pos docs/spec/staff-app.md A1). Owned by staff; a duty, an incentive wallet and a staff credit tender hold only the id. */
export const CrewMemberId = z.uuid().brand<'CrewMemberId'>();
export type CrewMemberId = z.infer<typeof CrewMemberId>;

/** A KDS ticket: one order as the kitchen sees it on a KDS display. Owned by kitchen-display. */
export const KdsTicketId = z.uuid().brand<'KdsTicketId'>();
export type KdsTicketId = z.infer<typeof KdsTicketId>;

/** A stock item: one thing the group stocks and counts, such as beef slices or canned soya drink (fnb-pos docs/spec/wms.md 2.2). Owned by wms. */
export const StockItemId = z.uuid().brand<'StockItemId'>();
export type StockItemId = z.infer<typeof StockItemId>;

/** A supplier the group buys from (fnb-pos docs/spec/wms.md 2.3). Owned by wms. */
export const SupplierId = z.uuid().brand<'SupplierId'>();
export type SupplierId = z.infer<typeof SupplierId>;

/** A purchase order: the group's order to one supplier for one stock location (fnb-pos docs/spec/procurement.md 4). Owned by procurement; a supplier delivery in wms names the one it answers. */
export const PurchaseOrderId = z.uuid().brand<'PurchaseOrderId'>();
export type PurchaseOrderId = z.infer<typeof PurchaseOrderId>;

/** A line of a purchase order. Owned by procurement; a supplier delivery's line in wms names the order line it answers. */
export const PurchaseOrderLineId = z.uuid().brand<'PurchaseOrderLineId'>();
export type PurchaseOrderLineId = z.infer<typeof PurchaseOrderLineId>;

/** A supplier's delivery notice: goods on their way against a purchase order (fnb-pos docs/spec/procurement.md 5.3). Owned by procurement; a supplier delivery in wms names the one it answers. */
export const SupplierNoticeId = z.uuid().brand<'SupplierNoticeId'>();
export type SupplierNoticeId = z.infer<typeof SupplierNoticeId>;

/** A person at a supplier who signs in to the supplier portal (fnb-pos docs/spec/procurement.md 7). Owned by procurement; the supplier actor names it. */
export const SupplierContactId = z.uuid().brand<'SupplierContactId'>();
export type SupplierContactId = z.infer<typeof SupplierContactId>;

export const AgentId = z.uuid().brand<'AgentId'>();
export type AgentId = z.infer<typeof AgentId>;

/**
 * A station's series: 1 at its first binding, one more at each binding
 * after (a reset). A reset or replaced kiosk writes a new series, so it never
 * reuses a sequence its earlier life already wrote (fnb-pos
 * station-stream-epoch.md 1.1).
 */
export const Series = z.number().int().positive().brand<'Series'>();
export type Series = z.infer<typeof Series>;
export const FIRST_SERIES = Series.parse(1);

/** One station's stream in one series, written `u1@2`. One spelling: series 1 is `u1@1`, never a bare `u1`. */
export const StationStream = z.string().regex(/^[a-z][a-z0-9-]{0,31}@[1-9][0-9]{0,8}$/).brand<'StationStream'>();
export type StationStream = z.infer<typeof StationStream>;

/** The stream a station writes in one series. */
export function stationStream(station: StationId, series: Series): StationStream {
  return StationStream.parse(`${station}@${String(series)}`);
}

/** The station and the series a station stream names. `@` is in no station id, so the last one splits it. */
export function partsOf(stream: StationStream): { readonly station: StationId; readonly series: Series } {
  const at = stream.lastIndexOf('@');
  return { station: StationId.parse(stream.slice(0, at)), series: Series.parse(Number(stream.slice(at + 1))) };
}

/**
 * Stream id is the group id or one station stream (ADR 0012 D1, amended by
 * fnb-pos station-stream-epoch.md 1.1): `u1@2`, never a bare `u1`. Each
 * station is the sole writer of its own streams; the cloud writes one per group.
 */
export const StreamId = z.union([GroupId, StationStream]);
export type StreamId = z.infer<typeof StreamId>;

/** Per-stream sequence: positive integer, never repeats, never skips. */
export const Sequence = z.number().int().positive().brand<'Sequence'>();
export type Sequence = z.infer<typeof Sequence>;
export const FIRST_SEQUENCE = 1 as Sequence;
export const EMPTY_STREAM_HEAD = 0 as Sequence | 0;

/** An instant as RFC 3339 with offset, as the writer's clock printed it. */
export const Instant = z.iso.datetime({ offset: true }).brand<'Instant'>();
export type Instant = z.infer<typeof Instant>;

/** Id of a personal record (member, buyer capture). UUIDv7 so lists sort by creation. */
export const RecordId = z.string().regex(UUID_V7).brand<'RecordId'>();
export type RecordId = z.infer<typeof RecordId>;

/**
 * The record a command creates takes the command's id (a challenge from
 * `start sign-up`, a member from `join`). Deterministic and pure, so a
 * decider can name a new record without randomness, and a retried command
 * names the same record. A reused command id cannot re-point a record: the
 * executor replays the original events for a command id it has seen.
 */
export function recordIdOf(commandId: CommandId, ordinal = 0): RecordId {
  if (ordinal === 0) return RecordId.parse(commandId);
  const hex = bytesToHex(sha256(utf8ToBytes(`${commandId}:${String(ordinal)}`)));
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return RecordId.parse(`${commandId.slice(0, 14)}7${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`);
}

/**
 * The one id minter the shell injects. Domain never imports it; deciders never
 * call it. Deterministic variant exists so a process manager re-run after a
 * crash issues the same command id and the executor dedupes it.
 */
export interface IdMinter {
  eventId(): EventId;
  commandId(): CommandId;
  /** UUIDv5-style derivation: same (namespace, name) -> same id. */
  derivedCommandId(namespace: string, name: string): CommandId;
}

/**
 * A UUIDv7 from 16 random bytes and a time in ms since the epoch, version and
 * RFC 9562 variant bits set: ids sort by creation (ADR 0012 D1). Pure: each
 * shell's minter (cloud, station) brings its own randomness and clock.
 */
export function uuidV7(random: Uint8Array, ms: number): string {
  const bytes = Uint8Array.from(random.subarray(0, 16));
  let left = ms;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = left % 256;
    left = Math.floor(left / 256);
  }
  return uuidLayout(bytes);
}

/** 16 bytes as a UUID string with the version 7 and RFC 9562 variant bits set. */
export function uuidLayout(bytes: Uint8Array): string {
  const b = Uint8Array.from(bytes);
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const hex = Array.from(b, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
