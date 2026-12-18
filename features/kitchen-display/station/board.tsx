import { useEffect, useState } from 'react';
import { wallClockAt, type Instant } from '@makan/contracts';
import {
  KdsAllDay,
  KdsBand,
  KdsCantMake,
  KdsColumns,
  KdsEmpty,
  KdsFilters,
  KdsFooter,
  KdsHistory,
  KdsItem,
  KdsOrderColumn,
  KdsScreen,
  KdsServedTicket,
  KdsSoldOut,
  KdsTeamCard,
  KdsTeamView,
  KdsTopBar,
  fill,
  useBinding,
  useBusinessDay,
  useCloudCommand,
  useMarket,
  useNewCommandId,
  useRereadEvery,
  useKdsFit,
  useRows,
  useRun,
  type KdsDining,
  type KdsItemState,
  type KdsLateness,
  type KdsTextSize,
} from '@makan/station/kit';
import { MarkItemAvailable, MarkItemSoldOut, menuItems, optionGroups, soldOutItems } from '../../menu-catalogue/domain/index.ts';
import { MENU, SELLS_OUT } from '../../menu-catalogue/domain/values.ts';
import { kdsBoard, kdsPulse, kdsTicket, kdsViews, kitchenDepartments, kitchenQueue, kitchenSettings, lineOf, outletKdsViews } from '../domain/index.ts';
import { DEFAULT_KITCHEN_DEPARTMENTS, DEFAULT_KITCHEN_SETTINGS, NOT_COMING_REASONS, PRIORITY_REASONS } from '../domain/values.ts';
import { copy, type Word } from './copy.ts';

type Ticket = NonNullable<ReturnType<typeof kdsTicket.apply>>;
type Problem = NonNullable<ReturnType<typeof kdsBoard.apply>>['problems'][number];
type Unit = Ticket['units'][number];
type NotComing = NonNullable<Ticket['done'][number]['notComing']>;

/** The reasons a cook picks on the KDS, as presets (no typing, E10): Other goes with no note, and the manager adds one when closing the alert. */
const CANT_MAKE_WORDS: Readonly<Record<(typeof NOT_COMING_REASONS)[number], Word>> = { 'out of stock': 'outOfStock', equipment: 'equipment', 'quality problem': 'qualityProblem', other: 'otherCheck' };
/** How an item counts in a department's all-day panel. */
const ROLE_WORDS = { bowl: 'roleBowl', 'add-on': 'roleAddOn', snack: 'roleSnack', drink: 'roleDrink' } as const satisfies Readonly<Record<string, Word>>;
const PRIORITY_WORDS: Readonly<Record<Exclude<(typeof PRIORITY_REASONS)[number], 'other'>, Word>> = { 'remake after a complaint': 'prioRemake', 'waited too long': 'prioWaited', 'large group': 'prioGroup', 'rider waiting': 'prioRider' };

/** The window the top bar's wait is the median of, and how many served orders it needs before it says one (design section 7). */
const WAIT_WINDOW_SECONDS = 30 * 60;
const WAIT_NEEDS = 3;
/** A ticket that reached the KDS this long after payment says so: its time runs from payment (K4). */
const LATE_ARRIVAL_SECONDS = 30;
/** The order-type tabs: All, then each type. */
const TABS = ['all', 'dine in', 'takeaway'] as const;
type Tab = (typeof TABS)[number];
/** The whole order, or one department's key. */
const WHOLE = 'all';
/** Done takes a second tap within this long, so a stray touch records nothing. */
const SECOND_TAP_MS = 1000;

const seconds = (from: Instant, to: number) => (to - Date.parse(from)) / 1000;
const unitKey = (unit: { readonly part: string; readonly position: number }) => `${unit.part}-${String(unit.position)}`;
const sameUnit = (a: { readonly part: string; readonly position: number }, b: { readonly part: string; readonly position: number }) => a.part === b.part && a.position === b.position;

