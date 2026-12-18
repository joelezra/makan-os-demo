import { z } from 'zod';
import { OPERATIONS_GATE, Instant, OutletId, RecordId, StaffId, StationId, defineCommand } from '@makan/contracts';
import { MOST_GRAMS } from '../../bill-and-receipt/domain/values.ts';
import { FULFILMENTS } from '../../ordering-site/domain/values.ts';
import { ALERT_OUTCOMES, BOWLS_MOST, CALL_NUMBER_MOST, CLOCK_FORMATS, DEPARTMENTS_MOST, DINING, DRINK_LINES_MOST, KDS_LANGUAGES, KDS_TEXT_SIZES, KDS_THEMES, NOT_COMING_REASONS, ORDER_LINES_MOST, PRESSURE_LEVELS, PRIORITY_REASONS, REASON_MOST, SNACK_LINES_MOST, TOKEN_MOST } from './values.ts';

/** A kitchen department's key, as the outlet names it: `soup`, `stir-fry`, `drinks`. */
export const DepartmentKey = z.string().regex(/^[a-z][a-z0-9-]{0,23}$/).brand<'DepartmentKey'>();

/** A department's name on the screen's filter ("Soup", "Stir-fry", "Drinks"). */
const DepartmentName = z.string().trim().min(1).max(24).brand<'DepartmentName'>();

/** Cooks working at once in a department: its first that many items are "Cook now". */
export const Cooks = z.number().int().min(1).max(10);

/** A turnaround target, from payment to ready, in minutes. */
const TargetMinutes = z.number().int().min(1).max(60);

/** How long an item takes to cook, in seconds. */
export const CookSeconds = z.number().int().min(10).max(3_600);

/** A note as a manager typed it, held to its rule by the decider; the schema only bounds what a request carries. */
const TypedNote = z.string().max(2_000).brand<'TypedNote'>();

/** The note an Other priority reason keeps: trimmed, 1 to 200 characters. */
export const PriorityNote = z.string().min(1).max(REASON_MOST).brand<'PriorityNote'>();

/** A business day's date, as an event names one: 2026-11-18. */
export const DayDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).brand<'DayDate'>();

/** Why an item is not coming, as it is kept: one from the list, and the note when it is Other (K31). */
export const NotComing = z.object({ reason: z.enum(NOT_COMING_REASONS), note: PriorityNote.nullable() });

/** A priority's reason as it is kept: one from the list, and the note when it is Other (K27). */
export const PriorityReason = z.object({ reason: z.enum(PRIORITY_REASONS), note: PriorityNote.nullable() });

/** A buzzer or clip number, 1 to the pool's cap: the buzzer is the order's call number (K10), a clip names one bowl (K6). */
export const TokenNumber = z.number().int().min(1).max(TOKEN_MOST).brand<'TokenNumber'>();

/** The number a ticket is called by: the buzzer of a kiosk order, the W call number of an online one (`online` says which). */
export const KitchenCallNumber = z.number().int().min(1).max(CALL_NUMBER_MOST);

/** The small receipt number printed on the receipt and the slip, so a ticket matches a receipt (section 3 item 6). */
export const ReceiptNumber = z.number().int().positive().brand<'ReceiptNumber'>();

/** A bowl's, a snack line's or a drink line's place on its order, from 1, in the order the kiosk took them. */
const Position = z.number().int().min(1).max(ORDER_LINES_MOST);

/** What the cook bumps once: a bowl with its soup, spice and add-ons, a snack line or a drink line (K7, K36). */
const UnitPart = z.enum(['bowl', 'snack', 'drink']);
export const Unit = z.object({ part: UnitPart, position: Position });

const KitchenChoice = z.object({ option: RecordId, count: z.number().int().min(1).max(10) });

/**
 * One bowl as the kitchen sees it (section 3 item 3): its clip (none on an
 * online bowl), its net grams as the scale locked them or its portions
 * weigh, its soup, its spice only when that soup has one, its add-ons with
 * counts and its remark chips. An online bowl adds `ingredients`, each one
 * the diner picked with its portions and grams, and `choices`. Items are
 * menu ids, never names: the KDS shows them in its own language (Q5). No
 * amount.
 */
