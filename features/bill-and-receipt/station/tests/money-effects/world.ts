import { Instant, StorageFull, sen, type Registry, type StoredEvent } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { heldEvents } from '@makan/station/kit';
import { DEMO_SHOP, bootStation, heldReplica, type Station, type StationBinding } from '@makan/station/runtime';
import type { ChargeAnswer, VoidAnswer } from '../../../../../seams/card-terminal/port/index.ts';
import { stationEventStoreEmulator } from '../../../../../seams/station-event-store/emulator/index.ts';
import { ListingSet } from '../../../../menu-catalogue/domain/index.ts';
import { ItemCreated } from '../../../../menu-item-list/domain/index.ts';
import { DraftStarted, TenderAttemptParked } from '../../../domain/index.ts';
import type { Story } from './stories.ts';

/** The code under test: today's, or a past bug put back through the registry hook (StationStart.registry, boot.ts:68). */
export interface Subject {
  readonly label: string;
  readonly registry?: (generated: Registry) => Registry;
}

/**
 * Everything a run leaves to chance, printable and replayable. `picks` is the
 * step taken at each stop (a missing tail takes index 0, the default: the
 * terminal's answer first, then the clock). `cutBeforeWrite` cuts the power
 * just before the n-th durable store write after the story's first tap;
 * `failWrite` has the disk refuse the n-th with StorageFull, as SQLITE_FULL
 * does (seams/station-event-store/device/store.ts).
 */
export interface Schedule {
  readonly picks: readonly number[];
  readonly cutBeforeWrite: number | null;
  readonly failWrite: number | null;
}

export type Action = 'the bank answers late' | 'staff finish the void at the terminal' | 'the next diner pays' | 'the next diner taps Start';

type Step =
  | { readonly kind: 'answer'; readonly call: number }
  | { readonly kind: 'tick'; readonly to: number; readonly because: string }
  | { readonly kind: 'act'; readonly action: Action };

interface Stop {
  readonly at: number;
  readonly steps: readonly Step[];
  readonly picked: number;
}

type Method = 'charge' | 'resolve' | 'void' | 'hearVoid';

/** One call the station made on the card terminal: which incarnation, when, and what the terminal did with it. */
export interface Call {
  readonly id: number;
  readonly incarnation: number;
  readonly method: Method;
  readonly attemptId: string;
  readonly at: number;
  /** Whether the request reached the terminal: a dead station's never leaves, and the emulator's own once-only guard refuses a second charge of an attempt. */
  reached: boolean;
  /** The terminal's answer and when it gave it (the emulator answers at once; a void waiting for staff answers when they finish it). */
  answer: { readonly ok: ChargeAnswer | VoidAnswer } | { readonly threw: string } | undefined;
  answeredAt: number | undefined;
  /** When the station was handed the answer: only when the schedule picks it. */
  deliveredAt: number | undefined;
}

interface Write {
  readonly index: number;
  readonly at: number;
  readonly afterStops: number;
  readonly incarnation: number;
  readonly method: string;
  readonly kinds: readonly string[];
}

interface TraceLine {
  readonly at: number;
  readonly incarnation: number;
  readonly what: string;
}

export interface RunResult {
  readonly stops: readonly Stop[];
  readonly writes: readonly Write[];
  readonly trace: readonly TraceLine[];
  readonly calls: readonly Call[];
  readonly warnings: readonly string[];
  readonly incarnations: number;
  /** Station time of the story's first tap. */
  readonly startedAt: number;
  /** When the bank released a held approval ('the bank answers late'), if it did. */
  readonly releasedAt: number | null;
  readonly cutAt: number | null;
  /** Every event the store holds at the end, in order. */
  readonly stream: readonly StoredEvent[];
  /** The station alive at the end, for the oracles to read its stream and rows. */
  readonly station: Station;
  readonly terminal: CardTerminal;
}

type Devices = ReturnType<typeof emulators>;
type CardTerminal = Devices['card terminal'];
type Store = Devices['station event store'];

