// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Profiler, act, type ComponentProps } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { emulators } from '@makan/emulators';
import type * as JsxRuntime from 'react/jsx-dev-runtime';
import type * as AppModule from '../app.tsx';
import type { StationStore } from '../runtime/boot.ts';
import { DEMO_SHOP, renderKiosk, stationTime, terminalByHand, type RenderedKiosk } from '../testing.tsx';

/**
 * The kiosk's work budget: the work the kiosk does at each step of one fixed
 * order, with a bowl on the scale and while nobody touches it. Run it alone
 * with `pnpm vitest run packages/station/src/tests/work-budget.test.tsx`.
 * Each count is a number of calls, from the step's first tap until the kiosk
 * is quiet:
 *
 *   commits        React commits in which anything under App rendered (a Profiler's onRender): first draws, redraws, and React's re-render of state set to the value it has
 *   elements       JSX elements made (jsxDEV calls), by the station's and the features' own code: how much those draws asked for; react-native-web's inner elements are not counted
 *   executorReads  executor.rows calls: the view reads of the screens and the station effects
 *   storeReads     calls to a station event store method that only reads (STORE_WORK)
 *   saves          calls to a station event store method that writes (STORE_WORK): an append, an effect's mark, a cursor
 *
 * It times nothing, and it runs on the emulated devices and store with React
 * in act: smoothness is measured on the real kiosk.
 *
 * Every count stays at or under work-budget.json beside this file. Raising one
 * is an edit to that file with its reason in the PR; lower it when the test
 * says so. The clock, the timers and the ids are the test's, so three plays
 * count the same or the test fails.
 */

const KINDS = ['commits', 'elements', 'executorReads', 'storeReads', 'saves'] as const;
const count = z.int().nonnegative();
const Counts = z.strictObject({ commits: count, elements: count, executorReads: count, storeReads: count, saves: count });
type Counts = z.infer<typeof Counts>;
/** Each step's counts, by case, then step. */
const Budget = z.record(z.string(), z.record(z.string(), Counts));
type Budget = z.infer<typeof Budget>;

const PLAYS = 3;
const START = '2026-11-19T12:00:00.000+08:00';
/** The test's clock moves this much at a time, each in its own act, so ticks this far apart never share a redraw. */
const SLICE_MS = 10;
const QUIET_MS = 10_000;
/** The Aclas OS2 streams about 26 frames a second. */
const FRAMES = 26;
const FRAME_MS = Math.floor(1000 / FRAMES);
/** The tags page goes on to Pay by itself this long after the last scan. */
const GO_ON_MS = 1500;

const tally = vi.hoisted(() => ({ commits: 0, elements: 0, executorReads: 0, storeReads: 0, saves: 0 }));

/** What each method of the station event store's port is counted as; a method added to the port is a type error here until it is named. */
const STORE_WORK = {
  open: 'saves',
  append: 'saves',
  rebuildProjections: 'saves',
  ingest: 'saves',
  advance: 'saves',
  markEffect: 'saves',
  holdEffect: 'saves',
  forget: 'saves',
  holdCloud: 'saves',
  switchCloud: 'saves',
  keepBinding: 'saves',
  row: 'storeReads',
  rows: 'storeReads',
  projectionView: 'storeReads',
  read: 'storeReads',
  byCommand: 'storeReads',
  readLocal: 'storeReads',
  cursor: 'storeReads',
  effectMarks: 'storeReads',
  floor: 'storeReads',
  forgotten: 'storeReads',
  readCloud: 'storeReads',
  cloudCopies: 'storeReads',
  binding: 'storeReads',
  owner: 'storeReads',
  ownStreams: 'storeReads',
} as const satisfies Record<keyof StationStore, 'storeReads' | 'saves'>;

// The test build's JSX runtime: a build that moves to another one counts no elements, and the test below fails.
vi.mock('react/jsx-dev-runtime', async (original) => {
  const runtime = await original<typeof JsxRuntime>();
  return {
    ...runtime,
    jsxDEV: (...made: Parameters<typeof runtime.jsxDEV>) => {
      tally.elements += 1;
      return runtime.jsxDEV(...made);
    },
  };
});

/** One turn of the event loop: a view read (executor.rows) and an append answer that much later, so a redraw before the answer is counted apart from the redraw with it. */
const turn = () => new Promise<void>((done) => setImmediate(done));

