import { z } from 'zod';
import { Instant, LegalEntityId, StockLocationId, StockMonth, defineDownload, defineProjection } from '@makan/contracts';
import { importSheets, ledger, type Posting, type PostingBatch } from '../../../seams/ledger/port/index.ts';
import { ledgerAccounts } from './accounts.ts';
import { CalendarDate, StockMovementId, TradingMode } from './movement.ts';
import { StockItemId, SupplierId, stockItems, stockLocations, suppliers } from './setup.ts';
import { DocumentNumber, OpeningBalanceRecorded, SupplierDeliveryRecorded } from './stock-in.ts';
import { CountFinished } from './count.ts';
import { CorrectableKind, StockMovementCorrected, correctionSign } from './correction.ts';
import { OutletSalesRecorded } from './sales.ts';
import { StockMonthClosed } from './stock-month.ts';
import { lastDayOf, monthOf } from './stock-month.values.ts';
import { TransferDifferenceOutcome, TransferDifferenceResolved, TransferReceived, TransferSent, TransferWithdrawn } from './transfer.ts';
import { STOCK_CHANGES } from './transfer.values.ts';
import { WasteReasonKey, WasteRecorded } from './waste.ts';

const Sen = z.number().int();

const PackDelivery = z.object({ movementId: StockMovementId, supplierId: SupplierId, documentNumber: DocumentNumber.nullable(), day: CalendarDate, costSen: Sen.min(0) });

const PackTransfer = z.object({ movementId: StockMovementId, kind: z.enum(['transfer sent', 'transfer withdrawn', 'transfer received']), costSen: Sen });

const PackWaste = z.object({ movementId: StockMovementId, reason: WasteReasonKey, costSen: Sen.min(0) });

const PackOutletSales = z.object({ movementId: StockMovementId, day: CalendarDate, costSen: Sen });

const PackCorrection = z.object({ movementId: StockMovementId, day: CalendarDate, correctsMovementId: StockMovementId, correctsMovementKind: CorrectableKind, changeSen: Sen });

const PackCount = z.object({ movementId: StockMovementId, day: CalendarDate, differenceSen: Sen });

const PackDifference = z.object({ movementId: StockMovementId, outcome: TransferDifferenceOutcome, stockChange: z.enum(STOCK_CHANGES), differenceSen: Sen.min(0) });

const PackClosed = z.object({
  closedAt: Instant,
  legalEntityId: LegalEntityId,
  trading: TradingMode,
  closingValueSen: Sen,
  inTransitValueSen: Sen.min(0),
  belowZero: z.array(z.object({ stockItemId: StockItemId, baseUnits: Sen.max(-1) })),
});

const PackRow = z.object({
  stockLocationId: StockLocationId,
  month: StockMonth,
  openingValueSen: Sen.nullable(),
  deliveries: z.array(PackDelivery),
  transfers: z.array(PackTransfer),
  waste: z.array(PackWaste),
  transferDifferences: z.array(PackDifference),
  outletSales: z.array(PackOutletSales),
  counts: z.array(PackCount),
  corrections: z.array(PackCorrection),
  closed: PackClosed.nullable(),
});

type PackRowOf = z.infer<typeof PackRow>;

const sumCost = (lines: readonly { readonly costSen: number }[]) => lines.reduce((sum, line) => sum + line.costSen, 0);

const differenceMoved = (difference: { readonly stockChange: string; readonly differenceSen: number }) => (difference.stockChange === 'up' ? difference.differenceSen : difference.stockChange === 'down' ? -difference.differenceSen : 0);

const movedSenOf = (row: { readonly deliveries: readonly { readonly costSen: number }[]; readonly transfers: readonly { readonly costSen: number }[]; readonly waste: readonly { readonly costSen: number }[]; readonly outletSales: readonly { readonly costSen: number }[]; readonly counts: readonly { readonly differenceSen: number }[]; readonly corrections: readonly { readonly changeSen: number }[]; readonly transferDifferences: readonly { readonly stockChange: string; readonly differenceSen: number }[] }): number =>
  sumCost(row.deliveries) + sumCost(row.transfers) - sumCost(row.waste) - sumCost(row.outletSales) + row.counts.reduce((sum, count) => sum + count.differenceSen, 0) + row.corrections.reduce((sum, correction) => sum + correction.changeSen, 0) + row.transferDifferences.reduce((sum, difference) => sum + differenceMoved(difference), 0);