export const KitchenBowl = z.object({
  position: Position.max(BOWLS_MOST),
  clip: TokenNumber.nullable(),
  // Any bowl billing prices (bill-and-receipt MOST_GRAMS): a paid order is never refused by the kitchen.
  grams: z.number().int().min(1).max(MOST_GRAMS),
  soup: RecordId,
  spice: RecordId.nullable(),
  addOns: z.array(z.object({ item: RecordId, count: z.number().int().min(1).max(99) })).max(60),
  remarks: z.array(RecordId).max(10),
  ingredients: z.array(z.object({ menuItemId: RecordId, portions: z.number().int().min(1).max(20), grams: z.number().int().min(1).max(MOST_GRAMS) })).max(40).optional(),
  choices: z.array(KitchenChoice).max(20).optional(),
});

/** One drink line: not tied to a bowl, on the kitchen ticket (no drink bar at Kampong Mala, Q11). */
export const KitchenDrink = z.object({ position: Position, item: RecordId, count: z.number().int().min(1).max(99), choices: z.array(KitchenChoice).max(10).optional() });

/**
 * One snack line (K36, Joel 29 Nov): an order line that is not a drink, an
 * item in its own right like a drink, never under a bowl. A bowl's `addOns`
 * stay only for orders the kitchen took before snacks: a kiosk now sends
 * every add-on line here.
 */
export const KitchenSnack = z.object({ position: Position, item: RecordId, count: z.number().int().min(1).max(99), choices: z.array(KitchenChoice).max(10).optional() });

/** What marks an online order on the kitchen's copy: pickup or delivery, and when it is due (null when the site quoted no time). */
export const KitchenOnline = z.object({ fulfilment: z.enum(FULFILMENTS), dueAt: Instant.nullable() });

/**
 * The kitchen's own copy of a paid order (design 2026-11-18, shape B): built
 * from the bill at the moment payment is confirmed, holding only what a
 * ticket and a paper slip show. It has no money field, so no amount can
 * reach the kitchen (mvp KDS rule 11). A kiosk order has a buzzer, a clip
 * on every bowl and a receipt number; an online order has its W call number,
 * no clip and no receipt number, and `online`.
 */
export const KitchenOrder = z.object({
  orderId: RecordId,
  callNumber: KitchenCallNumber,
  dining: z.enum(DINING),
  /** When payment was confirmed: the ticket's clock runs from here, never from arrival (K4). */
  placedAt: Instant,
  receiptNumber: ReceiptNumber.nullable(),
  bowls: z.array(KitchenBowl).max(BOWLS_MOST),
  snacks: z.array(KitchenSnack).max(SNACK_LINES_MOST),
  drinks: z.array(KitchenDrink).max(DRINK_LINES_MOST),
  online: KitchenOnline.optional(),
});

/** A kiosk's order as it sends it: a buzzer, a clip on every bowl and a receipt number, never `online`. */
export const KioskKitchenOrder = KitchenOrder.omit({ online: true }).extend({
  callNumber: TokenNumber,
  receiptNumber: ReceiptNumber,
  bowls: z.array(KitchenBowl.extend({ clip: TokenNumber })).max(BOWLS_MOST),
});

/** The kitchen's copy of an order as kiosks sent it before snacks (K36): every add-on in a bowl. Read only to upcast older events. */
export const KitchenOrderV1 = KioskKitchenOrder.omit({ snacks: true });

/** A ticket is named by its order at Kampong Mala: one department, one ticket per order (K2). */
const TicketBody = { ticketId: RecordId };

/** Every kitchen command is decided at a station and runs on a closed day: the KDS never refuses a ticket over the day (B9). */
const station = { authority: 'station', whenClosed: 'runs' } as const;

// --- The kiosk's half ------------------------------------------------------

export const SendOrderToKitchen = {
  ...defineCommand({
    kind: 'send order to kitchen',
    intent: "The kiosk hands a paid order to the kitchen: one record of what the ticket and the paper slip show, sent to the KDS over the shop's LAN. Issued when payment is confirmed, never earlier (K1).",
    actorKinds: ['device'],
    schema: KioskKitchenOrder,
  }),
  ...station,
};