// App is wrapped, not changed: its commits are counted by a Profiler around it, and its station's view reads from its first draw on.
vi.mock('../app.tsx', async (original) => {
  const { App } = await original<typeof AppModule>();
  const spied = new WeakSet();
  return {
    App: (props: ComponentProps<typeof App>) => {
      const { executor } = props.station;
      if (!spied.has(executor)) {
        spied.add(executor);
        const read = executor.rows.bind(executor);
        vi.spyOn(executor, 'rows').mockImplementation(async (projection) => {
          tally.executorReads += 1;
          const rows = await read(projection);
          await turn();
          return rows;
        });
      }
      return (
        <Profiler
          id="kiosk"
          onRender={() => {
            tally.commits += 1;
          }}
        >
          <App {...props} />
        </Profiler>
      );
    },
  };
});

/** The native USB serial module as the Aclas OS2's cable: the station's own device adapter (aclasOs2Scale) reads what the test sends. */
function scaleCable() {
  const listeners = new Set<(event: { readonly vendorId: number; readonly productId: number; readonly bytes: readonly number[] }) => void>();
  let cable: { readonly vendorId: number; readonly productId: number } | undefined;
  const module = {
    open: (vendorId: number, productId: number) => {
      cable = { vendorId, productId };
      return Promise.resolve('open');
    },
    write: () => Promise.resolve(0),
    close: () => undefined,
    addListener: (event: string, listener: (event: { readonly vendorId: number; readonly productId: number; readonly bytes: readonly number[] }) => void) => {
      if (event === 'onBytes') listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  return {
    module,
    /** One steady frame of this net weight, as the OS2 sends it (seams/scale/device/frames.ts). */
    frame: async (grams: number): Promise<void> => {
      const open = cable;
      if (open === undefined) throw new Error('the station never opened the scale');
      const told = Array.from(`S ${(grams / 1000).toFixed(3).padStart(6, '0')}kg`, (char) => char.charCodeAt(0));
      const bytes = [0x01, 0x02, ...told, told.reduce((bcc, byte) => bcc ^ byte, 0), 0x03, 0x04, grams === 0 ? 0x10 : 0x00];
      await act(() => {
        for (const listener of listeners) listener({ ...open, bytes });
        return Promise.resolve();
      });
    },
  };
}

/** The store with each call of its port counted; an append answers a turn later. */
function counted(store: StationStore): StationStore {
  const append: StationStore['append'] = async (...appended) => {
    const stored = await store.append(...appended);
    await turn();
    return stored;
  };
  return new Proxy<StationStore>(
    { ...store, append },
    {
      get(target, name, receiver) {
        const method: unknown = Reflect.get(target, name, receiver);
        if (typeof name !== 'string' || !Object.hasOwn(STORE_WORK, name) || typeof method !== 'function') return method;
        return (...args: unknown[]): unknown => {
          tally[STORE_WORK[name as keyof StationStore]] += 1;
          return method.apply(target, args);
        };
      },
    },
  );
}

/** A fixed stream of bytes in the shape of a secure random source (mulberry32). */
function seededRandom(seed: number): (bytes: Uint8Array) => Uint8Array {
  let state = seed;
  return (bytes) => {
    for (let at = 0; at < bytes.length; at += 1) {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      bytes[at] = (mixed ^ (mixed >>> 14)) & 0xff;
    }
    return bytes;
  };
}

/**
 * Date, the timeouts, the intervals and the animation frames on the test's clock. A zero timeout
 * asks for a turn, not for time (the harness's settle, the station's
 * effectsIdle): it takes one as an immediate, the queue React's own work is
 * on, so every turn runs in the order it was asked for.
 */
function testClock(): void {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame'], now: Date.parse(START) });
  const { setTimeout: later, clearTimeout: forget } = globalThis;
  const turns = new Set<unknown>();
  vi.stubGlobal('setTimeout', (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    if (ms > 0) return later(run, ms, ...args);
    const asked = setImmediate(run, ...args);
    turns.add(asked);
    return asked;
  });
  vi.stubGlobal('clearTimeout', (timer: NodeJS.Timeout | NodeJS.Immediate | undefined) => {
    if (turns.has(timer)) clearImmediate(timer as NodeJS.Immediate);
    else forget(timer as NodeJS.Timeout | undefined);
  });
}

/** A kiosk as it opens for the diner: the Aclas OS2 on its cable, every other device emulated, the card terminal driven by hand. */
async function openKiosk() {
  testClock();
  const time = stationTime(START);
  const cable = scaleCable();
  vi.stubGlobal('expo', { modules: { MakanUsbSerial: cable.module } });
  const hand = terminalByHand();
  const u1 = DEMO_SHOP['u1'];
  if (u1 === undefined) throw new Error('the demo shop has no station u1');
  const kiosk = await renderKiosk(
    { ...u1, adapters: { ...u1.adapters, scale: 'aclas-os2' } },
    {
      devices: hand.devices,
      clock: time.clock,
      after: time.after,
      random: seededRandom(1),
      store: counted(emulators()['station event store']),
    },
  );
  const tick = (ms: number) =>
    act(async () => {
      await time.advance(ms, kiosk.station);
      await vi.advanceTimersByTimeAsync(ms);
    });
  const pass = async (ms: number) => {
    for (let passed = 0; passed < ms; passed += SLICE_MS) await tick(SLICE_MS);
  };
  return {
    kiosk,
    cable,
    tick,
    pass,
    press: (testID: string) => kiosk.press(testID),
    pressFirst: async (prefix: string) => {
      const [first] = kiosk.testIDs(prefix);
      if (first === undefined) throw new Error(`the sample menu has no ${prefix}`);
      await kiosk.press(first);
    },
    scan: async (code: string) => {
      await act(() => {
        hand.devices.scanner.scan(code);
        return Promise.resolve();
      });
      await kiosk.settle();
    },
    cardTapped: async () => {
      await act(async () => {
        if (!hand.answer()) throw new Error('no sale waits at the card terminal');
        await kiosk.station.effectsIdle();
      });
      await kiosk.settle();
    },
  };
}
type Open = Awaited<ReturnType<typeof openKiosk>>;

async function withKiosk(run: (open: Open) => Promise<void>): Promise<void> {
  try {
    const open = await openKiosk();
    try {
      await run(open);
    } finally {
      await open.kiosk.unmount();
    }
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
}

/** A step: what the diner does, then what the kiosk must show for its counts to mean anything. */
interface Step {
  readonly does: (open: Open) => Promise<void>;
  readonly then: (kiosk: RenderedKiosk) => boolean;
}

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

const TO_ORDER_PAGE = {
  start: { does: ({ press }) => press('start'), then: (kiosk) => kiosk.has('dining-dine-in') },
  'dine in': { does: ({ press }) => press('dining-dine-in'), then: (kiosk) => kiosk.testIDs('base-').length > 0 },
} satisfies Record<string, Step>;

const TO_PAY = {
  ...TO_ORDER_PAGE,
  'soup and spice': {
    does: async ({ pressFirst }) => {
      await pressFirst('base-');
      await pressFirst('spice-');
    },
    then: (kiosk) => kiosk.has('bowl-sheet'),
  },
  '486 g bowl': {
    does: async ({ cable }) => {
      await cable.frame(0);
      await cable.frame(486);
    },
    then: (kiosk) => kiosk.texts().some((shown) => shown.includes('486')),
  },
  add: {
    // The sample menu offers a drink after the first bowl: `press` throws when it does not.
    does: async ({ press }) => {
      await press('bowl-add');
      await press('offer-no');
    },
    then: (kiosk) => !kiosk.has('bowl-sheet') && kiosk.has('review'),
  },
  review: {
    does: async ({ press }) => {
      await press('review');
      await press('continue');
    },
    then: () => text('tags-amount') !== '',
  },
  buzzer: { does: ({ scan }) => scan('KM-BZ-DMBZ00000007'), then: () => text('buzzer').includes('7') },
  clip: {
    does: async ({ scan, pass }) => {
      await scan('KM-CL-DMCC00000012');
      await pass(GO_ON_MS);
    },
    then: (kiosk) => kiosk.has('pay-card'),
  },
} satisfies Record<string, Step>;

const CASES: Readonly<Record<string, { readonly before: Readonly<Record<string, Step>>; readonly counted: Readonly<Record<string, Step>> }>> = {
  order: {
    before: {},
    counted: {
      ...TO_PAY,
      card: { does: ({ press }) => press('pay-card'), then: () => text('qr-countdown') !== '' },
      done: { does: ({ cardTapped }) => cardTapped(), then: () => text('done-buzzer') === '7' },
    },
  },
  'bowl on the scale': {
    before: {
      ...TO_ORDER_PAGE,
      bowl: {
        does: async ({ cable, pass }) => {
          await cable.frame(486);
          await pass(SLICE_MS);
        },
        then: (kiosk) => weighs(kiosk, 486),
      },
    },
    counted: {
      [`${String(FRAMES)} identical frames`]: {
        does: async ({ cable, tick }) => {
          for (let sent = 0; sent < FRAMES; sent += 1) {
            await tick(FRAME_MS);
            await cable.frame(486);
          }
        },
        then: (kiosk) => weighs(kiosk, 486),
      },
    },
  },
  'idle on Start': {
    before: {},
    counted: {
      '10 quiet seconds': {
        does: async ({ cable, tick }) => {
          for (let passed = 0; passed < QUIET_MS; passed += FRAME_MS) {
            await tick(FRAME_MS);
            await cable.frame(0);
          }
        },
        then: (kiosk) => kiosk.has('start'),
      },
    },
  },
  'idle on Pay': { before: TO_PAY, counted: { '10 quiet seconds': { does: ({ pass }) => pass(QUIET_MS), then: (kiosk) => kiosk.has('pay-card') } } },
};

function weighs(kiosk: RenderedKiosk, grams: number): boolean {
  const now = kiosk.station.scale.reading();
  return now !== undefined && !('underRange' in now) && now.netGrams === grams;
}

/** Let the kiosk run on until a settle finds nothing more to do, so a step's work is all its own. */
async function quiet(kiosk: RenderedKiosk): Promise<void> {
  for (let seen = ''; seen !== JSON.stringify(tally); ) {
    seen = JSON.stringify(tally);
    await kiosk.settle();
  }
}

async function takeStep(open: Open, name: string, step: Step): Promise<Counts> {
  const before = { ...tally };
  await step.does(open);
  await quiet(open.kiosk);
  if (!step.then(open.kiosk)) throw new Error(`the kiosk is not where '${name}' ends; it shows: ${open.kiosk.texts().join(' | ')}`);
  return Object.fromEntries(KINDS.map((kind) => [kind, tally[kind] - before[kind]])) as Counts;
}

async function play(): Promise<Budget> {
  const played: Budget = {};
  for (const [name, { before, counted: steps }] of Object.entries(CASES)) {
    await withKiosk(async (open) => {
      for (const [step, taken] of Object.entries(before)) await takeStep(open, step, taken);
      const counts: Record<string, Counts> = {};
      for (const [step, taken] of Object.entries(steps)) counts[step] = await takeStep(open, step, taken);
      played[name] = counts;
    });
  }
  return played;
}

/** Each count on a line of its own, so two plays and a budget differ line by line: `order / add / commits` -> 4. */
const lines = (of: Budget): ReadonlyMap<string, number> =>
  new Map(Object.entries(of).flatMap(([name, steps]) => Object.entries(steps).flatMap(([step, counts]) => KINDS.map((kind) => [`${name} / ${step} / ${kind}`, counts[kind]] as const))));

describe('the kiosk work budget', () => {
  const plays: Budget[] = [];
  beforeAll(async () => {
    // The first kiosk of a process loads the typefaces once for all; on the kiosk that is the app starting, before any diner.
    await withKiosk(() => Promise.resolve());
    for (let played = 0; played < PLAYS; played += 1) plays.push(await play());
  }, 60_000);

  it('plays every case three times with the same counts', () => {
    const [first, ...again] = plays;
    expect(plays).toHaveLength(PLAYS);
    for (const other of again) expect(other).toEqual(first);
  });

  it('counts every kind of work at all: a counter that sees nothing is broken', () => {
    const order = Object.values(plays[0]?.['order'] ?? {});
    for (const kind of KINDS) expect(order.reduce((sum, counts) => sum + counts[kind], 0), kind).toBeGreaterThan(0);
  });

  it('stays at or under the budget at every step', () => {
    const budget = lines(Budget.parse(JSON.parse(readFileSync(join(import.meta.dirname, 'work-budget.json'), 'utf8'))));
    const counted = lines(plays[0] ?? {});
    expect([...counted.keys()].sort(), 'the steps played and the steps of work-budget.json').toEqual([...budget.keys()].sort());
    const over = [...counted].filter(([line, count]) => count > (budget.get(line) ?? 0)).map(([line, count]) => `${line}: ${String(count)}, over its budget of ${String(budget.get(line))}`);
    for (const [line, count] of counted) if (count < (budget.get(line) ?? 0)) process.stderr.write(`lower the budget: ${line} is ${String(count)}, under its budget of ${String(budget.get(line))}\n`);
    expect(over, 'fix the extra work, or raise work-budget.json with the reason in the PR').toEqual([]);
  });
});
