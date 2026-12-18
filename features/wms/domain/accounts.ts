import { z } from 'zod';
import { Actor, GROUP_KIND, GROUP_ROW, Instant, LegalEntityId, StockLocationId, StockMonth, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { COSTING_METHODS, MOST_ACCOUNT_CODE_CHARS } from './accounts.values.ts';
import { CalendarDate, StockMovementId } from './movement.ts';
import { StockItemId, SupplierId } from './setup.ts';
import { OpeningBalanceRecorded, SupplierDeliveryRecorded } from './stock-in.ts';
import { monthOf } from './stock-month.values.ts';
import { TransferReceived, TransferSent, TransferWithdrawn } from './transfer.ts';
import { WasteRecorded } from './waste.ts';
import { OutletSalesRecorded } from './sales.ts';
import { CountFinished } from './count.ts';
import { StockMovementCorrected, correctionSign } from './correction.ts';

export const CostingMethod = z.enum(COSTING_METHODS);

const AccountCode = z
  .string()
  .trim()
  .min(1)
  .max(MOST_ACCOUNT_CODE_CHARS)
  .regex(/^[A-Za-z0-9][A-Za-z0-9./-]*$/, 'letters, digits, dots, slashes and dashes')
  .brand<'AccountCode'>();

const LedgerAccountCodes = z.object({ stock: AccountCode, purchases: AccountCode, waste: AccountCode, lostInTransit: AccountCode });

const MethodAsked = z.string().trim().min(1).max(40).brand<'MethodAsked'>();

const SetCostingMethod = defineCommand({
  kind: 'set costing method',
  intent:
    "The owner sets how the group values its stock (wms.md 7.3, Q-WMS-6): the method every stock value, month close and month-end pack is worked out by. Weighted average per item per location is the only method offered until the accountant answers; until it is set, the group costs by weighted average. A method WMS does not offer is refused (`costing method not offered`), with nothing recorded.",
  actorKinds: ['staff', 'system'],
  schema: z.object({ method: MethodAsked }),
});

const SetLedgerAccounts = defineCommand({
  kind: 'set ledger accounts',
  intent:
    "The owner sets, for one legal entity, the AutoCount account codes its month-end pack posts to (wms.md 7.8, autocount.md A11): stock, purchases, waste and stock lost in transit, every one given each time. The codes are the accountant's, from the legal entity's own chart of accounts; a pack for a legal entity with none set is refused until they are. A legal entity the group does not have is refused (`unknown legal entity`), with nothing recorded.",
  actorKinds: ['staff', 'system'],
  schema: z.object({ legalEntityId: LegalEntityId, accounts: LedgerAccountCodes }),
});

export const accountsCommands = [SetCostingMethod, SetLedgerAccounts] as const;

export const CostingMethodSet = defineEvent({
  kind: 'costing method set',
  version: 1,
  intent: "The group's costing method, as it now stands.",
  payload: z.object({ method: CostingMethod }),
  traits: GROUP_KIND,
});

export const LedgerAccountsSet = defineEvent({
  kind: 'ledger accounts set',
  version: 1,
  intent: "A legal entity's AutoCount account codes for stock, purchases, waste and stock lost in transit, as they now stand.",
  payload: z.object({ legalEntityId: LegalEntityId, accounts: LedgerAccountCodes }),
  traits: GROUP_KIND,
});

export const accountsEvents = [CostingMethodSet, LedgerAccountsSet] as const;

/** Every refusal names the rule, and its detail the value that broke it. Nothing of a refused command lands. */
export const accountsCommandEntries = {
  'set costing method': { command: SetCostingMethod, emits: ['costing method set'], refuses: ['costing method not offered'] },
  'set ledger accounts': { command: SetLedgerAccounts, emits: ['ledger accounts set'], refuses: ['unknown legal entity'] },
} as const;

export const accountsEventEntries = {
  'costing method set': CostingMethodSet,
  'ledger accounts set': LedgerAccountsSet,
} as const;

/** The group's costing method as the owner last set it, who set it and when; no row means weighted average (accounts.values.ts STARTING_COSTING_METHOD). */
export const costingMethod = defineProjection({
  name: 'costing-method',
  staffReads: { 'operations-manager': 'all' },
  intent: "The group's costing method as it was last set, by whom and when; none set means weighted average.",
  consumes: [CostingMethodSet],
  row: z.object({ method: CostingMethod, setBy: Actor, setAt: Instant }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ method: event.payload.method, setBy: event.actor, setAt: event.eventTime }),
});

