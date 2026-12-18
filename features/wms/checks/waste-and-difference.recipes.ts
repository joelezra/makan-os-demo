import { recipe } from '@makan/cli/kit';
import { files as transferFiles, setUp } from './transfer.recipes.ts';

const receive = (transfer: string, baseUnits: number) => JSON.stringify({ stockLocationId: '{trxId}', transferId: `{${transfer}}`, lines: [{ lineNumber: 1, baseUnits }] });
const waste = (extra: object) => JSON.stringify({ stockLocationId: '{trxId}', stockItemId: '{beefId}', baseUnits: 1_000, reason: 'spoiled', ...extra });

const files = {
  ...transferFiles,
  'receive-lost.json': receive('lostId', 9_500),
  'receive-never-left.json': receive('neverLeftId', 9_500),
  'receive-sent-more.json': receive('sentMoreId', 10_500),
  'waste-spoiled.json': waste({}),
  'waste-burnt.json': waste({ reason: 'burnt', baseUnits: 500 }),
  'waste-too-much.json': waste({ baseUnits: 9_000 }),
  'waste-zero.json': waste({ baseUnits: 0 }),
  'reasons-without-spoiled.json': JSON.stringify({ reasons: [{ reason: 'expired', name: 'Expired' }] }),
  'reasons-twice.json': JSON.stringify({ reasons: [{ reason: 'spoiled', name: 'Spoiled' }, { reason: 'gone-off', name: 'spoiled' }] }),
  'reasons-empty.json': JSON.stringify({ reasons: [] }),
  'reasons-with-burnt.json': JSON.stringify({ reasons: [{ reason: 'spoiled', name: 'Spoiled' }, { reason: 'burnt', name: 'Burnt on the stove' }] }),
};

const recordWaste = recipe("staff record waste at a stock location, one item with its quantity and one reason from the waste reasons: stock on hand goes down at its cost, and the waste shows with its reason and cost; an unknown reason, more than on hand and a quantity of zero are refused; the owner sets the waste reasons, and a reason already used stays on the list", {
  journey: 'wms.record-waste',
  intent:
    "KM TRX holds beef slices 5 kg worth RM 150.00, RM 3.00 a 100 g. Staff throw away 1 kg as spoiled, a reason on the starting list (wms.md 4.4, R-007): TRX keeps 4 kg worth RM 120.00, and the waste shows with its reason and its cost of RM 30.00, also among TRX's stock movements. A reason not on the list, 9 kg (more than TRX holds) and a quantity of zero are each refused, and nothing is recorded. The owner sets the waste reasons in the command centre: a list without spoiled is refused, since waste was recorded with it, as are an empty list and two reasons with the same name. A list that adds burnt is accepted, and staff then record 500 g burnt at RM 15.00.",
  files,
  steps: [
    ...setUp,
    { line: 'wms record-waste --from waste-spoiled.json', expect: 'accepted', events: ['waste recorded'], capture: { wasteId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 4_000, valueSen: 12_000 } } } },
    { line: 'wms show waste-records --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{wasteId}', reason: 'spoiled', stockItemId: '{beefId}', baseUnits: 1_000, costSen: 3_000 } },
    { line: 'wms show stock-movements --stock-location-id {trxId}', expect: 'rows', row: { movementId: '{wasteId}', kind: 'waste', wasteReason: 'spoiled', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 1_000, costSen: 3_000 }] } },
    { line: 'wms record-waste --from waste-burnt.json', expect: { refused: 'unknown waste reason' } },
    { line: 'wms record-waste --from waste-too-much.json', expect: { refused: 'more than on hand' } },
    { line: 'wms record-waste --from waste-zero.json', expect: { refused: 'quantity of zero' } },
    { line: 'wms set-waste-reasons --from reasons-without-spoiled.json', expect: { refused: 'waste reason in use' } },
    { line: 'wms set-waste-reasons --from reasons-empty.json', expect: { refused: 'no waste reasons' } },
    { line: 'wms set-waste-reasons --from reasons-twice.json', expect: { refused: 'waste reason named twice' } },
    { line: 'wms set-waste-reasons --from reasons-with-burnt.json', expect: 'accepted', events: ['waste reasons set'] },
    { line: 'wms record-waste --from waste-burnt.json', expect: 'accepted', events: ['waste recorded'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 3_500, valueSen: 10_500 } } } },
  ],
});

