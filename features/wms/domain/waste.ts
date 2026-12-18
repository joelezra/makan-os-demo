import { z } from 'zod';
import { OPERATIONS_GATE, STOCK_LOCATION_GATE, Actor, EventId, GROUP_KIND, GROUP_ROW, Instant, MediaId, OutletId, StockLocationId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { GpsReading } from './location-check.ts';
import { BaseUnitsGiven, CalendarDate, CostSen, ListPage, MovementFields, MovementLine, PackGiven, ProofGiven, STOCK_MOVEMENT_KIND, StockMovementId, TradingMode, numbered, proofOfItsLines } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { NO_HIDDEN_CHARACTER } from './setup.values.ts';
import { CorrectionReason, StockMovementCorrected } from './correction.ts';
import { MOST_PROOF } from './stock-in.values.ts';
import { MOST_WASTE_REASONS, MOST_WASTE_REASON_CHARS, STARTING_WASTE_REASONS, WASTE_FILING_FAULTS } from './waste.values.ts';

/** A waste reason as the records keep it: a key that never changes, so a renamed reason keeps its past waste. */
export const WasteReasonKey = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).brand<'WasteReasonKey'>();

const WasteReasonName = z.string().trim().min(1).max(MOST_WASTE_REASON_CHARS).regex(NO_HIDDEN_CHARACTER, 'no control or invisible characters').brand<'WasteReasonName'>();

const WasteReason = z.object({ reason: WasteReasonKey, name: WasteReasonName });

/** The waste reasons until the owner sets them (waste.values.ts). */
export const startingWasteReasons = z.array(WasteReason).parse(STARTING_WASTE_REASONS);

const SetWasteReasons = defineCommand({
  kind: 'set waste reasons',
  intent:
    "An owner or an operations manager sets the group's list of waste reasons, every one given each time (a setting, wms.md 4.4, J02): each a key the records keep and a name the owner may change. A reason any waste names must stay on the list, so past waste keeps its reason (`waste reason in use`; it can be renamed). Until the owner sets it, the list is R-007's: expired, spoiled, dropped, overproduced, trimmed and returned. Refused, with nothing recorded: an empty list; a key or a name given twice (case and spacing aside).",
  actorKinds: ['staff', 'system'],
  staff: OPERATIONS_GATE,
  schema: z.object({ reasons: z.array(WasteReason).max(MOST_WASTE_REASONS) }),
});

const RecordWaste = defineCommand({
  kind: 'record waste',
  intent:
    "What was thrown away at a stock location is recorded (wms.md 4.4): one stock item, the quantity in base units with the pack it was keyed in if any, and one reason from the group's waste reasons. Stock on hand there goes down by the quantity, at its weighted average cost there (whole sen), and the waste shows with that cost. The day is when it was thrown away, today if not given. Proof may come with it, as on a delivery. Trimming and draining are waste with the reason trimmed while Q-WMS-8 is open. A soup batch is not shaped here. Refused, with nothing recorded: a location the group does not have or no longer uses; a day in the future, before the location's opening balance or in a stock month closed there; an outlet trading under no legal entity that day; an item not on the list or taken off it; a quantity or pack count of zero; a pack the item does not have; a reason not on the list; more than the location has on hand. A stock station's phone records waste at its own stock location only (`another stock location`), with photos of the waste on the scale as proof (each shows the reading) and its GPS reading (`gpsReading`, null when it has none), checked as on a supplier's delivery (`no gps reading`, `away from stock location`); staff and the system send none.",
  actorKinds: ['staff', 'system', 'device'],
  staff: OPERATIONS_GATE,
  schema: z
    .object({
      stockLocationId: StockLocationId,
      stockItemId: StockItemId,
      baseUnits: BaseUnitsGiven,
      pack: PackGiven.nullable().default(null),
      reason: WasteReasonKey,
      day: CalendarDate.optional(),
      proof: ProofGiven.default([]),
      gpsReading: GpsReading.nullable().default(null),
    })
    .refine((waste) => waste.proof.every((piece) => piece.lineNumber === null || piece.lineNumber === 1), { path: ['proof'], message: 'proof of a line names a line of the movement' }),
});

