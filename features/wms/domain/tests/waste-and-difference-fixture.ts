import { ids } from './stock-in-fixture.ts';
import { at } from './transfer-fixture.ts';

const id = (tail: string) => `0192a1b2-0000-7000-8000-${tail.padStart(12, '0')}`;

/** The movements the waste and transfer difference projection tests look up. */
export const wasteAt = { spoiled: id('d201'), lost: id('d202'), sentMoreSender: id('d203'), sentMoreReceiver: id('d204') } as const;

const movement = (movementId: string, stockLocationId: string, outletId: string, day: string) => ({ movementId, stockLocationId, outletId, trading: 'live', legalEntityId: ids.entity, day, proof: [], suggestionId: null, receivedAt: null }) as const;
const difference = { fromStockLocationId: ids.trx, toStockLocationId: at.pavilion, lineNumber: 1, stockItemId: ids.beef, baseUnit: 'gram' } as const;

/**
 * Waste and transfer difference events for the projection tests, after the
 * recipe and stock month streams. The owner sets the waste reasons, and TRX
 * throws away 1 kg of beef as spoiled at RM 30.50. The 0.5 kg short on the
 * first transfer is resolved as lost in transit, moving no stock. The 0.5 kg
 * extra on the third is named as the sender sent more, then agreed: TRX goes
 * down 0.5 kg at RM 15.25 and Pavilion up the same.
 */
export const wasteAndDifferenceStream = [
  { kind: 'waste reasons set', payload: { reasons: [{ reason: 'spoiled', name: 'Spoiled' }, { reason: 'burnt', name: 'Burnt' }] } },
  { kind: 'waste recorded', payload: { ...movement(wasteAt.spoiled, ids.trx, ids.trxOutlet, '2027-02-02'), reason: 'spoiled', lines: [{ lineNumber: 1, stockItemId: ids.beef, baseUnits: 1_000, baseUnit: 'gram', costSen: 3_050, keyed: null }] } },
  {
    kind: 'transfer difference resolved',
    payload: { ...movement(wasteAt.lost, at.pavilion, at.pavilionOutlet, '2027-01-14'), ...difference, transferId: at.short, outcome: 'lost in transit', reason: 'Bag torn on the lorry', differenceBaseUnits: -500, differenceSen: 1_525, stockChange: 'none' },
  },
  { kind: 'transfer difference named', payload: { transferId: at.extra, lineNumber: 1, outcome: 'sender sent more', reason: 'Packed one bag too many' } },
  {
    kind: 'transfer difference resolved',
    payload: { ...movement(wasteAt.sentMoreSender, ids.trx, ids.trxOutlet, '2027-01-14'), ...difference, transferId: at.extra, outcome: 'sender sent more', reason: 'Packed one bag too many', differenceBaseUnits: 500, differenceSen: 1_525, stockChange: 'down' },
  },
  {
    kind: 'transfer difference resolved',
    payload: { ...movement(wasteAt.sentMoreReceiver, at.pavilion, at.pavilionOutlet, '2027-01-15'), ...difference, transferId: at.extra, outcome: 'sender sent more', reason: 'Packed one bag too many', differenceBaseUnits: 500, differenceSen: 1_525, stockChange: 'up' },
  },
];