/**
 * The kitchen board (design 5, as the playable prototype of 18 Nov 2026 draws
 * it): the open orders as columns in the queue's order, or one team's items
 * in its own order with Cook now and the all-day count. It reads the KDS's
 * own projections, re-read every second (the timer, SLOW and LATE, cooking
 * over its estimate and the Ready strip move with the clock, not with an
 * event; new orders reach the screen as they are stored), and issues the KDS's commands as this tablet: Start, Done (bump
 * line) and Mark all done (bump kds ticket), each on a second tap within
 * SECOND_TAP_MS, and a tap on a Ready number
 * (recall kds ticket). The view starts at the one the manager assigned
 * (kds-views); a tap on Show changes it until the tablet restarts or the
 * station's business day changes (K30).
 */
export function Board() {
  useRereadEvery(1000);
  const { outletId, stationId } = useBinding();
  const { utcOffsetMinutes } = useMarket();
  const run = useRun();
  const [tab, setTab] = useState<Tab>('all');
  // A cook's own switch lasts until the tablet restarts or the station's business day changes, then the manager's view again (K30).
  const day = useBusinessDay();
  const [switched, setSwitched] = useState<{ readonly view: string; readonly day: string | null }>();
  // The cook's text size switch: screen state like the view, back to the outlet's setting on restart or a new business day.
  const [sized, setSized] = useState<{ readonly size: KdsTextSize; readonly day: string | null }>();
  const picked = switched !== undefined && switched.day === day ? switched.view : undefined;
  const [history, setHistory] = useState(false);
  const [soldOutOpen, setSoldOutOpen] = useState(false);
  const [marking, setMarking] = useState<ReadonlySet<string>>(new Set());
  const [marked, setMarked] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [soldOutFailure, setSoldOutFailure] = useState<Word>();
  const cloud = useCloudCommand();
  const newCommandId = useNewCommandId();
  // Can't make it: the ticket, and the item once picked (opened from one item, it is picked already).
  const [cant, setCant] = useState<{ readonly ticketId: string; readonly unit?: Unit['unit'] | undefined }>();
  // The one Done that has had its first tap, and when: the second counts only within SECOND_TAP_MS of it, and the button resets then.
  const [armed, setArmed] = useState<{ readonly key: string; readonly at: number }>();
  const asking = armed?.key;
  useEffect(() => {
    if (armed === undefined) return;
    const timer = setTimeout(() => { setArmed(undefined); }, Math.max(0, armed.at + SECOND_TAP_MS - Date.now()));
    return () => { clearTimeout(timer); };
  }, [armed]);
  const twice = (key: string, finish: () => void) => () => {
    const at = Date.now();
    if (armed?.key !== key || at - armed.at >= SECOND_TAP_MS) {
      setArmed({ key, at });
      return;
    }
    setArmed(undefined);
    finish();
  };
  const queue = useRows(kitchenQueue)?.get(stationId);
  const ticketRows = useRows(kdsTicket);
  const board = useRows(kdsBoard)?.get(stationId);
  const pulse = useRows(kdsPulse)?.get(stationId);
  const settings = useRows(kitchenSettings)?.get(outletId) ?? DEFAULT_KITCHEN_SETTINGS;
  const departments = useRows(kitchenDepartments)?.get(outletId)?.departments ?? DEFAULT_KITCHEN_DEPARTMENTS;
  const assigned = useRows(kdsViews)?.get(`${outletId} ${stationId}`)?.view;
  const outletViews = useRows(outletKdsViews)?.get(outletId)?.views ?? [];
  const menu = useRows(menuItems);
  const optionNames = new Map([...(useRows(optionGroups)?.values() ?? [])].flatMap((group) => group.options.map((option) => [option.optionId as string, option.name as string] as const)));
  const syncedSoldOut = new Set((useRows(soldOutItems)?.get(outletId)?.items ?? []).map((item) => item.itemId as string));
  const now = Date.now();
  const words = copy[settings.language];
  const textSize = sized !== undefined && sized.day === day ? sized.size : settings.textSize;
  // As many orders as fit the screen at a readable width (kds-layout.ts): five on an 8" tablet, more on a TV, four at large text.
  const fit = useKdsFit(textSize);
  const shown = fit.layout.across;
  const w = (word: Word, values?: Readonly<Record<string, string | number>>) => fill(words[word], values);

  const tickets = new Map<string, Ticket>();
  for (const row of ticketRows?.values() ?? []) if (row.stationId === stationId) tickets.set(row.ticketId, row);
  // The kitchen's language picks the menu's own local name where the client gave one (K33).
  const nameOf = (item: string) => {
    const row = menu?.get(item);
    if (row === undefined) return item;
    return (settings.language === 'ms' ? row.nameMs : settings.language === 'zh' ? row.nameZh : null) ?? row.name;
  };
  const clockOf = (at: Instant | number) => {
    const minutes = wallClockAt((typeof at === 'number' ? new Date(at).toISOString() : at) as Instant, utcOffsetMinutes).minutes;
    const hour = Math.floor(minutes / 60);
    const minute = String(minutes % 60).padStart(2, '0');
    if (settings.clock === '24h') return `${String(hour).padStart(2, '0')}:${minute}`;
    return w(hour < 12 ? 'am' : 'pm', { time: `${String(hour % 12 === 0 ? 12 : hour % 12)}:${minute}` });
  };
  const elapsedOf = (secondsGone: number) => {
    const s = Math.max(0, Math.floor(secondsGone));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    const rest = String(s % 60).padStart(2, '0');
    return h > 0 ? `${String(h)}:${String(m).padStart(2, '0')}:${rest}` : `${String(m)}:${rest}`;
  };

  const viewKeys = departments.map((d) => d.department as string);
  const view = picked ?? (assigned?.show === 'department' && viewKeys.includes(assigned.department) ? assigned.department : WHOLE);
  const viewName = view === WHOLE ? w('wholeOrder') : (departments.find((d) => d.department === view)?.name ?? view);
  // The pass: a KDS the manager gave the whole order while another shows one team (the domain's rule, decider servesNow). Its own last bump serves; once the teams have done every item, its button says Serve (K10).
  const pass = view === WHOLE && assigned?.show === 'whole order' && outletViews.some((v) => v.view.show === 'department');
  const inTab = (dining: KdsDining) => tab === 'all' || tab === dining;
  const openOrders = (queue?.orders ?? []).filter((order) => inTab(order.dining));
  const cookNow = new Set((queue?.departments ?? []).flatMap((d) => d.queue.filter((place) => place.cookNow).map((place) => `${place.ticketId} ${place.unit.part} ${String(place.unit.position)}`)));
  const problems = board?.problems ?? [];
  const clashBuzzer = new Set(problems.flatMap((p) => (p.problem === 'buzzer twice' ? p.tickets : [])));
  // A clip on two bowls: of one order (the kiosk let two bowls share it) or of two or more orders.
  const clashClips = new Map(problems.flatMap((p) => (p.problem === 'clip twice' ? [[p.clip as number, new Set(p.tickets).size === 1 ? 'one order' : 'orders'] as const] : [])));

  const choicesText = (choices: readonly { readonly option: string; readonly count: number }[] | undefined) =>
    choices === undefined || choices.length === 0 ? [] : [w('options', { items: choices.map((c) => `${optionNames.get(c.option) ?? (menu?.has(c.option) === true ? nameOf(c.option) : w('option'))}${c.count > 1 ? ` ${w('times', { n: c.count })}` : ''}`).join(words.list) })];
  const numberOf = (ticket: Pick<Ticket, 'callNumber' | 'online'>) => (ticket.online === null ? String(ticket.callNumber) : w('onlineNumber', { n: ticket.callNumber }));
  const unitFace = (ticket: Ticket, unit: Unit) => {
    if (unit.unit.part === 'bowl') {
      const bowl = ticket.bowls.find((b) => b.position === unit.unit.position);
      if (bowl === undefined) return { tag: '', name: '', weight: '', mods: '', clip: '' };
      const parts = [
        ...(bowl.clip !== null && clashClips.has(bowl.clip) ? [w(clashClips.get(bowl.clip) === 'one order' ? 'sameClipBowls' : 'sameClip', { n: bowl.clip })] : []),
        ...(bowl.spice === null ? [] : [w('spice', { spice: nameOf(bowl.spice) })]),
        ...(bowl.addOns.length === 0 ? [] : [w('add', { items: bowl.addOns.map((a) => (a.count > 1 ? `${nameOf(a.item)} ${w('times', { n: a.count })}` : nameOf(a.item))).join(words.list) })]),
        ...(bowl.ingredients === undefined || bowl.ingredients.length === 0 ? [] : [w('ingredients', { items: bowl.ingredients.map((f) => w('ingredientItem', { name: nameOf(f.menuItemId), n: f.portions, grams: f.grams })).join(words.list) })]),
        ...choicesText(bowl.choices),
      ];
      const clip = bowl.clip === null ? numberOf(ticket) : String(bowl.clip).padStart(2, '0');
      return { tag: bowl.clip === null ? w('bowlN', { n: bowl.position }) : clip, name: nameOf(bowl.soup), weight: w('grams', { n: bowl.grams }), mods: parts.join(words.sep), clip: bowl.clip === null ? clip : w('clip', { n: clip }) };
    }
    // A snack or a drink is the order's, not a bowl's: its card names every clip of the order (K36).
    const line = lineOf(ticket, unit.unit);
    const count = w('times', { n: line?.count ?? 1 });
    const clips = ticket.bowls.flatMap((b) => (b.clip === null ? [] : [String(b.clip).padStart(2, '0')]));
    const clip = ticket.online !== null ? numberOf(ticket) : clips.length === 0 ? count : clips.length === 1 ? w('clip', { n: clips[0] ?? '' }) : w('clips', { list: clips.join(words.list) });
    const choices = line === undefined ? undefined : unit.unit.part === 'snack' ? ticket.snacks.find((l) => l.position === unit.unit.position)?.choices : ticket.drinks.find((l) => l.position === unit.unit.position)?.choices;
    return { tag: count, name: line === undefined ? '' : nameOf(line.item), weight: w(unit.unit.part === 'snack' ? 'snacks' : 'drinks'), mods: choicesText(choices).join(words.sep), clip };
  };
  const callOf = (ticket: Ticket) => ({ label: ticket.online === null ? w('buzzer') : w(ticket.online.fulfilment === 'delivery' ? 'onlineDelivery' : 'onlinePickup'), number: numberOf(ticket) });
  const timerOf = (ticket: Ticket): { text: string; lateness: KdsLateness } => {
    const dueAt = ticket.online?.dueAt ?? null;
    if (dueAt !== null) {
      const left = -seconds(dueAt, now);
      if (left <= 0) return { text: w('late', { time: elapsedOf(-left) }), lateness: 'late' };
      return { text: w('dueIn', { time: elapsedOf(left) }), lateness: left <= (settings.overdueMinutes - settings.warnMinutes) * 60 ? 'slow' : 'on time' };
    }
    const gone = seconds(ticket.placedAt, now);
    const text = elapsedOf(gone);
    if (gone >= settings.overdueMinutes * 60) return { text: w('late', { time: text }), lateness: 'late' };
    if (gone >= settings.warnMinutes * 60) return { text: w('slow', { time: text }), lateness: 'slow' };
    return { text, lateness: 'on time' };
  };
  const notComingText = (why: NotComing) => (why.reason === 'other' && why.note !== null ? why.note : w(CANT_MAKE_WORDS[why.reason]));
  const priorityOf = (ticket: Ticket) => {
    if (ticket.priority === null) return {};
    const { reason, note } = ticket.priority.reason;
    return { priority: w('priority', { reason: reason === 'other' ? (note ?? '') : w(PRIORITY_WORDS[reason]), time: clockOf(ticket.priority.at) }) };
  };
  const diningLabel = (dining: KdsDining) => w(dining === 'takeaway' ? 'takeaway' : 'dineIn');
  const doneKey = (ticketId: string, unit: Unit['unit']) => `${ticketId} ${unitKey(unit)}`;
  const bump = (ticketId: string, unit: Unit['unit']) => twice(doneKey(ticketId, unit), () => void run('bump line', { ticketId, part: unit.part, position: unit.position }));

  const columns = openOrders.slice(0, shown).flatMap((order) => {
    const ticket = tickets.get(order.ticketId);
    if (ticket === undefined) return [];
    const notes = [
      ...(ticket.online?.dueAt != null ? [w('readyBy', { time: clockOf(ticket.online.dueAt) })] : []),
      ...(clashBuzzer.has(ticket.ticketId) ? [w('sameBuzzer')] : []),
      ...(ticket.restored ? [w('restoredNote')] : []),
      ...(seconds(ticket.placedAt, Date.parse(ticket.receivedAt)) > LATE_ARRIVAL_SECONDS ? [w('cameLate')] : []),
    ];
    const open = ticket.units.filter((unit) => !ticket.done.some((d) => sameUnit(d.unit, unit.unit)));
    const serve = pass && open.length === 0;
    // Take back bump undoes the ticket's last mark only, so Undo shows on a Can't make it while it is that mark.
    const lastMark = ticket.done.at(-1);
    return [
      <KdsOrderColumn
        key={ticket.ticketId}
        testID={`ticket-${numberOf(ticket)}`}
        buzzerLabel={callOf(ticket).label}
        buzzer={callOf(ticket).number}
        dining={ticket.dining}
        diningLabel={diningLabel(ticket.dining)}
        placed={w('placed', { time: clockOf(ticket.placedAt) })}
        timer={timerOf(ticket)}
        {...priorityOf(ticket)}
        notes={notes}
        {...(ticket.startedAt === null && { start: { label: w('start'), onPress: () => void run('start kds ticket', { ticketId: ticket.ticketId }) } })}
        allDone={{ label: w(asking === ticket.ticketId ? 'tapAgain' : serve ? 'serve' : 'markAll'), onPress: twice(ticket.ticketId, () => void run('bump kds ticket', { ticketId: ticket.ticketId })), serve }}
        {...(open.length > 0 && { cantMake: { label: w('cantMake'), onPress: () => { setCant({ ticketId: ticket.ticketId, ...(open.length === 1 && { unit: open[0]?.unit }) }); } } })}
        moreBelow={w('moreBelow')}
      >
        {ticket.units.map((unit) => {
          const mark = ticket.done.find((d) => sameUnit(d.unit, unit.unit));
          const done = mark !== undefined;
          const state: KdsItemState = mark?.notComing != null ? 'not coming' : done ? 'done' : cookNow.has(`${ticket.ticketId} ${unit.unit.part} ${String(unit.unit.position)}`) ? 'cook now' : 'waiting';
          const face = unitFace(ticket, unit);
          const word = asking === doneKey(ticket.ticketId, unit.unit) ? w('tapAgain') : undefined;
          return (
            <KdsItem
              key={`${unit.unit.part} ${String(unit.unit.position)}`}
              testID={`item-${numberOf(ticket)}-${unit.unit.part}-${String(unit.unit.position)}`}
              state={state}
              asking={word !== undefined}
              word={word ?? w(state === 'not coming' ? 'notComing' : state === 'done' ? 'doneWord' : state === 'cook now' ? 'cookNow' : 'waitingWord')}
              tag={face.tag}
              name={face.name}
              weight={face.weight}
              mods={mark?.notComing != null ? (mark === lastMark ? `${notComingText(mark.notComing)}${words.sep}${w('tapUndo')}` : notComingText(mark.notComing)) : face.mods}
              accessibilityLabel={`${word ?? w(state === 'not coming' ? 'notComing' : state === 'done' ? 'doneWord' : 'done')}: ${face.name}`}
              {...(!done && { onPress: bump(ticket.ticketId, unit.unit) })}
              {...(mark?.notComing != null && mark === lastMark && { onPress: () => void run('take back bump', { ticketId: ticket.ticketId }) })}
            />
          );
        })}
      </KdsOrderColumn>,
    ];
  });

  const team = view === WHOLE ? undefined : queue?.departments.find((d) => d.department === view);
  const teamCards = (team?.queue ?? []).flatMap((place, index) => {
    const ticket = tickets.get(place.ticketId);
    const unit = ticket?.units.find((u) => sameUnit(u.unit, place.unit));
    if (ticket === undefined || unit === undefined || !inTab(ticket.dining)) return [];
    const face = unitFace(ticket, unit);
    const gone = place.cookNow && place.cookNowSince !== null ? seconds(place.cookNowSince, now) : 0;
    const over = gone > place.cookSeconds;
    return [
      <KdsTeamCard
        key={`${place.ticketId} ${place.unit.part} ${String(place.unit.position)}`}
        testID={`card-${numberOf(ticket)}-${place.unit.part}-${String(place.unit.position)}`}
        cookNow={place.cookNow}
        word={place.cookNow ? w('cookNow') : w('place', { n: index + 1 })}
        dining={ticket.dining}
        diningLabel={diningLabel(ticket.dining)}
        buzzer={numberOf(ticket)}
        clip={face.clip}
        weight={place.unit.part === 'bowl' ? face.weight : face.tag}
        name={face.name}
        mods={face.mods}
        {...priorityOf(ticket)}
        progress={place.cookNow ? gone / place.cookSeconds : 0}
        time={place.cookNow ? (over ? w('over', { elapsed: elapsedOf(gone) }) : w('ofEstimate', { elapsed: elapsedOf(gone), estimate: elapsedOf(place.cookSeconds) })) : elapsedOf(place.cookSeconds)}
        done={{ label: w(asking === doneKey(ticket.ticketId, unit.unit) ? 'tapAgain' : 'done'), onPress: bump(ticket.ticketId, unit.unit) }}
        cantMake={{ label: w('cantMake'), onPress: () => { setCant({ ticketId: ticket.ticketId, unit: unit.unit }); } }}
      />,
    ];
  });
  const allDay = (team?.allDay ?? []).map((line) => ({ key: `${line.role}-${line.item}`, count: line.count, name: nameOf(line.item), role: w(ROLE_WORDS[line.role]) }));

  const mine = [...tickets.values()];
  const waits = mine.flatMap((t) => (t.firstReadyAt !== null && seconds(t.firstReadyAt, now) <= WAIT_WINDOW_SECONDS ? [seconds(t.placedAt, Date.parse(t.firstReadyAt))] : [])).sort((a, b) => a - b);
  const median = waits[Math.floor(waits.length / 2)];
  const wait = waits.length < WAIT_NEEDS || median === undefined ? undefined : w('minutes', { n: Math.round(median / 60) });

  const ready = (board?.ready ?? []).filter((r) => seconds(r.readyAt, now) < settings.readyStripMinutes * 60);
  const readyNumber = (r: { readonly ticketId: string; readonly callNumber: number }) => {
    const ticket = tickets.get(r.ticketId);
    return ticket === undefined ? String(r.callNumber) : numberOf(ticket);
  };
  const problemWords = [...problems.map((p) => problemText(p)), ...((board?.paper.length ?? 0) > 0 ? [board?.paper.length === 1 ? w('onPaperOne') : w('onPaper', { n: board?.paper.length ?? 0 })] : [])];
  function problemText(problem: Problem): string {
    switch (problem.problem) {
      case 'buzzer twice':
        return w('buzzerTwice', { n: problem.callNumber });
      case 'clip twice': {
        const buzzers = [...new Set(problem.tickets)].map((id) => tickets.get(id)?.callNumber ?? '');
        if (buzzers.length === 1) return w('clipTwoBowls', { n: problem.clip, buzzer: buzzers[0] ?? '' });
        const named = buzzers.map((n) => w('buzzerN', { n }));
        return w('clipTwice', { n: problem.clip, buzzers: `${named.slice(0, -1).join(words.list)}${words.and}${named.at(-1) ?? ''}` });
      }
      case 'restored':
        return w('restored', { n: tickets.get(problem.ticketId)?.callNumber ?? '' });
      case 'kiosk silent':
        return w('kioskSilent', { kiosk: problem.kiosk, time: clockOf(problem.lastHeardAt) });
      case 'item without department':
        return w('noTeam', { item: nameOf(problem.item) });
    }
  }
  const pressure = pulse?.pressure ?? null;
  const pressureTeam = pressure === null ? undefined : departments.find((d) => d.department === pressure.why.bottleneck.department);
  const counts = new Map((queue?.openByDining ?? []).map((d) => [d.dining as string, d.count]));
  const cantTicket = cant === undefined ? undefined : tickets.get(cant.ticketId);
  const cantOpen = cantTicket === undefined ? [] : cantTicket.units.filter((unit) => !cantTicket.done.some((d) => sameUnit(d.unit, unit.unit)));
  const served = mine.filter((t) => t.state === 'ready' && t.readyAt !== null && t.day === day).sort((a, b) => Date.parse(b.readyAt ?? '') - Date.parse(a.readyAt ?? ''));
  const isSoldOut = (itemId: string) => marked.get(itemId) ?? syncedSoldOut.has(itemId);
  const sellable = [...(menu?.values() ?? [])].filter((item) => item.active && item.price !== null && (SELLS_OUT as readonly string[]).includes(item.price.section)).sort((a, b) => (SELLS_OUT as readonly string[]).indexOf(a.price?.section ?? '') - (SELLS_OUT as readonly string[]).indexOf(b.price?.section ?? '') || (a.position ?? 0) - (b.position ?? 0));
  const toggleSoldOut = async (itemId: string) => {
    const soldOutNow = isSoldOut(itemId);
    setSoldOutFailure(undefined);
    if (cloud === undefined) {
      setSoldOutFailure('soldOutOffline');
      return;
    }
    setMarking((now) => new Set(now).add(itemId));
    const answer = await cloud({ feature: MENU.feature, kind: (soldOutNow ? MarkItemAvailable : MarkItemSoldOut).kind, body: { outletId, itemId }, commandId: newCommandId() });
    setMarking((now) => {
      const left = new Set(now);
      left.delete(itemId);
      return left;
    });
    if (answer.outcome === 'accepted') setMarked((now) => new Map(now).set(itemId, !soldOutNow));
    else setSoldOutFailure(answer.outcome === 'failed' ? 'soldOutOffline' : answer.refusal === 'not a kds of the outlet' ? 'soldOutNotHere' : 'soldOutFailed');
  };

  return (
    <KdsScreen look={settings.theme} fit={fit}>
      <KdsTopBar
        place={w('kitchen')}
        title={viewName}
        waiting={w('waiting', { n: openOrders.length })}
        {...(wait !== undefined && { wait: { label: w('waitNow'), value: wait } })}
        clock={clockOf(now)}
        history={{ label: w('history'), onPress: () => { setHistory(true); } }}
        textSize={{ label: w(textSize === 'large' ? 'standardText' : 'largeText'), onPress: () => { setSized({ size: textSize === 'large' ? 'standard' : 'large', day }); } }}
        soldOut={{ label: w('soldOut'), onPress: () => { setSoldOutFailure(undefined); setSoldOutOpen(true); } }}
      />
      <KdsFilters
        tabs={TABS.map((key) => ({ key: key.replace(' ', '-'), label: w(key === 'all' ? 'all' : key === 'dine in' ? 'dineIn' : 'takeaway'), count: key === 'all' ? (queue?.orders.length ?? 0) : (counts.get(key) ?? 0), chosen: tab === key }))}
        onTab={(key) => { setTab(TABS.find((t) => t.replace(' ', '-') === key) ?? 'all'); }}
        viewLabel={w('show')}
        views={[{ key: WHOLE, label: w('all'), chosen: view === WHOLE }, ...departments.map((d) => ({ key: d.department, label: d.name, chosen: view === d.department }))]}
        onView={(key) => { setSwitched({ view: key, day }); }}
      />
      {pressure !== null && (
        <KdsBand
          tone={pressure.level === 'critical' ? 'critical' : 'warn'}
          text={w(pressure.level === 'critical' ? 'critical' : 'pressure', { team: pressureTeam?.name ?? pressure.why.bottleneck.department, minutes: Math.round(pressure.why.bottleneck.waitingCookSeconds / 60), cooks: pressure.why.bottleneck.cooks === 1 ? w('oneCook') : w('cooks', { n: pressure.why.bottleneck.cooks }), share: pressure.why.missPercent })}
        />
      )}
      {view === WHOLE ? (
        columns.length === 0 ? <KdsEmpty title={w('nothing')} note={w('nothingNote')} /> : <KdsColumns across={shown}>{columns}</KdsColumns>
      ) : (
        <KdsTeamView allDay={<KdsAllDay title={w('allDay')} note={w('allDayNote')} rows={allDay} />} moreBelow={w('moreBelow')}>
          {teamCards.length === 0 ? <KdsEmpty title={w('nothing')} note={w('nothingNote')} /> : teamCards}
        </KdsTeamView>
      )}
      <KdsFooter
        readyLabel={w('readyBuzz')}
        readyNone={w('readyNone')}
        ready={ready.map((r) => ({ key: r.ticketId, label: readyNumber(r), accessibilityLabel: w('recallNumber', { n: readyNumber(r) }), onPress: () => void run('recall kds ticket', { ticketId: r.ticketId }) }))}
        {...(view === WHOLE && openOrders.length > shown && { more: openOrders.length - shown === 1 ? w('moreOne') : w('more', { n: openOrders.length - shown }) })}
        problems={problemWords}
        clear={w('checked', { time: clockOf(now) })}
      />
      {cantTicket !== undefined && (
        <KdsCantMake
          title={w('cantMakeTitle', { n: numberOf(cantTicket) })}
          note={w('cantMakeNote')}
          items={cantOpen.map((unit) => ({ key: unitKey(unit.unit), label: `${unitFace(cantTicket, unit).clip}${words.sep}${unitFace(cantTicket, unit).name}`, chosen: cant?.unit !== undefined && sameUnit(cant.unit, unit.unit) }))}
          onItem={(key) => { setCant({ ticketId: cantTicket.ticketId, unit: cantOpen.find((unit) => unitKey(unit.unit) === key)?.unit }); }}
          reasons={NOT_COMING_REASONS.map((reason) => ({ key: reason, label: w(CANT_MAKE_WORDS[reason]) }))}
          onReason={(reason) => {
            const unit = cant?.unit;
            const picked = NOT_COMING_REASONS.find((r) => r === reason);
            if (unit === undefined || picked === undefined) return;
            void run('mark item not coming', { ticketId: cantTicket.ticketId, part: unit.part, position: unit.position, reason: picked });
            setCant(undefined);
          }}
          closeLabel={w('close')}
          onClose={() => { setCant(undefined); }}
        />
      )}
      {soldOutOpen && (
        <KdsSoldOut
          title={w('soldOut')}
          note={w('soldOutNote')}
          items={sellable.map((item) => ({ key: item.itemId, label: nameOf(item.itemId), chosen: isSoldOut(item.itemId), state: w(isSoldOut(item.itemId) ? 'soldOut' : 'onSale'), busy: marking.has(item.itemId) }))}
          onItem={(itemId) => void toggleSoldOut(itemId)}
          failure={soldOutFailure === undefined ? undefined : w(soldOutFailure)}
          closeLabel={w('close')}
          onClose={() => { setSoldOutOpen(false); }}
        />
      )}
      {history && (
        <KdsHistory title={w('servedToday')} closeLabel={w('close')} onClose={() => { setHistory(false); }} empty={w('noneServed')}>
          {served.map((t) => (
            <KdsServedTicket
              key={t.ticketId}
              testID={`served-${numberOf(t)}`}
              buzzerLabel={callOf(t).label}
              buzzer={callOf(t).number}
              dining={t.dining}
              diningLabel={diningLabel(t.dining)}
              order={t.receiptNumber === null ? callOf(t).label : w('order', { n: t.receiptNumber })}
              served={w('servedAt', { time: clockOf(t.readyAt ?? t.placedAt) })}
              recall={{ label: w('recall'), accessibilityLabel: w('recallNumber', { n: numberOf(t) }), onPress: () => { void run('recall kds ticket', { ticketId: t.ticketId }); setHistory(false); } }}
            >
              {t.units.map((unit) => {
                const mark = t.done.find((d) => sameUnit(d.unit, unit.unit));
                const face = unitFace(t, unit);
                const word = w(mark?.notComing == null ? 'doneWord' : 'notComing');
                return <KdsItem key={unitKey(unit.unit)} testID={`served-${numberOf(t)}-${unitKey(unit.unit)}`} state={mark?.notComing == null ? 'done' : 'not coming'} word={word} tag={face.tag} name={face.name} weight={face.weight} mods={mark?.notComing == null ? face.mods : notComingText(mark.notComing)} accessibilityLabel={`${word}: ${face.name}`} />;
              })}
            </KdsServedTicket>
          ))}
        </KdsHistory>
      )}
    </KdsScreen>
  );
}

