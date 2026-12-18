import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Instant, type AnyEventKind, type Projection, type TradingStamp } from '@makan/contracts';
import type { StoredEvent } from '@makan/contracts';
import { emulators } from '@makan/emulators';
import { App } from './app.tsx';
import { DEMO_SHOP } from './demo-shop.ts';
import type { StationBinding } from './runtime/binding.ts';
import { holdOn } from './hold.ts';
import type { DemoCloudAnswer, DemoCloudRequest, DemoHeld } from './kit/index.ts';
import { bootStation, type Station, type StationStart } from './runtime/boot.ts';
import { heldReplica } from './runtime/executor.ts';
import { sampleData, sampleMedia } from './sample.ts';
import { useStationSync } from './use-station-sync.ts';
import { joinDemoLan, type DemoLan } from './demo-lan.ts';

export { DEMO_SHOP } from './demo-shop.ts';
export { sampleData } from './sample.ts';
export { stationParts } from './features.gen.ts';

/** The kiosk as a test drives it: pressed by testID, read as the diner reads it. */
export interface RenderedKiosk {
  readonly station: Station;
  /** Each run of text the kiosk shows, one per element that holds text (the demo panel beside it aside; the whole screen when no order flow shows). */
  texts(): readonly string[];
  /** Whether an element is there. */
  has(testID: string): boolean;
  /** Whether a choice (a radio, such as a language pill) is the chosen one. */
  chosen(testID: string): boolean;
  /** The testIDs shown that start with this, in the order the kiosk shows them. */
  testIDs(prefix: string): readonly string[];
  press(testID: string): Promise<void>;
  /** A hardware key (a wedge scanner's Enter, say) pressed after the element was given the focus (as a tap in a browser gives it): down, then up, to whatever holds the focus then. */
  key(testID: string, key: string): Promise<void>;
  /** Whether a key could ever land on the element: whether it takes the key focus. */
  takesKeyFocus(testID: string): boolean;
  /** The testID of the element that holds the focus, if any. */
  focused(): string | undefined;
  /** Type as a keyboard-wedge scanner does into the input that holds the focus (a new line is Enter). */
  typeKeys(text: string): Promise<void>;
  /** Let the station's reads and writes land. */
  settle(): Promise<void>;
  unmount(): Promise<void>;
}

/**
 * What a test may change of the station it renders: its emulators (a card
 * terminal the test answers by hand), the registry (a day step
 * the station refuses), where faults are told, the random source its ids come
 * from, and `screensTrading`, the trading stamp the screens see. A live station needs real devices, which a
 * test has none of, so a screen's live-outlet words are tested on a test
 * station whose screens are told it is live; `sample: false` holds no sample
 * data, as a live outlet holds none, so only `synced` stands in for the cloud.
 */
export type KioskStart = Pick<StationStart, 'registry' | 'warn' | 'store' | 'devices' | 'clock' | 'after' | 'random'> & { readonly screensTrading?: TradingStamp; readonly sample?: false };

/**
 * The station's clock and its effects' timers, moved by hand (`clock` and
 * `after` of a KioskStart): a park window ends, a retry comes due, only when
 * the test says so. `advance` fires each timer due in order, letting the
 * station's effects run between them.
 */
export function stationTime(start = '2026-11-19T12:00:00.000+08:00') {
  let now = Date.parse(start);
  let timers: { at: number; resolve: () => void }[] = [];
  return {
    clock: () => Instant.parse(new Date(now).toISOString()),
    after: (ms: number) => new Promise<void>((resolve) => timers.push({ at: now + ms, resolve })),
    async advance(ms: number, station: Pick<Station, 'effectsIdle'>) {
      const until = now + ms;
      await station.effectsIdle();
      for (;;) {
        const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (due === undefined) break;
        now = due.at;
        timers = timers.filter((timer) => timer !== due);
        due.resolve();
        await station.effectsIdle();
      }
      now = until;
      await station.effectsIdle();
    },
  };
}

