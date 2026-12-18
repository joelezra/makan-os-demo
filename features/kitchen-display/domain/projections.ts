import { z } from 'zod';
import { Instant, OutletId, RecordId, StaffId, StationId, atHourOfDate, businessDayAt, defineProjection, isBefore, marketOfTimezone, minutesBetween, type EventOf, type FoldAt } from '@makan/contracts';
import { Cooks, NotComing, DepartmentKey, KitchenBowl, KitchenCallNumber, KitchenDepartment, KitchenDrink, KitchenOnline, KitchenSnack, KdsView, KioskKitchenOrder, KitchenOrder, KitchenSettings, CookSeconds, PressureWhy, PriorityReason, ReceiptNumber, TokenNumber, Unit } from './commands.ts';
import { OnlineOrderSentToKitchen } from '../../ordering-site/domain/index.ts';
import { lastDayOf, onlineKitchenOrder, paidDayOf } from './online.ts';
import {
  BumpTakenBack,
  ItemCookingSet,
  KdsOutageEnded,
  KdsOutageStarted,
  KdsTicketHandledOnPaper,
  KdsTicketLeftUnfinished,
  KdsTicketPrioritised,
  KdsTicketReady,
  KdsTicketReceived,
  KdsTicketRecalled,
  KdsTicketStarted,
  KdsTicketUnprioritised,
  KdsItemNotComing,
  KdsViewSet,
  KitchenDepartmentSet,
  KitchenSlipNotPrinted,
  KitchenSlipPrinted,
  KitchenPressureEased,
  KitchenSettingsSet,
  KitchenSetupTaken,
  KitchenUnderPressure,
  LineBumped,
  OrderHandledOnPaper,
  OrderPrioritised,
  OrderSentToKitchen,
  OrderUnprioritised,
  QueuedUnit,
  StationLinkBack,
  StationLinkLost,
  TicketPriority,
} from './events.ts';
import { DEFAULT_KITCHEN_SETTINGS, DINING, PRESSURE_LEVELS, TICKET_STATES } from './values.ts';

/** The pressure rule a KDS queues by before the outlet saves its settings. */
const PRESSURE_RULE = { pressurePercent: DEFAULT_KITCHEN_SETTINGS.pressurePercent, easedPercent: DEFAULT_KITCHEN_SETTINGS.easedPercent, criticalPercent: DEFAULT_KITCHEN_SETTINGS.criticalPercent, criticalEasedPercent: DEFAULT_KITCHEN_SETTINGS.criticalEasedPercent, pressureHoldMinutes: DEFAULT_KITCHEN_SETTINGS.pressureHoldMinutes, lateGraceMinutes: DEFAULT_KITCHEN_SETTINGS.lateGraceMinutes, pressureMinOpenOrders: DEFAULT_KITCHEN_SETTINGS.pressureMinOpenOrders };
import { openUnitsOf, staffOf, unitKey as unitKeyOf, viewQueue, withinWindow, withoutUnit, type QueueState } from './folds.ts';
import { kitchenAlerts } from './kitchen-alerts.ts';

/** A fold of an event whose command is not built yet: none is emitted before its logic PR, so none reaches here. */
const notBuilt = (): never => {
  throw new Error('kitchen-display: not built yet (shape only)');
};

/** The events a KDS folds: the kiosks' sent and paper orders it holds as replicas, and its own. */
const KDS_EVENTS = [
  OrderSentToKitchen,
  OrderHandledOnPaper,
  KdsTicketReceived,
  KdsTicketStarted,
  LineBumped,
  BumpTakenBack,
  KdsTicketReady,
  KdsTicketRecalled,
  KdsTicketHandledOnPaper,
  KdsTicketLeftUnfinished,
  KdsTicketPrioritised,
  KdsTicketUnprioritised,
  KitchenUnderPressure,
  KitchenPressureEased,
  StationLinkLost,
  StationLinkBack,
] as const;

/** A bump a ticket holds: the unit and when it was done. */
/** `on`, `at`: the KDS the cook pressed it on and when (another KDS's for a bump taken over the LAN). */
const Done = z.object({ unit: Unit, at: Instant, on: StationId, notComing: NotComing.nullable() });


/** A ticket's row key in kds-ticket: the KDS that holds it and the ticket. */
export const ticketKey = (station: string, ticketId: string): string => `${station} ${ticketId}`;

/** The kinds a KDS raises itself: the queue, the ticket and the pulse fold only these. */
const QUEUE_KINDS: ReadonlySet<string> = new Set(['kds ticket received', 'kds ticket started', 'line bumped', 'bump taken back', 'kds ticket ready', 'kds ticket recalled', 'kds ticket handled on paper', 'kds ticket left unfinished', 'kds ticket prioritised', 'kds ticket unprioritised', 'kitchen under pressure', 'kitchen pressure eased', 'station link lost', 'station link back']);

/** The station a peer-reading projection is folded at: always given where it folds (rowKeyOf folds it nowhere else). */
function folding(at: FoldAt | undefined): z.output<typeof StationId> {
  if (at === undefined) throw new Error('kitchen-display: a projection that reads peers is folded only at a station');
  return at.station;
}

const clipsOf = (order: { readonly bowls: readonly { readonly clip: z.output<typeof TokenNumber> | null }[] }) => order.bowls.flatMap((b) => (b.clip === null ? [] : [b.clip]));

/** A row a fold expects to exist: an event about a ticket the KDS never received is a bug in the deciders. */
function known<T>(row: T | undefined): T {
  if (row === undefined) throw new Error('kitchen-display: an event for a ticket this KDS never received');
  return row;
}

/** An open unit of the queue, as the row keeps it. */
const OpenUnitRow = QueuedUnit.extend({ item: RecordId, count: z.number().int().min(1), addOns: z.array(z.object({ item: RecordId, count: z.number().int().min(1) })), cookNowSince: Instant.nullable() });
const OpenOrderRow = z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, dining: z.enum(DINING), online: z.boolean(), placedAt: Instant, deadline: Instant, started: Instant.nullable(), prioritised: Instant.nullable(), units: z.array(OpenUnitRow) });

/** The board's clash problems (K5): a buzzer on two open orders, a clip on two open bowls. */
function clashesOf(open: readonly { readonly ticketId: RecordId; readonly callNumber: number; readonly clips: readonly number[]; readonly online: boolean }[]) {
  const byBuzzer = new Map<number, RecordId[]>();
  const byClip = new Map<number, RecordId[]>();
  for (const ticket of open.filter((o) => !o.online)) {
    byBuzzer.set(ticket.callNumber, [...(byBuzzer.get(ticket.callNumber) ?? []), ticket.ticketId]);
    for (const clip of ticket.clips) byClip.set(clip, [...(byClip.get(clip) ?? []), ticket.ticketId]);
  }
  return [
    ...[...byBuzzer].filter(([, tickets]) => tickets.length > 1).map(([callNumber, tickets]) => ({ problem: 'buzzer twice' as const, callNumber: callNumber as z.output<typeof TokenNumber>, tickets })),
    ...[...byClip].filter(([, tickets]) => tickets.length > 1).map(([clip, tickets]) => ({ problem: 'clip twice' as const, clip: clip as z.output<typeof TokenNumber>, tickets })),
  ];
}

/**
 * One row per ticket on a KDS: the face (kds.md section 3), where it is,
 * every time its life holds, its deadline and its units in their department
 * queues, so an agent drilling into one order reads all of it in one row.
 * No amount, no member (rule 11).
 */
