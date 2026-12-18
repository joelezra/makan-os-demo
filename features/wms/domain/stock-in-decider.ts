import { GROUP_ROW, accept, deciderFor, recordIdOf, refuse, row } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import { NO_ROW, STOCK_COSTING, closedFault, dayFault, itemOf, itemRows, keyedOf, legalEntityFault, locationFault, movementAt, outletOf, placeOf, packOf, present, stationFault, stationRowOf, todayAt, tradingOf, type ItemRow, type Items, type PackGiven } from './movement-decide.ts';
import { gpsFault, gpsReadingRecorded, locationCheckRowOf } from './location-check-decide.ts';
import { TradingMode } from './movement.ts';
import { stockLocations, suppliers } from './setup.ts';
import { nameKey } from './setup.values.ts';
import { stockMonths } from './stock-month.ts';
import { OpeningBalanceRecorded, SupplierDeliveryRecorded, stockOnHand, supplierDocumentKey, supplierDocuments } from './stock-in.ts';

const { on } = deciderFor<typeof declared>();

const HALF_SEN = 50;

type Lot = { readonly stockItemId: string; readonly baseUnits: number; readonly lot: string | null; readonly expiry: string | null };
type PriceGiven = { readonly hundredthsSen: number; readonly per: { readonly pack: string } | { readonly baseUnits: number } };
type DeliveryLine = Lot & { readonly costSen: number; readonly pack: PackGiven; readonly unitPrice: PriceGiven | null; readonly rejected: unknown; readonly documentBaseUnits: number | null };

function itemFault(state: Items, lines: readonly { readonly stockItemId: string }[]) {
  const unknown = lines.find((line) => itemOf(state, line.stockItemId) === undefined);
  if (unknown !== undefined) return refuse('unknown stock item', { stockItemId: unknown.stockItemId });
  const ended = lines.find((line) => itemOf(state, line.stockItemId)?.endedAt !== null);
  if (ended !== undefined) return refuse('stock item ended', { stockItemId: ended.stockItemId });
  return undefined;
}

function packFault(state: Items, lines: readonly { readonly stockItemId: string; readonly pack: PackGiven }[]) {
  const noPack = lines.find((line) => line.pack !== null && packOf(present(itemOf(state, line.stockItemId), line.stockItemId), line.pack.name) === undefined);
  if (noPack?.pack != null) return refuse('unknown pack', { stockItemId: noPack.stockItemId, pack: noPack.pack.name });
  return undefined;
}

function lotFault(state: Items, lines: readonly Lot[]) {
  const kept = (line: Lot) => present(itemOf(state, line.stockItemId), line.stockItemId).lotTracked;
  const missing = lines.find((line) => line.baseUnits > 0 && kept(line) && (line.lot === null || line.expiry === null));
  if (missing !== undefined) return refuse('lot and expiry needed', { stockItemId: missing.stockItemId });
  const stray = lines.find((line) => !kept(line) && (line.lot !== null || line.expiry !== null));
  if (stray !== undefined) return refuse('lot and expiry not kept', { stockItemId: stray.stockItemId });
  return undefined;
}

const priceOf = (item: ItemRow, price: PriceGiven) => {
  if ('baseUnits' in price.per) return { hundredthsSen: price.hundredthsSen, perBaseUnits: price.per.baseUnits, pack: null };
  const pack = packOf(item, price.per.pack);
  return pack === undefined ? undefined : { hundredthsSen: price.hundredthsSen, perBaseUnits: pack.baseUnits, pack: pack.name };
};

const priceMisses = (line: DeliveryLine, price: { readonly hundredthsSen: number; readonly perBaseUnits: number; readonly pack: string | null }) => {
  const packs = price.pack === null || line.pack === null || nameKey(line.pack.name) !== nameKey(price.pack) ? null : line.pack.count;
  const charged = packs === null ? (price.hundredthsSen * line.baseUnits) / price.perBaseUnits : price.hundredthsSen * packs;
  return Math.abs(charged - line.costSen * 100) > HALF_SEN;
};

function deliveryLineFault(state: Items, lines: readonly DeliveryLine[]) {
  const zero = lines.find((line) => (line.baseUnits === 0 && line.rejected === null && line.documentBaseUnits === null) || (line.baseUnits > 0 && line.pack?.count === 0));
  if (zero !== undefined) return refuse('quantity of zero', { stockItemId: zero.stockItemId });
  const nothingIn = lines.find((line) => line.baseUnits === 0 && (line.costSen > 0 || line.pack !== null));
  if (nothingIn !== undefined) return refuse('cost or pack on nothing taken in', { stockItemId: nothingIn.stockItemId });
  const packs = packFault(state, lines);
  if (packs !== undefined) return packs;
  const noPriced = lines.find((line) => line.unitPrice !== null && priceOf(present(itemOf(state, line.stockItemId), line.stockItemId), line.unitPrice) === undefined);
  if (noPriced?.unitPrice != null && 'pack' in noPriced.unitPrice.per) return refuse('unknown pack', { stockItemId: noPriced.stockItemId, pack: noPriced.unitPrice.per.pack });
  const off = lines.find((line) => {
    if (line.unitPrice === null) return false;
    const price = present(priceOf(present(itemOf(state, line.stockItemId), line.stockItemId), line.unitPrice), `price of ${line.stockItemId}`);
    return priceMisses(line, price);
  });
  if (off !== undefined) return refuse('unit price does not match cost', { stockItemId: off.stockItemId });
  return lotFault(state, lines);
}

/**
 * The stock-in handlers (wms.md 3.1, 3.2), each judging its refusals in the
 * order the manifest declares them. A movement is stamped from its location's
 * outlet as it stands: its trading mode, and the legal entity it trades under
 * on the movement's day; the day is the outlet's business day when none is
 * given. A line's pack keeps its base units as they stand today.
 */
