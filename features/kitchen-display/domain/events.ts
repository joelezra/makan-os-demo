import { z } from 'zod';
import { ALERT_OUTCOMES } from './values.ts';
import { Instant, OUTLET_KIND, RecordId, STATION_KIND, StaffId, StationId, defineEvent } from '@makan/contracts';
import { CookSeconds, Cooks, DayDate, DepartmentKey, PriorityNote, KdsView, NotComing, KitchenCallNumber, KitchenDepartment, KitchenOrder, KitchenOrderV1, KioskKitchenOrder, KitchenSettings, PressureWhy, PriorityReason, Unit } from './commands.ts';

// --- On the kiosk's stream -------------------------------------------------

/**
 * Version 2 of the five events that carry the kitchen's copy of an order adds
 * its snack lines (K36). An older event reads with none: its add-ons stay on
 * its bowls, as the kitchen showed them then.
 */
const withNoSnacks = <V1 extends z.ZodType<{ readonly order: z.output<typeof KitchenOrderV1> }>>(v1: V1) => (older: unknown) => {
  const read = v1.parse(older);
  return { ...read, order: { ...read.order, snacks: [] } };
};

/** A paid order handed to the kitchen: what the ticket and the paper slip show, and nothing priced. The kitchen's copy, not a sale record: no money-rules version, no tax snapshot. */
export const OrderSentToKitchen = defineEvent({
  kind: 'order sent to kitchen',
  version: 2,
  intent: 'A paid order went to the kitchen: call number, dine in or takeaway, order time, receipt number, each bowl with its clip, then snacks, then drinks.',
  // `paperDueAt`: when the kiosk prints a paper slip if no KDS has taken the order (K15: the outlet's retry time from the send).
  payload: KioskKitchenOrder.extend({ paperDueAt: Instant }),
  traits: STATION_KIND,
  upcast: { 1: (older) => ({ ...KitchenOrderV1.extend({ paperDueAt: Instant }).parse(older), snacks: [] }) },
});

/** The kiosk printed the order's paper kitchen slip; the kitchen works it from the slip (K15). */
export const OrderHandledOnPaper = defineEvent({
  kind: 'order handled on paper',
  version: 2,
  intent: 'The kiosk printed a paper kitchen slip for an order the KDS had not taken.',
  // `order`: what the slip prints (the station effect `print kitchen slip` reads it from this event alone).
  // `printOn`: the kitchen printer, or the kiosk's own as a KITCHEN COPY for staff to carry (no kitchen printer at the outlet).
  payload: z.object({ orderId: RecordId, order: KioskKitchenOrder, printOn: z.enum(['kitchen printer', 'kiosk printer']) }),
  traits: STATION_KIND,
  upcast: { 1: withNoSnacks(z.object({ orderId: RecordId, order: KitchenOrderV1, printOn: z.enum(['kitchen printer', 'kiosk printer']) })) },
});

/** The kiosk could not reach the KDS past the retry time: once per outage (K15). */
export const KdsOutageStarted = defineEvent({
  kind: 'kds outage started',
  version: 1,
  intent: 'The kiosk lost the KDS and started printing paper slips.',
  payload: z.object({ since: Instant }),
  traits: STATION_KIND,
});

/** The KDS answered the kiosk again: slips stop, the alert clears (K15). */
export const KdsOutageEnded = defineEvent({
  kind: 'kds outage ended',
  version: 1,
  intent: 'The kiosk heard from the KDS again and stopped printing paper slips.',
  payload: z.object({ since: Instant, until: Instant }),
  traits: STATION_KIND,
});

// --- On the KDS's stream ---------------------------------------------------

/**
 * One bowl or drink line as the queue sees it, fixed when the ticket
 * arrives: its department, its cook time and its start-by (the order's
 * deadline less its own cook time, so every item of an order finishes
 * together and a drink is not made long before the soup). Settings changed
 * later never move a ticket already on the board.
 */
export const QueuedUnit = z.object({ unit: Unit, department: DepartmentKey, cookSeconds: CookSeconds, startBy: Instant });

/** A manager's priority on a ticket, with who and when. */
export const TicketPriority = z.object({ manager: StaffId, at: Instant, reason: PriorityReason });

/**
 * A ticket on the board: from which kiosk, its order time and its arrival, so
 * a late delivery is in the log (K4); `restored` after a storage loss (K18).
 * `deadline` is the order time plus the outlet's target for its order type.
 * `priority`: a manager's priority the KDS held for the order before it
 * arrived, so the ticket says Priority with who and when from the start.
 */