export const kdsTicket = defineProjection({
  name: 'kds-ticket',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each ticket on the KDS: its face, where it is, its deadline, each bowl and drink with its department and done time, and its times.',
  trading: 'all',
  consumes: KDS_EVENTS,
  row: z.object({
    ticketId: RecordId,
    stationId: StationId,
    kiosk: StationId.nullable(),
    callNumber: KitchenCallNumber,
    dining: z.enum(DINING),
    receiptNumber: ReceiptNumber.nullable(),
    online: KitchenOnline.nullable(),
    bowls: z.array(KitchenBowl),
    snacks: z.array(KitchenSnack),
    drinks: z.array(KitchenDrink),
    state: z.enum(TICKET_STATES),
    units: z.array(QueuedUnit),
    done: z.array(Done),
    placedAt: Instant,
    receivedAt: Instant,
    deadline: Instant,
    startedAt: Instant.nullable(),
    firstReadyAt: Instant.nullable(),
    readyAt: Instant.nullable(),
    recalledAt: Instant.nullable(),
    priority: TicketPriority.nullable(),
    /** The business day it was received on: still open when the next starts, it is not served (K32). */
    day: z.string(),
    restored: z.boolean(),
    alreadyServed: z.boolean(),
  }),
  stationField: 'stationId',
  // Keyed by the KDS and the ticket: every KDS of an outlet takes every order, so the cloud holds one row per KDS for it.
  // A priority held for an order not on this KDS yet has no ticket to mark: the queue holds it.
  keyOf: (event) => (!QUEUE_KINDS.has(event.kind) || !('ticketId' in event.payload) || ('held' in event.payload && event.payload.held) || ('wasLive' in event.payload && !event.payload.wasLive) ? null : ticketKey(event.stationId, event.payload.ticketId)),
  apply: (row, event) => {
    switch (event.kind) {
      case 'kds ticket received': {
        const { order } = event.payload;
        return {
          ticketId: event.payload.ticketId,
          stationId: event.stationId,
          kiosk: event.payload.kiosk,
          callNumber: order.callNumber,
          dining: order.dining,
          receiptNumber: order.receiptNumber,
          online: order.online ?? null,
          bowls: order.bowls,
          snacks: order.snacks,
          drinks: order.drinks,
          state: 'open' as const,
          units: event.payload.units,
          done: [],
          placedAt: order.placedAt,
          receivedAt: event.payload.receivedAt,
          deadline: event.payload.deadline,
          startedAt: null,
          firstReadyAt: null,
          readyAt: null,
          recalledAt: null,
          priority: event.payload.priority,
          day: event.businessDay.date,
          restored: event.payload.restored,
          alreadyServed: false,
        };
      }
      case 'kds ticket started':
        return { ...known(row), startedAt: known(row).startedAt ?? event.eventTime };
      case 'line bumped':
        return { ...known(row), done: [...known(row).done, { unit: event.payload.unit, at: event.payload.bumpedAt, on: event.payload.bumpedOn, notComing: event.payload.notComing }] };
      case 'kds ticket recalled':
        return { ...known(row), state: 'open' as const, done: known(row).done.filter((d) => !event.payload.reopened.some((u) => u.part === d.unit.part && u.position === d.unit.position)), recalledAt: event.eventTime };
      case 'kds ticket ready':
        return { ...known(row), state: 'ready' as const, readyAt: event.payload.readyAt, firstReadyAt: known(row).firstReadyAt ?? event.payload.readyAt, alreadyServed: event.payload.alreadyServed };
      case 'kds ticket prioritised':
        return { ...known(row), priority: { manager: event.payload.manager, at: event.payload.orderedAt, reason: event.payload.reason } };
      case 'kds ticket unprioritised':
        return { ...known(row), priority: null };
      case 'kds ticket left unfinished':
        return { ...known(row), state: 'not served' as const };
      case 'bump taken back': {
        const done = known(row).done;
        const at = done.map((d) => unitKeyOf(d.unit)).lastIndexOf(unitKeyOf(event.payload.unit));
        return { ...known(row), done: done.filter((_d, i) => i !== at) };
      }
      case 'kds ticket handled on paper':
        return { ...known(row), state: 'paper' as const };
      case 'order sent to kitchen':
      case 'order handled on paper':
      case 'kitchen under pressure':
      case 'kitchen pressure eased':
      case 'station link lost':
      case 'station link back':
        return notBuilt();
    }
  },
});

/**
 * One open bowl or drink in its department's queue, in the order the cooks
 * take them: what a department view draws. `item` is the bowl's soup or base,
 * or the drink; `cookNow`: within the department's first `cooks` items;
 * `cookNowSince` from when, so the view shows its elapsed time against its
 * estimate (`cookSeconds`).
 */
const QueuePlace = z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, unit: Unit, item: RecordId, startBy: Instant, cookSeconds: CookSeconds, cookNow: z.boolean(), cookNowSince: Instant.nullable() });

/**
 * A department's all-day count: how many of each item its open units still
 * need across every open order, summing each line's `count` (a bowl with
 * two fish balls counts 2), so a cook can batch ("Kampong Mala Soup x4").
 * `role` says how the item is in them: a bowl's soup or base, an add-on in a
 * bowl (an order taken before snacks, K36), a snack or a drink. An add-on
 * counts under its bowl's department, since the cook making the bowl adds it;
 * a snack under its own.
 */
const AllDay = z.object({ item: RecordId, role: z.enum(['bowl', 'add-on', 'snack', 'drink']), count: z.number().int().min(1) });

/**
 * One row per KDS: the kitchen queue, re-sorted only when an event lands (a
 * new order, a bump, a take-back, a recall, a priority, a setup change),
 * never on the clock, so nothing jumps under a cook's hands.
 *
 * Order: orders already started first, by when they started, and their
 * places never move; then prioritised orders, by when the manager set it;
 * then the rest by start-by (the order's deadline less the cook time of
 * what is left), ties by placed time. A late order keeps its deadline, so it
 * only rises: nothing starves.
 *
 * Each department queues its own open units the same way, item start-by
 * from the order's deadline less the item's own cook time, so an order's
 * items finish together.
 *
 * The forecast (predicted ready, slack, predicted miss, load, miss share)
 * is as of `asOf`, the time of the last event folded: rebuildable from the
 * log, and re-read by the pressure reaction on its tick. Nothing was done
 * between `asOf` and the tick, so the reaction ages the forecast by
 * now - asOf (every predicted ready time moves by the gap) before it
 * compares the miss share with the setting: a kitchen that stops bumping
 * still comes under pressure.
 *
 * `held`: a manager's priority for an order not yet on this KDS, kept until
 * the order arrives, which then queues prioritised; taking the priority off
 * first drops it.
 */