const replaced = <T extends { readonly movementId: string }>(held: readonly T[], added: T): T[] => [...held.filter((one) => one.movementId !== added.movementId), added];

const monthEndPacks = defineProjection({
  name: 'month-end-packs',
  staffReads: { 'operations-manager': 'all' },
  intent:
    "Each stock location's stock month as its month-end pack posts it: its value at the start (the opening balance's in the location's first stock month; on closing, the closing value less the month's movements), each supplier delivery's cost before tax with its supplier, document and day, each transfer's cost in or out, each waste with its reason and cost, each resolved transfer difference with its outcome and value, each day of outlet sales with the stock it used at cost (less any given back by a record it replaces), each finished count with its differences' value up or down, and once the month is closed, its legal entity, closing stock value, stock in transit and the items below zero.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, TransferDifferenceResolved, OutletSalesRecorded, CountFinished, StockMovementCorrected, StockMonthClosed],
  row: PackRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), month: StockMonth.optional() }),
  keyOf: (event) => `${event.payload.stockLocationId}:${event.kind === 'stock month closed' ? event.payload.month : monthOf(event.payload.day)}`,
  apply: (row, event): PackRowOf => {
    const month = StockMonth.parse(event.kind === 'stock month closed' ? event.payload.month : monthOf(event.payload.day));
    const held: PackRowOf = row ?? { stockLocationId: event.payload.stockLocationId, month, openingValueSen: null, deliveries: [], transfers: [], waste: [], transferDifferences: [], outletSales: [], counts: [], corrections: [], closed: null };
    if (held.closed !== null) return held;
    switch (event.kind) {
      case 'stock month closed': {
        const { legalEntityId, trading, valueSen, inTransitValueSen, closingStock } = event.payload;
        const belowZero = closingStock.filter((line) => line.baseUnits < 0).map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits }));
        return { ...held, openingValueSen: valueSen - movedSenOf(held), closed: { closedAt: event.eventTime, legalEntityId, trading, closingValueSen: valueSen, inTransitValueSen, belowZero } };
      }
      case 'opening balance recorded':
        return { ...held, openingValueSen: sumCost(event.payload.lines) };
      case 'supplier delivery recorded': {
        const { movementId, supplierId, documentNumber, day, lines } = event.payload;
        return { ...held, deliveries: replaced(held.deliveries, { movementId, supplierId, documentNumber, day, costSen: sumCost(lines) }) };
      }
      case 'transfer sent':
        return { ...held, transfers: replaced(held.transfers, { movementId: event.payload.movementId, kind: event.kind, costSen: -sumCost(event.payload.lines) }) };
      case 'transfer withdrawn':
        return { ...held, transfers: replaced(held.transfers, { movementId: event.payload.movementId, kind: event.kind, costSen: sumCost(event.payload.lines) }) };
      case 'waste recorded':
        return { ...held, waste: replaced(held.waste, { movementId: event.payload.movementId, reason: event.payload.reason, costSen: sumCost(event.payload.lines) }) };
      case 'transfer difference resolved': {
        const { movementId, outcome, stockChange, differenceSen } = event.payload;
        return { ...held, transferDifferences: replaced(held.transferDifferences, { movementId, outcome, stockChange, differenceSen }) };
      }
      case 'count finished': {
        const { movementId, day, lines } = event.payload;
        return { ...held, counts: replaced(held.counts, { movementId, day, differenceSen: lines.reduce((sum, line) => sum + Math.sign(line.differenceBaseUnits) * line.differenceSen, 0) }) };
      }
      case 'outlet sales recorded': {
        const { movementId, day, lines, givenBack } = event.payload;
        return { ...held, outletSales: replaced(held.outletSales, { movementId, day, costSen: sumCost(lines) - sumCost(givenBack) }) };
      }
      case 'stock movement corrected': {
        const { movementId, day, correctsMovementId, correctsMovementKind, lines } = event.payload;
        const changeSen = correctionSign(correctsMovementKind) * lines.filter((line) => line.stockChange !== 'none').reduce((sum, line) => sum + line.changeSen, 0);
        const delivery = held.deliveries.find((one) => one.movementId === correctsMovementId);
        if (correctsMovementKind === 'supplier delivery' && delivery !== undefined) return { ...held, deliveries: replaced(held.deliveries, { ...delivery, costSen: delivery.costSen + changeSen }) };
        const waste = held.waste.find((one) => one.movementId === correctsMovementId);
        if (correctsMovementKind === 'waste' && waste !== undefined) return { ...held, waste: replaced(held.waste, { ...waste, costSen: waste.costSen - changeSen }) };
        if (correctsMovementKind === 'opening balance' && held.openingValueSen !== null) return { ...held, openingValueSen: held.openingValueSen + changeSen };
        return { ...held, corrections: replaced(held.corrections, { movementId, day, correctsMovementId, correctsMovementKind, changeSen }) };
      }
      case 'transfer received': {
        const costSen = sumCost(event.payload.lines.map((line) => ({ costSen: line.costSen })));
        return { ...held, transfers: replaced(held.transfers, { movementId: event.payload.movementId, kind: event.kind, costSen }) };
      }
    }
  },
});

