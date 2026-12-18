import { defineStationReaction, isBefore, type StationContext } from '@makan/contracts';

/** A reaction runs only on its kind of station, once that station has opened a business day: every command it issues is stamped with the day, so none is owed on a cold boot before it opens. */
const opened = (context: StationContext, kind: 'kds' | 'unattended'): boolean => context.kind === kind && context.businessDay !== null;
import { ApplyPriority, TakeKitchenSetup, EndKdsOutage, EndUnfinishedKdsTicket, HandOrderToPaper, MoveKdsTicketToPaper, ReceiveKdsTicket, RecordKitchenPressure, SendOrderToKitchen, TakePeerBump, TakePeerReady } from './commands.ts';
import { ordersDue } from './orders-due.ts';
import { pressureDue } from './pressure.ts';
import { kdsBoard, kdsKitchenSetup, kdsOnlineOrders, kdsPeerWork, kdsPriorities, kitchenPath, kitchenQueue } from './projections.ts';

/**
 * A KDS puts each order a kiosk sent on its board (K1, K4): due from what its
 * board holds, so a KDS stopped between the kiosk's batch and the take still
 * takes it at its next boot. The command id is derived from the order, so a
 * second sighting is a replay. Only a KDS takes orders: a kiosk holds no board.
 */
const receiveSentOrders = defineStationReaction({
  name: 'receive sent orders',
  intent: 'Put each order a kiosk sent, and this KDS holds, on the board as a ticket.',
  reads: kdsBoard,
  issues: [ReceiveKdsTicket],
  owed: (row, context) => (!opened(context, 'kds') || row === undefined ? [] : row.waiting.map((sent) => ({ kind: ReceiveKdsTicket.kind, body: { orderId: sent.orderId, kiosk: sent.kiosk }, key: sent.orderId }))),
});

const within = (ticket: { readonly day: string; readonly until: string }, today: string | undefined): boolean => today !== undefined && ticket.day <= today && today <= ticket.until;

const receiveOnlineOrders = defineStationReaction({
  name: 'receive online orders',
  intent: "Put each paid online order this KDS holds that is still the kitchen's work today, paid today or paid earlier and due today, on the board as a ticket.",
  reads: kdsOnlineOrders,
  issues: [ReceiveKdsTicket],
  owed: (row, context) => (!opened(context, 'kds') || row === undefined ? [] : row.waiting.filter((sent) => within(sent, context.businessDay?.date)).map((sent) => ({ kind: ReceiveKdsTicket.kind, body: { orderId: sent.orderId, kiosk: null }, key: sent.orderId }))),
});

/**
 * A KDS answers each manager's priority it holds from the cloud (K27), first
 * given first: the order goes to the front, or back to its place, or the
 * queue holds it for an order not on the board yet. Keyed by the manager's
 * order, so a second sighting is a replay.
 */
const applyPriorities = defineStationReaction({
  name: 'apply priorities',
  intent: "Answer each manager's priority this KDS holds and has not answered.",
  reads: kdsPriorities,
  issues: [ApplyPriority],
  owed: (row, context) =>
    !opened(context, 'kds') || row === undefined
      ? []
      : row.owed.map((o) => {
          const fields = { order: o.order, ticketId: o.ticketId, manager: o.manager, orderedAt: o.orderedAt };
          const body = o.prioritised && o.reason !== null ? { ...fields, prioritised: true as const, reason: o.reason } : { ...fields, prioritised: false as const };
          return { kind: ApplyPriority.kind, body, key: o.order };
        }),
});

/**
 * The one pressure signal (K28): on every event and on the runtime's tick,
 * the KDS ages its queue to now and records the kitchen under pressure, or
 * eased, once per change. Keyed by the state it leaves and since when, so a
 * second sighting of the same change is a replay.
 */
export const recordPressure = defineStationReaction({
  name: 'record pressure',
  intent: 'Record the kitchen under pressure, or eased, once per change, from the queue aged to now.',
  reads: kitchenQueue,
  issues: [RecordKitchenPressure],
  owed: (row, context, now) => {
    if (!opened(context, 'kds') || row === undefined) return [];
    const due = pressureDue({ asOf: row.asOf, rule: row.rule, pressure: row.pressure, open: row.open, cooks: row.cooks, held: row.held, received: row.recentReceived, bumps: row.recentBumps }, now);
    if (due === null) return [];
    return [{ kind: RecordKitchenPressure.kind, body: due, key: `${due.level} after ${row.pressure?.since ?? 'none'}` }];
  },
});

/**
 * K10 with team screens: a KDS takes the bumps and readies other KDSes of
 * the outlet made on its open tickets, bumps first, so the pass sees the
 * teams' progress and a team's ticket closes once the pass made the order
 * ready. After a LAN split the rest arrives and is taken once: each is keyed
 * by the KDS that made it and what it was.
 */
const takePeerWork = defineStationReaction({
  name: 'take peer work',
  intent: 'Take the bumps and readies other kitchen screens of the outlet made on this KDS\'s open tickets.',
  reads: kdsPeerWork,
  issues: [TakePeerBump, TakePeerReady],
  owed: (row, context) => {
    if (!opened(context, 'kds') || row === undefined) return [];
    const open = new Map(row.open.map((o) => [o.ticketId, new Set(o.done)]));
    const bumps = row.bumps
      .filter((b) => open.get(b.ticketId)?.has(`${b.unit.part} ${String(b.unit.position)}`) === false)
      .map((b) => ({ kind: TakePeerBump.kind, body: { ticketId: b.ticketId, part: b.unit.part, position: b.unit.position, bumpedOn: b.on, bumpedAt: b.at, notComing: b.notComing }, key: `bump ${b.on} ${b.ticketId} ${b.unit.part} ${String(b.unit.position)}` }));
    const readies = row.readies.filter((r) => open.has(r.ticketId)).map((r) => ({ kind: TakePeerReady.kind, body: { ticketId: r.ticketId, readyOn: r.on }, key: `ready ${r.on} ${r.ticketId}` }));
    return [...bumps, ...readies];
  },
});

