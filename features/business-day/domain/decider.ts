import { GROUP_ROW, accept, addDaysToDate, atHourOfDate, atStation, businessDayAt, deciderFor, isBefore, marketAt, recordIdOf, refuse, row, type Instant, type StationContext } from '@makan/contracts';
import { DEFAULT_CLOSE_STYLE, closings, market, outlets, type ClosingsRow, type OutletRow } from '../../organisation/domain/index.ts';
import { CalendarDate, DayReason } from './commands.ts';
import { BusinessDayClosed, BusinessDayCloseOrdered, BusinessDayOpened, BusinessDayReopened, BusinessDayReopenOrdered, DayOrderIgnored } from './events.ts';
import type { declared } from './manifest.ts';
import { businessDays, dayKey, openDay, reportingHours, type ReportingHoursRow } from './projections.ts';
import { outletDays } from './hours.ts';
import { REASON_MOST } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

type GroupMarket = Parameters<typeof marketAt>[1];

/**
 * The outlet's current day by the cloud clock (B3): the day whose window
 * contains `at`, each day dated by the auto-close time in force for it, never
 * by the setting as it stands now. An outlet with no recorded change yet (a
 * fixture without its `outlet set`) has only its current hour.
 */
function currentDay(outlet: OutletRow, hours: ReportingHoursRow | undefined, at: Instant, groupMarket: GroupMarket) {
  const local = marketAt(outlet, groupMarket);
  const days = outletDays(hours?.changes ?? [{ hour: outlet.reportingHour, at }], local.utcOffsetMinutes);
  const date = days.dayAt(at);
  return { date, timezone: local.timezone, reportingHour: days.hourOf(date), dayAt: days.dayAt };
}

/**
 * The close style in force for an outlet on the business day `date` (B15): a
 * change takes effect from the business day after the one it was made in
 * (B3), the outlet's own style first, else the group's, else flexible.
 */
function closeStyleOn(styles: ClosingsRow | undefined, outletId: string, date: string, dayAt: (at: Instant) => string): 'fixed' | 'flexible' {
  const inForce = <S>(changes: readonly { readonly closeStyle: S; readonly at: Instant }[]): S | undefined => changes.filter((change) => addDaysToDate(dayAt(change.at), 1) <= date).at(-1)?.closeStyle;
  const own = inForce(styles?.outlets.find((outlet) => outlet.outletId === outletId)?.changes ?? []) ?? 'group';
  return own === 'group' ? (inForce(styles?.group ?? []) ?? DEFAULT_CLOSE_STYLE) : own;
}

const dayOf = ({ date, timezone, reportingHour }: ReturnType<typeof currentDay>) => ({ date, timezone, reportingHour });

/** A reason as typed, trimmed: null when blank, `too long` past 200 characters (B14). */
function reasonOf(typed: string | undefined): ReturnType<typeof DayReason.parse> | null | 'too long' {
  const trimmed = (typed ?? '').trim();
  if (trimmed.length > REASON_MOST) return 'too long';
  return trimmed === '' ? null : DayReason.parse(trimmed);
}

function contextOf(command: { readonly kind: string; readonly stationContext?: StationContext }): StationContext {
  const at = command.stationContext;
  if (at === undefined) throw new Error(`'${command.kind}' is decided at a station, and this one was not`);
  return at;
}

/**
 * Pure: state in through `load`, a decision out. The manager's orders are
 * decided in the cloud against the outlet's day by the cloud's clock; the day
 * steps at the station, against its own open day (business-day-close.md
 * sections 2 and 3). A station never refuses an order for its reason: it
 * applies it or records why not.
 */