export const kitchenQueue = defineProjection({
  name: 'kitchen-queue',
  staffReads: { 'operations-manager': 'all' },
  intent: 'The order the kitchen cooks in: each order with its place, deadline, start-by, slack and predicted ready time, each department with its queue, Cook now items and load.',
  trading: 'all',
  // A department or settings change reaches the KDS from the cloud: it re-sorts the queue once, at that moment (cooks and the pressure rule; orders keep their cook times).
  // The outlet's setup reaches the queue only through the KDS's own `kitchen setup taken`, so the queue stays kept (folded once per event), never rebuilt from the whole stream.
  consumes: [...KDS_EVENTS, KitchenSetupTaken],
  row: z.object({
    stationId: StationId,
    asOf: Instant,
    orders: z.array(
      z.object({
        ticketId: RecordId,
        position: z.number().int().min(1),
        callNumber: KitchenCallNumber,
        dining: z.enum(DINING),
        online: z.boolean(),
        placedAt: Instant,
        deadline: Instant,
        startBy: Instant,
        started: z.boolean(),
        prioritised: z.boolean(),
        predictedReadyAt: Instant,
        slackSeconds: z.number().int(),
        predictedMiss: z.boolean(),
      }),
    ),
    departments: z.array(
      z.object({
        department: DepartmentKey,
        cooks: Cooks,
        queue: z.array(QueuePlace),
        allDay: z.array(AllDay),
        waitingCookSeconds: z.number().int().min(0),
        /** Waiting cook time against what its cooks can do in the forecast window: 1 is full. */
        load: z.number().min(0),
      }),
    ),
    /** The whole kitchen: waiting cook time of every department, and its load against all cooks over the forecast window. */
    waitingCookSeconds: z.number().int().min(0),
    load: z.number().min(0),
    held: z.array(TicketPriority.extend({ ticketId: RecordId })),
    /** What the queue folds from: each open order with its open units (what each makes, its add-ons, since when it is Cook now), as the KDS took them. */
    open: z.array(OpenOrderRow),
    /** Each department's cooks as the outlet last set them, in the order it set them; a department never set has the default kitchen's, else one. */
    cooks: z.array(z.object({ department: DepartmentKey, cooks: Cooks })),
    /** The pressure rule as the outlet last set it (K28), and the pressure the KDS last recorded: what the pressure reaction reads. */
    rule: KitchenSettings.pick({ pressurePercent: true, easedPercent: true, criticalPercent: true, criticalEasedPercent: true, pressureHoldMinutes: true, lateGraceMinutes: true, pressureMinOpenOrders: true }),
    pressure: z.object({ level: z.enum(PRESSURE_LEVELS), since: Instant }).nullable(),
    /** When orders arrived and units were bumped in the last forecast window: the in and out rates. */
    recentReceived: z.array(Instant),
    recentBumps: z.array(Instant),
    /** The board's order-type tabs: open orders of each type (All is their sum); Delivery joins when that channel exists. */
    openByDining: z.array(z.object({ dining: z.enum(DINING), count: z.number().int().min(0) })),
    missPercent: z.number().int().min(0).max(100),
    ordersPerMinute: z.number().min(0),
    bumpsPerMinute: z.number().min(0),
  }),
  stationField: 'stationId',
  keyOf: (event) => (QUEUE_KINDS.has(event.kind) || event.kind === 'kitchen setup taken' ? event.stationId : null),
  apply: (row, event) => {
    const state: QueueState =
      row === undefined
        ? { asOf: event.eventTime, rule: PRESSURE_RULE, pressure: null, open: [], cooks: [], held: [], received: [], bumps: [] }
        : { asOf: row.asOf, rule: row.rule, pressure: row.pressure, open: row.open, cooks: row.cooks, held: row.held, received: row.recentReceived, bumps: row.recentBumps };
    const next = ((): QueueState => {
      switch (event.kind) {
        case 'kds ticket received': {
          const { order } = event.payload;
          const held = state.held.find((h) => h.ticketId === event.payload.ticketId);
          const prioritised = event.payload.priority?.at ?? held?.at ?? null;
          const opened = { ticketId: event.payload.ticketId, callNumber: order.callNumber, dining: order.dining, online: order.online !== undefined, placedAt: order.placedAt, deadline: event.payload.deadline, started: null, prioritised, units: openUnitsOf(order, event.payload.units) };
          return { ...state, open: [...state.open, opened], held: state.held.filter((h) => h.ticketId !== event.payload.ticketId), received: [...state.received, event.eventTime] };
        }
        case 'kds ticket started':
          return { ...state, open: state.open.map((order) => (order.ticketId === event.payload.ticketId && order.started === null ? { ...order, started: event.eventTime } : order)) };
        case 'line bumped':
          return { ...state, open: withoutUnit(state.open, event.payload.ticketId, event.payload.unit), bumps: [...state.bumps, event.eventTime] };
        case 'kds ticket recalled': {
          const { order } = event.payload;
          const back = { ticketId: event.payload.ticketId, callNumber: order.callNumber, dining: order.dining, online: order.online !== undefined, placedAt: order.placedAt, deadline: event.payload.deadline, started: event.eventTime, prioritised: event.payload.priority?.at ?? null, units: openUnitsOf(order, event.payload.units) };
          return { ...state, open: [...state.open.filter((o) => o.ticketId !== event.payload.ticketId), back] };
        }
        case 'kds ticket ready':
        case 'kds ticket left unfinished':
          return { ...state, open: state.open.filter((order) => order.ticketId !== event.payload.ticketId) };
        case 'kitchen setup taken':
          return { ...state, cooks: event.payload.departments, rule: event.payload.rule };
        case 'kds ticket prioritised': {
          const { ticketId, manager, orderedAt, reason } = event.payload;
          if (event.payload.held) return { ...state, held: [...state.held.filter((h) => h.ticketId !== ticketId), { ticketId, manager, at: orderedAt, reason }] };
          return { ...state, open: state.open.map((order) => (order.ticketId === ticketId ? { ...order, prioritised: orderedAt } : order)) };
        }
        case 'kds ticket unprioritised': {
          const { ticketId } = event.payload;
          if (event.payload.held) return { ...state, held: state.held.filter((h) => h.ticketId !== ticketId) };
          return { ...state, open: state.open.map((order) => (order.ticketId === ticketId ? { ...order, prioritised: null } : order)) };
        }
        case 'kitchen under pressure':
          return { ...state, pressure: { level: event.payload.level, since: event.payload.since } };
        case 'kitchen pressure eased':
          return { ...state, pressure: { level: event.payload.to, since: event.payload.until } };
        case 'bump taken back': {
          const { ticketId, back } = event.payload;
          return { ...state, open: state.open.map((order) => (order.ticketId === ticketId ? { ...order, units: [...order.units, { ...back, cookNowSince: null }] } : order)) };
        }
        case 'kds ticket handled on paper':
          return { ...state, open: state.open.filter((order) => order.ticketId !== event.payload.ticketId) };
        case 'order sent to kitchen':
        case 'order handled on paper':
        case 'station link lost':
        case 'station link back':
          return notBuilt();
      }
    })();
    // A setting decided earlier in the cloud never moves the KDS's clock back.
    const asOf = row !== undefined && isBefore(event.eventTime, row.asOf) ? row.asOf : event.eventTime;
    const view = viewQueue({ ...next, asOf });
    return {
      stationId: event.stationId,
      asOf,
      orders: view.orders,
      departments: view.departments,
      waitingCookSeconds: view.waitingCookSeconds,
      load: view.load,
      held: next.held,
      open: view.open,
      cooks: next.cooks,
      rule: next.rule,
      pressure: next.pressure,
      recentReceived: withinWindow(next.received, asOf),
      recentBumps: withinWindow(next.bumps, asOf),
      openByDining: view.openByDining,
      missPercent: view.missPercent,
      ordersPerMinute: view.ordersPerMinute,
      bumpsPerMinute: view.bumpsPerMinute,
    };
  },
});

/** A problem the board's one strip shows (design 5): a buzzer or a clip on two open orders, a restored ticket to check, a kiosk gone silent, an item no department names. */
const Problem = z.discriminatedUnion('problem', [
  z.object({ problem: z.literal('buzzer twice'), callNumber: TokenNumber, tickets: z.array(RecordId) }),
  z.object({ problem: z.literal('clip twice'), clip: TokenNumber, tickets: z.array(RecordId) }),
  z.object({ problem: z.literal('restored'), ticketId: RecordId }),
  z.object({ problem: z.literal('kiosk silent'), kiosk: StationId, lastHeardAt: Instant }),
  z.object({ problem: z.literal('item without department'), item: RecordId }),
]);

/**
 * One row per KDS, folded on that KDS from its own events and its kiosks'
 * (`at.station` is the KDS): what its screen draws beyond the queue, and
 * what its reactions read. The Ready strip, the problems, the paper count,
 * each kiosk's last word, and the kiosks' orders it holds but has not yet
 * put on the board. Every KDS of an outlet takes every order (each holds the
 * whole queue, design section 13): another KDS's events never touch this
 * KDS's row, so its waiting orders drain only when it takes them itself.
 */