const transferDifference = recipe("a manager resolves the difference between what a transfer sent and what arrived, with a reason and one outcome: lost in transit is written off from neither location's stock; never left and the sender sent more are named, then agreed, before they change the sender's stock; an outcome for the other way of difference, a second resolution and an agreement with nothing named are refused", {
  journey: 'wms.transfer-discrepancy',
  intent:
    "Pavilion sends TRX 10 kg of beef slices three times, each leaving at RM 305.00. TRX receives 9.5 kg of the first (wms.md 4.3's example): the 0.5 kg short, worth RM 15.25, shows as an open difference. Naming the sender sent more is refused, since less arrived than was sent. Lost in transit, with its reason, resolves it: neither location's stock on hand changes, the transfer is no longer in transit, and resolving it again is refused. The second also arrives 0.5 kg short, and the manager names never left: nothing moves while it awaits agreement, and naming another outcome is refused. Once agreed, the 0.5 kg is back in Pavilion's stock at RM 15.25, shown among its movements as a transfer difference. The third arrives 0.5 kg over: did arrive is refused, since more arrived than was sent. The sender sent more is named and agreed: Pavilion's stock goes down 0.5 kg at RM 15.25 on the day it was sent, and TRX's goes up the same on the day it was received. Agreeing again is refused, since nothing awaits agreement.",
  files,
  steps: [
    ...setUp,
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { lostId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-lost.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms show open-transfer-differences --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{lostId}', open: true, lines: [{ lineNumber: 1, stockItemId: '{beefId}', differenceBaseUnits: -500, valueSen: 1_525, awaitingAgreement: null }] } },
    { line: 'wms resolve-transfer-difference --transfer-id {lostId} --line-number 1 --outcome "sender sent more" --reason "Packed one bag too many"', expect: { refused: 'outcome does not fit the transfer difference' } },
    { line: 'wms resolve-transfer-difference --transfer-id {lostId} --line-number 1 --outcome "lost in transit" --reason "Bag torn on the lorry"', expect: 'accepted', events: ['transfer difference resolved'] },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 14_500, valueSen: 43_975 } } } },
    { line: 'wms show stock-in-transit --from-stock-location-id {pavilionLocationId}', expect: 'rows', row: { transferId: '{lostId}', inTransit: false } },
    { line: 'wms show transfers --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{lostId}', lines: [{ lineNumber: 1, awaitingAgreement: null, resolution: { outcome: 'lost in transit', reason: 'Bag torn on the lorry' } }] } },
    { line: 'wms show open-transfer-differences --to-stock-location-id {trxId}', expect: 'rows', noRow: { transferId: '{lostId}', open: true } },
    { line: 'wms resolve-transfer-difference --transfer-id {lostId} --line-number 1 --outcome "did arrive" --reason "Found it in the chiller"', expect: { refused: 'transfer difference already resolved' } },
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { neverLeftId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-never-left.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms resolve-transfer-difference --transfer-id {neverLeftId} --line-number 1 --outcome "never left" --reason "Left behind in the cold room"', expect: 'accepted', events: ['transfer difference named'] },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 60_000, valueSen: 183_000 } } } },
    { line: 'wms show open-transfer-differences --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{neverLeftId}', open: true, lines: [{ lineNumber: 1, awaitingAgreement: { outcome: 'never left', reason: 'Left behind in the cold room' } }] } },
    { line: 'wms resolve-transfer-difference --transfer-id {neverLeftId} --line-number 1 --outcome "lost in transit" --reason "Bag torn on the lorry"', expect: { refused: 'transfer difference awaits agreement' } },
    { line: 'wms agree-transfer-difference --transfer-id {neverLeftId} --line-number 1', expect: 'accepted', events: ['transfer difference resolved'], capture: { backHomeId: 'events.0.payload.movementId' } },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 60_500, valueSen: 184_525 } } } },
    { line: 'wms show stock-movements --stock-location-id {pavilionLocationId}', expect: 'rows', row: { movementId: '{backHomeId}', kind: 'transfer difference', transferDifferenceOutcome: 'never left', lines: [{ lineNumber: 1, stockItemId: '{beefId}', baseUnits: 500, costSen: 1_525 }] } },
    { line: 'wms show transfers --to-stock-location-id {trxId}', expect: 'rows', row: { transferId: '{neverLeftId}', lines: [{ lineNumber: 1, awaitingAgreement: null, resolution: { outcome: 'never left', reason: 'Left behind in the cold room' } }] } },
    { line: 'wms agree-transfer-difference --transfer-id {neverLeftId} --line-number 1', expect: { refused: 'no transfer difference awaiting agreement' } },
    { line: 'wms send-transfer --from send-beef.json', expect: 'accepted', events: ['transfer sent'], capture: { sentMoreId: 'events.0.payload.transferId' } },
    { line: 'wms receive-transfer --from receive-sent-more.json', expect: 'accepted', events: ['transfer received'] },
    { line: 'wms resolve-transfer-difference --transfer-id {sentMoreId} --line-number 1 --outcome "did arrive" --reason "Found it in the chiller"', expect: { refused: 'outcome does not fit the transfer difference' } },
    { line: 'wms resolve-transfer-difference --transfer-id {sentMoreId} --line-number 1 --outcome "sender sent more" --reason "Packed one bag too many"', expect: 'accepted', events: ['transfer difference named'] },
    { line: 'wms agree-transfer-difference --transfer-id {sentMoreId} --line-number 1', expect: 'accepted', events: ['transfer difference resolved', 'transfer difference resolved'] },
    { line: 'wms show stock-on-hand --stock-location-id {pavilionLocationId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 50_000, valueSen: 152_500 } } } },
    { line: 'wms show stock-on-hand --stock-location-id {trxId}', expect: 'rows', row: { items: { '{beefId}': { baseUnits: 34_500, valueSen: 104_975 } } } },
  ],
});

/**
 * The recipes that prove waste and transfer differences (fnb-pos
 * docs/spec/wms.md 4.3, 4.4), on the same two locations and stock as the
 * transfer recipes. Who names an outcome and who agrees to it is granted by
 * staff role; whether a second person must agree is the business's choice,
 * not proved here.
 */
export const wasteAndDifferenceRecipes = [recordWaste, transferDifference];