export const HandOrderToPaper = {
  ...defineCommand({
    kind: 'hand order to paper',
    intent: 'The kiosk prints a paper kitchen slip for an order the KDS has not taken within the retry time, and keeps selling (K15). The runtime issues it, never a person.',
    actorKinds: ['device'],
    schema: z.object({ orderId: RecordId }),
  }),
  ...station,
};

/** The station effect `print kitchen slip` settles the slip it was asked for: printed, or not (the printer is out of paper or offline, or it gave up). The runtime issues them, never a person. */
export const RecordKitchenSlipPrinted = {
  ...defineCommand({
    kind: 'record kitchen slip printed',
    intent: "The kiosk records that its printer printed an order's paper kitchen slip. The station effect issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ orderId: RecordId }),
  }),
  ...station,
};

export const RecordKitchenSlipNotPrinted = {
  ...defineCommand({
    kind: 'record kitchen slip not printed',
    intent: "The kiosk records that its printer could not print an order's paper kitchen slip in time, so staff write it by hand. The station effect issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ orderId: RecordId, why: z.enum(['paper out', 'offline', 'gave up']) }),
  }),
  ...station,
};

export const EndKdsOutage = {
  ...defineCommand({
    kind: 'end kds outage',
    intent: 'The kiosk records that the KDS answers again after an outage: it stops printing slips and its alert clears (K15). The runtime issues it, never a person.',
    actorKinds: ['device'],
    schema: z.object({ heardAt: Instant }),
  }),
  ...station,
};

// --- The KDS's half --------------------------------------------------------

export const ReceiveKdsTicket = {
  ...defineCommand({
    kind: 'receive kds ticket',
    intent: "The KDS puts an order a kiosk sent, or a paid online order, on its board as a ticket, its clock running from the order time. The runtime issues it once per order it holds, never a person.",
    actorKinds: ['device'],
    schema: z.object({ orderId: RecordId, kiosk: StationId.nullable() }),
  }),
  ...station,
};