const STATION_START = '2026-11-19T12:05:00.000+08:00';
const POLL_MS = 30_000;
const u1 = DEMO_SHOP['u1'] as StationBinding;
const BASE_ITEM = '0192a1b2-0000-7000-8000-000000001701';
const replica = heldReplica(heldEvents(u1.groupId, '2026-11-06T09:00:00+08:00', 1, [
  { event: ItemCreated, payload: { itemId: BASE_ITEM, name: 'Soup', code: null, category: null, pieceGrams: null } },
  { event: ListingSet, payload: { itemId: BASE_ITEM, listingId: BASE_ITEM, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
]));
const SERVICE = { buzzer: 7, clips: [12], dining: 'dine in' } as const;
const NEXT_SERVICE = { buzzer: 8, clips: [13], dining: 'dine in' } as const;
const WRITES = new Set(['append', 'markEffect', 'holdEffect', 'rebuildProjections', 'ingest', 'advance', 'forget', 'holdCloud', 'switchCloud', 'keepBinding', 'open']);
const TERMINAL_METHODS = new Set<string>(['charge', 'resolve', 'void', 'hearVoid']);
const never = () => new Promise<never>(() => undefined);
const macrotask = () => new Promise<void>((done) => setImmediate(done));

function seeded(seed: number) {
  let x = seed * 2654435761 + 1;
  return (bytes: Uint8Array) => {
    for (let i = 0; i < bytes.length; i += 1) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      bytes[i] = x & 0xff;
    }
    return bytes;
  };
}

/**
 * One run of a story under one schedule: the real station (bootStation with
 * every bill-and-receipt decider, effect and reaction, the effects runtime and
 * the executor) on the real emulators, with the clock, the timers, the
 * terminal's answers, the power and the disk in the harness's hands, each
 * through a hook StationStart already takes.
 */
export async function runOnce(story: Story, subject: Subject, schedule: Schedule): Promise<RunResult> {
  let now = Date.parse(STATION_START);
  const clock = () => Instant.parse(new Date(now).toISOString());
  const realStore = stationEventStoreEmulator({ clock });
  const devices: Devices = { ...emulators(), 'station event store': realStore };
  const terminal = devices['card terminal'];
  let incarnation = 1;
  let dead = 0;
  let activity = 0;
  let writeCount = 0;
  let counting = false;
  let releasedAt: number | null = null;
  let cutAt: number | null = null;
  let bootAt = now;
  let used = new Set<Action>();
  let callsAtLastRelease = -1;
  const timers: { at: number; order: number; incarnation: number; fire: () => void }[] = [];
  let order = 0;
  const calls: Call[] = [];
  const deliverers = new Map<number, () => void>();
  const writes: Write[] = [];
  const trace: TraceLine[] = [];
  const warnings: string[] = [];
  const stops: Stop[] = [];
  const pendingOps = new Set<number>();
  let opId = 0;
  const say = (what: string) => trace.push({ at: now, incarnation, what });

  const storeOf = (inc: number): Store =>
    new Proxy(realStore, {
      get(target, property, receiver) {
        const value: unknown = Reflect.get(target, property, receiver);
        if (typeof value !== 'function') return value;
        const name = String(property);
        return (...args: unknown[]) => {
          if (inc !== incarnation || dead === inc) return never();
          activity += 1;
          if (WRITES.has(name) && counting) {
            const index = writeCount;
            writeCount += 1;
            const kinds = name === 'append' ? (args[0] as readonly { readonly kind: string }[]).map((event) => event.kind) : [];
            writes.push({ index, at: now, afterStops: stops.length, incarnation: inc, method: name, kinds });
            if (schedule.cutBeforeWrite === index) {
              dead = inc;
              cutAt = now;
              say(`power cut before write ${String(index)} (${name}${kinds.length > 0 ? ` ${kinds.join(', ')}` : ''})`);
              return never();
            }
            if (schedule.failWrite === index) {
              say(`the disk refuses write ${String(index)} (${name}${kinds.length > 0 ? ` ${kinds.join(', ')}` : ''}): StorageFull`);
              return Promise.reject(new StorageFull('station event store'));
            }
          }
          const result = (value as (...a: unknown[]) => unknown).apply(target, args);
          if (name === 'append' && result instanceof Promise)
            return (result as Promise<readonly StoredEvent[]>).then((stored) => {
              activity += 1;
              for (const event of stored) say(`appended '${event.kind}'${attemptOf(event)}`);
              return stored;
            });
          return result instanceof Promise ? result.finally(() => (activity += 1)) : result;
        };
      },
    });

  const terminalOf = (inc: number): CardTerminal =>
    new Proxy(terminal, {
      get(target, property, receiver) {
        const value: unknown = Reflect.get(target, property, receiver);
        if (typeof value !== 'function' || !TERMINAL_METHODS.has(String(property))) return value;
        const method = String(property) as Method;
        return (request: { readonly attemptId: string }) => {
          if (inc !== incarnation || dead === inc) return never();
          activity += 1;
          const call: Call = { id: calls.length, incarnation: inc, method, attemptId: request.attemptId, at: now, reached: true, answer: undefined, answeredAt: undefined, deliveredAt: undefined };
          calls.push(call);
          say(`${method === 'hearVoid' ? 'hear void' : method} ${short(request.attemptId)} reaches the terminal`);
          const delivered = new Promise<void>((done) => deliverers.set(call.id, done));
          const answered = (value as (r: unknown) => Promise<ChargeAnswer | VoidAnswer>).call(target, request);
          answered.then(
            (ok) => {
              call.answer = { ok };
              call.answeredAt = now;
              activity += 1;
            },
            (error: unknown) => {
              call.answer = { threw: String(error) };
              call.answeredAt = now;
              if (method === 'charge') call.reached = false;
              activity += 1;
            },
          );
          return delivered.then(() => {
            const answer = call.answer;
            if (answer === undefined) throw new Error('harness: delivered a call the terminal never answered');
            if ('threw' in answer) throw new Error(answer.threw);
            return story.fault === 'approval for another amount' && method === 'charge' && answer.ok.outcome === 'approved' ? { ...answer.ok, approval: { ...answer.ok.approval, requested: sen(answer.ok.approval.requested + 100) } } : answer.ok;
          });
        };
      },
    });

  const boot = (inc: number) =>
    bootStation(u1, {
      devices: { ...devices, 'card terminal': terminalOf(inc) },
      store: storeOf(inc),
      replica: replica.read,
      clock,
      after: (ms) => new Promise<void>((resolve) => timers.push({ at: now + ms, order: order++, incarnation: inc, fire: resolve })),
      random: seeded(inc),
      warn: (line) => {
        warnings.push(line);
        say(`warns: ${line}`);
      },
      ...(subject.registry !== undefined && { registry: subject.registry }),
    });

  let station = await boot(1);
  const device = () => ({ kind: 'device', stationId: station.binding.stationId }) as const;
  const fire = (kind: string, body: object) => {
    const id = opId++;
    pendingOps.add(id);
    const inc = incarnation;
    void station.executor.execute(kind, body, device()).then(
      (answer) => {
        pendingOps.delete(id);
        activity += 1;
        if (inc === incarnation && answer.outcome === 'refused') say(`'${kind}' refused: ${answer.refusal}`);
      },
      (error: unknown) => {
        pendingOps.delete(id);
        activity += 1;
        say(`'${kind}' failed: ${String(error)}`);
      },
    );
    return id;
  };
  const quiet = async () => {
    for (let turn = 0; ; turn += 1) {
      const before = activity;
      await macrotask();
      if (activity === before && (pendingOps.size === 0 || dead === incarnation)) return;
      if (turn > 5_000) throw new Error(`harness: the station never went quiet; last line: ${trace.at(-1)?.what ?? 'none'}`);
    }
  };
  const tap = async (kind: string, body: object) => {
    const answer = await station.executor.execute(kind, body, device());
    if (answer.outcome !== 'accepted') throw new Error(`harness: the story's tap '${kind}' was refused: ${answer.refusal}`);
    return answer;
  };

  const orderToPay = async () => {
    const { draftId: id } = DraftStarted.payload.parse((await tap('start draft', {})).events[0]?.payload);
    await tap('pick base', { draftId: id, itemId: BASE_ITEM });
    station.devices.scale.place(486);
    await quiet();
    await tap('weigh bowl', { draftId: id });
    await tap('review order', { draftId: id });
    await quiet();
    return id;
  };
  const draftId = await orderToPay();
  const nextDraftId = story.actions.includes('the next diner pays') ? await orderToPay() : null;
  terminal.arm(story.scenario);
  if (story.voidsWaitForStaff === true) terminal.voidsWaitForStaff();
  if (story.voidLate === true) terminal.voidLate();
  const startedAt = now;
  counting = true;
  say(`the diner taps Pay (terminal script '${story.scenario}')`);
  fire('start tender attempt', { draftId, rail: 'card', service: SERVICE });
  await quiet();

  const streamNow = () => realStore.observed();
  const windowEnds = (): number[] => streamNow().filter((event) => event.kind === TenderAttemptParked.kind).map((event) => Date.parse(TenderAttemptParked.payload.parse(event.payload).windowEndsAt));
  const nextPoll = () => bootAt + (Math.floor((now - bootAt) / POLL_MS) + 1) * POLL_MS;
  const horizon = startedAt + story.horizonMs;

  for (;;) {
    if (dead === incarnation) {
      timers.splice(0, timers.length, ...timers.filter((timer) => timer.incarnation !== dead));
      pendingOps.clear();
      incarnation += 1;
      bootAt = now;
      say('the station boots again on the same store and terminal');
      station = await boot(incarnation);
      await quiet();
      continue;
    }
    const window = story.window(streamNow(), startedAt);
    const inWindow = window !== null && now >= window.from && now <= window.to;
    const steps: Step[] = calls.filter((call) => call.incarnation === incarnation && call.answer !== undefined && call.deliveredAt === undefined).map((call) => ({ kind: 'answer', call: call.id }) as const);
    const live = timers.filter((timer) => timer.incarnation === incarnation);
    const timerAt = live.length === 0 ? Infinity : Math.max(now, Math.min(...live.map((timer) => timer.at)));
    const windowEndAt = Math.min(...windowEnds().filter((at) => at > now));
    const to = Math.min(timerAt, nextPoll(), windowEndAt);
    if (to <= horizon) steps.push({ kind: 'tick', to, because: to === timerAt ? 'a timer' : to === windowEndAt ? 'the park window end' : 'the 30 s poll' });
    if (inWindow)
      for (const action of story.actions)
        if (!used.has(action) && (action !== 'the bank answers late' || callsAtLastRelease !== calls.length)) {
          if (action === 'the bank answers late') callsAtLastRelease = calls.length;
          steps.push({ kind: 'act', action });
        }
    if (steps.length === 0) break;
    const pick = inWindow ? (schedule.picks[stops.length] ?? 0) : 0;
    const step = steps[pick];
    if (step === undefined) throw new Error(`harness: pick ${String(pick)} at stop ${String(stops.length)} has only ${String(steps.length)} steps; the replay diverged`);
    if (inWindow) stops.push({ at: now, steps, picked: pick });
    switch (step.kind) {
      case 'answer': {
        const call = calls[step.call] as Call;
        call.deliveredAt = now;
        say(`the station hears ${call.method === 'hearVoid' ? 'hear void' : call.method} ${short(call.attemptId)}: ${answerText(call)}`);
        deliverers.get(call.id)?.();
        break;
      }
      case 'tick': {
        now = step.to;
        if (step.because !== 'a timer') say(`the clock reaches ${step.because}`);
        const due = timers.filter((timer) => timer.incarnation === incarnation && timer.at <= now).sort((a, b) => a.at - b.at || a.order - b.order);
        for (const timer of due) timers.splice(timers.indexOf(timer), 1);
        for (const timer of due) timer.fire();
        if ((now - bootAt) % POLL_MS === 0) {
          const id = opId++;
          pendingOps.add(id);
          void station.executor.keepDay().then(
            () => pendingOps.delete(id),
            (error: unknown) => {
              pendingOps.delete(id);
              say(`the 30 s poll failed: ${String(error)}`);
            },
          );
        }
        break;
      }
      case 'act': {
        used = new Set([...used, step.action]);
        say(step.action);
        if (step.action === 'the bank answers late') {
          terminal.releaseLate();
          releasedAt = now;
        } else if (step.action === 'staff finish the void at the terminal') terminal.confirmVoid();
        else if (step.action === 'the next diner taps Start') fire('start draft', {});
        else {
          terminal.arm('approve');
          fire('start tender attempt', { draftId: nextDraftId, rail: 'card', service: NEXT_SERVICE });
        }
        break;
      }
    }
    await quiet();
  }
  return { stops, writes, trace, calls, warnings, incarnations: incarnation, startedAt, releasedAt, cutAt, stream: streamNow(), station, terminal };
}

export const short = (id: string) => `attempt …${id.slice(-4)}`;

function attemptOf(event: StoredEvent): string {
  const payload = event.payload as { readonly attemptId?: unknown };
  return typeof payload.attemptId === 'string' ? ` (${short(payload.attemptId)})` : '';
}

function answerText(call: Call): string {
  const answer = call.answer;
  if (answer === undefined) return 'nothing';
  if ('threw' in answer) return `threw ${answer.threw}`;
  const ok = answer.ok;
  return 'why' in ok ? `${ok.outcome} (${ok.why})` : ok.outcome;
}