export const kdsBoard = defineProjection({
  name: 'kds-board',
  staffReads: { 'operations-manager': 'all' },
  intent: "The KDS's board for its outlet: the Ready strip, problems, orders on paper, each kiosk's link, and the kiosks' orders held but not yet on the board.",
  trading: 'all',
  // The kiosks' sent and paper orders are their events: the board folds them from its replicas.
  readsPeers: true,
  consumes: KDS_EVENTS,
  row: z.object({
    stationId: StationId,
    ready: z.array(z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, readyAt: Instant })),
    problems: z.array(Problem),
    paper: z.array(z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, kiosk: StationId, receiptNumber: ReceiptNumber.nullable(), placedAt: Instant })),
    kiosks: z.array(z.object({ kiosk: StationId, lastHeardAt: Instant, silent: z.boolean() })),
    /** The kiosks' orders this KDS holds and has not put on the board: what `receive kds ticket` takes. */
    waiting: z.array(z.object({ orderId: RecordId, kiosk: StationId, order: KitchenOrder })),
    /** The kiosks' paper orders this KDS holds and has not counted yet: what `move kds ticket to paper` takes. */
    toPaper: z.array(z.object({ orderId: RecordId, kiosk: StationId, order: KitchenOrder })),
    /** The open tickets' buzzer and clips: what the clash problems are read from. */
    open: z.array(z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, clips: z.array(TokenNumber), online: z.boolean(), day: z.string(), until: z.string() })),
  }),
  stationField: 'stationId',
  // Folded on a KDS only: its own events, and its kiosks' orders; another KDS's events are its own business.
  keyOf: (event, at) => (at?.kind !== 'kds' || (QUEUE_KINDS.has(event.kind) && event.stationId !== at.station) ? null : at.station),
  apply: (row, event, at) => {
    const now = row ?? { stationId: folding(at), ready: [], problems: [], paper: [], kiosks: [], waiting: [], toPaper: [], open: [] };
    const next = ((): typeof now => {
      switch (event.kind) {
        case 'order sent to kitchen':
          return now.waiting.some((w) => w.orderId === event.payload.orderId) ? now : { ...now, waiting: [...now.waiting, { orderId: event.payload.orderId, kiosk: event.stationId, order: event.payload }] };
        case 'kds ticket received':
          return { ...now, waiting: now.waiting.filter((w) => w.orderId !== event.payload.ticketId), open: [...now.open, { ticketId: event.payload.ticketId, callNumber: event.payload.order.callNumber, clips: clipsOf(event.payload.order), online: event.payload.order.online !== undefined, day: paidDayOf(event.payload.order, event.businessDay), until: lastDayOf(event.payload.order, event.businessDay) }] };
        case 'kds ticket ready': {
          const ticket = now.open.find((o) => o.ticketId === event.payload.ticketId);
          const ready = ticket === undefined || event.payload.alreadyServed ? now.ready : [...now.ready, { ticketId: ticket.ticketId, callNumber: ticket.callNumber, readyAt: event.payload.readyAt }];
          return { ...now, open: now.open.filter((o) => o.ticketId !== event.payload.ticketId), ready };
        }
        case 'kds ticket recalled': {
          const { order } = event.payload;
          return { ...now, ready: now.ready.filter((r) => r.ticketId !== event.payload.ticketId), open: [...now.open.filter((o) => o.ticketId !== event.payload.ticketId), { ticketId: event.payload.ticketId, callNumber: order.callNumber, clips: clipsOf(order), online: order.online !== undefined, day: paidDayOf(order, event.businessDay), until: lastDayOf(order, event.businessDay) }] };
        }
        case 'kds ticket left unfinished':
          return { ...now, open: now.open.filter((o) => o.ticketId !== event.payload.ticketId) };
        case 'kds ticket started':
        case 'line bumped':
        case 'kds ticket prioritised':
        case 'kds ticket unprioritised':
        case 'kitchen under pressure':
        case 'kitchen pressure eased':
        case 'bump taken back':
          return now;
        case 'order handled on paper':
          // A kiosk's paper order: never taken live from here on (K16); counted once this KDS records it.
          return { ...now, waiting: now.waiting.filter((w) => w.orderId !== event.payload.orderId), toPaper: [...now.toPaper.filter((p) => p.orderId !== event.payload.orderId), { orderId: event.payload.orderId, kiosk: event.stationId, order: event.payload.order }] };
        case 'kds ticket handled on paper': {
          const { order } = event.payload;
          const counted = [...now.paper.filter((p) => p.ticketId !== event.payload.ticketId), { ticketId: event.payload.ticketId, callNumber: order.callNumber, kiosk: event.payload.kiosk, receiptNumber: order.receiptNumber, placedAt: order.placedAt }];
          return { ...now, toPaper: now.toPaper.filter((p) => p.orderId !== event.payload.ticketId), paper: counted, open: now.open.filter((o) => o.ticketId !== event.payload.ticketId) };
        }
        case 'station link lost':
        case 'station link back':
          return notBuilt();
      }
    })();
    return { ...next, problems: clashesOf(next.open) };
  },
});

/**
 * One row per KDS for an ambient agent: is the kitchen in trouble, read
 * without a screen. The pressure state and its why come from `kitchen under
 * pressure` and `kitchen pressure eased`, one event per change.
 */
export const kdsPulse = defineProjection({
  name: 'kds-pulse',
  staffReads: { 'operations-manager': 'all' },
  intent: "How the kitchen is doing now: open orders, whether it is under pressure and why, the last bump, silent kiosks and today's ready and paper orders.",
  trading: 'all',
  consumes: KDS_EVENTS,
  row: z.object({
    stationId: StationId,
    openCount: z.number().int().min(0),
    oldestOpenPlacedAt: Instant.nullable(),
    /** The pressure level while the kitchen is under pressure or critical, since when and why; null when normal. */
    pressure: z.object({ level: z.enum(['under pressure', 'critical']), since: Instant, why: PressureWhy }).nullable(),
    lastBumpAt: Instant.nullable(),
    silentKiosks: z.array(StationId),
    readyToday: z.number().int().min(0),
    paperToday: z.number().int().min(0),
    /** The business day the counts are of, and the open orders' placed times: what the counts are read from. */
    day: z.string(),
    open: z.array(z.object({ ticketId: RecordId, placedAt: Instant })),
  }),
  stationField: 'stationId',
  keyOf: (event) => (QUEUE_KINDS.has(event.kind) ? event.stationId : null),
  apply: (row, event) => {
    const day = event.businessDay.date;
    const base = row === undefined ? { stationId: event.stationId, openCount: 0, oldestOpenPlacedAt: null, pressure: null, lastBumpAt: null, silentKiosks: [], readyToday: 0, paperToday: 0, day, open: [] } : row.day === day ? row : { ...row, readyToday: 0, paperToday: 0, day };
    const next = ((): typeof base => {
      switch (event.kind) {
        case 'kds ticket received':
          return { ...base, open: [...base.open, { ticketId: event.payload.ticketId, placedAt: event.payload.order.placedAt }] };
        case 'kds ticket left unfinished':
          return { ...base, open: base.open.filter((o) => o.ticketId !== event.payload.ticketId) };
        case 'kds ticket ready':
          return { ...base, open: base.open.filter((o) => o.ticketId !== event.payload.ticketId), readyToday: base.readyToday + (event.payload.first ? 1 : 0) };
        case 'line bumped':
          return { ...base, lastBumpAt: event.eventTime };
        case 'kds ticket recalled':
          return { ...base, open: [...base.open.filter((o) => o.ticketId !== event.payload.ticketId), { ticketId: event.payload.ticketId, placedAt: event.payload.order.placedAt }] };
        case 'kds ticket started':
        case 'kds ticket prioritised':
        case 'kds ticket unprioritised':
          return base;
        case 'kitchen under pressure':
          return { ...base, pressure: { level: event.payload.level, since: event.payload.since, why: event.payload.why } };
        case 'kitchen pressure eased':
          return { ...base, pressure: event.payload.to === 'normal' ? null : { level: 'under pressure' as const, since: event.payload.until, why: event.payload.why } };
        case 'bump taken back':
          return base;
        case 'kds ticket handled on paper':
          return { ...base, open: base.open.filter((o) => o.ticketId !== event.payload.ticketId), paperToday: base.paperToday + 1 };
        case 'order sent to kitchen':
        case 'order handled on paper':
        case 'station link lost':
        case 'station link back':
          return notBuilt();
      }
    })();
    const oldest = next.open.reduce<Instant | null>((first, o) => (first === null || isBefore(o.placedAt, first) ? o.placedAt : first), null);
    return { ...next, openCount: next.open.length, oldestOpenPlacedAt: oldest };
  },
});

/**
 * One row per kiosk: its path to the kitchen (ADR 0006). The orders it sent
 * that the KDS has not taken yet (the KDS's `kds ticket received`, come back
 * over the LAN, is the acknowledgement), whether an outage is open, and the
 * orders it sent to paper today.
 */