/**
 * A projection's rows on `station`, each read through the projection's own
 * row schema, so a test types them from the declaration and never casts.
 */
export async function rowsOf<Row extends object>(station: Pick<Station, 'executor'>, projection: Projection<string, Row, AnyEventKind, unknown>): Promise<ReadonlyMap<string, Row>> {
  const read = await station.executor.rows(projection);
  return new Map([...read].map(([key, row]) => [key, projection.row.parse(row)]));
}

/**
 * The kiosk's emulators with a card terminal whose sales wait for the test:
 * a charge reaches the emulator (armed as the test or the demo panel set it)
 * only when `answer()` lets the oldest waiting one through, as a diner taps
 * the card. The waiting screens are seen; the emulator reads no clock (R07).
 */
export function terminalByHand() {
  const devices = emulators();
  const terminal = devices['card terminal'];
  const waiting: (() => void)[] = [];
  const byHand: typeof terminal = {
    ...terminal,
    // The sale reaches the terminal at once (when its link is up), which then waits for the diner (the test) to present something; told once.
    charge: async ({ sent, ...request }) => {
      if (terminal.reaches()) sent?.();
      await new Promise<void>((resolve) => waiting.push(resolve));
      return terminal.charge(request);
    },
  };
  return {
    devices: { ...devices, 'card terminal': byHand },
    terminal,
    /** Let the oldest waiting sale reach the terminal; false when none waits. */
    answer: (): boolean => {
      const next = waiting.shift();
      next?.();
      return next !== undefined;
    },
    waiting: () => waiting.length,
  };
}

/**
 * @makan/station/testing: the demo shop's u1 kiosk rendered into the test's
 * document (a test file under `// @vitest-environment happy-dom`; vitest.config.ts
 * points react-native at react-native-web), on every feature's sample data (a test outlet's only),
 * every seam on its emulator: the laptop app without Metro. A test may hand
 * another binding (a seam with no adapter chosen, F16), a registry
 * with a fault (a day step the station refuses), and the cloud events
 * the station already holds when the diner walks up (`synced`: an outlet
 * setting, a menu change), after the sample data.
 */
/**
 * The demo shop's u1 bound to an emulated cloud (station sync, fnb-pos
 * docs/spec/station-sync.md): the cloud holds `events` (down events, oldest
 * first), the kiosk syncs until it holds them all; `publish` records more in
 * the cloud and `catchUp` syncs again.
 */
export async function syncedStation(events: readonly StoredEvent[], bound?: StationBinding): Promise<{ readonly station: Station; publish(events: readonly StoredEvent[]): void; catchUp(): Promise<void> }> {
  const binding = bound ?? DEMO_SHOP['u1'];
  if (binding === undefined) throw new Error('the demo shop has no station u1');
  const devices = emulators();
  const link = devices['cloud link'];
  link.publish(events);
  const station = await bootStation(binding, { devices, cloud: { link, warn: () => undefined } });
  const catchUp = async () => {
    for (let turn = 0; turn < 20; turn += 1) if (!(await station.sync()).more) return;
    throw new Error('the kiosk never caught up with its cloud');
  };
  await catchUp();
  return { station, publish: (more) => { link.publish(more); }, catchUp };
}

/** `hold`: more cloud events the station holds from now on, as if they came down after it booted (a manager's order). */
export async function renderKiosk(bound?: StationBinding, { screensTrading, sample, ...start }: KioskStart = {}, synced: readonly DemoHeld[] = []): Promise<RenderedKiosk & { readonly hold: (specs: readonly DemoHeld[]) => void }> {
  const binding = bound ?? DEMO_SHOP['u1'];
  if (binding === undefined) throw new Error('the demo shop has no station u1');
  const held = heldReplica(sample === false ? [] : sampleData(binding));
  const booted = await bootStation(binding, { replica: held.read, ...start });
  const hold = holdOn(held, booted);
  if (synced.length > 0) hold(synced);
  const station: Station = screensTrading === undefined ? booted : { ...booted, binding: { ...booted.binding, trading: screensTrading } };
  return { ...(await drive(station, <App station={station} photos={station.photos()} samplePhotos={sampleMedia(station.binding)} />)), hold };
}