const KdsTicketReceivedFields = { ticketId: RecordId, kiosk: StationId.nullable(), receivedAt: Instant, restored: z.boolean(), deadline: Instant, units: z.array(QueuedUnit), priority: TicketPriority.nullable() };
export const KdsTicketReceived = defineEvent({
  kind: 'kds ticket received',
  version: 2,
  intent: "A paid order, from a kiosk or online, arrived on the KDS as a ticket, with its order time, when it arrived, its deadline, each bowl, snack and drink in its department queue, and a manager's priority held for it.",
  payload: z.object({ ...KdsTicketReceivedFields, order: KitchenOrder }),
  traits: STATION_KIND,
  upcast: { 1: withNoSnacks(z.object({ ...KdsTicketReceivedFields, order: KitchenOrderV1 })) },
});

export const KdsTicketStarted = defineEvent({
  kind: 'kds ticket started',
  version: 1,
  intent: 'The cook started a ticket: from now its place in the queue never moves.',
  payload: z.object({ ticketId: RecordId }),
  traits: STATION_KIND,
});

/**
 * A bowl or drink done, with its department and when it became "Cook now"
 * there (null when it never was, a Mark all done ahead of its turn): the
 * time from then to this bump is its actual cook time, the record cook
 * times are learned from later.
 */
export const LineBumped = defineEvent({
  kind: 'line bumped',
  version: 1,
  intent: 'The cook marked a bowl, a snack or a drink done, on this KDS or on another of the outlet (K10, a team screen), with its department and when it became Cook now.',
  // `bumpedOn`, `bumpedAt`: the KDS the cook pressed it on and when; another KDS's, when this one took that bump over the LAN.
  // `notComing`: the cook marked it Can't make it (K31); it counts as done for the order.
  payload: z.object({ ticketId: RecordId, unit: Unit, department: DepartmentKey, cookNowSince: Instant.nullable(), bumpedOn: StationId, bumpedAt: Instant, notComing: NotComing.nullable() }),
  traits: STATION_KIND,
});

export const BumpTakenBack = defineEvent({
  kind: 'bump taken back',
  version: 1,
  intent: "The cook took back the last bowl, snack or drink marked done (or marked Can't make it) on an open ticket: it is open again, back in its department's queue.",
  // `back`: the unit as the queue holds it again (department, cook time, start-by and what it makes).
  // `wasNotComing`: what was taken back was a Can't make it mark, so its alert is withdrawn.
  payload: z.object({ ticketId: RecordId, unit: Unit, wasNotComing: z.boolean(), back: QueuedUnit.extend({ item: RecordId, count: z.number().int().min(1), addOns: z.array(z.object({ item: RecordId, count: z.number().int().min(1) })) }) }),
  traits: STATION_KIND,
});

/**
 * Every unit done: the order is ready, its buzzer is due, the ticket goes to
 * the Ready strip and the kiosks free its buzzer and clips (K9 to K11).
 * `readyAt` is the moment the buzzer is due, the start of the diner's
 * pickup; `first` is the one the wait figures use (K12); `alreadyServed` a
 * restored ticket cleared by hand (K18).
 */
export const KdsTicketReady = defineEvent({
  kind: 'kds ticket ready',
  version: 1,
  intent: 'Every bowl and drink of a ticket is done: the buzzer is due and its number shows on the Ready strip; or another KDS of the outlet made the order ready, and this one closes its ticket with nothing on its strip.',
  // `readyOn`: the KDS that made the order ready (this one, or the pass); `alreadyServed` puts nothing on the Ready strip (a restored ticket, or one made ready elsewhere).
  payload: z.object({ ticketId: RecordId, readyAt: Instant, first: z.boolean(), alreadyServed: z.boolean(), readyOn: StationId }),
  traits: STATION_KIND,
});

/** A ready ticket back on the board; `reopened` are the units open again (all of them from history, the one taken back). */
const KdsTicketRecalledFields = { ticketId: RecordId, reopened: z.array(Unit), deadline: Instant, units: z.array(QueuedUnit), priority: TicketPriority.nullable() };
export const KdsTicketRecalled = defineEvent({
  kind: 'kds ticket recalled',
  version: 2,
  intent: 'The cook brought a ready ticket back to the board.',
  // The order and its reopened units as queued: the queue takes the ticket back from this event alone, as it took it from `kds ticket received`.
  payload: z.object({ ...KdsTicketRecalledFields, order: KitchenOrder }),
  traits: STATION_KIND,
  upcast: { 1: withNoSnacks(z.object({ ...KdsTicketRecalledFields, order: KitchenOrderV1 })) },
});