const WasteRevision = z.number().int().min(1);

const SignOffWaste = defineCommand({
  kind: 'sign off waste',
  intent:
    "A manager of the stock location (an outlet's manager, a warehouse's, an operations manager or the owner) signs off one waste record after looking at its photos, as it was logged or with the quantity it should have said and why. Waste left stock when it was logged; a sign-off with a quantity corrects it as `correct stock movement` does, the original kept, its cost following the quantity at the cost it left at, and stock on hand moving by the difference. The sign-off names the revision of the record the manager looked at, so a form left open, or sent twice, never acts on waste that has changed since. Refused, with nothing recorded: waste the stock location does not have (`unknown waste`); waste signed off already; waste changed since that revision (`waste changed since reviewed`, with the revision it is at now); a quantity with no reason, or a reason with no quantity; a correction that changes nothing, takes more than the location has on hand, or lands where the outlet trades under no legal entity.",
  actorKinds: ['staff', 'system'],
  staff: STOCK_LOCATION_GATE,
  schema: z
    .object({
      stockLocationId: StockLocationId,
      movementId: StockMovementId,
      revision: WasteRevision,
      baseUnits: BaseUnitsGiven.nullable().default(null),
      reason: CorrectionReason.nullable().default(null),
    })
    .refine((given) => (given.baseUnits === null) === (given.reason === null), { path: ['reason'], message: 'a corrected quantity comes with its reason, and a reason with its quantity' }),
});

const WasteFilingOutcome = z.discriminatedUnion('status', [
  z.object({ status: z.literal('filed'), photos: z.number().int().min(0).max(MOST_PROOF.photo) }),
  z.object({ status: z.literal('not filed'), fault: z.enum(WASTE_FILING_FAULTS) }),
]);

export const RecordWasteFiling = defineCommand({
  kind: 'record waste filing',
  intent:
    "The waste filing process records what came of writing a waste record into its folder in the media store (docs/waste-folders.md): filed, with how many photos went in, or not filed and why (a photo the store no longer holds, the store failing, the process timing out). The folder is written again from the record as it then stands each time the waste is recorded, corrected or signed off.",
  actorKinds: ['system'],
  schema: z.object({ movementId: StockMovementId, outcome: WasteFilingOutcome }),
});

export const wasteCommands = [SetWasteReasons, RecordWaste, SignOffWaste, RecordWasteFiling] as const;

export const WasteReasonsSet = defineEvent({
  kind: 'waste reasons set',
  version: 1,
  intent: "The group's list of waste reasons, as it now stands.",
  payload: z.object({ reasons: z.array(WasteReason) }),
  traits: GROUP_KIND,
});

/**
 * Waste, as a movement at its stock location: one line, its item, quantity
 * and the cost it left at, and the reason. One line, as wms.md 4.4 records
 * it; kept as a list like every movement's, so a correction points at line 1.
 */
export const WasteRecorded = defineEvent({
  kind: 'waste recorded',
  version: 1,
  intent:
    "Stock was thrown away at a stock location, as a movement there: one line with its stock item, quantity in base units, the base unit it is in, the cost in sen it left at, at the weighted average there that day, and the pack keyed; the reason from the group's waste reasons; on the day it was thrown away, stamped with the location's outlet, trading mode and legal entity.",
  payload: MovementFields.extend({ reason: WasteReasonKey, lines: z.array(MovementLine).length(1) })
    .refine((waste) => numbered(waste.lines), { path: ['lines'], message: 'lines are numbered from 1 in order' })
    .refine(proofOfItsLines, { path: ['proof'], message: 'proof of a line names a line of the movement' }),
  traits: STOCK_MOVEMENT_KIND,
});

