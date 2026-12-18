import { useEffect, useState } from 'react';
import { Chip, Disclosure, HeatMap, LevelStrip, Loading, Notice, RecordTable, Section, Text, TextField, type HeatRow, type HeatTone, type LevelPart, type LevelTick, type LevelTone, type PageProps } from '@makan/command-center/kit';
import { PRESSURE_LEVELS, type routes } from '../domain/values.ts';
import { kitchenOf } from './departments.tsx';
import type { View } from './screens.tsx';
import { KitchenPage, rows, type At, type KitchenRow } from './kitchen.tsx';
import { t } from './strings.ts';

type Level = (typeof PRESSURE_LEVELS)[number];


/** A `kitchen-pressure-business-day` row: one kitchen screen's business day as its pressure changes. */
type DayRow = KitchenRow<'kitchen-pressure-business-day'>;

/** One change of a kitchen screen's pressure level. */
type Change = DayRow['changes'][number];

const TONE = { normal: 'ok', 'under pressure': 'warn', critical: 'late' } as const satisfies Record<Level, LevelTone>;
const LEGEND = PRESSURE_LEVELS.map((level) => ({ tone: TONE[level], label: t.levels[level] }));
const HOUR_MS = 3_600_000;

/** A stretch of time, in milliseconds since the epoch. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** When the outlet's business day `day` runs: from its reporting hour that date to the same hour the next. */
function spanOf(at: At, day: string): Span {
  const start = new Date(at.format.startOf(day)).getTime() + at.outlet.reportingHour * HOUR_MS;
  return { start, end: start + 24 * HOUR_MS };
}

/**
 * The part of business day `day` the strips show: its service, from the
 * first order paid to the last made ready and every pressure change between,
 * widened to whole hours (at least one); the whole day when it has neither.
 */
function serviceSpanOf(at: At, day: string, orders: readonly ServedOrder[], changes: readonly Change[]): Span {
  const whole = spanOf(at, day);
  const instants = [...orders.flatMap((order) => [Date.parse(order.placedAt), ...(order.readyAt === null ? [] : [Date.parse(order.readyAt)])]), ...changes.map((change) => Date.parse(change.at))].filter((instant) => instant >= whole.start && instant <= whole.end);
  if (instants.length === 0) return whole;
  const start = whole.start + Math.floor((Math.min(...instants) - whole.start) / HOUR_MS) * HOUR_MS;
  const end = whole.start + Math.ceil((Math.max(...instants) - whole.start) / HOUR_MS) * HOUR_MS;
  return { start, end: Math.min(whole.end, Math.max(end, start + HOUR_MS)) };
}

/** The scale's steps, finest first: the first that cuts the span into at most 16 equal parts. */
const TICK_STEPS_MS = [15, 30, 60, 120, 180, 240, 360].map((minutes) => minutes * 60_000);
/** At most this many times written under a strip on a desk, and on a phone. */
const DESK_LABELS = 12;
const PHONE_LABELS = 5;

/** The times under a strip: a mark at each step, its time written at every few marks (fewer on a phone), the span's end always. */
function ticksOf(at: At, span: Span): readonly LevelTick[] {
  const length = span.end - span.start;
  const step = TICK_STEPS_MS.find((each) => length % each === 0 && length / each <= 16) ?? HOUR_MS;
  const count = Math.round(length / step);
  const desk = Math.ceil(count / (DESK_LABELS - 1));
  const phone = desk * Math.ceil(count / (PHONE_LABELS - 1) / desk);
  return Array.from({ length: count + 1 }, (_, nth) => {
    const last = nth === count;
    return { at: (nth * step) / length, label: last || nth % desk === 0 ? at.format.time(new Date(span.start + nth * step)) : '', minor: !last && nth % phone !== 0 };
  });
}

/** The business day open now at the outlet: before the reporting hour, yesterday's. */
const businessToday = (at: At, now: number): string => at.format.today(new Date(now - at.outlet.reportingHour * HOUR_MS));

/** A day's changes as coloured parts of its span: normal until the first change, each level until the next, the last until the day's end or now. */
function partsOf(at: At, changes: readonly Change[], span: Span, now: number): readonly LevelPart[] {
  const until = Math.min(span.end, now);
  const length = span.end - span.start;
  const share = (instant: number) => (instant - span.start) / length;
  const sorted = [...changes].sort((a, b) => a.at.localeCompare(b.at));
  const steps: { readonly from: number; readonly level: Level }[] = [{ from: span.start, level: 'normal' }, ...sorted.map((change) => ({ from: new Date(change.at).getTime(), level: change.level }))];
  return steps.flatMap((step, index) => {
    const to = Math.min(steps[index + 1]?.from ?? until, until);
    if (to <= step.from) return [];
    return [{ from: share(step.from), to: share(to), tone: TONE[step.level], label: t.pressure.part(at.format.time(new Date(step.from)), at.format.time(new Date(to)), t.levels[step.level]) }];
  });
}