/** A kiosk's paper order on the KDS: counted, never live; `wasLive` when it took a ticket off the board, with the units already done (K17). */
const KdsTicketHandledOnPaperFields = { ticketId: RecordId, kiosk: StationId, wasLive: z.boolean(), doneBefore: z.array(Unit) };
export const KdsTicketHandledOnPaper = defineEvent({
  kind: 'kds ticket handled on paper',
  version: 2,
  intent: 'An order the kitchen worked from a paper slip, counted on the KDS and never shown as live work.',
  payload: z.object({ ...KdsTicketHandledOnPaperFields, order: KitchenOrder }),
  traits: STATION_KIND,
  upcast: { 1: withNoSnacks(z.object({ ...KdsTicketHandledOnPaperFields, order: KitchenOrderV1 })) },
});

/** The manager's priority, as the KDS took it: copied fields name who and when (`order` is the manager's order on the cloud stream). */
/** `held`: the order was not on this KDS yet, so the queue holds the priority until it arrives (the ticket has none to show till then). */
const PriorityTaken = z.object({ order: RecordId, ticketId: RecordId, manager: StaffId, reason: PriorityReason, orderedAt: Instant, held: z.boolean() });

export const KdsTicketPrioritised = defineEvent({
  kind: 'kds ticket prioritised',
  version: 1,
  intent: "The KDS took a manager's priority: an open order goes to the front of the queue, behind orders already started; for an order not yet on the KDS the priority is held until it arrives.",
  payload: PriorityTaken,
  traits: STATION_KIND,
});

export const KdsTicketUnprioritised = defineEvent({
  kind: 'kds ticket unprioritised',
  version: 1,
  intent: "The KDS put an order back in its place by its deadline, a manager having taken its priority off.",
  payload: PriorityTaken.omit({ reason: true }),
  traits: STATION_KIND,
});

/** The kitchen came under pressure: once per change, with the why (spec of Joel 18 Nov: one signal, never an alert per late order). */
export const KitchenUnderPressure = defineEvent({
  kind: 'kitchen under pressure',
  version: 1,
  intent: 'The predicted share of open orders missing their target crossed the setting: the kitchen is under pressure, and the event says where and why.',
  // `level`: under pressure (warn) or critical; one event each time the level rises.
  payload: z.object({ why: PressureWhy, since: Instant, level: z.enum(['under pressure', 'critical']) }),
  traits: STATION_KIND,
});

export const KitchenPressureEased = defineEvent({
  kind: 'kitchen pressure eased',
  version: 1,
  intent: 'The predicted share of open orders missing their target fell back below the eased setting and held there.',
  // `to`: the level it eased to, under pressure (from critical) or normal; `since`: when the level it left began.
  payload: z.object({ why: PressureWhy, since: Instant, until: Instant, to: z.enum(['under pressure', 'normal']) }),
  traits: STATION_KIND,
});

/** A kiosk went silent on the LAN for over a minute: paper slips may be coming (K20). */
export const StationLinkLost = defineEvent({
  kind: 'station link lost',
  version: 1,
  intent: 'The KDS has not heard from a kiosk for over a minute.',
  payload: z.object({ kiosk: StationId, lastHeardAt: Instant }),
  traits: STATION_KIND,
});

export const StationLinkBack = defineEvent({
  kind: 'station link back',
  version: 1,
  intent: 'The KDS hears from a kiosk again.',
  payload: z.object({ kiosk: StationId, lastHeardAt: Instant }),
  traits: STATION_KIND,
});

// --- The outlet's settings and the manager's orders, on the cloud stream ---

/** An outlet's kitchen settings from now on, and the ones they replaced; the envelope carries the manager and the time (K22a). */
export const KitchenSettingsSet = defineEvent({
  kind: 'kitchen settings set',
  version: 1,
  intent: "An outlet's kitchen settings changed, with the values they replaced.",
  payload: z.object({ settings: KitchenSettings, was: KitchenSettings }),
  traits: OUTLET_KIND,
});

export const KitchenDepartmentSet = defineEvent({
  kind: 'kitchen department set',
  version: 1,
  intent: "A department of the outlet's kitchen was added or changed: its name, cooks, default cook time and whether it takes unnamed items.",
  payload: KitchenDepartment,
  traits: OUTLET_KIND,
});

export const ItemCookingSet = defineEvent({
  kind: 'item cooking set',
  version: 1,
  intent: "A menu item now names the department that makes it and its cook time, or none to take the department's.",
  payload: z.object({ itemId: RecordId, department: DepartmentKey, cookSeconds: CookSeconds.nullable() }),
  traits: OUTLET_KIND,
});

/** A manager's priority on an order, on the cloud stream: the envelope carries the manager and the time. */
export const OrderPrioritised = defineEvent({
  kind: 'order prioritised',
  version: 1,
  intent: 'A manager put an order at the front of the kitchen queue, with the reason they picked.',
  payload: z.object({ order: RecordId, ticketId: RecordId, reason: PriorityReason }),
  traits: OUTLET_KIND,
});