/**
 * K32: a ticket still open when the KDS starts the next business day is not
 * served: it leaves the board and that day's report lists it. Due from the
 * board (each open ticket's day against the station's), keyed by the ticket.
 */
const endTicketsOfAnEndedDay = defineStationReaction({
  name: 'end tickets of an ended day',
  intent: 'End each ticket still open from a business day that has ended, as not served.',
  reads: kdsBoard,
  issues: [EndUnfinishedKdsTicket],
  owed: (row, context) => {
    const today = context.businessDay?.date;
    if (!opened(context, 'kds') || row === undefined || today === undefined) return [];
    return row.open.filter((o) => !within(o, today)).map((o) => ({ kind: EndUnfinishedKdsTicket.kind, body: { ticketId: o.ticketId }, key: o.ticketId }));
  },
});

/**
 * K1: a kiosk sends each paid order to the kitchen once, as the ticket its
 * bill makes: due from the orders it has not sent, so a kiosk stopped between
 * the payment and the send still sends it at its next boot. Only bills of the
 * business day it has open: an older sale the kiosk keeps (one paid before
 * this reaction shipped, or a day that closed unsent) is never cooked late.
 * Keyed by the order, so a second sighting is a replay.
 */
export const sendPaidOrders = defineStationReaction({
  name: 'send paid orders',
  intent: 'Send each paid order this kiosk has not sent to the kitchen, as its ticket.',
  reads: ordersDue,
  issues: [SendOrderToKitchen],
  runsOn: ['unattended'],
  owed: (row, context) => {
    const today = context.businessDay?.date;
    if (!opened(context, 'unattended') || row === undefined || today === undefined) return [];
    return row.due.filter((owed) => owed.day === today).map(({ order }) => ({ kind: SendOrderToKitchen.kind, body: order, key: order.orderId }));
  },
});

/**
 * K15: a kiosk prints a paper slip for each order no KDS has taken by its
 * paper time (once that time has passed), and keeps selling; due from its
 * kitchen path on the runtime's tick, keyed by the order.
 */
const handUnansweredOrdersToPaper = defineStationReaction({
  name: 'hand unanswered orders to paper',
  intent: 'Hand each order no kitchen screen has taken by its paper time to a paper slip.',
  reads: kitchenPath,
  issues: [HandOrderToPaper],
  owed: (row, context, now) => (!opened(context, 'unattended') || row === undefined ? [] : row.untaken.filter((u) => isBefore(u.paperDueAt, now)).map((u) => ({ kind: HandOrderToPaper.kind, body: { orderId: u.orderId }, key: u.orderId }))),
});

/** K15: the kiosk ends its outage once a KDS answers it after the outage began. */
const endOutageOnceHeard = defineStationReaction({
  name: 'end outage once heard',
  intent: 'End the kitchen outage once a kitchen screen answers this kiosk again.',
  reads: kitchenPath,
  issues: [EndKdsOutage],
  owed: (row, context) => {
    if (!opened(context, 'unattended') || row === undefined || row.outageSince === null || row.kdsHeardAt === null || isBefore(row.kdsHeardAt, row.outageSince)) return [];
    return [{ kind: EndKdsOutage.kind, body: { heardAt: row.kdsHeardAt }, key: `ended ${row.outageSince}` }];
  },
});

/** K16, K17: a KDS counts each paper order a kiosk printed: never live; a live ticket leaves the board. */
const countPaperOrders = defineStationReaction({
  name: 'count paper orders',
  intent: 'Count each paper order a kiosk printed, never as live work.',
  reads: kdsBoard,
  issues: [MoveKdsTicketToPaper],
  owed: (row, context) => (!opened(context, 'kds') || row === undefined ? [] : row.toPaper.map((p) => ({ kind: MoveKdsTicketToPaper.kind, body: { orderId: p.orderId, kiosk: p.kiosk }, key: p.orderId }))),
});

/**
 * A KDS takes the outlet's setup each time it changes (departments' cooks,
 * the pressure rule): once per change, keyed by when it changed, so the
 * queue re-sorts at that moment and is never rebuilt from the cloud's events.
 */
const takeKitchenSetup = defineStationReaction({
  name: 'take kitchen setup',
  intent: "Take the outlet's departments, cooks and pressure rule each time they change.",
  reads: kdsKitchenSetup,
  issues: [TakeKitchenSetup],
  settledOnceRun: true,
  owed: (row, context) => (!opened(context, 'kds') || row === undefined ? [] : [{ kind: TakeKitchenSetup.kind, body: { departments: row.departments, rule: row.rule }, key: `setup ${row.changedAt}` }]),
});

export const stationReactions = [takeKitchenSetup, receiveSentOrders, receiveOnlineOrders, applyPriorities, recordPressure, takePeerWork, endTicketsOfAnEndedDay, sendPaidOrders, handUnansweredOrdersToPaper, endOutageOnceHeard, countPaperOrders] as const;