/** One waste record signed off by a manager of its stock location: the record, where and on which day it was thrown away, and the correction the sign-off made, if any. */
export const WasteSignedOff = defineEvent({
  kind: 'waste signed off',
  version: 1,
  intent: 'A manager of the stock location signed off one waste record after looking at it: the record, its stock location and the day it was thrown away, and the correction the sign-off recorded with it (none when it stood as logged).',
  payload: z.object({ movementId: StockMovementId, stockLocationId: StockLocationId, day: CalendarDate, correctionId: StockMovementId.nullable() }),
  traits: GROUP_KIND,
});

/** A waste record a manager had signed off, corrected afterwards: the sign-off no longer stands, so its night waits on a manager again; the earlier sign-off stays in the record's history. */
export const WasteSignOffReopened = defineEvent({
  kind: 'waste sign-off reopened',
  version: 1,
  intent: "A waste record a manager had signed off was corrected afterwards, so its sign-off no longer stands and its night waits on a manager again: the record, its stock location, the day it was thrown away and the correction that reopened it. The earlier sign-off stays in the record's history.",
  payload: z.object({ movementId: StockMovementId, stockLocationId: StockLocationId, day: CalendarDate, correctionId: StockMovementId }),
  traits: GROUP_KIND,
});

/** What came of writing one waste record into its folder in the media store. */
export const WasteFilingRecorded = defineEvent({
  kind: 'waste filing recorded',
  version: 1,
  intent: 'The waste filing process wrote one waste record into its folder in the media store, with how many photos went in, or could not and why.',
  payload: z.object({ movementId: StockMovementId, outcome: WasteFilingOutcome }),
  traits: GROUP_KIND,
});

export const wasteEvents = [WasteReasonsSet, WasteRecorded, WasteSignedOff, WasteSignOffReopened, WasteFilingRecorded] as const;

/** Every refusal names the rule, and its detail the value that broke it. Nothing of a refused command lands. */
export const wasteCommandEntries = {
  'set waste reasons': { command: SetWasteReasons, emits: ['waste reasons set'], refuses: ['no waste reasons', 'waste reason named twice', 'waste reason in use'] },
  'record waste': {
    command: RecordWaste,
    emits: ['waste recorded', 'gps reading recorded'],
    refuses: [
      'another stock location',
      'unknown stock location',
      'stock location ended',
      'no gps reading',
      'away from stock location',
      'day in the future',
      'day before opening balance',
      'stock month closed',
      'no legal entity',
      'unknown stock item',
      'stock item ended',
      'quantity of zero',
      'unknown pack',
      'unknown waste reason',
      'more than on hand',
    ],
  },
  'sign off waste': { command: SignOffWaste, emits: ['waste signed off', 'stock movement corrected'], refuses: ['unknown waste', 'waste signed off already', 'waste changed since reviewed', 'correction changes nothing', 'more than on hand', 'no legal entity'] },
  'record waste filing': { command: RecordWasteFiling, emits: ['waste filing recorded'], refuses: ['unknown waste'] },
} as const;

export const wasteEventEntries = {
  'waste reasons set': WasteReasonsSet,
  'waste recorded': WasteRecorded,
  'waste signed off': WasteSignedOff,
  'waste sign-off reopened': WasteSignOffReopened,
  'waste filing recorded': WasteFilingRecorded,
} as const;

/**
 * One row for the group: its waste reasons as they were last set (`reasons`,
 * null until then: the starting list holds, waste.values.ts), and every
 * reason any waste names (`inUse`), so dropping one is refused. Bounded by
 * the reasons ever kept, not by the waste.
 */