export const monthEndPackProjections = [monthEndPacks] as const;

const MONTH_END_PACK_REFUSALS = ['stock month open', 'no ledger accounts', 'supplier has no AutoCount source id'] as const;

const docMonth = (month: string) => month.replace('-', '');

/**
 * The month-end pack of one closed stock month at one stock location, as
 * AutoCount's Excel import (wms.md 7.8, autocount.md A11, A11a): one purchase
 * invoice per supplier that delivered in the month, a line per delivery at
 * its cost before tax, the supplier credited under its AutoCount source id;
 * and one journal entry moving the stock account by the month's net stock
 * movement at cost (deliveries, transfers, waste, stock used by outlet sales,
 * stock count differences and resolved transfer differences), with waste and stock lost in transit on their own accounts and
 * purchases taking the rest. The value at the start is not posted: it is the
 * stock the books already hold.
 * A summary sheet first states the location, the closed stock month, when it
 * closed and when the file was made, the closing stock, the stock in transit
 * at close (not posted) and each item below zero.
 *
 * Every amount is the frozen row's; `read` gives only codes and names. A code
 * the pack needs and does not have refuses the file, never a blank cell.
 * Document numbers are WMS, the location's first eight id characters, the
 * month and P01... (by supplier code) or J: the same on every render, so a
 * repeat import is found (A8).
 */
