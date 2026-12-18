import { GROUP_ROW, StationId, accept, addSeconds, atStation, businessDayAt, deciderFor, isBefore, marketAt, minutesBetween, recordIdOf, refuse, row, type Instant } from '@makan/contracts';
import { market, outlets, stations, type OutletRow } from '../../organisation/domain/index.ts';
import { DayDate, DepartmentKey, PriorityNote } from './commands.ts';
import { BumpTakenBack, ItemCookingSet, KitchenSetupTaken, KitchenSlipNotPrinted, KitchenSlipPrinted, KdsOutageEnded, KdsOutageStarted, KdsTicketHandledOnPaper, OrderHandledOnPaper, KdsTicketPrioritised, KdsTicketReady, KdsTicketReceived, KdsTicketRecalled, KdsTicketStarted, KdsItemNotComing, KdsTicketLeftUnfinished, KdsTicketUnprioritised, KdsViewSet, KitchenAlertClosed, KitchenDepartmentSet, KitchenPressureEased, KitchenSettingsSet, KitchenUnderPressure, LineBumped, OrderPrioritised, OrderSentToKitchen, OrderUnprioritised } from './events.ts';
import type { declared } from './manifest.ts';
import { itemCooking, kdsBoard, kdsOnlineOrders, kdsTicket, kdsViews, kitchenDepartments, kitchenPath, kitchenQueue, kitchenSettings, orderPriorities, outletKdsViews, ticketKey } from './projections.ts';
import { kitchenAlerts } from './kitchen-alerts.ts';
import { openUnitsOf } from './folds.ts';
import { lineOf, placeOrder, type QueueSetup } from './queue.ts';
import { DEFAULT_KITCHEN_DEPARTMENTS, DEFAULT_KITCHEN_SETTINGS, DEPARTMENTS_MOST, REASON_MOST } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

const notBuilt = (): never => {
  throw new Error('kitchen-display: not built yet');
};

/** A station command whose logic comes with a later slice. */
const later = { load: () => ({}), decide: notBuilt };

/** The outlet a station command is decided at: the station's binding, stamped on the command by the station runtime. */
const outletOf = (command: { readonly stationContext?: { readonly outletId: string } }) => command.stationContext?.outletId ?? '';
const stationOf = (command: { readonly stationContext?: { readonly stationId: string } }) => command.stationContext?.stationId ?? '';

/** An outlet-scoped event the cloud writes: the outlet and the business day in its market's zone (as bill-and-receipt's and crm's). */
function outletScope(outlet: OutletRow, at: Instant, groupMarket: Parameters<typeof marketAt>[1]) {
  const local = marketAt(outlet, groupMarket);
  return { outletId: outlet.outletId, businessDay: businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: outlet.reportingHour }) };
}

/** A manager's command on one order of an outlet: the outlet, its market and the order's priority as the cloud holds it. */
const onOrder = {
  load: (command: { readonly body: { readonly outletId: string; readonly ticketId: string } }) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), priority: row(orderPriorities, `${command.body.outletId} ${command.body.ticketId}`) }),
};

/** A KDS command on one ticket: the ticket as this KDS holds it, and the queue (each unit's Cook now time). */
const onTicket = {
  load: (command: { readonly body: { readonly ticketId: string }; readonly stationContext?: { readonly stationId: string; readonly outletId: string } }) => ({
    ticket: row(kdsTicket, ticketKey(stationOf(command), command.body.ticketId)),
    queue: row(kitchenQueue, stationOf(command)),
    view: row(kdsViews, `${outletOf(command)} ${stationOf(command)}`),
    outletViews: row(outletKdsViews, outletOf(command)),
  }),
};

/**
 * Pure: state in through `load`, a decision out (kds.md, design
 * 2026-11-18). The kiosk sends a paid order to the kitchen; the KDS takes it
 * as a ticket with its deadline and each unit in its department, as the
 * outlet's settings say at that moment; the cook starts it and marks its
 * bowls and drinks done, and the last one makes it ready.
 */