/** A `kitchen-orders-business-day` row: the orders an outlet's kitchen took on one business day. */
type ServiceDayRow = KitchenRow<'kitchen-orders-business-day'>;

/** An order the kitchen took: paid when, due when, first ready when (null while it is open). */
type ServedOrder = ServiceDayRow['orders'][number];

/** How many business days the heat map shows, newest first, of those with orders. */
const HEAT_DAYS = 14;
const SLOT_MS = 15 * 60_000;
const SLOTS_AN_HOUR = 4;

/** Late: ready after its deadline, or still not ready once the deadline passed (an order of a past day left open counts too). */
const lateOf = (order: ServedOrder, now: number): boolean => (order.readyAt === null ? now > Date.parse(order.deadline) : Date.parse(order.readyAt) > Date.parse(order.deadline));

/** A slot's colour: no orders, under 1 in 5 late (green), from 1 in 5 (yellow), from 2 in 5 (red). */
function toneOf(orders: number, late: number): HeatTone {
  if (orders === 0) return 'none';
  const share = late / orders;
  return share >= 0.4 ? 'late' : share >= 0.2 ? 'warn' : 'ok';
}

const HEAT_LEGEND = [
  { tone: 'none', label: t.pressure.busiest.none },
  { tone: 'ok', label: t.pressure.busiest.onTime },
  { tone: 'warn', label: t.pressure.busiest.someLate },
  { tone: 'late', label: t.pressure.busiest.manyLate },
] as const satisfies readonly { readonly tone: HeatTone; readonly label: string }[];

/** A day of the heat map: its date, when its business day starts, and each order's slot from then and whether it was late. */
interface HeatDay {
  readonly day: string;
  readonly start: number;
  readonly orders: readonly { readonly slot: number; readonly late: boolean }[];
}

/** A share of orders as "N in M", the nearest with M up to 5 (or 1 in 10 under 15%); 'all' from 95%. */
function shareOf(late: number, orders: number): { readonly of: number; readonly in: number } | 'none' | 'all' {
  if (late === 0) return 'none';
  const share = late / orders;
  if (share >= 0.95) return 'all';
  if (share < 0.15) return { of: 1, in: 10 };
  let best = { of: 1, in: 2 };
  for (const whole of [2, 3, 4, 5]) for (let part = 1; part < whole; part += 1) if (Math.abs(part / whole - share) < Math.abs(best.of / best.in - share)) best = { of: part, in: whole };
  return best;
}

/** The day of the week of a calendar date (read in UTC, as a date has no zone), Sunday 0. */
const dayOfWeek = (day: string): number => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))).getUTCDay();
const isWeekend = (day: string): boolean => [0, 6].includes(dayOfWeek(day));

/**
 * The map's peak in words: the hour (four slots from a whole hour) with the
 * most late orders, the most orders on a tie, and when it holds: on one day
 * of the week when every late order of that hour fell on it (on two days or
 * more), on weekends or weekdays when one's late share is half again the
 * other's, else every day; with the late share there.
 */
