import type { z } from 'zod';
import { businessDayAt, marketAt, refuse, row, type Actor, type Instant, type MoneyRulesVersion, type ProjectionRowEntry, type RowOf } from '@makan/contracts';
import { outlets, stations, type OutletRow, type StationRow } from '../../organisation/domain/index.ts';
import { CalendarDate, StockMovementId, TradingMode, type Proof as ProofKept } from './movement.ts';
import { stockItems, type stockLocations } from './setup.ts';
import { nameKey } from './setup.values.ts';
import type { stockOnHand } from './stock-in.ts';
import type { stockMonths } from './stock-month.ts';
import { monthOf } from './stock-month.values.ts';

/** The money-rules version a stock movement is costed under (ADR 0005 A.3): WMS's own, since it never imports POS's money engine (F18). Version 1: whole-sen line totals, weighted average cost, half up. */
export const STOCK_COSTING = { moneyRulesVersion: 1 as MoneyRulesVersion };

/** A key no row has, to load nothing when a command names nothing. */
export const NO_ROW = '';

export type Day = ReturnType<typeof CalendarDate.parse>;
export type ItemRow = RowOf<typeof stockItems>;
export type LocationRow = RowOf<typeof stockLocations>;
export type Items = { readonly [K in `item ${string}`]: ItemRow | undefined };
export type GroupMarket = Parameters<typeof marketAt>[1];
export type PackGiven = { readonly name: string; readonly count: number } | null;
export type LineGiven = { readonly stockItemId: string; readonly baseUnits: number; readonly pack: PackGiven };
type Proof = z.infer<typeof ProofKept>;

/** Load the rows of the stock items a command names, each under its own key. */
export const itemRows = (stockItemIds: readonly string[]) => Object.fromEntries(stockItemIds.map((stockItemId) => [`item ${stockItemId}`, row(stockItems, stockItemId)])) as Record<`item ${string}`, ProjectionRowEntry<typeof stockItems>>;

/** The stock item a command names, as loaded by itemRows. */
export const itemOf = (state: Items, stockItemId: string): ItemRow | undefined => state[`item ${stockItemId}`];

/** Load the outlet a stock location is at; none for a warehouse. */
export const outletOf = (location: LocationRow | undefined) => ({ outlet: row(outlets, location?.place.kind === 'outlet' ? location.place.outletId : NO_ROW) });

/** A stock location with its outlet as it stands, or none at a warehouse: what a movement is stamped from. */
export type Place = { readonly location: LocationRow; readonly outlet: OutletRow | null };

/** The place of a loaded stock location; throws when an outlet's location has no outlet row, which is a bug. */
export const placeOf = (location: LocationRow, outlet: OutletRow | undefined): Place =>
  location.place.kind === 'warehouse' ? { location, outlet: null } : { location, outlet: present(outlet, `outlet ${location.place.outletId}`) };

/** Whether a stock location is live or a test one: its outlet's trading mode, or a warehouse's own mark. */
export const tradingOf = (location: LocationRow, outlet: OutletRow | null | undefined) =>
  (location.place.kind === 'warehouse' ? location.place.trading : outlet?.trading) ?? TradingMode.enum.live;

/** A row the decider already knows is there; throws if not, which is a bug. */
export const present = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`wms: ${what} not found`);
  return value;
};

/** An item's pack by name, case and spacing aside. */
export const packOf = (item: ItemRow, name: string) => item.packSizes.find((pack) => nameKey(pack.name) === nameKey(name));

/** The pack a line was keyed in, as kept: its name, base units as they stand today and count. */
export const keyedOf = (item: ItemRow, pack: PackGiven) => {
  if (pack === null) return null;
  const size = present(packOf(item, pack.name), `pack ${pack.name} of ${item.stockItemId}`);
  return { pack: size.name, perPack: size.baseUnits, count: pack.count };
};

/** Today at a place: the outlet's business day, or the market's plain calendar date at a warehouse. */
export const todayAt = (place: Place, groupMarket: GroupMarket, at: Instant): Day => {
  const local = marketAt(place.outlet ?? undefined, groupMarket);
  return CalendarDate.parse(businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: place.outlet?.reportingHour ?? 0 }).date);
};