export const wasteReasons = defineProjection({
  name: 'waste-reasons',
  staffReads: { 'operations-manager': 'all', 'outlet-manager': 'all', 'warehouse-manager': 'all' },
  stockStationReads: 'all',
  intent: "The group's waste reasons as they were last set (none yet: the starting list holds), and every reason any waste names.",
  consumes: [WasteReasonsSet, WasteRecorded],
  row: z.object({ reasons: z.array(WasteReason).nullable(), inUse: z.array(WasteReasonKey) }),
  keyOf: () => GROUP_ROW,
  apply: (current, event) => {
    const row = current ?? { reasons: null, inUse: [] };
    if (event.kind === 'waste reasons set') return { ...row, reasons: event.payload.reasons };
    return row.inUse.includes(event.payload.reason) ? row : { ...row, inUse: [...row.inUse, event.payload.reason] };
  },
});

const WasteRecordRow = z.object({
  movementId: StockMovementId,
  stockLocationId: StockLocationId,
  outletId: OutletId.nullable(),
  trading: TradingMode,
  day: CalendarDate,
  reason: WasteReasonKey,
  stockItemId: StockItemId,
  baseUnit: BaseUnit,
  baseUnits: BaseUnitsGiven,
  costSen: CostSen,
  recordedBy: Actor,
  recordedAt: Instant,
  logged: z.object({ baseUnits: BaseUnitsGiven, costSen: CostSen }),
  photos: z.array(MediaId),
  corrections: z.array(z.object({ correctionId: StockMovementId, baseUnits: BaseUnitsGiven, reason: CorrectionReason, by: Actor, at: Instant })),
  signedOff: z.object({ by: Actor, at: Instant }).nullable(),
  earlierSignOffs: z.array(z.object({ by: Actor, at: Instant, reopenedBy: StockMovementId })),
  filing: z.object({ outcome: WasteFilingOutcome, at: Instant }).nullable(),
  revision: WasteRevision,
  eventIds: z.array(EventId),
});

/** A waste record as its stock location's managers, the stock phone and the waste filing process read it. */
export type WasteRecordRow = z.infer<typeof WasteRecordRow>;

const MANAGERS_OF_THE_LOCATION = { 'operations-manager': 'all', 'outlet-manager': { stockLocationFields: ['stockLocationId'] }, 'warehouse-manager': { stockLocationFields: ['stockLocationId'] } } as const;

const photosOf = (proof: readonly { mediaId: MediaId; kind: string }[]) => proof.filter((piece) => piece.kind === 'photo').map((piece) => piece.mediaId);

/**
 * Every waste record, newest first (wms.md 4.4, 7.4): what the waste report,
 * the waste page, the night's sign-off and the stock phone's list read. Each
 * holds its quantity and cost as they now stand and as logged, its photos,
 * every correction, its sign-off, its filing and the ids of every event
 * behind it, so the folder the filing process writes names them.
 */