export const StartKdsTicket = {
  ...defineCommand({
    kind: 'start kds ticket',
    intent: 'The cook starts a ticket: queue time ends and cook time begins (K8).',
    actorKinds: ['device', 'staff'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

export const BumpLine = {
  ...defineCommand({
    kind: 'bump line',
    intent: 'The cook marks one bowl, snack line or drink line done; the last one serves the ticket (K7, K9).',
    actorKinds: ['device', 'staff'],
    schema: z.object({ ...TicketBody, part: UnitPart, position: Position }),
  }),
  ...station,
};

/**
 * K31: a cook marks a paid bowl or drink "Can't make it", with a reason. It
 * counts as done for the order (the order can be made ready without it) and
 * raises a staff alert for the cashier or manager to swap or refund; the KDS
 * never refunds.
 */
export const MarkItemNotComing = {
  ...defineCommand({
    kind: 'mark item not coming',
    intent: "The cook marks a paid bowl, snack or drink Can't make it, with a reason from the list (Other with a short note): the order can be made ready without it, and a staff alert names the order, its buzzer and the item for a swap or a refund.",
    actorKinds: ['device', 'staff'],
    schema: z.object({ ...TicketBody, part: UnitPart, position: Position, reason: z.enum(NOT_COMING_REASONS), note: TypedNote.optional() }),
  }),
  ...station,
};

/** K32: the KDS ends a ticket still open when the next business day started. The runtime issues it, never a person. */
export const EndUnfinishedKdsTicket = {
  ...defineCommand({
    kind: 'end unfinished kds ticket',
    intent: "The KDS ends a ticket still open from a business day that has ended: not served, off the new day's board, listed in that day's report. The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

/**
 * A KDS takes a bump another KDS of the outlet recorded (K10): a team
 * screen's bump reaches the pass and the other teams. The runtime issues it,
 * never a person, keyed by the bump, so a second sighting is a replay.
 */
export const TakePeerBump = {
  ...defineCommand({
    kind: 'take peer bump',
    intent: "The KDS records a bump another KDS of the outlet made (a team screen's bowl or drink done), so the pass and every screen see the order's progress. It never rings the buzzer while the outlet has a pass. The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ ...TicketBody, part: UnitPart, position: Position, bumpedOn: StationId, bumpedAt: Instant, notComing: NotComing.nullable() }),
  }),
  ...station,
};

/** A KDS closes its ticket once another KDS of the outlet made the order ready (the pass served it): nothing on its own Ready strip, the buzzer rung once. */
export const TakePeerReady = {
  ...defineCommand({
    kind: 'take peer ready',
    intent: 'The KDS closes its ticket of an order another KDS of the outlet made ready, with nothing on its own Ready strip, so the buzzer rings once. The runtime issues it, never a person.',
    actorKinds: ['device'],
    schema: z.object({ ...TicketBody, readyOn: StationId }),
  }),
  ...station,
};

export const BumpKdsTicket = {
  ...defineCommand({
    kind: 'bump kds ticket',
    intent: 'The cook marks every bowl and drink left on a ticket done at once, which serves it: one bump is still recorded per bowl and drink (K9).',
    actorKinds: ['device', 'staff'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

export const TakeBackBump = {
  ...defineCommand({
    kind: 'take back bump',
    intent: "The cook takes back the last bowl or drink marked done on an open ticket, or a Can't make it mark: it is open again in its department's queue. A ready ticket comes back by recall instead.",
    actorKinds: ['device', 'staff'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

export const RecallKdsTicket = {
  ...defineCommand({
    kind: 'recall kds ticket',
    intent: "The cook brings a served ticket back from the Ready strip or the day's history, every bowl and drink open again, while its business day is open (K12).",
    actorKinds: ['device', 'staff'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

export const CloseRestoredKdsTicket = {
  ...defineCommand({
    kind: 'close restored kds ticket',
    intent: 'The cook clears a ticket restored after the KDS lost its storage as already served: no Ready strip, no buzzer, out of the wait figures (K18).',
    actorKinds: ['device', 'staff'],
    schema: z.object(TicketBody),
  }),
  ...station,
};

export const MoveKdsTicketToPaper = {
  ...defineCommand({
    kind: 'move kds ticket to paper',
    intent: "The KDS records a kiosk's paper order as handled on paper: on the paper count, never live; a live ticket leaves the board with a notice to check what was started (K16, K17). The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ orderId: RecordId, kiosk: StationId }),
  }),
  ...station,
};

export const RecordStationLink = {
  ...defineCommand({
    kind: 'record station link',
    intent: 'The KDS records that a kiosk went silent for over a minute, or was heard again (K20). The runtime issues it, never a person.',
    actorKinds: ['device'],
    schema: z.object({ kiosk: StationId, heard: z.boolean(), lastHeardAt: Instant }),
  }),
  ...station,
};

/**
 * Why the kitchen is under pressure, carried on the event so an agent or a
 * manager reads the cause without a screen: the predicted share of open
 * orders that will miss their target, the department that is the
 * bottleneck (its waiting cook minutes and its cooks), and orders coming in
 * against bowls and drinks going out, per minute over the last 15 minutes.
 */
export const PressureWhy = z.object({
  missPercent: z.number().int().min(0).max(100),
  bottleneck: z.object({ department: DepartmentKey, waitingCookSeconds: z.number().int().min(0), cooks: Cooks }),
  overall: z.object({ waitingCookSeconds: z.number().int().min(0), cooks: z.number().int().min(1) }),
  ordersPerMinute: z.number().min(0),
  bumpsPerMinute: z.number().min(0),
});

export const RecordKitchenPressure = {
  ...defineCommand({
    kind: 'record kitchen pressure',
    intent: "The KDS records the kitchen's pressure level when it changes: under pressure or critical as the predicted share of orders missing their target crosses the outlet's settings, and back down as it eases, once per change, held a minimum time so it never flaps. The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ level: z.enum(PRESSURE_LEVELS), why: PressureWhy }),
  }),
  ...station,
};

/** The fields of a manager's priority order a KDS copies onto its answer, so a reader of its stream sees who and when without the cloud's. */
const PriorityOrderFields = { order: RecordId, ticketId: RecordId, manager: StaffId, orderedAt: Instant };

export const ApplyPriority = {
  ...defineCommand({
    kind: 'apply priority',
    intent: "The KDS takes a manager's priority on an order, or its removal, the first time it sees it: the order goes to the front of the queue behind orders already started, or back to its place. A priority for an order not yet on this KDS is held and applies when the order arrives; one for an order already ready or on paper is refused, and the manager's order stays in the cloud's log. The runtime issues it with the order's id as the command id, so a second sighting is a replay.",
    actorKinds: ['device'],
    // The reason rides only on a priority (the manager gave one); taking it off has none.
    schema: z.discriminatedUnion('prioritised', [z.object({ ...PriorityOrderFields, prioritised: z.literal(true), reason: PriorityReason }), z.object({ ...PriorityOrderFields, prioritised: z.literal(false) })]),
  }),
  ...station,
};

// --- The outlet's settings and the manager's orders (cloud) ----------------

/** The kitchen settings as a manager saves them: every field given, so nothing changes by a silent default (K22a). */
export const KitchenSettings = z.object({
  warnMinutes: z.number().int().min(1).max(120),
  overdueMinutes: z.number().int().min(1).max(180),
  /** The turnaround the kitchen aims for, from payment to ready, per order type: an order's deadline is its placed time plus this, unless its departments set their own (K25). */
  dineInTargetMinutes: TargetMinutes,
  takeawayTargetMinutes: TargetMinutes,
  /** The predicted share of open orders missing their target at which the kitchen is under pressure (at least 2%, so an eased share can sit below it), and the lower share below which it eases (hysteresis; at least 1%, since no share is below 0%). */
  pressurePercent: z.number().int().min(2).max(100),
  easedPercent: z.number().int().min(1).max(99),
  /** The share at which the kitchen is critical (above the pressure share; default 40%, twice it), and the lower share below which critical drops back to under pressure. */
  criticalPercent: z.number().int().min(3).max(100),
  criticalEasedPercent: z.number().int().min(2).max(99),
  /** The least time a pressure state holds before it may change again, so it never flaps. */
  pressureHoldMinutes: z.number().int().min(1).max(60),
  /** How far past its deadline an order must be predicted ready before it counts as late for pressure (K28): a minute's slip is not a rush. */
  lateGraceMinutes: z.number().int().min(0).max(30),
  /** The fewest open orders at which the kitchen can be under pressure (K28): two late orders of three is not a rush. */
  pressureMinOpenOrders: z.number().int().min(1).max(100),
  chime: z.boolean(),
  language: z.enum(KDS_LANGUAGES),
  clock: z.enum(CLOCK_FORMATS),
  readyStripMinutes: z.number().int().min(1).max(30),
  paperAfterSeconds: z.number().int().min(10).max(300),
  /** Whether the outlet has a kitchen printer (Joel, 19 Nov; Kampong Mala off until known). Without one a paper slip prints on the kiosk's own printer as a KITCHEN COPY and alerts staff to carry it to the kitchen. */
  kitchenPrinter: z.boolean(),
  /** The text size the outlet's kitchen screens start with. */
  textSize: z.enum(KDS_TEXT_SIZES),
  restoredCutoffMinutes: z.number().int().min(5).max(240),
  theme: z.enum(KDS_THEMES),
});

export const TakeKitchenSetup = {
  ...defineCommand({
    kind: 'take kitchen setup',
    intent: "The KDS takes the outlet's departments, their cooks and the pressure rule as they reach it: the queue re-sorts once, at that moment, never on the clock; orders already on the board keep the cook times they arrived with. The runtime issues it, never a person.",
    actorKinds: ['device'],
    schema: z.object({ departments: z.array(z.object({ department: DepartmentKey, cooks: Cooks })).max(DEPARTMENTS_MOST), rule: KitchenSettings.pick({ pressurePercent: true, easedPercent: true, criticalPercent: true, criticalEasedPercent: true, pressureHoldMinutes: true, lateGraceMinutes: true, pressureMinOpenOrders: true }) }),
  }),
  ...station,
};

export const SetKitchenSettings = defineCommand({
  kind: 'set kitchen settings',
  intent: "A manager sets an outlet's kitchen settings: warn and overdue minutes, the target turnaround for dine in and for takeaway, when the kitchen counts as under pressure and when it eases, the chime, the language, the clock format, the Ready strip time, the paper slip retry time, the restored cutoff and the theme. Every KDS of the outlet shows the new values; open tickets recolour at once (K22a).",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, settings: KitchenSettings }),
});

/**
 * A department of the outlet's kitchen: the place that makes some items,
 * with the cooks working there at once and the cook time of an item that
 * names none of its own, and its own target per order type when it differs
 * from the outlet's. Kampong Mala: Soup with 2 cooks, Stir-fry with 2,
 * Drinks with 1, none with its own target. Exactly one department takes an
 * item no department names.
 */
export const KitchenDepartment = z.object({
  department: DepartmentKey,
  name: DepartmentName,
  cooks: Cooks,
  cookSeconds: CookSeconds,
  takesUnnamed: z.boolean(),
  /** The department's own target per order type, null for the outlet's: an order takes the longest target among its departments, so its items still finish together (K25). */
  dineInTargetMinutes: TargetMinutes.nullable(),
  takeawayTargetMinutes: TargetMinutes.nullable(),
});

export const SetKitchenDepartment = defineCommand({
  kind: 'set kitchen department',
  intent: "A manager adds or changes a department of the outlet's kitchen: its name, how many cooks work there at once, the cook time of an item that names none, its own target per order type if any, and whether it takes items no department names.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  // One object, every field given (explicit config): the CLI reads it whole from --from, false included.
  schema: z.object({ outletId: OutletId, kitchenDepartment: KitchenDepartment }),
});

export const SetItemCooking = defineCommand({
  kind: 'set item cooking',
  intent: "A manager names the department that makes a menu item, a soup or base for a bowl, a snack or a drink, and its cook time, or none to take the department's.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, itemId: RecordId, department: DepartmentKey, cookSeconds: CookSeconds.nullable() }),
});

export const PrioritiseOrder = defineCommand({
  kind: 'prioritise order',
  intent: 'A manager puts an order at the front of the kitchen queue, behind orders already started, with a reason picked from the list (Other with a short note), kept in the audit trail; the ticket says Priority.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, ticketId: RecordId, reason: z.enum(PRIORITY_REASONS), note: TypedNote.optional() }),
});

export const UnprioritiseOrder = defineCommand({
  kind: 'unprioritise order',
  intent: 'A manager takes the priority off an order: it goes back to its place by its deadline.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, ticketId: RecordId }),
});

/** The view a KDS boots into: the whole order (design 5's columns) or one department's items in its own queue order. */
export const KdsView = z.discriminatedUnion('show', [z.object({ show: z.literal('whole order') }), z.object({ show: z.literal('department'), department: DepartmentKey })]);

export const CloseKitchenAlert = defineCommand({
  kind: 'close kitchen alert',
  intent: "A manager settles an item the kitchen can't make: swapped for another, or refunded at the counter (the refund itself is a payment). The alert closes on every screen.",
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  // `note`: what the manager found, required when the cook picked Other on the KDS (no keyboard there).
  schema: z.object({ outletId: OutletId, ticketId: RecordId, part: UnitPart, position: Position, outcome: z.enum(ALERT_OUTCOMES), note: TypedNote.optional() }),
});

export const SetKdsView = defineCommand({
  kind: 'set kds view',
  intent: 'A manager assigns a KDS of the outlet the view it boots into: the whole order, or one department, so each kitchen team gets its own screen with no code.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({ outletId: OutletId, stationId: StationId, view: KdsView }),
});

export const commands = [
  SendOrderToKitchen,
  HandOrderToPaper,
  RecordKitchenSlipPrinted,
  RecordKitchenSlipNotPrinted,
  EndKdsOutage,
  ReceiveKdsTicket,
  StartKdsTicket,
  BumpLine,
  BumpKdsTicket,
  MarkItemNotComing,
  EndUnfinishedKdsTicket,
  TakeKitchenSetup,
  TakePeerBump,
  TakePeerReady,
  TakeBackBump,
  RecallKdsTicket,
  CloseRestoredKdsTicket,
  MoveKdsTicketToPaper,
  RecordStationLink,
  RecordKitchenPressure,
  ApplyPriority,
  SetKitchenSettings,
  SetKitchenDepartment,
  SetItemCooking,
  PrioritiseOrder,
  UnprioritiseOrder,
  SetKdsView,
  CloseKitchenAlert,
] as const;