/** What a test drives of the emulated cloud: its answer to each command (at once, or when the test releases it), and whether it answers at all. */
export interface EmulatedCloud {
  answerCommands(answer: (request: DemoCloudRequest) => DemoCloudAnswer | Promise<DemoCloudAnswer>): void;
  /** Its answer to each projection the kiosk reads (a scanned member's vouchers). */
  answerShows(answer: (request: { readonly feature: string; readonly projection: string; readonly query: Readonly<Record<string, string | number | boolean>> }) => { readonly outcome: 'rows'; readonly rows: readonly unknown[] } | { readonly outcome: 'failed'; readonly cause: string }): void;
  arm(scenario: 'answers' | 'offline'): void;
}

/** A kitchen display as a test drives it: the screen, and the demo shop's kiosk u1 on the same emulated shop LAN, as demo-entry.tsx runs one in the laptop browser. */
export interface RenderedKitchen extends RenderedKiosk {
  /** Run a command on the kiosk u1 (a paid order sent to the kitchen) and settle the LAN, so the KDS holds what it made. */
  readonly lan: DemoLan;
}

/** A demo shop KDS (kds-1 shows the whole order, kds-2 the soup team in the sample) rendered with the kiosk u1 linked to it; `synced`: cloud events it already holds (an outlet setting). */
/** `peers`: the demo shop's other stations on the emulated LAN with it (the kiosk u1 always; another KDS to bump as a team). */
export async function renderKitchen(id: 'kds-1' | 'kds-2' = 'kds-1', synced: readonly DemoHeld[] = [], peers: readonly string[] = []): Promise<RenderedKitchen> {
  const binding = DEMO_SHOP[id];
  if (binding === undefined) throw new Error(`the demo shop has no station ${id}`);
  const held = heldReplica(sampleData(binding));
  const station = await bootStation(binding, { replica: held.read });
  if (synced.length > 0) holdOn(held, station)(synced);
  const lan = await joinDemoLan(station, ['u1', ...peers], { replica: held.read });
  const shown = await drive(station, <App station={station} photos={station.photos()} samplePhotos={sampleMedia(station.binding)} hold={holdOn(held, station)} peer={lan.run} />);
  return {
    ...shown,
    lan,
    unmount: async () => {
      lan.stop();
      await shown.unmount();
    },
  };
}

/** A kiosk kept synced, as demo-entry.tsx runs one on `?cloud=emulated`: what a test publishes in the emulated cloud reaches it on a sync round. */
export interface SyncedKiosk extends RenderedKiosk {
  /** The cloud records these down events (the next sequence is `head() + 1`). */
  publish(events: readonly StoredEvent[]): void;
  /** The head of the emulated cloud's group stream. */
  head(): number;
  /** Let a few sync rounds run (one every 5 ms) and the kiosk redraw. */
  rounds(): Promise<void>;
  /** The emulated cloud: how it answers the commands the kiosk runs (a member lookup), and its scenario (`offline`: no answer at all). */
  readonly cloud: EmulatedCloud;
}

function Synced({ station }: { readonly station: Station }) {
  const { synced, photos, copy } = useStationSync(station, 5);
  return synced === 'ready' ? <App station={station} photos={photos} samplePhotos={sampleMedia(station.binding)} synced={copy} /> : null;
}

/**
 * The kiosk app synced with an emulated cloud that holds the test outlet's sample data (fnb-pos docs/spec/station-sync.md), sync rounds every 5 ms; `devices` its emulators (a card terminal the test answers by hand, terminalByHand).
 * `holds` picks what of the sample the cloud holds, as a real cloud holds only what was made there (the kiosk then holds no sample of its own).
 * `siteOrigin`: the origin of the public site a QR on the kiosk opens (main.tsx: the cloud's), none by default; `time` the station's clock and effect timers (stationTime), real ones by default.
 */