function peakOf(at: At, recent: readonly HeatDay[], first: number, hours: number): string | null {
  const newest = recent[0];
  if (newest === undefined) return null;
  const inHour = (row: HeatDay, hour: number) => row.orders.filter((order) => order.slot >= first + hour * SLOTS_AN_HOUR && order.slot < first + (hour + 1) * SLOTS_AN_HOUR);
  const tally = (rows: readonly HeatDay[], hour: number) => {
    const orders = rows.flatMap((row) => inHour(row, hour));
    return { orders: orders.length, late: orders.filter((order) => order.late).length };
  };
  const totals = Array.from({ length: hours }, (_, hour) => ({ hour, ...tally(recent, hour) }));
  const peak = totals.reduce((best, each) => (each.late > best.late || (each.late === best.late && each.orders > best.orders) ? each : best));
  if (peak.orders === 0) return null;
  const from = at.format.time(new Date(newest.start + (first + peak.hour * SLOTS_AN_HOUR) * SLOT_MS));
  const to = at.format.time(new Date(newest.start + (first + (peak.hour + 1) * SLOTS_AN_HOUR) * SLOT_MS));
  const words = (when: string | null, rows: readonly HeatDay[]) => {
    const { orders, late } = tally(rows, peak.hour);
    return t.pressure.busiest.peak(from, to, when, shareOf(late, orders));
  };
  if (peak.late === 0) return words(null, recent);
  const lateDays = recent.filter((row) => inHour(row, peak.hour).some((order) => order.late));
  const weekDays = new Set(lateDays.map((row) => dayOfWeek(row.day)));
  const [only] = weekDays;
  if (weekDays.size === 1 && only !== undefined && lateDays.length >= 2)
    return words(
      t.pressure.busiest.onDays[only] ?? null,
      recent.filter((row) => dayOfWeek(row.day) === only),
    );
  const weekend = recent.filter((row) => isWeekend(row.day));
  const weekday = recent.filter((row) => !isWeekend(row.day));
  const lateShare = (rows: readonly HeatDay[]) => {
    const { orders, late } = tally(rows, peak.hour);
    return orders === 0 ? 0 : late / orders;
  };
  if (lateShare(weekend) > 0 && lateShare(weekend) >= 1.5 * lateShare(weekday)) return words(t.pressure.busiest.weekends, weekend);
  if (lateShare(weekday) > 0 && lateShare(weekday) >= 1.5 * lateShare(weekend)) return words(t.pressure.busiest.weekdays, weekday);
  return words(null, recent);
}

/**
 * The busiest hours: the latest business days with orders, newest first, as
 * lines of 15-minute slots across the whole hours from the earliest slot any
 * of them took an order in to the latest; each slot counts the orders paid
 * in it (in the outlet's business day, from its reporting hour) and how many
 * of them were late. With the peak in a sentence.
 */
function heatOf(at: At, days: readonly ServiceDayRow[], now: number): { readonly columns: readonly { readonly label: string; readonly mark: boolean }[]; readonly rows: readonly HeatRow[]; readonly peak: string | null } | null {
  const recent: readonly HeatDay[] = days
    .filter((row) => row.orders.length > 0)
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, HEAT_DAYS)
    .map((row) => {
      const { start } = spanOf(at, row.day);
      return { day: row.day, start, orders: row.orders.map((order) => ({ slot: Math.floor((Date.parse(order.placedAt) - start) / SLOT_MS), late: lateOf(order, now) })) };
    });
  const newest = recent[0];
  if (newest === undefined) return null;
  const slots = recent.flatMap((row) => row.orders.map((order) => order.slot));
  // A business day starts on its reporting hour, so every fourth slot from it starts an hour: the map runs from the first order's hour to the end of the last's.
  const first = Math.floor(Math.min(...slots) / SLOTS_AN_HOUR) * SLOTS_AN_HOUR;
  const hours = Math.floor(Math.max(...slots) / SLOTS_AN_HOUR) - first / SLOTS_AN_HOUR + 1;
  const count = hours * SLOTS_AN_HOUR;
  /** The times a column's slot runs on a day: "12:15" to "12:30". */
  const span = (row: { readonly start: number }, nth: number) => ({ from: at.format.time(new Date(row.start + (first + nth) * SLOT_MS)), to: at.format.time(new Date(row.start + (first + nth + 1) * SLOT_MS)) });
  return {
    columns: Array.from({ length: count }, (_, column) => ({ label: span(newest, column).from, mark: column % SLOTS_AN_HOUR === 0 })),
    rows: recent.map((row) => {
      const name = at.format.weekDay(row.day);
      return {
        label: name,
        cells: Array.from({ length: count }, (_, column) => {
          const inSlot = row.orders.filter((order) => order.slot === first + column);
          const late = inSlot.filter((order) => order.late).length;
          const { from, to } = span(row, column);
          return { tone: toneOf(inSlot.length, late), label: inSlot.length === 0 ? t.pressure.busiest.emptyCell(name, from, to) : t.pressure.busiest.cell(name, from, to, inSlot.length, late) };
        }),
      };
    }),
    peak: peakOf(at, recent, first, hours),
  };
}

/** `/kitchen/pressure` (routes.pressure): each kitchen screen's business day as a strip of its pressure levels (each change's time and bottleneck folded under it), then the busiest hours of the latest days as a heat map. */
export default function PressurePage({ groupId }: PageProps<typeof routes.pressure>) {
  return (
    <KitchenPage groupId={groupId} here="pressure" title={t.pressure.title} lead={t.pressure.lead}>
      {(at) => <Pressure at={at} />}
    </KitchenPage>
  );
}