export const kitchenPath = defineProjection({
  name: 'kitchen-path',
  staffReads: { 'operations-manager': 'all' },
  intent: "The kiosk's path to the kitchen: orders the KDS has not taken yet, an outage if one is open, and today's paper orders.",
  trading: 'all',
  // The KDS's answers are its events: the kiosk folds them from its replica.
  readsPeers: true,
  consumes: [OrderSentToKitchen, OrderHandledOnPaper, KdsOutageStarted, KdsOutageEnded, KdsTicketReceived, KdsTicketHandledOnPaper, KitchenSlipPrinted, KitchenSlipNotPrinted],
  row: z.object({
    stationId: StationId,
    untaken: z.array(z.object({ orderId: RecordId, sentAt: Instant, paperDueAt: Instant, order: KioskKitchenOrder })),
    /** Paper slips handed to the printer and not settled yet; and those the printer could not print, for staff to write by hand. */
    slipsDue: z.array(RecordId),
    slipsNotPrinted: z.array(RecordId),
    /** Slips printed on the kiosk as a KITCHEN COPY (no kitchen printer): the staff alert to carry each to the kitchen. */
    kitchenCopies: z.array(RecordId),
    /** When a KDS last answered this kiosk (took an order, or counted a paper one): an outage ends once one answers after it began. */
    kdsHeardAt: Instant.nullable(),
    outageSince: Instant.nullable(),
    paperToday: z.array(RecordId),
    /** Every order this kiosk sent on its business day `day`: a second send of one is refused, whatever the KDS did with it. */
    sentToday: z.array(RecordId),
    day: z.string(),
  }),
  stationField: 'stationId',
  // Folded on a kiosk only: its own sends and paper orders, and every KDS's answer to it; another kiosk's are its own.
  keyOf: (event, at) => {
    if (at?.kind !== 'unattended') return null;
    if (event.kind === 'kds ticket received' || event.kind === 'kds ticket handled on paper') return event.payload.kiosk === at.station ? at.station : null;
    return event.stationId === at.station ? at.station : null;
  },
  apply: (row, event, at) => {
    const station = folding(at);
    const day = event.businessDay.date;
    const start = row ?? { stationId: station, untaken: [], slipsDue: [], slipsNotPrinted: [], kitchenCopies: [], kdsHeardAt: null, outageSince: null, paperToday: [], sentToday: [], day };
    // The kiosk's own new business day starts the day's lists afresh (a KDS's answer dates by the KDS's day); an order still untaken stays untaken.
    const now = event.stationId !== station || start.day === day ? start : { ...start, paperToday: [], sentToday: [], day };
    switch (event.kind) {
      case 'order sent to kitchen':
        return { ...now, untaken: [...now.untaken, { orderId: event.payload.orderId, sentAt: event.eventTime, paperDueAt: event.payload.paperDueAt, order: event.payload }], sentToday: [...now.sentToday, event.payload.orderId] };
      case 'kds ticket received':
        return { ...now, untaken: now.untaken.filter((u) => u.orderId !== event.payload.ticketId), kdsHeardAt: event.eventTime };
      case 'order handled on paper':
        return { ...now, untaken: now.untaken.filter((u) => u.orderId !== event.payload.orderId), paperToday: [...now.paperToday, event.payload.orderId], slipsDue: [...now.slipsDue, event.payload.orderId], kitchenCopies: event.payload.printOn === 'kiosk printer' ? [...now.kitchenCopies, event.payload.orderId] : now.kitchenCopies };
      case 'kitchen slip printed':
        return { ...now, slipsDue: now.slipsDue.filter((o) => o !== event.payload.orderId) };
      case 'kitchen slip not printed':
        return { ...now, slipsDue: now.slipsDue.filter((o) => o !== event.payload.orderId), slipsNotPrinted: [...now.slipsNotPrinted, event.payload.orderId] };
      case 'kds outage started':
        return { ...now, outageSince: event.payload.since };
      case 'kds outage ended':
        return { ...now, outageSince: null };
      case 'kds ticket handled on paper':
        // A KDS's answer to this kiosk's paper order: the KDS is back.
        return { ...now, kdsHeardAt: event.eventTime };
    }
  },
});

/** One row per outlet that saved its kitchen settings; an outlet with none runs DEFAULT_KITCHEN_SETTINGS (values.ts). */
export const kitchenSettings = defineProjection({
  name: 'kitchen-settings',
  staffReads: { 'operations-manager': 'all' },
  // An outlet setting applies at a test outlet too; rows are per outlet, so no test value reaches a live outlet.
  trading: 'all',
  intent: "Each outlet's kitchen settings, where it saved them.",
  consumes: [KitchenSettingsSet],
  row: KitchenSettings.extend({ outletId: OutletId }),
  keyOf: (event) => event.outletId,
  apply: (_row, event) => ({ ...event.payload.settings, outletId: event.outletId }),
});

/** One row per outlet that set a department: its kitchen departments, each with its cooks and default cook time; an outlet with none runs DEFAULT_KITCHEN_DEPARTMENTS (values.ts). */
export const kitchenDepartments = defineProjection({
  name: 'kitchen-departments',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each outlet's kitchen departments, their cooks, default cook times and which one takes unnamed items.",
  consumes: [KitchenDepartmentSet],
  row: z.object({ outletId: OutletId, departments: z.array(KitchenDepartment) }),
  keyOf: (event) => event.outletId,
  apply: (row, event) => ({ outletId: event.outletId, departments: [...(row?.departments ?? []).filter((d) => d.department !== event.payload.department), event.payload] }),
});

/** One row per menu item an outlet placed: the department that makes it and its own cook time, or none. */
export const itemCooking = defineProjection({
  name: 'item-cooking',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each outlet's menu items that name the department that makes them, with their own cook time or none.",
  consumes: [ItemCookingSet],
  row: z.object({ outletId: OutletId, items: z.array(z.object({ itemId: RecordId, department: DepartmentKey, cookSeconds: CookSeconds.nullable() })) }),
  keyOf: (event) => event.outletId,
  apply: (row, event) => ({ outletId: event.outletId, items: [...(row?.items ?? []).filter((i) => i.itemId !== event.payload.itemId), event.payload] }),
});

/**
 * One row per KDS of an outlet that was assigned a view, keyed by outlet and
 * station: the view it boots into, whole order or one department, with who
 * set it and when. A KDS with no row for its current outlet shows the whole
 * order, so a station bound again to another outlet never boots into the old
 * outlet's department. A cook may still switch the filter on the
 * device; the assigned view is where it starts.
 */
export const kdsViews = defineProjection({
  name: 'kds-views',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: 'Each KDS with the view the manager assigned it, whole order or one department, and who set it and when.',
  consumes: [KdsViewSet],
  row: z.object({ outletId: OutletId, stationId: StationId, view: KdsView, by: StaffId, at: Instant }),
  keyOf: (event) => `${event.outletId} ${event.payload.stationId}`,
  apply: (_row, event) => ({ outletId: event.outletId, stationId: event.payload.stationId, view: event.payload.view, by: staffOf(event.actor), at: event.eventTime }),
});

/**
 * One row per order a manager prioritised at an outlet, keyed by outlet and
 * ticket: whether it is prioritised now, the reason, who and when. The
 * cloud's own record (K27): it refuses a second priority or taking off one
 * that is not there, and the audit trail reads it.
 */