export const stockInDecider = {
  'record opening balance': on('record opening balance', {
    load: (command) => ({
      location: row(stockLocations, command.body.stockLocationId),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      market: row(market, GROUP_ROW),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    thenLoad: (state) => outletOf(state.location),
    decide(state, command) {
      const { body } = command;
      const places = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      if (state.held?.openingBalance != null) return refuse('opening balance already recorded', { day: state.held.openingBalance.day });
      if (state.held !== undefined && state.held.movements > 0) return refuse('stock already moved');
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      if (day > today) return refuse('day in the future', { day });
      const closed = closedFault(day, state.months);
      if (closed !== undefined) return closed;
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const items = itemFault(state, body.lines);
      if (items !== undefined) return items;
      const zero = body.lines.find((line) => line.baseUnits === 0 || line.pack?.count === 0);
      if (zero !== undefined) return refuse('quantity of zero', { stockItemId: zero.stockItemId });
      const packs = packFault(state, body.lines);
      if (packs !== undefined) return packs;
      const lots = lotFault(state, body.lines);
      if (lots !== undefined) return lots;
      const lines = body.lines.map((line, index) => {
        const item = present(itemOf(state, line.stockItemId), line.stockItemId);
        return { lineNumber: index + 1, stockItemId: line.stockItemId, baseUnits: line.baseUnits, baseUnit: item.baseUnit, costSen: line.costSen, keyed: keyedOf(item, line.pack), lot: line.lot, expiry: line.expiry };
      });
      return accept([OpeningBalanceRecorded.emit({ ...movementAt(place, recordIdOf(command.commandId), day, body.proof), lines }, STOCK_COSTING)]);
    },
  }),

  'record supplier delivery': on('record supplier delivery', {
    load: (command) => ({
      ...locationCheckRowOf(),
      station: stationRowOf(command.actor),
      location: row(stockLocations, command.body.stockLocationId),
      supplier: row(suppliers, command.body.supplierId),
      held: row(stockOnHand, command.body.stockLocationId),
      months: row(stockMonths, command.body.stockLocationId),
      market: row(market, GROUP_ROW),
      ...itemRows(command.body.lines.map((line) => line.stockItemId)),
    }),
    thenLoad: (state) => outletOf(state.location),
    lastLoad: (state, command) => {
      const { supplierId, documentKind, documentNumber } = command.body;
      const trading = state.location === undefined ? TradingMode.enum.live : tradingOf(state.location, state.outlet);
      return { document: row(supplierDocuments, documentKind === null || documentNumber === null ? NO_ROW : supplierDocumentKey(trading, supplierId, documentKind, documentNumber)) };
    },
    decide(state, command) {
      const { body } = command;
      const away = stationFault(command.actor, state.station, body.stockLocationId);
      if (away !== undefined) return away;
      const places = locationFault([{ stockLocationId: body.stockLocationId, held: state.location }]);
      if (places !== undefined) return places;
      const gps = gpsFault(command.actor, state.locationCheck, present(state.location, `stock location ${body.stockLocationId}`), body.gpsReading, command.issuedAt);
      if (gps !== undefined) return gps;
      if (state.supplier === undefined) return refuse('unknown supplier', { supplierId: body.supplierId });
      if (state.supplier.endedAt !== null) return refuse('supplier ended', { supplierId: body.supplierId });
      if (body.documentKind === null || body.documentNumber === null) return refuse('supplier document needed');
      if (state.document !== undefined) return refuse('document number already recorded', { documentNumber: body.documentNumber });
      const location = present(state.location, `stock location ${body.stockLocationId}`);
      const place = placeOf(location, state.outlet);
      const today = todayAt(place, state.market?.market, command.issuedAt);
      const day = body.day ?? today;
      const days = dayFault(day, today, state.held, state.months);
      if (days !== undefined) return days;
      const owner = legalEntityFault(place, day);
      if (owner !== undefined) return owner;
      const items = itemFault(state, body.lines);
      if (items !== undefined) return items;
      const faults = deliveryLineFault(state, body.lines);
      if (faults !== undefined) return faults;
      const lines = body.lines.map((line, index) => {
        const item = present(itemOf(state, line.stockItemId), line.stockItemId);
        return {
          lineNumber: index + 1,
          stockItemId: line.stockItemId,
          baseUnits: line.baseUnits,
          baseUnit: item.baseUnit,
          costSen: line.costSen,
          keyed: keyedOf(item, line.pack),
          supplierItemCode: line.supplierItemCode,
          documentBaseUnits: line.documentBaseUnits,
          lot: line.lot,
          expiry: line.expiry,
          rejected: line.rejected,
          unitPrice: line.unitPrice === null ? null : (priceOf(item, line.unitPrice) ?? null),
          taxSen: line.taxSen,
          taxType: line.taxType,
          classification: line.classification,
          purchaseOrderLineId: line.purchaseOrderLineId,
        };
      });
      return accept([
        SupplierDeliveryRecorded.emit(
          {
            ...movementAt(place, recordIdOf(command.commandId), day, body.proof),
            supplierId: body.supplierId,
            documentKind: body.documentKind,
            documentNumber: body.documentNumber,
            documentDate: body.documentDate,
            documentTotalSen: body.documentTotalSen,
            quantitiesFrom: body.quantitiesFrom,
            purchaseOrderId: body.purchaseOrderId,
            supplierNoticeId: null,
            lines,
          },
          STOCK_COSTING,
        ),
        ...gpsReadingRecorded(command.actor, state.locationCheck, location, body.gpsReading, recordIdOf(command.commandId), command.issuedAt),
      ]);
    },
  }),
};