export async function renderSyncedKiosk(bound?: StationBinding, devices: ReturnType<typeof emulators> = emulators(), holds: (sample: readonly StoredEvent[]) => readonly StoredEvent[] = (sample) => sample, siteOrigin?: string, time: Pick<KioskStart, 'clock' | 'after'> = {}): Promise<SyncedKiosk> {
  const binding = bound ?? DEMO_SHOP['u1'];
  if (binding === undefined) throw new Error('the demo shop has no station u1');
  const link = devices['cloud link'];
  link.publish(holds(sampleData(binding)));
  const station = await bootStation(binding, { devices, cloud: { link, warn: () => undefined }, ...(siteOrigin !== undefined && { siteOrigin }), ...time });
  const shown = await drive(station, <Synced station={station} />);
  const rounds = async () => {
    for (let round = 0; round < 10; round += 1) {
      await act(async () => {
        await new Promise((done) => {
          setTimeout(done, 10);
        });
      });
    }
  };
  await rounds();
  return { ...shown, publish: (events) => { link.publish(events); }, head: () => link.state().head, rounds, cloud: link };
}

async function drive(station: Station, app: ReactElement): Promise<RenderedKiosk> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const find = (testID: string) => host.querySelector<HTMLElement>(`[data-testid="${testID}"]`);
  const settle = async () => {
    for (let round = 0; round < 5; round += 1) {
      await act(async () => {
        await new Promise((done) => {
          setTimeout(done, 0);
        });
      });
    }
  };
  await act(() => {
    root.render(app);
    return Promise.resolve();
  });
  await settle();
  return {
    station,
    texts: () =>
      Array.from((find('kiosk') ?? host).querySelectorAll('*'))
        .filter((element) => Array.from(element.childNodes).some((child) => child.nodeType === child.TEXT_NODE && (child.textContent ?? '').trim() !== ''))
        .map((element) => element.textContent.trim()),
    has: (testID) => find(testID) !== null,
    chosen: (testID) => find(testID)?.getAttribute('aria-checked') === 'true',
    testIDs: (prefix) => Array.from(host.querySelectorAll(`[data-testid^="${prefix}"]`)).map((element) => element.getAttribute('data-testid') ?? ''),
    press: async (testID) => {
      const element = find(testID);
      if (element === null) throw new Error(`the kiosk shows nothing with the testID '${testID}'`);
      await act(() => {
        element.click();
        return Promise.resolve();
      });
      await settle();
    },
    key: async (testID, key) => {
      const element = find(testID);
      if (element === null) throw new Error(`the kiosk shows nothing with the testID '${testID}'`);
      await act(() => {
        element.focus();
        // As a browser does: the key goes to whatever holds the focus, and a
        // focused <button> turns an Enter (on keydown) or a Space (on keyup)
        // nobody prevented into a click (HTML's activation behaviour, which happy-dom lacks).
        const target = document.activeElement ?? document.body;
        for (const type of ['keydown', 'keyup']) {
          const sent = target.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
          const activates = type === 'keydown' ? key === 'Enter' : key === ' ';
          if (sent && activates && target instanceof HTMLButtonElement) target.click();
        }
        return Promise.resolve();
      });
      await settle();
    },
    takesKeyFocus: (testID) => {
      const element = find(testID);
      if (element === null) throw new Error(`the kiosk shows nothing with the testID '${testID}'`);
      return element.tabIndex >= 0;
    },
    focused: () => document.activeElement?.getAttribute('data-testid') ?? undefined,
    typeKeys: async (text) => {
      const input = document.activeElement;
      if (!(input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement)) throw new Error('nothing that takes keys holds the focus');
      // React reads an input's value through its own setter: set it as the browser would, then say so.
      const value: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
      await act(() => {
        value?.set?.call(input, input.value + text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return Promise.resolve();
      });
      await settle();
    },
    settle,
    unmount: async () => {
      await act(() => {
        root.unmount();
        return Promise.resolve();
      });
      host.remove();
    },
  };
}