export const orderPriorities = defineProjection({
  name: 'order-priorities',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  order: 'descending',
  intent: "Each order a manager prioritised at an outlet: prioritised now or not, the reason, who and when.",
  consumes: [OrderPrioritised, OrderUnprioritised],
  row: z.object({ outletId: OutletId, ticketId: RecordId, prioritised: z.boolean(), reason: PriorityReason, by: StaffId, at: Instant }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => `${event.outletId} ${event.payload.ticketId}`,
  apply: (row, event) => {
    const by = staffOf(event.actor);
    if (event.kind === 'order prioritised') return { outletId: event.outletId, ticketId: event.payload.ticketId, prioritised: true, reason: event.payload.reason, by, at: event.eventTime };
    if (row === undefined) throw new Error('kitchen-display: an order unprioritised that was never prioritised');
    return { ...row, prioritised: false, by, at: event.eventTime };
  },
});

/** A manager's priority order a KDS holds from the cloud and has not answered yet. */
const OwedPriority = z.object({ order: RecordId, ticketId: RecordId, manager: StaffId, orderedAt: Instant, prioritised: z.boolean(), reason: PriorityReason.nullable() });

/**
 * One row per KDS: the managers' priority orders it holds from the cloud and
 * has not answered with `apply priority` yet, first given first. Folded on
 * a KDS only, from the cloud's orders and its own answers, so the reaction
 * that answers them is due from state, never from an event seen once.
 */
export const kdsPriorities = defineProjection({
  name: 'kds-priorities',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each KDS with the managers' priorities it holds and has not answered yet.",
  consumes: [OrderPrioritised, OrderUnprioritised, KdsTicketPrioritised, KdsTicketUnprioritised],
  row: z.object({ stationId: StationId, owed: z.array(OwedPriority) }),
  keyOf: (event, at) => (at?.kind !== 'kds' ? null : event.kind === 'order prioritised' || event.kind === 'order unprioritised' || event.stationId === at.station ? at.station : null),
  apply: (row, event, at) => {
    const owed = row?.owed ?? [];
    const stationId = folding(at);
    switch (event.kind) {
      case 'order prioritised':
        return { stationId, owed: [...owed, { order: event.payload.order, ticketId: event.payload.ticketId, manager: staffOf(event.actor), orderedAt: event.eventTime, prioritised: true, reason: event.payload.reason }] };
      case 'order unprioritised':
        return { stationId, owed: [...owed, { order: event.payload.order, ticketId: event.payload.ticketId, manager: staffOf(event.actor), orderedAt: event.eventTime, prioritised: false, reason: null }] };
      case 'kds ticket prioritised':
      case 'kds ticket unprioritised':
        return { stationId, owed: owed.filter((o) => o.order !== event.payload.order) };
    }
  },
});

/**
 * One row per KDS: the paid online orders it holds from the cloud and has
 * not put on its board yet (lane 12), as the kitchen's copy of each, with the
 * business day it was paid on and the last day it is due on.
 * Folded on a KDS only, from the cloud's `online order sent to kitchen` and
 * its own `kds ticket received`, so the reaction that takes them is due from
 * state. Only orders due on the newest business day or later are kept: a
 * KDS set up later holds the outlet's past orders, and never cooks one. No paper path: an online order passed no kiosk.
 */
export const kdsOnlineOrders = defineProjection({
  name: 'kds-online-orders',
  trading: 'all',
  intent: "Each KDS with the day's paid online orders it holds and has not put on its board yet.",
  consumes: [OnlineOrderSentToKitchen, KdsTicketReceived],
  row: z.object({
    stationId: StationId,
    day: z.string(),
    waiting: z.array(z.object({ orderId: RecordId, order: KitchenOrder, day: z.string(), until: z.string() })),
    taken: z.array(RecordId),
  }),
  stationField: 'stationId',
  keyOf: (event, at) => (at?.kind !== 'kds' ? null : event.kind === OnlineOrderSentToKitchen.kind || (event.stationId === at.station && event.payload.kiosk === null) ? at.station : null),
  apply: (row, event, at) => {
    const stationId = folding(at);
    const day = event.businessDay.date;
    const start = row ?? { stationId, day, waiting: [], taken: [] };
    if (day < start.day) return start;
    const now = day === start.day ? start : { stationId, day, waiting: start.waiting.filter((w) => w.until >= day), taken: [] };
    switch (event.kind) {
      case OnlineOrderSentToKitchen.kind: {
        const { orderId } = event.payload;
        if (now.taken.includes(orderId) || now.waiting.some((w) => w.orderId === orderId)) return now;
        const order = onlineKitchenOrder(event.payload, event.eventTime);
        return { ...now, waiting: [...now.waiting, { orderId, order, day: paidDayOf(order, event.businessDay), until: lastDayOf(order, event.businessDay) }] };
      }
      case 'kds ticket received':
        return { ...now, waiting: now.waiting.filter((w) => w.orderId !== event.payload.ticketId), taken: [...now.taken.filter((t) => t !== event.payload.ticketId), event.payload.ticketId] };
    }
  },
});

/** One row per outlet: the view each KDS was assigned. The pass is the KDS given the whole order while others show one department (K10): a team screen then never rings the buzzer. */
export const outletKdsViews = defineProjection({
  name: 'outlet-kds-views',
  staffReads: { 'operations-manager': 'all' },
  trading: 'all',
  intent: "Each outlet's KDSes with the view each was assigned: which is the pass and which are team screens.",
  consumes: [KdsViewSet],
  row: z.object({ outletId: OutletId, views: z.array(z.object({ stationId: StationId, view: KdsView })) }),
  keyOf: (event) => event.outletId,
  apply: (row, event) => ({ outletId: event.outletId, views: [...(row?.views ?? []).filter((v) => v.stationId !== event.payload.stationId), { stationId: event.payload.stationId, view: event.payload.view }] }),
});

/**
 * One row per KDS: the work other KDSes of the outlet did on its open
 * tickets that it has not taken yet (K10): each bump a team screen made, and
 * each order another KDS made ready. Folded on a KDS from its own events and
 * its peers', so the reaction that takes them is due from state; a link
 * that drops and comes back brings the rest, once.
 */
export const kdsPeerWork = defineProjection({
  name: 'kds-peer-work',
  staffReads: { 'operations-manager': 'all' },
  intent: 'Each KDS with the bumps and readies other KDSes of the outlet made on its open tickets, still to take.',
  trading: 'all',
  readsPeers: true,
  consumes: [KdsTicketReceived, LineBumped, KdsTicketReady, KdsTicketRecalled, BumpTakenBack, KdsTicketLeftUnfinished],
  row: z.object({
    stationId: StationId,
    open: z.array(z.object({ ticketId: RecordId, done: z.array(z.string()) })),
    bumps: z.array(z.object({ ticketId: RecordId, unit: Unit, on: StationId, at: Instant, notComing: NotComing.nullable() })),
    readies: z.array(z.object({ ticketId: RecordId, on: StationId })),
  }),
  stationField: 'stationId',
  keyOf: (_event, at) => (at?.kind === 'kds' ? at.station : null),
  apply: (row, event, at) => {
    const station = folding(at);
    const now = row ?? { stationId: station, open: [], bumps: [], readies: [] };
    const own = event.stationId === station;
    switch (event.kind) {
      case 'kds ticket received':
        return own ? { ...now, open: [...now.open.filter((o) => o.ticketId !== event.payload.ticketId), { ticketId: event.payload.ticketId, done: [] }] } : now;
      case 'line bumped': {
        const { ticketId, unit } = event.payload;
        const key = unitKeyOf(unit);
        if (own) return { ...now, open: now.open.map((o) => (o.ticketId === ticketId ? { ...o, done: [...o.done, key] } : o)), bumps: now.bumps.filter((b) => b.ticketId !== ticketId || unitKeyOf(b.unit) !== key) };
        // Only a bump pressed on that KDS: one it took from another is that one's to give.
        if (event.payload.bumpedOn !== event.stationId) return now;
        return { ...now, bumps: [...now.bumps, { ticketId, unit, on: event.stationId, at: event.payload.bumpedAt, notComing: event.payload.notComing }] };
      }
      case 'kds ticket ready': {
        const { ticketId } = event.payload;
        if (own) return { ...now, open: now.open.filter((o) => o.ticketId !== ticketId), bumps: now.bumps.filter((b) => b.ticketId !== ticketId), readies: now.readies.filter((r) => r.ticketId !== ticketId) };
        if (event.payload.readyOn !== event.stationId) return now;
        return { ...now, readies: [...now.readies, { ticketId, on: event.stationId }] };
      }
      case 'kds ticket left unfinished': {
        if (!own) return now;
        const { ticketId } = event.payload;
        return { ...now, open: now.open.filter((o) => o.ticketId !== ticketId), bumps: now.bumps.filter((b) => b.ticketId !== ticketId), readies: now.readies.filter((r) => r.ticketId !== ticketId) };
      }
      case 'bump taken back': {
        if (!own) return now;
        const key = unitKeyOf(event.payload.unit);
        return { ...now, open: now.open.map((o) => (o.ticketId === event.payload.ticketId ? { ...o, done: o.done.filter((d) => d !== key) } : o)) };
      }
      case 'kds ticket recalled': {
        if (!own) return now;
        const reopened = new Set(event.payload.reopened.map(unitKeyOf));
        const kept = now.open.find((o) => o.ticketId === event.payload.ticketId)?.done ?? event.payload.units.map((u) => unitKeyOf(u.unit));
        return { ...now, open: [...now.open.filter((o) => o.ticketId !== event.payload.ticketId), { ticketId: event.payload.ticketId, done: kept.filter((k) => !reopened.has(k)) }] };
      }
    }
  },
});

/**
 * One row per KDS and business day: each pressure level change, when, and
 * the bottleneck then (K35). The command center colours the day green
 * (normal), yellow (under pressure) and red (critical) from it, so a manager
 * reads when the rushes were and which team held them up.
 */
export const kitchenPressureBusinessDay = defineProjection({
  name: 'kitchen-pressure-business-day',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each KDS's business day as its pressure levels: every change, when, and the bottleneck department then.",
  trading: 'all',
  consumes: [KitchenUnderPressure, KitchenPressureEased],
  row: z.object({
    stationId: StationId,
    outletId: OutletId,
    day: z.string(),
    changes: z.array(z.object({ at: Instant, level: z.enum(PRESSURE_LEVELS), missPercent: z.number().int().min(0).max(100), bottleneck: DepartmentKey })),
  }),
  query: z.object({ outletId: OutletId.optional(), day: z.string().optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  stationField: 'stationId',
  keyOf: (event) => `${event.stationId} ${event.businessDay.date}`,
  apply: (row, event) => {
    const level = event.kind === 'kitchen under pressure' ? event.payload.level : event.payload.to;
    const change = { at: event.eventTime, level, missPercent: event.payload.why.missPercent, bottleneck: event.payload.why.bottleneck.department };
    return { stationId: event.stationId, outletId: event.outletId, day: event.businessDay.date, changes: [...(row?.changes ?? []), change] };
  },
});

/**
 * One row per outlet and business day: each order the kitchen took, when
 * it was paid, its deadline and when it was first ready (K35). The command
 * center's heat map reads it: per 15-minute slot of service, how many orders
 * came in and how many were late, day by day, so a manager sees the busiest
 * hours. Every KDS of the outlet takes every order, so an order is kept once,
 * by its ticket, and its first ready made on any KDS counts.
 */
export const kitchenOrdersBusinessDay = defineProjection({
  name: 'kitchen-orders-business-day',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each outlet's business day as the orders its kitchen took: paid when, due when and first ready when, for the busiest-hours heat map.",
  trading: 'all',
  order: 'descending',
  consumes: [KdsTicketReceived, KdsTicketReady, KdsTicketLeftUnfinished],
  row: z.object({
    outletId: OutletId,
    day: z.string(),
    /** `notServed`: still open when the next business day started (K32); an order open now, or at the close, has no ready time yet. */
    orders: z.array(z.object({ ticketId: RecordId, placedAt: Instant, deadline: Instant, readyAt: Instant.nullable(), notServed: z.boolean() })),
  }),
  query: z.object({ outletId: OutletId.optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  // A ticket not served belongs to the day it was received on, not the day that ended it.
  keyOf: (event) => `${event.outletId} ${event.kind === 'kds ticket left unfinished' ? event.payload.day : event.businessDay.date}`,
  apply: (row, event) => {
    const orders = row?.orders ?? [];
    const base = { outletId: event.outletId, day: event.kind === 'kds ticket left unfinished' ? event.payload.day : event.businessDay.date };
    if (event.kind === 'kds ticket left unfinished') return { ...base, orders: orders.map((o) => (o.ticketId === event.payload.ticketId && o.readyAt === null ? { ...o, notServed: true } : o)) };
    if (event.kind === 'kds ticket received') {
      if (orders.some((o) => o.ticketId === event.payload.ticketId)) return { ...base, orders };
      return { ...base, orders: [...orders, { ticketId: event.payload.ticketId, placedAt: event.payload.order.placedAt, deadline: event.payload.deadline, readyAt: null, notServed: false }] };
    }
    // The first ready of the order, wherever it was made; one made ready elsewhere, or again after a recall, changes nothing.
    if (!event.payload.first || event.payload.alreadyServed) return { ...base, orders };
    return { ...base, orders: orders.map((o) => (o.ticketId === event.payload.ticketId && o.readyAt === null ? { ...o, readyAt: event.payload.readyAt } : o)) };
  },
});

const Spread = z.object({ median: z.number().int().min(0), p90: z.number().int().min(0) });

const KitchenTimesRow = z.object({
  outletId: OutletId,
  day: z.string(),
  hours: z.array(
    z.object({
      hour: z.number().int().min(0).max(23),
      received: z.number().int().min(0),
      ready: z.number().int().min(0),
      notStarted: z.number().int().min(0),
      notServed: z.number().int().min(0),
      waitSeconds: Spread.nullable(),
      queueSeconds: Spread.nullable(),
      cookSeconds: Spread.nullable(),
      paper: z.number().int().min(0),
      outageSeconds: z.number().int().min(0).max(3600),
    }),
  ),
  tickets: z.array(
    z.object({
      ticketId: RecordId,
      placedAt: Instant,
      receivedAt: Instant.nullable(),
      starts: z.array(z.object({ on: StationId, at: Instant, tapped: z.boolean() })),
      readyAt: Instant.nullable(),
      notServed: z.boolean(),
      outOfTimes: z.enum(['handled on paper', 'restored']).nullable(),
    }),
  ),
  outages: z.array(z.object({ kiosk: StationId, since: Instant, until: Instant.nullable() })),
});

const TIMES_CONSUMES = [KdsTicketReceived, KdsTicketStarted, LineBumped, KdsTicketReady, KdsTicketLeftUnfinished, OrderHandledOnPaper, KdsTicketHandledOnPaper, KdsOutageStarted, KdsOutageEnded] as const;

const kitchenTimesBusinessDay = defineProjection({
  name: 'kitchen-times-business-day',
  intent: "Each outlet's business day as its kitchen's wait, queue and cook times per hour, median and 90th percentile, with orders handled on paper and the time kiosks were on paper counted apart and left out of the times.",
  order: 'descending',
  consumes: TIMES_CONSUMES,
  row: KitchenTimesRow,
  query: z.object({ outletId: OutletId.optional(), day: z.string().optional(), limit: z.number().int().min(1).max(500).default(100), after: z.string().optional() }),
  keyOf: (event) => `${event.outletId} ${event.kind === 'kds ticket left unfinished' ? event.payload.day : event.kind === 'kds outage ended' ? businessDayAt(event.payload.since, { ...event.businessDay, utcOffsetMinutes: marketOfTimezone(event.businessDay.timezone).utcOffsetMinutes }).date : event.businessDay.date}`,
  apply: (row, event): TimesRow => {
    const offset = marketOfTimezone(event.businessDay.timezone).utcOffsetMinutes;
    const day = event.kind === 'kds ticket left unfinished' ? event.payload.day : event.kind === 'kds outage ended' ? businessDayAt(event.payload.since, { ...event.businessDay, utcOffsetMinutes: offset }).date : event.businessDay.date;
    const was = row ?? { outletId: event.outletId, day, hours: [], tickets: [], outages: [] };
    const next = foldTimes(was, event);
    return { ...next, hours: timesByHour(next, event.businessDay.reportingHour, offset) };
  },
});

type TimesRow = z.output<typeof KitchenTimesRow>;
type TimesTicket = TimesRow['tickets'][number];
type TimesEvent = EventOf<(typeof TIMES_CONSUMES)[number]>;

const withTicket = (tickets: readonly TimesTicket[], ticketId: string, change: (ticket: TimesTicket) => TimesTicket): TimesTicket[] => tickets.map((ticket) => (ticket.ticketId === ticketId ? change(ticket) : ticket));

const earlier = (one: Instant | null, other: Instant): Instant => (one === null || isBefore(other, one) ? other : one);

function foldTimes(row: TimesRow, event: TimesEvent): Omit<TimesRow, 'hours'> {
  const { tickets, outages } = row;
  const base = { outletId: row.outletId, day: row.day, outages };
  switch (event.kind) {
    case 'kds ticket received':
    case 'order handled on paper':
    case 'kds ticket handled on paper': {
      const ticketId = event.kind === 'order handled on paper' ? event.payload.orderId : event.payload.ticketId;
      const paper = event.kind !== 'kds ticket received';
      const known = tickets.find((ticket) => ticket.ticketId === ticketId) ?? { ticketId, placedAt: event.payload.order.placedAt, receivedAt: null, starts: [], readyAt: null, notServed: false, outOfTimes: null };
      const receivedAt = event.kind === 'kds ticket received' ? earlier(known.receivedAt, event.payload.receivedAt) : known.receivedAt;
      const outOfTimes = paper ? 'handled on paper' : known.outOfTimes ?? (event.payload.restored ? 'restored' : null);
      const updated = { ...known, receivedAt, outOfTimes };
      return { ...base, tickets: tickets.some((ticket) => ticket.ticketId === ticketId) ? withTicket(tickets, ticketId, () => updated) : [...tickets, updated] };
    }
    case 'kds ticket started': {
      const on = event.stationId;
      return { ...base, tickets: withTicket(tickets, event.payload.ticketId, (ticket) => ({ ...ticket, starts: [...ticket.starts, { on, at: event.eventTime, tapped: true }] })) };
    }
    case 'line bumped':
      return { ...base, tickets: withTicket(tickets, event.payload.ticketId, (ticket) => ({ ...ticket, starts: ticket.starts.map((start) => (start.on === event.stationId && start.at === event.eventTime ? { ...start, tapped: false } : start)) })) };
    case 'kds ticket ready':
      if (!event.payload.first || event.payload.alreadyServed) return { ...base, tickets };
      return { ...base, tickets: withTicket(tickets, event.payload.ticketId, (ticket) => (ticket.readyAt === null && !ticket.notServed ? { ...ticket, readyAt: event.payload.readyAt } : ticket)) };
    case 'kds ticket left unfinished':
      return { ...base, tickets: withTicket(tickets, event.payload.ticketId, (ticket) => (ticket.readyAt === null ? { ...ticket, notServed: true } : ticket)) };
    case 'kds outage started': {
      if (outages.some((outage) => outage.kiosk === event.stationId && outage.since === event.payload.since)) return { ...base, tickets };
      return { ...base, tickets, outages: [...outages, { kiosk: event.stationId, since: event.payload.since, until: null }] };
    }
    case 'kds outage ended': {
      const kiosk = event.stationId;
      const open = outages.some((outage) => outage.kiosk === kiosk && outage.since === event.payload.since);
      const ended = { kiosk, since: event.payload.since, until: event.payload.until };
      return { ...base, tickets, outages: open ? outages.map((outage) => (outage.kiosk === kiosk && outage.since === event.payload.since ? ended : outage)) : [...outages, ended] };
    }
  }
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const spread = (seconds: readonly number[]): z.output<typeof Spread> | null => {
  if (seconds.length === 0) return null;
  const sorted = [...seconds].sort((a, b) => a - b);
  const rank = (share: number) => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? 0;
  return { median: rank(0.5), p90: rank(0.9) };
};

const secondsBetween = (from: Instant, to: Instant): number | null => {
  const seconds = Math.round(minutesBetween(from, to) * 60);
  return seconds < 0 ? null : seconds;
};

function timesByHour(row: Omit<TimesRow, 'hours'>, reportingHour: number, offset: number): TimesRow['hours'] {
  const dayStart = atHourOfDate(row.day, reportingHour, offset);
  const dayEnd = 24 * HOUR;
  const sinceStart = (instant: Instant) => minutesBetween(dayStart, instant) * MINUTE;
  const slot = (millis: number) => Math.floor(millis / HOUR);
  const slots = Array.from({ length: 24 }, (_, index) => ({ hour: (reportingHour + index) % 24, received: 0, ready: 0, notStarted: 0, notServed: 0, waits: [] as number[], queues: [] as number[], cooks: [] as number[], paper: 0, outageMillis: 0 }));

  for (const ticket of row.tickets) {
    const at = slots[slot(sinceStart(ticket.placedAt))];
    if (at === undefined) continue;
    if (ticket.outOfTimes === 'handled on paper') {
      at.paper += 1;
      continue;
    }
    if (ticket.receivedAt === null) continue;
    at.received += 1;
    if (ticket.notServed) at.notServed += 1;
    if (ticket.readyAt === null || ticket.outOfTimes === 'restored') continue;
    at.ready += 1;
    const wait = secondsBetween(ticket.placedAt, ticket.readyAt);
    if (wait !== null) at.waits.push(wait);
    const started = ticket.starts.filter((start) => start.tapped).reduce<Instant | null>((first, start) => earlier(first, start.at), null);
    if (started === null) {
      at.notStarted += 1;
      continue;
    }
    const queue = secondsBetween(ticket.receivedAt, started);
    const cook = secondsBetween(started, ticket.readyAt);
    if (queue !== null) at.queues.push(queue);
    if (cook !== null) at.cooks.push(cook);
  }

  const spans = row.outages
    .flatMap((outage) => (outage.until === null ? [] : [[Math.max(sinceStart(outage.since), 0), Math.min(sinceStart(outage.until), dayEnd)] as const]))
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = merged.at(-1);
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  for (const [from, to] of merged) {
    for (let cursor = from; cursor < to; ) {
      const hourEnds = (slot(cursor) + 1) * HOUR;
      const until = Math.min(to, hourEnds);
      const at = slots[slot(cursor)];
      if (at !== undefined) at.outageMillis += until - cursor;
      cursor = until;
    }
  }

  return slots
    .filter((at) => at.received + at.paper > 0 || at.outageMillis > 0)
    .map((at) => ({
      hour: at.hour,
      received: at.received,
      ready: at.ready,
      notStarted: at.notStarted,
      notServed: at.notServed,
      waitSeconds: spread(at.waits),
      queueSeconds: spread(at.queues),
      cookSeconds: spread(at.cooks),
      paper: at.paper,
      outageSeconds: Math.min(3600, Math.round(at.outageMillis / SECOND)),
    }));
}

/**
 * One row per kiosk: the items the kitchen can't make on orders still being
 * made (K31, the kiosk's staff screen), from every KDS over the LAN. An
 * alert leaves once its order is made ready; the manager settles it in the
 * command center.
 */
export const unattendedStationKitchenAlerts = defineProjection({
  name: 'unattended-station-kitchen-alerts',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each kiosk with today's items the kitchen can't make, for its staff screen, until the mark is taken back or the business day ends (the command center keeps them until a manager closes them).",
  trading: 'all',
  readsPeers: true,
  consumes: [KdsItemNotComing, BumpTakenBack],
  row: z.object({ stationId: StationId, alerts: z.array(z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, unit: Unit, item: RecordId, why: NotComing, at: Instant, day: z.string() })) }),
  stationField: 'stationId',
  keyOf: (_event, at) => (at?.kind === 'unattended' ? at.station : null),
  apply: (row, event, at) => {
    // A new business day drops the last day's alerts (the screen also shows only today's).
    const day = event.businessDay.date;
    const alerts = (row?.alerts ?? []).filter((a) => a.day === day);
    const stationId = folding(at);
    if (event.kind === 'kds item not coming') {
      const { ticketId, callNumber, unit, item, why } = event.payload;
      return { stationId, alerts: [...alerts.filter((a) => a.ticketId !== ticketId || unitKeyOf(a.unit) !== unitKeyOf(unit)), { ticketId, callNumber, unit, item, why, at: event.eventTime, day }] };
    }
    if (!event.payload.wasNotComing) return { stationId, alerts };
    return { stationId, alerts: alerts.filter((a) => a.ticketId !== event.payload.ticketId || unitKeyOf(a.unit) !== unitKeyOf(event.payload.unit)) };
  },
});

/**
 * One row per KDS: the outlet's departments with their cooks and the
 * pressure rule, as the cloud holds them. Cloud kinds only, so a station
 * rebuilds it from those few events alone; the `take kitchen setup`
 * reaction reads it and the queue takes the setup once per change.
 */
export const kdsKitchenSetup = defineProjection({
  name: 'kds-kitchen-setup',
  staffReads: { 'operations-manager': 'all' },
  intent: "Each KDS with the outlet's departments, their cooks and the pressure rule as the cloud holds them, for the KDS to take.",
  trading: 'all',
  consumes: [KitchenDepartmentSet, KitchenSettingsSet],
  row: z.object({ stationId: StationId, departments: z.array(z.object({ department: DepartmentKey, cooks: Cooks })), rule: KitchenSettings.pick({ pressurePercent: true, easedPercent: true, criticalPercent: true, criticalEasedPercent: true, pressureHoldMinutes: true, lateGraceMinutes: true, pressureMinOpenOrders: true }), changedAt: Instant }),
  stationField: 'stationId',
  keyOf: (_event, at) => (at?.kind === 'kds' ? at.station : null),
  apply: (row, event, at) => {
    const base = row ?? { stationId: folding(at), departments: [], rule: PRESSURE_RULE, changedAt: event.eventTime };
    if (event.kind === 'kitchen department set') {
      const { department, cooks } = event.payload;
      const held = base.departments.find((d) => d.department === department);
      if (row !== undefined && held?.cooks === cooks) return row;
      return { ...base, departments: held !== undefined ? base.departments.map((d) => (d.department === department ? { department, cooks } : d)) : [...base.departments, { department, cooks }], changedAt: event.eventTime };
    }
    const { pressurePercent, easedPercent, criticalPercent, criticalEasedPercent, pressureHoldMinutes, lateGraceMinutes, pressureMinOpenOrders } = event.payload.settings;
    const rule = { pressurePercent, easedPercent, criticalPercent, criticalEasedPercent, pressureHoldMinutes, lateGraceMinutes, pressureMinOpenOrders };
    if (row !== undefined && (Object.keys(rule) as (keyof typeof rule)[]).every((k) => row.rule[k] === rule[k])) return row;
    return { ...base, rule, changedAt: event.eventTime };
  },
});

export const projections = [kdsKitchenSetup, kdsTicket, kitchenQueue, kdsBoard, kdsPulse, kitchenPath, kitchenSettings, kitchenDepartments, itemCooking, kdsViews, orderPriorities, kdsPriorities, kdsOnlineOrders, outletKdsViews, kdsPeerWork, kitchenPressureBusinessDay, kitchenOrdersBusinessDay, kitchenTimesBusinessDay, kitchenAlerts, unattendedStationKitchenAlerts] as const;