export const OrderUnprioritised = defineEvent({
  kind: 'order unprioritised',
  version: 1,
  intent: 'A manager took the priority off an order.',
  payload: z.object({ order: RecordId, ticketId: RecordId }),
  traits: OUTLET_KIND,
});

/** A KDS's assigned view from now on; the envelope carries the manager and the time. */
export const KdsViewSet = defineEvent({
  kind: 'kds view set',
  version: 1,
  intent: 'A manager assigned a KDS the view it boots into: the whole order or one department.',
  payload: z.object({ stationId: StationId, view: KdsView }),
  traits: OUTLET_KIND,
});

/** The departments' cooks and the pressure rule the KDS queues by from now: the one moment a setting change re-sorts its queue. */
export const KitchenSetupTaken = defineEvent({
  kind: 'kitchen setup taken',
  version: 1,
  intent: "The KDS took the outlet's kitchen departments, their cooks and the pressure rule as they reached it: its queue re-sorts once, at that moment.",
  payload: z.object({ departments: z.array(z.object({ department: DepartmentKey, cooks: Cooks })), rule: KitchenSettings.pick({ pressurePercent: true, easedPercent: true, criticalPercent: true, criticalEasedPercent: true, pressureHoldMinutes: true, lateGraceMinutes: true, pressureMinOpenOrders: true }) }),
  traits: STATION_KIND,
});

/** K32: a ticket still open when the next business day starts: not served, listed in that day's report, off the new day's board. */
export const KdsTicketLeftUnfinished = defineEvent({
  kind: 'kds ticket left unfinished',
  version: 1,
  intent: "A ticket still open when the KDS started the next business day: it is not served, leaves the board, and the new day's report lists it with its order and age.",
  payload: z.object({ ticketId: RecordId, day: DayDate, placedAt: Instant }),
  traits: STATION_KIND,
});

/** K31: the staff alert for an item the kitchen can't make, raised on the KDS the cook pressed it on. */
export const KdsItemNotComing = defineEvent({
  kind: 'kds item not coming',
  version: 1,
  intent: "A cook marked a paid item Can't make it: the alert names the order, its buzzer, the item and why, for the cashier or manager to swap or refund.",
  payload: z.object({ ticketId: RecordId, callNumber: KitchenCallNumber, unit: Unit, item: RecordId, why: NotComing }),
  traits: STATION_KIND,
});

/** A manager settled an item the kitchen can't make. */
export const KitchenAlertClosed = defineEvent({
  kind: 'kitchen alert closed',
  version: 1,
  intent: "A manager settled an item the kitchen can't make: swapped for another, or refunded at the counter.",
  payload: z.object({ ticketId: RecordId, unit: Unit, outcome: z.enum(ALERT_OUTCOMES), note: PriorityNote.nullable() }),
  traits: OUTLET_KIND,
});

/** The kiosk's printer printed a paper kitchen slip (station effect `print kitchen slip`), or gave up on it: staff then write it by hand. */
export const KitchenSlipPrinted = defineEvent({
  kind: 'kitchen slip printed',
  version: 1,
  intent: "The kiosk's printer printed the paper kitchen slip of an order no kitchen screen took.",
  payload: z.object({ orderId: RecordId }),
  traits: STATION_KIND,
});

export const KitchenSlipNotPrinted = defineEvent({
  kind: 'kitchen slip not printed',
  version: 1,
  intent: "The kiosk's printer could not print an order's paper kitchen slip in time: staff write the order by hand.",
  payload: z.object({ orderId: RecordId, why: z.enum(['paper out', 'offline', 'gave up']) }),
  traits: STATION_KIND,
});

export const events = [
  OrderSentToKitchen,
  OrderHandledOnPaper,
  KdsOutageStarted,
  KdsOutageEnded,
  KdsTicketReceived,
  KdsTicketStarted,
  LineBumped,
  BumpTakenBack,
  KdsTicketReady,
  KdsTicketRecalled,
  KdsTicketHandledOnPaper,
  KdsTicketPrioritised,
  KdsTicketUnprioritised,
  KitchenUnderPressure,
  KitchenPressureEased,
  StationLinkLost,
  StationLinkBack,
  KitchenSettingsSet,
  KitchenDepartmentSet,
  ItemCookingSet,
  OrderPrioritised,
  OrderUnprioritised,
  KdsViewSet,
  KdsItemNotComing,
  KitchenAlertClosed,
  KdsTicketLeftUnfinished,
  KitchenSetupTaken,
  KitchenSlipPrinted,
  KitchenSlipNotPrinted,
] as const;