export const monthEndPack = defineDownload({
  name: 'month-end-pack',
  intent: "A closed stock month's month-end pack for a stock location, as AutoCount's Excel import: a purchase invoice per supplier and the stock journal, with a summary of the month.",
  projection: monthEndPacks,
  seam: ledger,
  refuses: MONTH_END_PACK_REFUSALS,
  async render(row, { adapter, read, madeAt }) {
    const { stockLocationId, month, closed } = row;
    if (closed === null) return { refused: 'stock month open', detail: { stockLocationId, month } };
    const codes = await read(ledgerAccounts, closed.legalEntityId);
    if (codes === undefined) return { refused: 'no ledger accounts', detail: { legalEntityId: closed.legalEntityId } };
    const supplierIds = [...new Set(row.deliveries.filter((delivery) => delivery.costSen > 0).map((delivery) => delivery.supplierId))];
    const named = await Promise.all(supplierIds.map(async (supplierId) => ({ supplierId, supplier: await read(suppliers, supplierId) })));
    const missing = named.filter(({ supplier }) => supplier?.sourceIds.autocount === undefined);
    if (missing.length > 0) {
      const listed = missing.map(({ supplierId, supplier }) => (supplier === undefined ? supplierId : `${supplierId} (${supplier.code}, ${supplier.name})`)).join('; ');
      return { refused: 'supplier has no AutoCount source id', detail: { suppliers: missing.length, missing: listed } };
    }
    const location = await read(stockLocations, stockLocationId);
    const locationName = location?.name ?? stockLocationId;
    const date = lastDayOf(month);
    const prefix = `WMS-${stockLocationId.slice(-8).toUpperCase()}-${docMonth(month)}`;
    const invoices: Posting[] = named
      .flatMap(({ supplierId, supplier }) => (supplier === undefined || supplier.sourceIds.autocount === undefined ? [] : [{ supplierId, supplier, creditor: supplier.sourceIds.autocount }]))
      .sort((a, b) => (a.supplier.code < b.supplier.code ? -1 : a.supplier.code > b.supplier.code ? 1 : 0))
      .map(({ supplierId, supplier, creditor }, at) => {
        const delivered = row.deliveries.filter((delivery) => delivery.supplierId === supplierId && delivery.costSen > 0).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
        const totalSen = sumCost(delivered);
        return {
          kind: 'purchase invoice' as const,
          documentNumber: `${prefix}-P${String(at + 1).padStart(2, '0')}`,
          date,
          description: `Purchases from ${supplier.name}, ${month}, ${locationName}`,
          creditorCode: creditor,
          lines: [
            ...delivered.map((delivery) => ({ accountCode: codes.accounts.purchases, taxCode: null, description: `${delivery.documentNumber ?? 'No document'}, ${delivery.day}`, debitSen: delivery.costSen, creditSen: 0 })),
            { accountCode: creditor, taxCode: null, description: supplier.name, debitSen: 0, creditSen: totalSen },
          ],
        };
      });
    const movedSen = movedSenOf(row);
    const wasteSen = sumCost(row.waste) - row.corrections.filter((correction) => correction.correctsMovementKind === 'waste').reduce((sum, correction) => sum + correction.changeSen, 0);
    const lostSen = sumCost(row.transferDifferences.filter((difference) => difference.outcome === 'lost in transit').map((difference) => ({ costSen: difference.differenceSen })));
    const purchasesSen = -(movedSen + wasteSen + lostSen);
    const journalLines = [
      { accountCode: codes.accounts.stock, description: 'Stock', sen: movedSen },
      { accountCode: codes.accounts.waste, description: 'Waste', sen: wasteSen },
      { accountCode: codes.accounts.lostInTransit, description: 'Stock lost in transit', sen: lostSen },
      { accountCode: codes.accounts.purchases, description: 'Purchases', sen: purchasesSen },
    ]
      .filter((line) => line.sen !== 0)
      .map((line) => ({ accountCode: line.accountCode, taxCode: null, description: line.description, debitSen: Math.max(line.sen, 0), creditSen: Math.max(-line.sen, 0) }));
    const journal: Posting[] =
      journalLines.length === 0
        ? []
        : [{ kind: 'journal entry', documentNumber: `${prefix}-J`, date, description: `Stock movement, ${month}, ${locationName}`, creditorCode: null, lines: journalLines }];
    const batch: PostingBatch = { name: `${locationName} ${month} month-end pack`, book: closed.trading === 'test' ? 'test' : 'live', postings: [...invoices, ...journal] };
    const delivery = await adapter.deliver(batch, `${stockLocationId}:${month}`);
    if (delivery.status === 'not delivered') return { unavailable: delivery.reason };
    const items = await Promise.all(closed.belowZero.map(async (line) => ({ line, item: await read(stockItems, line.stockItemId) })));
    const summary = {
      name: 'Summary',
      rows: [
        ['Month-end pack', locationName],
        ['Stock month', month],
        ['Closed at', closed.closedAt],
        ['Made at', madeAt],
        ['Legal entity', closed.legalEntityId],
        ['Book', batch.book],
        ['Value at the start (not posted)', row.openingValueSen === null ? null : { sen: row.openingValueSen }],
        ['Supplier deliveries', { sen: sumCost(row.deliveries) }],
        ['Transfers in and out', { sen: sumCost(row.transfers) }],
        ['Waste', { sen: wasteSen }],
        ['Stock used by sales', { sen: sumCost(row.outletSales) }],
        ['Stock count differences', { sen: row.counts.reduce((sum, count) => sum + count.differenceSen, 0) }],
        ['Corrections of earlier stock months', { sen: row.corrections.reduce((sum, correction) => sum + correction.changeSen, 0) }],
        ['Stock lost in transit', { sen: lostSen }],
        ['Stock movement posted', { sen: movedSen }],
        ['Closing stock', { sen: closed.closingValueSen }],
        ['Stock in transit at close (not posted)', { sen: closed.inTransitValueSen }],
        ['Items below zero at close', closed.belowZero.length],
        ...items.map(({ line, item }) => [item?.code ?? line.stockItemId, item?.name ?? '', line.baseUnits]),
      ],
    };
    return { fileName: `${prefix}-month-end-pack.xlsx`, sheets: [summary, ...importSheets(batch)] };
  },
});