/** Each legal entity's account codes for the month-end pack, who set them and when; a legal entity with no row has none. */
export const ledgerAccounts = defineProjection({
  name: 'ledger-accounts',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each legal entity's AutoCount account codes for stock, purchases, waste and stock lost in transit, as last set, by whom and when.",
  consumes: [LedgerAccountsSet],
  row: z.object({ legalEntityId: LegalEntityId, accounts: LedgerAccountCodes, setBy: Actor, setAt: Instant }),
  query: z.object({ legalEntityId: LegalEntityId.optional() }),
  keyOf: (event) => event.payload.legalEntityId,
  apply: (_row, event) => ({ legalEntityId: event.payload.legalEntityId, accounts: event.payload.accounts, setBy: event.actor, setAt: event.eventTime }),
});

const CostLine = z.object({ stockItemId: StockItemId, baseUnits: z.number().int(), costSen: z.number().int() });

const CostMovement = z.object({
  movementId: StockMovementId,
  day: CalendarDate,
  kind: z.enum(['opening balance recorded', 'supplier delivery recorded', 'transfer sent', 'transfer withdrawn', 'transfer received', 'waste recorded', 'outlet sales recorded', 'count finished', 'stock movement corrected']),
  supplierId: SupplierId.nullable(),
  lines: z.array(CostLine),
});

/** The key of a stock location's month in `stock-item-costs`. */
export const stockItemCostsKey = (stockLocationId: string, month: string): string => `${stockLocationId}:${month}`;

/**
 * What each movement did to an item's cost at a stock location (wms.md 7.3,
 * wms.stock-value), one row per location and month by the movement's day,
 * so a row holds one month however long the location has traded. Each line
 * is signed: stock in adds its units and cost, stock out takes them, so the
 * month's opening position (stock-months, the month before) plus its lines,
 * in day order, gives the weighted average after each movement. Only stock
 * in moves the average: an opening balance, a delivery, a transfer received
 * (at the cost it left with) and a transfer withdrawn back. Stock out (a
 * transfer sent, waste, the stock outlet sales used) leaves at the average
 * there that day, so it lowers units and value and leaves the average as it
 * was, but for the half sen a whole-sen line rounds; sales that take more
 * than is on hand are costed at the last known average. A sales record that
 * replaces another gives that one's stock back first, at the cost it left at.
 * A finished count moves each item by its difference, up or down, at the
 * value lane 7 gave it (a loss at the average there). A correction moves
 * each line by its change, now less was, with the stock on stock that came
 * in and against it on waste; a line a count has stood since moves nothing.
 * Whether waste and sales should change the average is the accountant's call
 * (Q-WMS-6).
 */
export const stockItemCosts = defineProjection({
  name: 'stock-item-costs',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each stock location's movements of a month, by day: each one's kind, supplier and lines, every line's item, units and cost in sen signed in or out, waste and the stock outlet sales used included as stock out, a finished count's differences up or down, and a correction's change, now less was, so an item's weighted average cost can be followed movement by movement.",
  consumes: [OpeningBalanceRecorded, SupplierDeliveryRecorded, TransferSent, TransferWithdrawn, TransferReceived, WasteRecorded, OutletSalesRecorded, CountFinished, StockMovementCorrected],
  row: z.object({ stockLocationId: StockLocationId, month: StockMonth, movements: z.array(CostMovement) }),
  query: z.object({ stockLocationId: StockLocationId.optional(), month: StockMonth.optional() }),
  keyOf: (event) => stockItemCostsKey(event.payload.stockLocationId, monthOf(event.payload.day)),
  apply: (row, event) => {
    const { movementId, stockLocationId, day } = event.payload;
    const lines =
      event.kind === 'transfer sent' || event.kind === 'waste recorded'
        ? event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: -line.baseUnits, costSen: -line.costSen }))
        : event.kind === 'transfer received'
          ? event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: Math.min(line.baseUnitsReceived, line.baseUnitsSent), costSen: line.costSen }))
          : event.kind === 'count finished'
            ? event.payload.lines.filter((line) => line.differenceBaseUnits !== 0).map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.differenceBaseUnits, costSen: Math.sign(line.differenceBaseUnits) * line.differenceSen }))
          : event.kind === 'stock movement corrected'
            ? event.payload.lines.filter((line) => line.stockChange !== 'none').map((line) => ({ stockItemId: line.stockItemId, baseUnits: correctionSign(event.payload.correctsMovementKind) * line.changeBaseUnits, costSen: correctionSign(event.payload.correctsMovementKind) * line.changeSen }))
          : event.kind === 'outlet sales recorded'
            ? [...event.payload.givenBack.map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits, costSen: line.costSen })), ...event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: -line.baseUnits, costSen: -line.costSen }))]
            : event.payload.lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits, costSen: line.costSen }));
    const movement = { movementId, day, kind: event.kind, supplierId: event.kind === 'supplier delivery recorded' ? event.payload.supplierId : null, lines };
    const movements = [...(row?.movements ?? []).filter((held) => held.movementId !== movementId), movement].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    return { stockLocationId, month: StockMonth.parse(monthOf(day)), movements };
  },
});

export const accountsProjections = [costingMethod, ledgerAccounts, stockItemCosts] as const;