export const decider = define({
  'close business day': on('close business day', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), hours: row(reportingHours, command.body.outletId), market: row(market, GROUP_ROW), styles: row(closings, GROUP_ROW), day: row(businessDays, dayKey(command.body.outletId, command.body.businessDay)) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const current = currentDay(state.outlet, state.hours, command.issuedAt, state.market?.market);
      if (command.body.businessDay !== current.date) return refuse('not the current day', { currentDay: current.date });
      if (closeStyleOn(state.styles, state.outlet.outletId, current.date, current.dayAt) === 'fixed') return refuse('close style fixed');
      if (state.day?.latest === 'close') return refuse('already closed');
      const reason = reasonOf(command.body.reason);
      if (reason === 'too long') return refuse('reason too long', { most: REASON_MOST });
      // No trading hours are saved yet, so the day has no closing time and every close is early: it needs a reason (B14, Q6).
      if (reason === null) return refuse('reason required');
      const orderId = recordIdOf(command.commandId);
      return accept([BusinessDayCloseOrdered.emit({ orderId, businessDay: command.body.businessDay, reason, closingTime: null, early: true }, { outletId: state.outlet.outletId, businessDay: dayOf(current) })]);
    },
  }),

  'reopen business day': on('reopen business day', {
    load: (command) => ({ outlet: row(outlets, command.body.outletId), hours: row(reportingHours, command.body.outletId), market: row(market, GROUP_ROW), styles: row(closings, GROUP_ROW), day: row(businessDays, dayKey(command.body.outletId, command.body.businessDay)) }),
    decide(state, command) {
      if (state.outlet === undefined) return refuse('unknown outlet');
      const current = currentDay(state.outlet, state.hours, command.issuedAt, state.market?.market);
      if (command.body.businessDay !== current.date) return refuse('not the current day', { currentDay: current.date });
      if (closeStyleOn(state.styles, state.outlet.outletId, current.date, current.dayAt) === 'fixed') return refuse('close style fixed');
      if (state.day?.latest !== 'close') return refuse('not closed');
      const reason = reasonOf(command.body.reason);
      if (reason === 'too long') return refuse('reason too long', { most: REASON_MOST });
      if (reason === null) return refuse('reason required');
      const orderId = recordIdOf(command.commandId);
      return accept([BusinessDayReopenOrdered.emit({ orderId, businessDay: command.body.businessDay, reason }, { outletId: state.outlet.outletId, businessDay: dayOf(current) })]);
    },
  }),

  'open business day': on('open business day', {
    load: (command) => ({ open: row(openDay, contextOf(command).stationId) }),
    decide(state, command) {
      const { outletId, place } = contextOf(command);
      const now = command.issuedAt;
      if (state.open !== undefined && isBefore(now, state.open.endsAt)) return refuse('day still running', { endsAt: state.open.endsAt });
      // B2: the day whose window contains now, or the day after the last one if that is later (a clock behind, B10).
      const byClock = businessDayAt(now, place).date;
      const after = state.open === undefined ? null : addDaysToDate(state.open.businessDay.date, 1);
      const date = after !== null && after > byClock ? after : byClock;
      const businessDay = { date, timezone: place.timezone, reportingHour: place.reportingHour };
      const endsAt = atHourOfDate(addDaysToDate(date, 1), place.reportingHour, place.utcOffsetMinutes);
      const label = CalendarDate.parse(date);
      const { lastSequence } = command.body;
      if (state.open !== undefined && lastSequence === null) throw new Error('a station that opened a day before holds events: its last sequence is never null');
      const previous = state.open === undefined || lastSequence === null ? null : { businessDay: CalendarDate.parse(state.open.businessDay.date), lastSequence };
      return accept([BusinessDayOpened.emit({ businessDay: label, reportingHour: place.reportingHour, endsAt, hours: null, previous }, { outletId, businessDay })]);
    },
  }),

  'close at reporting hour': on('close at reporting hour', {
    load: (command) => ({ open: row(openDay, contextOf(command).stationId) }),
    decide(state, command) {
      if (state.open === undefined || state.open.businessDay.date !== command.body.businessDay) return refuse('not the open day');
      if (isBefore(command.issuedAt, state.open.endsAt)) return refuse('day still running', { endsAt: state.open.endsAt });
      if (state.open.day === 'closed') return accept([]);
      const closed = { businessDay: command.body.businessDay, by: 'auto-close' as const, order: null, manager: null, reason: null, orderedAt: null, orderSequence: null, effectiveAt: state.open.endsAt };
      return accept([BusinessDayClosed.emit(closed, atStation(command))]);
    },
  }),

  'apply business day order': on('apply business day order', {
    load: (command) => ({ open: row(openDay, contextOf(command).stationId) }),
    decide(state, command) {
      const { order, kind, businessDay, manager, reason, orderedAt, orderSequence } = command.body;
      const fields = { order, manager, orderedAt, orderSequence };
      const scope = atStation(command);
      const ignore = (why: 'another day' | 'another outlet' | 'already closed' | 'not closed' | 'superseded') => accept([DayOrderIgnored.emit({ businessDay, kind, ...fields, orderReason: reason, reason: why }, scope)]);
      const open = state.open;
      if (command.body.outletId !== contextOf(command).outletId) return ignore('another outlet');
      if (open === undefined || open.businessDay.date !== businessDay) return ignore('another day');
      if (orderSequence <= open.seenHigh) return ignore('superseded');
      if (kind === 'close') {
        if (open.day === 'closed') return ignore('already closed');
        return accept([BusinessDayClosed.emit({ businessDay, by: 'manager', ...fields, reason, effectiveAt: command.issuedAt }, scope)]);
      }
      if (open.day === 'open') return ignore('not closed');
      // A reopen always carries a reason (B14): the cloud refuses one without.
      if (reason === null) throw new Error(`the reopen order ${order} carries no reason`);
      return accept([BusinessDayReopened.emit({ businessDay, ...fields, reason }, scope)]);
    },
  }),

  'ignore business day order': on('ignore business day order', {
    load: () => ({}),
    decide(_state, command) {
      const { order, outletId, orderedAt, orderSequence, why } = command.body;
      const reason = outletId === contextOf(command).outletId ? why : 'another outlet';
      return accept([DayOrderIgnored.emit({ businessDay: null, kind: null, order, manager: null, orderedAt, orderSequence, orderReason: null, reason }, atStation(command))]);
    },
  }),
});