function Pressure({ at }: { readonly at: At }) {
  const [now] = useState(() => Date.now());
  const [day, setDay] = useState(() => businessToday(at, now));
  const [data, setData] = useState<{ readonly served: readonly ServiceDayRow[]; readonly names: ReadonlyMap<string, string>; readonly views: ReadonlyMap<string, View> } | null>(null);
  const [days, setDays] = useState<{ readonly day: string; readonly rows: readonly DayRow[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([rows(at.groupId, 'kitchen-orders-business-day', { outletId: at.outlet.outletId, limit: 500 }), kitchenOf(at), rows(at.groupId, 'kds-views')]).then(
      ([served, kitchen, views]) => {
        const mine = served.filter((row) => row.outletId === at.outlet.outletId);
        // Open on the latest day the kitchen took orders, so a quiet today never hides yesterday's rush.
        const latest = mine.find((row) => row.orders.length > 0)?.day;
        if (latest !== undefined) setDay(latest);
        setData({ served: mine, names: new Map(kitchen.departments.map((department) => [department.department, department.name])), views: new Map(views.filter((row) => row.outletId === at.outlet.outletId).map((row) => [row.stationId, row.view])) });
      },
      () => {
        setFailed(true);
      },
    );
  }, [at]);

  useEffect(() => {
    let current = true;
    rows(at.groupId, 'kitchen-pressure-business-day', { outletId: at.outlet.outletId, day }).then(
      (found) => {
        if (current) setDays({ day, rows: found.filter((row) => row.outletId === at.outlet.outletId && row.day === day) });
      },
      () => {
        setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [at, day]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (data === null || days === null) return <Loading label={t.common.loading} />;

  const shown = days.day === day ? days.rows : [];
  const span = serviceSpanOf(
    at,
    day,
    data.served.find((row) => row.day === day)?.orders ?? [],
    shown.flatMap((row) => row.changes),
  );
  const ticks = ticksOf(at, span);
  const heat = heatOf(at, data.served, now);
  return (
    <>
      <TextField
        label={t.pressure.day}
        type="date"
        width="short"
        value={day}
        max={businessToday(at, now)}
        onChange={(event) => {
          if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDay(event.target.value);
        }}
      />
      {at.screens.length === 0 && <Notice tone="info">{t.pressure.noScreens}</Notice>}
      {at.screens.map((screen) => {
        const changes = shown.find((row) => row.stationId === screen.stationId)?.changes ?? [];
        const view = data.views.get(screen.stationId);
        const team = view?.show === 'department' ? (data.names.get(view.department) ?? null) : null;
        return (
          <Section key={screen.stationId} title={screen.name} aside={team === null ? undefined : <Chip>{t.screens.department(team)}</Chip>}>
            <LevelStrip
              label={t.pressure.stripLabel(screen.name, at.format.day(day))}
              parts={span.start > now ? [] : partsOf(at, changes, span, now)}
              ticks={ticks}
              legend={LEGEND}
              empty={t.pressure.empty}
            />
            {changes.length === 0 ? (
              span.start <= now && <Text tone="muted">{t.pressure.noChanges}</Text>
            ) : (
              <Disclosure summary={t.pressure.changes(changes.length)}>
                <RecordTable
                  rows={changes}
                  keyOf={(change) => change.at}
                  columns={[
                    { label: t.pressure.at, cell: (change) => at.format.time(change.at) },
                    { label: t.pressure.level, cell: (change) => t.levels[change.level] },
                    { label: t.pressure.miss, cell: (change) => t.pressure.missValue(change.missPercent) },
                    { label: t.pressure.bottleneck, cell: (change) => (change.level === 'normal' ? '' : (data.names.get(change.bottleneck) ?? change.bottleneck)) },
                  ]}
                />
              </Disclosure>
            )}
          </Section>
        );
      })}
      <Section title={t.pressure.busiest.title} lead={t.pressure.busiest.lead}>
        {heat === null ? (
          <Text tone="muted">{t.pressure.busiest.empty}</Text>
        ) : (
          <>
            {heat.peak !== null && <Text>{heat.peak}</Text>}
            <HeatMap label={t.pressure.busiest.label} columns={heat.columns} rows={heat.rows} legend={HEAT_LEGEND} hint={t.pressure.busiest.hint} />
          </>
        )}
      </Section>
    </>
  );
}