/** The legal entity that owns a place's stock on a day: a warehouse's own, or the one its outlet trades under; throws when there is none, which legalEntityFault refuses first. */
export const legalEntityIdOn = (place: Place, day: string) => {
  if (place.location.place.kind === 'warehouse') return place.location.place.legalEntityId;
  const outlet = present(place.outlet ?? undefined, `outlet of ${place.location.stockLocationId}`);
  const tradesUnder = (outlet.legalEntity?.versions ?? []).filter((version) => version.from <= day).at(-1);
  if (tradesUnder === undefined) throw new Error(`wms: outlet ${outlet.outletId} trades under no legal entity on ${day}`);
  return tradesUnder.legalEntityId;
};

/** The fields every movement states, stamped from its place on its day. */
export const movementAt = (place: Place, movementId: string, day: Day, proof: Proof) => ({
  movementId: StockMovementId.parse(movementId),
  stockLocationId: place.location.stockLocationId,
  outletId: place.outlet?.outletId ?? null,
  trading: tradingOf(place.location, place.outlet),
  legalEntityId: legalEntityIdOn(place, day),
  day,
  proof,
  suggestionId: null,
  receivedAt: null,
});

/** Refuses a movement at an outlet that trades under no legal entity on its day: the stock would have no owner. */
export function legalEntityFault(place: Place, day: Day) {
  if (place.outlet === null || (place.outlet.legalEntity?.versions ?? []).some((version) => String(version.from) <= String(day))) return undefined;
  return refuse('no legal entity', { outletId: place.outlet.outletId, day });
}

/** The station row a stock station's command loads, by its own id: none for staff or the system. */
export const stationRowOf = (actor: Actor) => row(stations, actor.kind === 'device' ? actor.stationId : NO_ROW);

/** A stock station records only at the stock location it is bound to: any other place is `another stock location`. */
export function stationFault(actor: Actor, station: StationRow | undefined, stockLocationId: string) {
  if (actor.kind !== 'device' || station?.stockLocationId === stockLocationId) return undefined;
  return refuse('another stock location', { stockLocationId });
}

/** Refuses a stock location the group does not have or has ended. */
export function locationFault(given: readonly { readonly stockLocationId: string; readonly held: LocationRow | undefined }[]) {
  const unknown = given.find((location) => location.held === undefined);
  if (unknown !== undefined) return refuse('unknown stock location', { stockLocationId: unknown.stockLocationId });
  const ended = given.find((location) => location.held?.endedAt !== null);
  if (ended !== undefined) return refuse('stock location ended', { stockLocationId: ended.stockLocationId });
  return undefined;
}

/** Refuses a day in the future, one before the location's opening balance, or one in a stock month closed there. */
export function dayFault(day: Day, today: Day, held: RowOf<typeof stockOnHand> | undefined, months: RowOf<typeof stockMonths> | undefined) {
  if (day > today) return refuse('day in the future', { day });
  const opened = held?.openingBalance?.day;
  if (opened !== undefined && day < opened) return refuse('day before opening balance', { day, openingBalanceDay: opened });
  return closedFault(day, months);
}

/** Refuses a day in a stock month closed at the location (wms.period-lock): a correction lands in the open month. */
export function closedFault(day: Day, months: RowOf<typeof stockMonths> | undefined) {
  const closedThrough = months?.closedThrough ?? null;
  if (closedThrough !== null && monthOf(day) <= closedThrough) return refuse('stock month closed', { day, closedThrough });
  return undefined;
}

/** Refuses a line naming an unknown or ended item, a quantity of zero or a pack the item does not have. */
export function lineFault(state: Items, lines: readonly LineGiven[]) {
  const unknown = lines.find((line) => itemOf(state, line.stockItemId) === undefined);
  if (unknown !== undefined) return refuse('unknown stock item', { stockItemId: unknown.stockItemId });
  const ended = lines.find((line) => itemOf(state, line.stockItemId)?.endedAt !== null);
  if (ended !== undefined) return refuse('stock item ended', { stockItemId: ended.stockItemId });
  const zero = lines.find((line) => line.baseUnits === 0 || line.pack?.count === 0);
  if (zero !== undefined) return refuse('quantity of zero', { stockItemId: zero.stockItemId });
  const noPack = lines.find((line) => line.pack !== null && packOf(present(itemOf(state, line.stockItemId), line.stockItemId), line.pack.name) === undefined);
  if (noPack?.pack != null) return refuse('unknown pack', { stockItemId: noPack.stockItemId, pack: noPack.pack.name });
  return undefined;
}
