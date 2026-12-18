import { describe, expect, it } from 'vitest';
import { declared } from '../manifest.ts';
import { ReceivedLine, TransferSent, TransferReceived, TransferWithdrawn, outletOrders, stockInTransit, transfers } from '../transfer.ts';

const command = (kind: keyof typeof declared.commands) => declared.commands[kind].command.schema;
const id = (n: number) => `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;

const order = { stockLocationId: id(1), fromStockLocationId: id(2), lines: [{ stockItemId: id(3), baseUnits: 10_000 }] };
const sent = { stockLocationId: id(2), toStockLocationId: id(1), lines: [{ stockItemId: id(3), baseUnits: 10_000 }] };
const receipt = { stockLocationId: id(1), transferId: id(4), lines: [{ lineNumber: 1, baseUnits: 9_500 }] };

const stamp = (stockLocationId: string) => ({ movementId: id(5), stockLocationId, outletId: id(6), trading: 'live', legalEntityId: id(7), day: '2027-01-13', proof: [], suggestionId: null, receivedAt: null });
const sentLine = (lineNumber: number, extra: object = {}) => ({ lineNumber, stockItemId: id(3), baseUnits: 10_000, baseUnit: 'gram', costSen: 30_500, keyed: null, outletOrderLineNumber: null, ...extra });
const sentPayload = (lines: readonly object[], extra: object = {}) => ({ ...stamp(id(2)), transferId: id(4), toStockLocationId: id(1), outletOrderId: null, lines, ...extra });
const receivedLine = (baseUnitsReceived: number, costSen: number, extra: object = {}) => ({
  lineNumber: 1,
  stockItemId: id(3),
  baseUnit: 'gram',
  baseUnitsSent: 10_000,
  costSenSent: 30_500,
  baseUnitsReceived,
  costSen,
  keyed: null,
  discrepancyBaseUnits: baseUnitsReceived === 10_000 ? null : baseUnitsReceived - 10_000,
  ...extra,
});
const keeps = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: object) => schema.safeParse(value).success;

describe('wms transfer schemas (shape)', () => {
  it('an outlet order names the outlet location ordering and the location it orders from, with at least one line; a quantity of zero passes so the decider refuses it in plain words', () => {
    expect(command('place outlet order').parse(order)).toMatchObject({ lines: [{ pack: null }] });
    expect(command('place outlet order').safeParse({ ...order, lines: [{ stockItemId: id(3), baseUnits: 0 }] }).success).toBe(true);
    expect(command('place outlet order').safeParse({ ...order, lines: [] }).success).toBe(false);
    expect(command('place outlet order').safeParse({ ...order, fromStockLocationId: undefined }).success).toBe(false);
    expect(command('place outlet order').safeParse({ ...order, lines: [{ stockItemId: id(3), baseUnits: 1.5 }] }).success).toBe(false);
  });

  it('a withdrawal takes a reason: trimmed, not empty, no hidden characters, at most 200 characters', () => {
    expect(command('withdraw outlet order').parse({ outletOrderId: id(8), reason: '  Ordered twice ' })).toEqual({ outletOrderId: id(8), reason: 'Ordered twice' });
    expect(command('withdraw transfer').safeParse({ transferId: id(4), reason: ' ' }).success).toBe(false);
    expect(command('withdraw transfer').safeParse({ transferId: id(4) }).success).toBe(false);
    expect(command('withdraw transfer').safeParse({ transferId: id(4), reason: 'Sent​ in error' }).success).toBe(false);
    expect(command('withdraw transfer').safeParse({ transferId: id(4), reason: 'x'.repeat(201) }).success).toBe(false);
  });

  it('a transfer may answer no outlet order; a line answering an order line comes with its order', () => {
    expect(command('send transfer').parse(sent)).toMatchObject({ outletOrderId: null, proof: [], lines: [{ pack: null, outletOrderLineNumber: null }] });
    expect(command('send transfer').safeParse({ ...sent, lines: [{ stockItemId: id(3), baseUnits: 10_000, outletOrderLineNumber: 1 }] }).success).toBe(false);
    expect(command('send transfer').safeParse({ ...sent, outletOrderId: id(8), lines: [{ stockItemId: id(3), baseUnits: 10_000, outletOrderLineNumber: 1 }] }).success).toBe(true);
    expect(command('send transfer').safeParse({ ...sent, lines: [{ stockItemId: id(3), baseUnits: 0 }] }).success).toBe(true);
  });

  it('a transfer is sent without a cost: the cost it leaves with is the decider\'s, at the weighted average', () => {
    expect(command('send transfer').parse({ ...sent, lines: [{ stockItemId: id(3), baseUnits: 10_000, costSen: 1 }] })).not.toHaveProperty('lines.0.costSen');
  });

  it('a receipt keys each line of the transfer once, by its number; zero received is a line that never came', () => {
    expect(command('receive transfer').safeParse(receipt).success).toBe(true);
    expect(command('receive transfer').safeParse({ ...receipt, lines: [{ lineNumber: 1, baseUnits: 0 }] }).success).toBe(true);
    expect(command('receive transfer').safeParse({ ...receipt, lines: [{ lineNumber: 1, baseUnits: 9_500 }, { lineNumber: 1, baseUnits: 500 }] }).success).toBe(false);
    expect(command('receive transfer').safeParse({ ...receipt, lines: [{ lineNumber: 0, baseUnits: 9_500 }] }).success).toBe(false);
  });

  it('a kept transfer goes to another location, its lines numbered from 1, each keeping the cost it left with and the order line it answers', () => {
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1), sentLine(2)]))).toBe(true);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(2)]))).toBe(false);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1)], { toStockLocationId: id(2) }))).toBe(false);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1, { outletOrderLineNumber: 1 })]))).toBe(false);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1, { outletOrderLineNumber: 1 })], { outletOrderId: id(8) }))).toBe(true);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1, { baseUnits: 0 })]))).toBe(false);
    expect(keeps(TransferSent.payload, sentPayload([sentLine(1, { costSen: undefined })]))).toBe(false);
  });

  it('a kept withdrawal keeps its reason and the lines as they left, to come back at that cost', () => {
    const back = { ...sentPayload([sentLine(1)]), reason: 'Sent in error' };
    expect(keeps(TransferWithdrawn.payload, back)).toBe(true);
    expect(keeps(TransferWithdrawn.payload, { ...back, reason: undefined })).toBe(false);
    expect(keeps(TransferWithdrawn.payload, { ...back, lines: [] })).toBe(false);
  });

  it('a kept received line keeps sent beside received, and names the difference; none when they agree', () => {
    expect(keeps(ReceivedLine, receivedLine(10_000, 30_500))).toBe(true);
    expect(keeps(ReceivedLine, receivedLine(9_500, 28_975))).toBe(true);
    expect(keeps(ReceivedLine, receivedLine(9_500, 28_975, { discrepancyBaseUnits: null }))).toBe(false);
    expect(keeps(ReceivedLine, receivedLine(9_500, 28_975, { discrepancyBaseUnits: 500 }))).toBe(false);
    expect(keeps(ReceivedLine, receivedLine(10_000, 30_500, { discrepancyBaseUnits: 0 }))).toBe(false);
  });

  it('what joins the receiver costs at most what was sent: all of it when all came or more, nothing when none came', () => {
    expect(keeps(ReceivedLine, receivedLine(10_500, 30_500))).toBe(true);
    expect(keeps(ReceivedLine, receivedLine(10_500, 32_025))).toBe(false);
    expect(keeps(ReceivedLine, receivedLine(10_000, 30_000))).toBe(false);
    expect(keeps(ReceivedLine, receivedLine(0, 0))).toBe(true);
    expect(keeps(ReceivedLine, receivedLine(0, 100))).toBe(false);
    expect(keeps(ReceivedLine, receivedLine(0, 0, { keyed: { pack: 'carton', perPack: 10_000, count: 1 } }))).toBe(false);
  });

  it('a kept receipt is at another location than the sender and holds every line of the transfer, numbered from 1', () => {
    const arrived = { ...stamp(id(1)), transferId: id(4), fromStockLocationId: id(2), outletOrderId: null, lines: [receivedLine(9_500, 28_975)] };
    expect(keeps(TransferReceived.payload, arrived)).toBe(true);
    expect(keeps(TransferReceived.payload, { ...arrived, fromStockLocationId: id(1) })).toBe(false);
    expect(keeps(TransferReceived.payload, { ...arrived, lines: [receivedLine(9_500, 28_975, { lineNumber: 2 })] })).toBe(false);
  });

  it('the order and transfer lists read page by page: up to 500 rows after a key, 100 when none is named', () => {
    for (const list of [outletOrders, transfers, stockInTransit]) {
      expect(list.query.parse({})).toMatchObject({ limit: 100 });
      expect(list.query.safeParse({ limit: 501 }).success).toBe(false);
    }
    expect(stockInTransit.query.safeParse({ inTransit: true }).success).toBe(true);
  });
});