export const decider = define({
  'send order to kitchen': on('send order to kitchen', {
    load: (command) => ({ path: row(kitchenPath, stationOf(command)), settings: row(kitchenSettings, outletOf(command)) }),
    decide: (state, command) => {
      const { orderId } = command.body;
      // Sent once today, whatever the KDS did with it since (still untaken, taken, ready or on paper).
      const sent = state.path?.sentToday.includes(orderId) === true || state.path?.untaken.some((u) => u.orderId === orderId) === true;
      if (sent) return refuse('order already sent');
      const paperAfterSeconds = (state.settings ?? DEFAULT_KITCHEN_SETTINGS).paperAfterSeconds;
      return accept([OrderSentToKitchen.emit({ ...command.body, paperDueAt: addSeconds(command.issuedAt, paperAfterSeconds) }, atStation(command))]);
    },
  }),
  'hand order to paper': on('hand order to paper', {
    load: (command) => ({ path: row(kitchenPath, stationOf(command)), settings: row(kitchenSettings, outletOf(command)) }),
    decide: (state, command) => {
      // K15: an order no KDS has taken by its paper time goes to a paper slip; the kiosk keeps selling.
      if (state.path?.paperToday.includes(command.body.orderId) === true) return refuse('order already taken');
      const untaken = state.path?.untaken.find((u) => u.orderId === command.body.orderId);
      if (state.path === undefined || untaken === undefined) return refuse('unknown order');
      const outage = state.path.outageSince === null ? [KdsOutageStarted.emit({ since: command.issuedAt }, atStation(command))] : [];
      const printOn = (state.settings ?? DEFAULT_KITCHEN_SETTINGS).kitchenPrinter ? ('kitchen printer' as const) : ('kiosk printer' as const);
      return accept([OrderHandledOnPaper.emit({ orderId: command.body.orderId, order: untaken.order, printOn }, atStation(command)), ...outage]);
    },
  }),
  'record kitchen slip printed': on('record kitchen slip printed', {
    load: (command) => ({ path: row(kitchenPath, stationOf(command)) }),
    decide: (state, command) => (state.path?.slipsDue.includes(command.body.orderId) === true ? accept([KitchenSlipPrinted.emit({ orderId: command.body.orderId }, atStation(command))]) : refuse('no slip due')),
  }),
  'record kitchen slip not printed': on('record kitchen slip not printed', {
    load: (command) => ({ path: row(kitchenPath, stationOf(command)) }),
    decide: (state, command) => (state.path?.slipsDue.includes(command.body.orderId) === true ? accept([KitchenSlipNotPrinted.emit({ orderId: command.body.orderId, why: command.body.why }, atStation(command))]) : refuse('no slip due')),
  }),
  'end kds outage': on('end kds outage', {
    load: (command) => ({ path: row(kitchenPath, stationOf(command)) }),
    decide: (state, command) => {
      const since = state.path?.outageSince ?? null;
      if (since === null) return refuse('no outage open');
      return accept([KdsOutageEnded.emit({ since, until: command.body.heardAt }, atStation(command))]);
    },
  }),
  'receive kds ticket': on('receive kds ticket', {
    load: (command) => ({
      board: row(kdsBoard, stationOf(command)),
      online: row(kdsOnlineOrders, stationOf(command)),
      queue: row(kitchenQueue, stationOf(command)),
      settings: row(kitchenSettings, outletOf(command)),
      departments: row(kitchenDepartments, outletOf(command)),
      items: row(itemCooking, outletOf(command)),
    }),
    decide: (state, command) => {
      if (state.queue?.open.some((order) => order.ticketId === command.body.orderId) === true) return refuse('ticket already received');
      const { kiosk } = command.body;
      const sent = kiosk === null ? state.online?.waiting.find((w) => w.orderId === command.body.orderId) : state.board?.waiting.find((w) => w.orderId === command.body.orderId && w.kiosk === kiosk);
      if (sent === undefined) return refuse('unknown order');
      const settings = state.settings ?? DEFAULT_KITCHEN_SETTINGS;
      const setup: QueueSetup = {
        targets: { 'dine in': settings.dineInTargetMinutes, takeaway: settings.takeawayTargetMinutes },
        departments: state.departments?.departments ?? DEFAULT_KITCHEN_DEPARTMENTS.map((d) => ({ ...d, department: DepartmentKey.parse(d.department) })),
        items: new Map((state.items?.items ?? []).map((item) => [item.itemId, item])),
      };
      const { order } = sent;
      const { deadline, units } = placeOrder(order, setup);
      const held = state.queue?.held.find((h) => h.ticketId === order.orderId);
      return accept([
        KdsTicketReceived.emit(
          { ticketId: order.orderId, kiosk, order, receivedAt: command.issuedAt, restored: false, deadline, units, priority: held === undefined ? null : { manager: held.manager, at: held.at, reason: held.reason } },
          atStation(command),
        ),
      ]);
    },
  }),
  'start kds ticket': on('start kds ticket', {
    ...onTicket,
    decide: (state, command) => {
      if (state.ticket === undefined) return refuse('unknown ticket');
      if (state.ticket.state !== 'open') return refuse('ticket not open');
      if (state.ticket.startedAt !== null) return refuse('ticket already started');
      return accept([KdsTicketStarted.emit({ ticketId: state.ticket.ticketId }, atStation(command))]);
    },
  }),
  'bump line': on('bump line', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      const unit = ticket.units.find((u) => u.unit.part === command.body.part && u.unit.position === command.body.position);
      if (unit === undefined) return refuse('no such bowl or drink');
      if (ticket.done.some((d) => d.unit.part === unit.unit.part && d.unit.position === unit.unit.position)) return refuse('already done');
      return accept(bumped(ticket, [unit], state, command, { on: StationId.parse(stationOf(command)), at: command.issuedAt, serve: 'on completion' }));
    },
  }),
  'bump kds ticket': on('bump kds ticket', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      const left = ticket.units.filter((u) => !ticket.done.some((d) => d.unit.part === u.unit.part && d.unit.position === u.unit.position));
      // The serve action (the pass's Serve, or a single KDS's Mark all done): it makes the order ready whoever bumped the rest.
      return accept(bumped(ticket, left, state, command, { on: StationId.parse(stationOf(command)), at: command.issuedAt, serve: 'now' }));
    },
  }),
  'mark item not coming': on('mark item not coming', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      const unit = ticket.units.find((u) => u.unit.part === command.body.part && u.unit.position === command.body.position);
      if (unit === undefined) return refuse('no such bowl or drink');
      if (ticket.done.some((d) => d.unit.part === unit.unit.part && d.unit.position === unit.unit.position)) return refuse('already done');
      const { reason } = command.body;
      const note = (command.body.note ?? '').trim();
      // A KDS has no keyboard: its Other carries no note, the manager adds one when closing the alert. Staff elsewhere give one.
      if (reason === 'other' && note === '' && command.actor.kind !== 'device') return refuse('note required');
      if (reason !== 'other' && note !== '') return refuse('note only with other');
      if (note.length > REASON_MOST) return refuse('note too long');
      const why = { reason, note: note === '' ? null : PriorityNote.parse(note) };
      const item = lineOf(ticket, unit.unit)?.item;
      const done = bumped(ticket, [unit], state, command, { on: StationId.parse(stationOf(command)), at: command.issuedAt, serve: 'on completion', notComing: why });
      const alert = KdsItemNotComing.emit({ ticketId: ticket.ticketId, callNumber: ticket.callNumber, unit: unit.unit, item: item ?? ticket.ticketId, why }, atStation(command));
      return accept([...done.filter((e) => e.kind !== 'kds ticket ready'), alert, ...done.filter((e) => e.kind === 'kds ticket ready')]);
    },
  }),
  'take kitchen setup': on('take kitchen setup', {
    load: () => ({}),
    decide: (_state, command) => accept([KitchenSetupTaken.emit({ departments: command.body.departments, rule: command.body.rule }, atStation(command))]),
  }),
  'end unfinished kds ticket': on('end unfinished kds ticket', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      return accept([KdsTicketLeftUnfinished.emit({ ticketId: ticket.ticketId, day: DayDate.parse(ticket.day), placedAt: ticket.placedAt }, atStation(command))]);
    },
  }),
  'take peer bump': on('take peer bump', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      const unit = ticket.units.find((u) => u.unit.part === command.body.part && u.unit.position === command.body.position);
      if (unit === undefined) return refuse('no such bowl or drink');
      if (ticket.done.some((d) => d.unit.part === unit.unit.part && d.unit.position === unit.unit.position)) return refuse('already done');
      return accept(bumped(ticket, [unit], state, command, { on: command.body.bumpedOn, at: command.body.bumpedAt, serve: 'on completion', notComing: command.body.notComing }));
    },
  }),
  'take peer ready': on('take peer ready', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      // Made ready on the pass (or the KDS whose bump came last): this one closes with nothing on its strip, so the buzzer rings once.
      return accept([KdsTicketReady.emit({ ticketId: ticket.ticketId, readyAt: command.issuedAt, first: ticket.firstReadyAt === null, alreadyServed: true, readyOn: command.body.readyOn }, atStation(command))]);
    },
  }),
  'take back bump': on('take back bump', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'open') return refuse('ticket not open');
      const last = ticket.done.at(-1);
      if (last === undefined) return refuse('no bump to take back');
      const unit = ticket.units.find((u) => u.unit.part === last.unit.part && u.unit.position === last.unit.position);
      if (unit === undefined) return refuse('no bump to take back');
      const order = { orderId: ticket.ticketId, callNumber: ticket.callNumber, dining: ticket.dining, placedAt: ticket.placedAt, receiptNumber: ticket.receiptNumber, bowls: ticket.bowls, snacks: ticket.snacks, drinks: ticket.drinks };
      const [back] = openUnitsOf(order, [unit]);
      if (back === undefined) return refuse('no bump to take back');
      const queued = { unit: back.unit, department: back.department, cookSeconds: back.cookSeconds, startBy: back.startBy, item: back.item, count: back.count, addOns: back.addOns };
      return accept([BumpTakenBack.emit({ ticketId: ticket.ticketId, unit: last.unit, wasNotComing: last.notComing !== null, back: queued }, atStation(command))]);
    },
  }),
  'recall kds ticket': on('recall kds ticket', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      if (ticket === undefined) return refuse('unknown ticket');
      if (ticket.state !== 'ready') return refuse('ticket not ready');
      // K12: recall only while the business day is open.
      if (command.stationContext?.day === 'closed') return refuse('business day closed for recall');
      const order = { orderId: ticket.ticketId, callNumber: ticket.callNumber, dining: ticket.dining, placedAt: ticket.placedAt, receiptNumber: ticket.receiptNumber, bowls: ticket.bowls, snacks: ticket.snacks, drinks: ticket.drinks, ...(ticket.online !== null && { online: ticket.online }) };
      return accept([KdsTicketRecalled.emit({ ticketId: ticket.ticketId, reopened: ticket.units.map((u) => u.unit), order, deadline: ticket.deadline, units: ticket.units, priority: ticket.priority }, atStation(command))]);
    },
  }),
  'close restored kds ticket': on('close restored kds ticket', later),
  'move kds ticket to paper': on('move kds ticket to paper', {
    load: (command) => ({ ticket: row(kdsTicket, ticketKey(stationOf(command), command.body.orderId)), board: row(kdsBoard, stationOf(command)) }),
    decide: (state, command) => {
      // K16, K17: a paper order is on the paper count, never live; a live ticket leaves the board, noting what was done before.
      const { ticket } = state;
      if (ticket?.state === 'paper' || state.board?.paper.some((p) => p.ticketId === command.body.orderId) === true) return refuse('ticket already on paper');
      const live = ticket !== undefined && ticket.state === 'open';
      const held = state.board?.toPaper.find((p) => p.orderId === command.body.orderId)?.order;
      const order = ticket === undefined ? held : { orderId: ticket.ticketId, callNumber: ticket.callNumber, dining: ticket.dining, placedAt: ticket.placedAt, receiptNumber: ticket.receiptNumber, bowls: ticket.bowls, snacks: ticket.snacks, drinks: ticket.drinks };
      if (order === undefined) return refuse('ticket already on paper');
      return accept([KdsTicketHandledOnPaper.emit({ ticketId: command.body.orderId, kiosk: command.body.kiosk, order, wasLive: live, doneBefore: live ? ticket.done.map((d) => d.unit) : [] }, atStation(command))]);
    },
  }),
  'record station link': on('record station link', later),
  'record kitchen pressure': on('record kitchen pressure', {
    load: (command) => ({ queue: row(kitchenQueue, stationOf(command)) }),
    decide: (state, command) => {
      // K28: one event per change, and a state holds the hold time before it changes, so it never flaps.
      const pressure = state.queue?.pressure ?? null;
      const current = pressure?.level ?? 'normal';
      const { level, why } = command.body;
      if (level === current) return refuse('pressure unchanged');
      const rule = state.queue?.rule;
      if (pressure !== null && rule !== undefined && minutesBetween(pressure.since, command.issuedAt) < rule.pressureHoldMinutes) return refuse('pressure held too short');
      const rises = level === 'critical' || (level === 'under pressure' && current === 'normal');
      if (rises) return accept([KitchenUnderPressure.emit({ why, since: command.issuedAt, level: level === 'critical' ? 'critical' : 'under pressure' }, atStation(command))]);
      return accept([KitchenPressureEased.emit({ why, since: pressure?.since ?? command.issuedAt, until: command.issuedAt, to: level === 'under pressure' ? 'under pressure' : 'normal' }, atStation(command))]);
    },
  }),
  'apply priority': on('apply priority', {
    ...onTicket,
    decide: (state, command) => {
      const { ticket } = state;
      // An order not on this KDS yet: the queue holds the priority (or drops a held one) until it arrives.
      if (ticket !== undefined && ticket.state !== 'open') return refuse('ticket not open');
      const { order, ticketId, manager, orderedAt } = command.body;
      const held = ticket === undefined;
      if (command.body.prioritised) return accept([KdsTicketPrioritised.emit({ order, ticketId, manager, orderedAt, reason: command.body.reason, held }, atStation(command))]);
      return accept([KdsTicketUnprioritised.emit({ order, ticketId, manager, orderedAt, held }, atStation(command))]);
    },
  }),
  'set kitchen settings': on('set kitchen settings', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), current: row(kitchenSettings, command.body.outletId) }),
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const next = command.body.settings;
      if (next.overdueMinutes <= next.warnMinutes) return refuse('overdue not after warn');
      if (next.easedPercent >= next.pressurePercent) return refuse('eased not below pressure');
      if (next.criticalPercent <= next.pressurePercent) return refuse('critical not above pressure');
      if (next.criticalEasedPercent >= next.criticalPercent) return refuse('critical eased not below critical');
      const was = state.current ?? DEFAULT_KITCHEN_SETTINGS;
      // A first save is kept even when it equals the defaults: the outlet chose them (explicit config).
      const current = state.current;
      if (current !== undefined && (Object.keys(next) as (keyof typeof next)[]).every((field) => next[field] === current[field])) return refuse('settings unchanged');
      return accept([KitchenSettingsSet.emit({ settings: next, was }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
  'set kitchen department': on('set kitchen department', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), departments: row(kitchenDepartments, command.body.outletId) }),
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const next = command.body.kitchenDepartment;
      const others = (state.departments?.departments ?? []).filter((d) => d.department !== next.department);
      if (others.some((d) => d.name.toLowerCase() === next.name.toLowerCase())) return refuse('name taken');
      if (others.length >= DEPARTMENTS_MOST) return refuse('too many departments');
      // Exactly one department takes what no department names, so a paid order is never dropped: the role moves only by giving it to another department, and an outlet's first department takes it (the defaults stop applying once it sets one).
      if (!next.takesUnnamed && !others.some((d) => d.takesUnnamed)) return refuse('no department takes unnamed items');
      const scope = outletScope(state.outlet, command.issuedAt, state.market?.market);
      const handedOver = next.takesUnnamed ? others.filter((d) => d.takesUnnamed).map((d) => KitchenDepartmentSet.emit({ ...d, takesUnnamed: false }, scope)) : [];
      return accept([KitchenDepartmentSet.emit(next, scope), ...handedOver]);
    },
  }),
  'set item cooking': on('set item cooking', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), departments: row(kitchenDepartments, command.body.outletId) }),
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const known = (state.departments?.departments ?? DEFAULT_KITCHEN_DEPARTMENTS).some((d) => d.department === command.body.department);
      if (!known) return refuse('unknown department');
      return accept([ItemCookingSet.emit({ itemId: command.body.itemId, department: command.body.department, cookSeconds: command.body.cookSeconds }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
  'prioritise order': on('prioritise order', {
    ...onOrder,
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      // K27: a reason from the list; Other with a short note, the others with none.
      const { reason, ticketId } = command.body;
      const note = (command.body.note ?? '').trim();
      if (reason === 'other' && note === '') return refuse('note required');
      if (reason !== 'other' && note !== '') return refuse('note only with other');
      if (note.length > REASON_MOST) return refuse('note too long');
      if (state.priority?.prioritised === true) return refuse('already prioritised');
      return accept([OrderPrioritised.emit({ order: recordIdOf(command.commandId), ticketId, reason: { reason, note: note === '' ? null : PriorityNote.parse(note) } }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
  'unprioritise order': on('unprioritise order', {
    ...onOrder,
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.priority?.prioritised !== true) return refuse('not prioritised');
      return accept([OrderUnprioritised.emit({ order: recordIdOf(command.commandId), ticketId: command.body.ticketId }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
  'close kitchen alert': on('close kitchen alert', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), alert: row(kitchenAlerts, `${command.body.outletId} ${command.body.ticketId} ${command.body.part} ${String(command.body.position)}`) }),
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.alert?.closed !== null && state.alert?.closed !== undefined) return refuse('alert closed');
      const { ticketId, part, position, outcome } = command.body;
      const note = (command.body.note ?? '').trim();
      if (note.length > REASON_MOST) return refuse('note too long');
      // The cook's Other carried no note: the manager says what it was.
      if (state.alert?.raised?.why.reason === 'other' && state.alert.raised.why.note === null && note === '') return refuse('note required');
      return accept([KitchenAlertClosed.emit({ ticketId, unit: { part, position }, outcome, note: note === '' ? null : PriorityNote.parse(note) }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
  'set kds view': on('set kds view', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), market: row(market, GROUP_ROW), station: row(stations, command.body.stationId), departments: row(kitchenDepartments, command.body.outletId) }),
    decide: (state, command) => {
      if (state.outlet === undefined) return refuse('unknown outlet');
      if (state.station?.outletId !== command.body.outletId || state.station.role !== 'kds') return refuse('not a kds of the outlet');
      const { view } = command.body;
      if (view.show === 'department' && !(state.departments?.departments ?? DEFAULT_KITCHEN_DEPARTMENTS).some((d) => d.department === view.department)) return refuse('unknown department');
      return accept([KdsViewSet.emit({ stationId: command.body.stationId, view }, outletScope(state.outlet, command.issuedAt, state.market?.market))]);
    },
  }),
});

type Ticket = NonNullable<ReturnType<typeof kdsTicket.apply>>;
type Queue = ReturnType<typeof kitchenQueue.apply>;

/** Who pressed a bump and when, and whether it is the serve action or a bump that serves only by completing the order. */
interface BumpBy {
  readonly on: Ticket['done'][number]['on'];
  readonly at: Ticket['done'][number]['at'];
  readonly serve: 'now' | 'on completion';
  /** The cook marked it Can't make it (K31): done for the order, with why. */
  readonly notComing?: Ticket['done'][number]['notComing'];
}

/**
 * K10 with team screens: which KDS makes the order ready, so the buzzer
 * rings once. The serve action always does. Otherwise only a bump that
 * completes the order: while the outlet has a pass (a KDS given the whole
 * order while another shows one department), only the pass's own bump; with
 * none, the KDS whose bump came last (by time, then station), so two
 * screens finishing during a LAN split agree on one once the link is back.
 */
function servesNow(ticket: Ticket, units: readonly Ticket['units'][number][], roles: Pick<TicketState, 'view' | 'outletViews'>, me: string, by: BumpBy): boolean {
  if (by.serve === 'now') return true;
  if (ticket.done.length + units.length !== ticket.units.length || units.length === 0) return false;
  const views = roles.outletViews?.views ?? [];
  const teams = views.some((v) => v.view.show === 'department');
  const pass = teams && views.some((v) => v.view.show === 'whole order');
  // The pass is the KDS assigned the whole order; an unassigned one shows the whole order but is not the pass.
  if (pass) return by.on === me && roles.view?.view.show === 'whole order';
  const bumps = [...ticket.done.map((d) => ({ at: d.at, on: d.on })), { at: by.at, on: by.on }];
  const last = bumps.reduce((latest, b) => (isBefore(latest.at, b.at) || (!isBefore(b.at, latest.at) && latest.on < b.on) ? b : latest));
  return last.on === me;
}

type TicketState = { readonly ticket: Ticket | undefined; readonly queue: Queue | undefined; readonly view: ReturnType<typeof kdsViews.apply> | undefined; readonly outletViews: ReturnType<typeof outletKdsViews.apply> | undefined };

/**
 * K7 to K9: one `line bumped` per unit, each with its department, since
 * when it was Cook now and the KDS it was pressed on; the first bump also
 * starts a ticket nobody started (design section 7: queue and cook time stay
 * apart); the order is ready when `servesNow` says this KDS makes it so.
 */
function bumped(ticket: Ticket, units: readonly Ticket['units'][number][], state: TicketState, command: Parameters<typeof atStation>[0] & { readonly issuedAt: Ticket['placedAt'] }, by: BumpBy) {
  const at = atStation(command);
  const me = stationOf(command);
  const since = (unit: Ticket['units'][number]) =>
    state.queue?.departments.find((d) => d.department === unit.department)?.queue.find((place) => place.ticketId === ticket.ticketId && place.unit.part === unit.unit.part && place.unit.position === unit.unit.position)?.cookNowSince ?? null;
  const started = ticket.startedAt === null && units.length > 0 ? [KdsTicketStarted.emit({ ticketId: ticket.ticketId }, at)] : [];
  const bumps = units.map((unit) => LineBumped.emit({ ticketId: ticket.ticketId, unit: unit.unit, department: unit.department, cookNowSince: since(unit), bumpedOn: by.on, bumpedAt: by.at, notComing: by.notComing ?? null }, at));
  const ready = servesNow(ticket, units, state, me, by) ? [KdsTicketReady.emit({ ticketId: ticket.ticketId, readyAt: command.issuedAt, first: ticket.firstReadyAt === null, alreadyServed: false, readyOn: StationId.parse(me) }, at)] : [];
  return [...started, ...bumps, ...ready];
}