export const wasteRecords = defineProjection({
  name: 'waste-records',
  staffReads: MANAGERS_OF_THE_LOCATION,
  stockStationReads: { oneOf: ['stockLocationId'] },
  intent:
    'Every waste record at each stock location, newest first: the day it was thrown away, the stock item, the quantity in base units and its cost in sen as they now stand and as logged, the reason, who logged it and when, its photos of the waste on the scale, each correction, who signed it off and when, each earlier sign-off a later correction reopened, its revision (1 as logged, one more for each correction, sign-off and reopening), which a sign-off names, whether its folder was written, and the events behind it.',
  consumes: [WasteRecorded, StockMovementCorrected, WasteSignedOff, WasteSignOffReopened, WasteFilingRecorded],
  row: WasteRecordRow,
  query: z.object({ stockLocationId: StockLocationId.optional(), day: CalendarDate.optional(), photos: z.array(MediaId).length(1).optional(), ...ListPage }),
  order: 'descending',
  keyOf: (event) => {
    switch (event.kind) {
      case 'stock movement corrected':
        return event.payload.correctsMovementKind === 'waste' ? event.payload.correctsMovementId : null;
      case 'waste recorded':
      case 'waste signed off':
      case 'waste sign-off reopened':
      case 'waste filing recorded':
        return event.payload.movementId;
    }
  },
  apply: (row, event) => {
    if (event.kind === 'waste recorded') {
      const { movementId, stockLocationId, outletId, trading, day, reason, lines, proof } = event.payload;
      const [line] = lines;
      if (line === undefined) throw new Error('wms: waste recorded with no line');
      return {
        movementId,
        stockLocationId,
        outletId,
        trading,
        day,
        reason,
        stockItemId: line.stockItemId,
        baseUnit: line.baseUnit,
        baseUnits: line.baseUnits,
        costSen: line.costSen,
        recordedBy: event.actor,
        recordedAt: event.eventTime,
        logged: { baseUnits: line.baseUnits, costSen: line.costSen },
        photos: photosOf(proof),
        corrections: [],
        signedOff: null,
        earlierSignOffs: [],
        filing: null,
        revision: 1,
        eventIds: [event.eventId],
      };
    }
    if (row === undefined) throw new Error(`wms: ${event.kind} of waste never recorded`);
    const eventIds = [...row.eventIds, event.eventId];
    const revision = row.revision + 1;
    switch (event.kind) {
      case 'stock movement corrected': {
        const [corrected] = event.payload.lines;
        if (corrected === undefined) throw new Error(`wms: correction of waste ${event.payload.correctsMovementId} with no line`);
        const correction = { correctionId: event.payload.movementId, baseUnits: corrected.now.baseUnits, reason: event.payload.reason, by: event.actor, at: event.eventTime };
        return { ...row, baseUnits: corrected.now.baseUnits, costSen: corrected.now.costSen, corrections: [...row.corrections, correction], revision, eventIds };
      }
      case 'waste signed off':
        return { ...row, signedOff: { by: event.actor, at: event.eventTime }, revision, eventIds };
      case 'waste sign-off reopened':
        return row.signedOff === null ? { ...row, revision, eventIds } : { ...row, signedOff: null, earlierSignOffs: [...row.earlierSignOffs, { ...row.signedOff, reopenedBy: event.payload.correctionId }], revision, eventIds };
      case 'waste filing recorded':
        return { ...row, filing: { outcome: event.payload.outcome, at: event.eventTime } };
    }
  },
});

/**
 * One row per stock location and day that has waste: how many records were
 * logged and how many a manager signed off, so a manager sees which nights
 * still wait on them without looking through the records.
 */
export const wasteNights = defineProjection({
  name: 'waste-nights',
  staffReads: MANAGERS_OF_THE_LOCATION,
  intent: "Each stock location's days with waste, newest first: whether the location trades live or as a test, how many waste records were logged that day and how many a manager has signed off, a record corrected after its sign-off counting as waiting again, so the nights still waiting on a sign-off show without searching.",
  consumes: [WasteRecorded, WasteSignedOff, WasteSignOffReopened],
  row: z.object({ stockLocationId: StockLocationId, outletId: OutletId.nullable(), trading: TradingMode, day: CalendarDate, logged: z.number().int().min(0), signedOff: z.number().int().min(0), lastLoggedAt: Instant }),
  query: z.object({ stockLocationId: StockLocationId.optional(), ...ListPage }),
  order: 'descending',
  keyOf: (event) => `${event.payload.day} ${event.payload.stockLocationId}`,
  apply: (row, event) => {
    if (event.kind === 'waste recorded') {
      const { stockLocationId, outletId, trading, day } = event.payload;
      return { stockLocationId, outletId, trading, day, logged: (row?.logged ?? 0) + 1, signedOff: row?.signedOff ?? 0, lastLoggedAt: event.eventTime };
    }
    if (row === undefined) throw new Error(`wms: ${event.kind} on ${event.payload.day} with no waste logged`);
    return { ...row, signedOff: event.kind === 'waste signed off' ? row.signedOff + 1 : Math.max(0, row.signedOff - 1) };
  },
});

export const wasteProjections = [wasteReasons, wasteRecords, wasteNights] as const;
