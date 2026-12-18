import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { marketOf, type AnyProjection, type OneTimeValue, type AnyStationEffect, type ChosenAdapters, type CommandId, type EffectStatus, type Instant, type Market, type OutletId, type StationId, type StationKindName, type TradingStamp } from '@makan/contracts';
import type { StationAdapters } from '../runtime/adapters.ts';
import type { OneTimeValues } from '../runtime/one-time-values.ts';
import { STATION_UNAVAILABLE, type StationAnswer, type StationExecutor } from '../runtime/executor.ts';
import type { HeldKind } from './replica.ts';
import { ScanKeys } from './scan-keys.tsx';
import type { BundledImage } from './screens.ts';

/**
 * What a station screen reaches of its station, through hooks: run a
 * command on this station, read a view as this station sees it, its devices,
 * and the order session (what one diner's order holds between screens,
 * cleared on Start over and on idle). The shell provides it; a screen never
 * holds the executor.
 */
export interface StationHost {
  /** `adapters`: the adapter its binding chose per seam (a screen reads whether its cloud link is a real one, never which device it drives). */
  readonly binding: { readonly outletId: OutletId; readonly stationId: StationId; readonly kind: StationKindName; readonly trading: TradingStamp; readonly market: Market; readonly adapters: ChosenAdapters };
  readonly executor: StationExecutor;
  /** The scale and the scanner the station reads, and the card terminal's probe and declaration: each its emulator, or the device adapter its binding picks. */
  readonly devices: { readonly scale: Pick<StationAdapters['scale'], 'watch' | 'probe' | 'reading'>; readonly scanner: Pick<StationAdapters['scanner'], 'watch' | 'probe' | 'keys'>; readonly cardTerminal: Pick<StationAdapters['card terminal'], 'probe' | 'declared'> };
  /** The station's own device (the actor a self-serve screen issues commands as). */
  readonly deviceActor: { readonly kind: 'device'; readonly stationId: StationId };
  /** Demo only (every seam on its emulator): hold cloud events as if synced, at this station's outlet and open day when `atStationOutlet`. */
  readonly hold?: (specs: readonly DemoHeld[]) => void;
  /**
   * Demo only (scale and scanner on their emulators, test outlet only): reprint
   * an issued bill's receipt as the demo staff member, until the staff PIN menu
   * signs one in. It runs only the command a feature declares as its demo
   * reprint (FeatureStation `demoReprint`), with the bill and nothing else.
   */
  readonly reprint?: (billId: string) => Promise<StationAnswer>;
  /** Demo only (every seam on its emulator): the emulated scanner reads a code, as the panel's scan buttons do. */
  readonly scan?: (code: string) => void;
  /** Demo only (every seam on its emulator): how the emulated card terminal answers every sale from now on (one of its scenarios), as the panel's terminal buttons set it. */
  readonly armTerminal?: (scenario: string) => void;
  /** Demo only: the answer the emulated card terminal is armed with now (what `armTerminal` last set, or what it restored or started with). */
  readonly armedTerminal?: () => string;
  /** Demo only: what happens at the emulated card terminal itself: staff finish the next void there (host menu, then OK), or a sale it held answers late. */
  readonly atTerminal?: (what: TerminalHappening) => void;
  /** Told after every accepted append, the station's own (a card charge recording the terminal's answer) as well as a screen's: every view re-reads. Returns the call that stops it. */
  readonly changed?: (listener: () => void) => () => void;
  /** Each station effect this station runs and what holds it (a terminal held after no answer); with `clock`, the station's own time. */
  readonly effects?: () => readonly EffectStatus[];
  readonly clock?: () => Instant;
  /** The pictures this station holds, by media id (a test outlet's sample photos until station sync brings item media). */
  readonly media: Readonly<Record<string, BundledImage>>;
  /** Run one cloud command as this kiosk, online only (station sync: a member lookup); undefined on a kiosk with no cloud link. */
  readonly cloud?: StationAdapters['cloud link']['command'];
  /** Read one cloud projection as this kiosk, online only (a scanned member's vouchers); undefined on a kiosk with no cloud link. */
  readonly cloudShow?: StationAdapters['cloud link']['show'];
  /** A fresh command id from the station's id source, for a cloud command a screen runs. */
  readonly newCommandId: () => CommandId;
  /** Where the group's public site is: its origin and the group, so the paid screen's cashback QR opens the site's collect page on the diner's phone. Undefined with no cloud to send them to. */
  readonly siteOrigin?: { readonly origin: string; readonly groupId: string };
  /** The one-time values the station's effects give (a bill's cashback link), in memory only: a screen shows one while it is up and never keeps it. */
  readonly oneTimeValues?: Pick<OneTimeValues, 'peek' | 'hold' | 'watch'>;
  /** Demo only (every seam on its emulator): run a command on a demo shop peer in this page (the kiosk u1 beside a KDS), then settle the emulated LAN. */
  readonly peer?: (station: string, kind: string, body: unknown) => Promise<StationAnswer>;
}

/** A cloud event the demo panel holds on the station as if it came down from the cloud (an outlet setting). */
export interface DemoHeld {
  readonly event: HeldKind;
  readonly payload: unknown;
  readonly atStationOutlet?: boolean;
}

interface StationState {
  readonly host: StationHost;
  /** Bumped after every accepted command, and when a sync round changes the cloud copy in use, so every view re-reads. */
  readonly version: number;
  readonly bump: () => void;
  readonly session: Map<string, unknown>;
  readonly sessionVersion: number;
  readonly touchSession: () => void;
  /** A screen that watches for scans holds this while it is up: the scanner's key input is drawn only then. */
  readonly watchScans: () => () => void;
}

const StationContext = createContext<StationState | undefined>(undefined);

/**
 * `synced`: the cloud copy in use as the last sync round left it (Station.copy, station-sync.md 1.3); a new
 * value means the kiosk took in down events (a price, an outlet setting), so every view reads again.
 */
export function StationProvider({ host, synced, children }: { readonly host: StationHost; readonly synced?: string; readonly children: ReactNode }) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    setVersion((v) => v + 1);
  }, [synced]);
  const [sessionVersion, setSessionVersion] = useState(0);
  const session = useRef(new Map<string, unknown>()).current;
  const bump = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);
  // What the station appends by itself (a station effect's settling command) reaches the screens as a screen's own command does.
  useEffect(() => host.changed?.(bump), [host, bump]);
  const touchSession = useCallback(() => {
    setSessionVersion((v) => v + 1);
  }, []);
  const [watching, setWatching] = useState(0);
  const watchScans = useCallback(() => {
    setWatching((n) => n + 1);
    return () => {
      setWatching((n) => n - 1);
    };
  }, []);
  const value = useMemo(() => ({ host, version, bump, session, sessionVersion, touchSession, watchScans }), [host, version, bump, session, sessionVersion, touchSession, watchScans]);
  const { scanner } = host.devices;
  return (
    <StationContext.Provider value={value}>
      {children}
      {watching > 0 && scanner.keys !== undefined && (
        <ScanKeys
          onKeys={(text) => {
            scanner.keys?.(text);
          }}
        />
      )}
    </StationContext.Provider>
  );
}

function useStation(): StationState {
  const state = useContext(StationContext);
  if (state === undefined) throw new Error('a station screen is drawn inside the station shell (StationProvider)');
  return state;
}

/** The station's outlet, trading stamp and market. */
export function useBinding(): StationHost['binding'] {
  return useStation().host.binding;
}

/** Run one cloud command as this kiosk, online only, or undefined with no cloud link: a screen then goes on without it (a guest order). */
export function useCloudCommand(): StationAdapters['cloud link']['command'] | undefined {
  return useStation().host.cloud;
}

/** Read one cloud projection as this kiosk, online only, or undefined with no cloud link: a screen then goes on without it. */
export function useCloudShow(): StationAdapters['cloud link']['show'] | undefined {
  return useStation().host.cloudShow;
}

/** Where the group's public site is, for a QR on the kiosk a phone opens, or undefined when the kiosk has none to send a diner to. */
export function useSiteOrigin(): StationHost['siteOrigin'] {
  return useStation().host.siteOrigin;
}

/**
 * A one-time value the station's effects give under a record id (kit
 * one-time-value.ts): undefined while none was given, null when there is
 * none. The screen holds it while it is up and lets go when it goes, so the
 * value is dropped once it was used; a null key holds nothing.
 */
export function useOneTimeValue<T>(value: OneTimeValue<T>, key: string | null): T | null | undefined {
  const values = useStation().host.oneTimeValues;
  const [, setSeen] = useState(0);
  useEffect(() => {
    if (values === undefined || key === null) return undefined;
    const release = values.hold(value, key);
    const stop = values.watch(() => {
      setSeen((n) => n + 1);
    });
    setSeen((n) => n + 1);
    return () => {
      stop();
      release();
    };
  }, [values, value, key]);
  return values === undefined || key === null ? undefined : values.peek(value, key);
}

/** A fresh command id for a cloud command (useCloudCommand): one per lookup, so a retry of that lookup is a replay. */
export function useNewCommandId(): () => CommandId {
  return useStation().host.newCommandId;
}

/** The market's facts (currency, zone) for the station's outlet. */
export function useMarket() {
  return marketOf(useStation().host.binding.market);
}

/** The picture a media id names, if this station holds it; none draws the placeholder. */
export function useMedia(mediaId: string | null | undefined): BundledImage | undefined {
  const { host } = useStation();
  return mediaId === null || mediaId === undefined ? undefined : host.media[mediaId];
}

/** Run a command on this station as its own device; every view re-reads after an accepted one, and after one refused because the station holds a day step (the shell then shows the unavailable screen). */
export function useRun(): (kind: string, body: unknown, commandId?: CommandId) => Promise<StationAnswer> {
  const { host, bump } = useStation();
  return useCallback(
    async (kind, body, commandId) => {
      const answer = await host.executor.execute(kind, body, host.deviceActor, commandId);
      if (answer.outcome === 'accepted' || answer.refusal === STATION_UNAVAILABLE) bump();
      return answer;
    },
    [host, bump],
  );
}

/** Demo only: run a command on a demo shop peer in this page and settle the LAN (the kiosk u1 paying an order beside a KDS); every view re-reads. Undefined off the demo. */
export function useDemoPeer(): ((station: string, kind: string, body: unknown) => Promise<StationAnswer>) | undefined {
  const { host, bump } = useStation();
  const peer = host.peer;
  return useMemo(
    () =>
      peer === undefined
        ? undefined
        : async (station: string, kind: string, body: unknown) => {
            const answer = await peer(station, kind, body);
            bump();
            return answer;
          },
    [peer, bump],
  );
}

/** The station's open business day (its date), or null before it opens one; read again with every view. */
export function useBusinessDay(): string | null {
  const { host, version } = useStation();
  return useMemo(() => host.executor.context().businessDay?.date ?? null, [host, version]);
}

/** Re-read every view on a clock while the screen is up, `everyMs` apart: for what a screen derives from the time (a KDS's timers), since a stored event re-reads the views on its own. */
export function useRereadEvery(everyMs: number): void {
  const { bump } = useStation();
  useEffect(() => {
    const every = setInterval(bump, everyMs);
    return () => {
      clearInterval(every);
    };
  }, [bump, everyMs]);
}

/** Demo only: hold cloud events on the station as if synced (the demo panel's outlet settings); every view re-reads. */
export function useHold(): ((specs: readonly DemoHeld[]) => void) | undefined {
  const { host, bump } = useStation();
  const hold = host.hold;
  return useMemo(
    () =>
      hold === undefined
        ? undefined
        : (specs: readonly DemoHeld[]) => {
            hold(specs);
            bump();
          },
    [hold, bump],
  );
}

/** Demo only: reprint an issued bill's receipt as the demo staff member; every view re-reads. Undefined off the demo panel and on a live outlet. */
export function useDemoReprint(): ((billId: string) => Promise<StationAnswer>) | undefined {
  const { host, bump } = useStation();
  const reprint = host.reprint;
  return useMemo(
    () =>
      reprint === undefined
        ? undefined
        : async (billId: string) => {
            const answer = await reprint(billId);
            bump();
            return answer;
          },
    [reprint, bump],
  );
}

/** Demo only: have the emulated scanner read a code (a feature's demo panel buttons); undefined on a station with real devices. */
export function useDemoScanner(): ((code: string) => void) | undefined {
  return useStation().host.scan;
}

/** Demo only: what happens at the emulated card terminal itself. */
export type TerminalHappening = 'staff finish void' | 'answers late';

/** Demo only: make something happen at the emulated card terminal (a feature's demo panel buttons); undefined on a station with a real terminal. */
export function useDemoAtTerminal(): ((what: TerminalHappening) => void) | undefined {
  return useStation().host.atTerminal;
}

/** Demo only: how the emulated card terminal answers its sales now, read from the emulator, and setting it (a feature's demo panel buttons); undefined on a station with a real terminal. */
export function useDemoTerminalArm(): { readonly armed: string; readonly arm: (scenario: string) => void } | undefined {
  const { armTerminal, armedTerminal } = useStation().host;
  const [, seeArmed] = useState(0);
  if (armTerminal === undefined || armedTerminal === undefined) return undefined;
  return {
    armed: armedTerminal(),
    arm: (scenario: string) => {
      armTerminal(scenario);
      seeArmed((n) => n + 1);
    },
  };
}

/** Where a station effect stands now (station.effects()), read again on every change the station tells; undefined off a booted station. */
export function useEffectStatus(effect: AnyStationEffect): EffectStatus | undefined {
  const { host } = useStation();
  return host.effects?.().find((one) => one.effect === effect.name);
}

/**
 * How long a station effect's seam stays held after a call with no answer (a
 * card terminal that may still be on the last sale): the whole seconds left and
 * the hold's full length, ticking once a second; undefined while it is free
 * (always, for an at-least-once effect, which never holds). A hold lifts by itself when
 * `holdAfterNoAnswerMs` has passed since it began (the next call frees it), or
 * earlier when an `unlockOn` event lands.
 */
export function useSeamHeld(effect: AnyStationEffect): { readonly left: number; readonly total: number } | undefined {
  // Re-read on every change the station tells (its context value changes then).
  const { host } = useStation();
  const status = host.effects?.().find((one) => one.effect === effect.name);
  const since = status?.held !== null && status?.held !== undefined ? status.since : null;
  const holdMs = effect.delivery === 'at most once' ? effect.holdAfterNoAnswerMs : 0;
  const left = () => (since === null || host.clock === undefined ? 0 : Math.ceil((Date.parse(since) + holdMs - Date.parse(host.clock())) / 1000));
  const [, tick] = useState(0);
  const held = left() > 0;
  useEffect(() => {
    if (!held) return;
    const every = setInterval(() => {
      tick((n) => n + 1);
    }, 1000);
    return () => {
      clearInterval(every);
    };
  }, [held]);
  return held ? { left: left(), total: Math.round(holdMs / 1000) } : undefined;
}

/**
 * Whether one of the listed effects has a seam call running or queued (a void
 * the terminal shows staff). A hold after no answer is useSeamHeld's, which
 * counts it down. Read-only listeners are left off the list by the caller:
 * they never keep a diner from paying.
 */
export function useSeamBusy(effects: readonly AnyStationEffect[]): boolean {
  const { host } = useStation();
  const names = new Set(effects.map((effect) => effect.name));
  return (host.effects?.() ?? []).some((one) => names.has(one.effect) && (one.waiting > 0 || one.calling !== null));
}

/** When the effect's seam call under way went out (a sale frame written), on the station's clock; undefined while it waits its turn or makes no call. */
export function useSeamCalling(effect: AnyStationEffect): string | undefined {
  const { host } = useStation();
  return host.effects?.().find((one) => one.effect === effect.name)?.calling ?? undefined;
}

/** When the effect's seam call under way reached its device (a sale frame written whole), on the station's clock; undefined before, or with no call under way. */
export function useSeamReached(effect: AnyStationEffect): string | undefined {
  const { host } = useStation();
  return host.effects?.().find((one) => one.effect === effect.name)?.reached ?? undefined;
}

/** The station clock's time when the calling screen first drew, to count a wait from with useSecondsSince; undefined on a host with no clock. */
export function useShownAt(): string | undefined {
  const { host } = useStation();
  const [at] = useState(() => host.clock?.());
  return at;
}

/** Whole seconds since `since` on the station's clock (0 before it, or with no clock), ticking once a second while `since` is set: a wait timed from when it began, the same after a restart. */
export function useSecondsSince(since: string | undefined): number {
  const { host } = useStation();
  const [, tick] = useState(0);
  useEffect(() => {
    if (since === undefined) return;
    const every = setInterval(() => {
      tick((n) => n + 1);
    }, 1000);
    return () => {
      clearInterval(every);
    };
  }, [since]);
  return since === undefined || host.clock === undefined ? 0 : Math.max(0, Math.floor((Date.parse(host.clock()) - Date.parse(since)) / 1000));
}

/** A view's rows as this station sees them, re-read after every accepted command and every sync round that changes the cloud copy in use; undefined until the first read. */
export function useRows<P extends AnyProjection>(projection: P): ReadonlyMap<string, NonNullable<ReturnType<P['apply']>>> | undefined {
  const { host, version } = useStation();
  const [rows, setRows] = useState<ReadonlyMap<string, NonNullable<ReturnType<P['apply']>>>>();
  useEffect(() => {
    let live = true;
    void host.executor.rows(projection).then((read) => {
      if (live) setRows(read as ReadonlyMap<string, NonNullable<ReturnType<P['apply']>>>);
    });
    return () => {
      live = false;
    };
  }, [host, projection, version]);
  return rows;
}

/** Read a view now, outside a render (a handler that needs the latest rows). */
export function useReadRows(): <P extends AnyProjection>(projection: P) => Promise<ReadonlyMap<string, NonNullable<ReturnType<P['apply']>>>> {
  const { host } = useStation();
  return useCallback(async (projection) => (await host.executor.rows(projection)) as never, [host]);
}

export type ScaleNow = { readonly netGrams: number; readonly stable: boolean; readonly checksumOk: boolean } | { readonly underRange: true } | undefined;

/** What the scale reads now, live: a reading, under range (dashes on the scale: staff re-zero it), or undefined while it gives none (unplugged). */
export function useScale(): ScaleNow {
  const { scale } = useStation().host.devices;
  const [reading, setReading] = useState<ScaleNow>(scale.reading());
  useEffect(() => {
    setReading(scale.reading());
    const stop = scale.watch(() => {
      // The scale tells its watchers only when it has a reading; read it whole so an unplugged scale reads as none.
      setReading(scale.reading());
    });
    // Arming 'disconnected' sends no reading to watchers, so the probe asks.
    const every = setInterval(() => {
      setReading(scale.reading());
    }, 500);
    return () => {
      stop();
      clearInterval(every);
    };
  }, [scale]);
  return reading;
}

/**
 * Call `onScan` with each code the scanner reads while the screen is up. Only
 * then does a keyboard-wedge scanner have an input to type into: on every
 * other screen its keys reach nothing.
 */
export function useScans(onScan: (code: string) => void): void {
  const { host, watchScans } = useStation();
  const { scanner } = host.devices;
  const latest = useRef(onScan);
  latest.current = onScan;
  useEffect(() => {
    const stop = scanner.watch((code) => {
      latest.current(code);
    });
    const unwatch = watchScans();
    return () => {
      stop();
      unwatch();
    };
  }, [scanner, watchScans]);
}

/**
 * Whether the scanner answers: asked once when the screen comes up. True
 * until the probe says disconnected (a probe that fails counts as
 * disconnected), so a screen opens its way round a scan only on a real no.
 */
export function useScannerConnected(): boolean {
  const { host } = useStation();
  const { scanner } = host.devices;
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    let live = true;
    void scanner.probe().then(
      (answer) => {
        if (live) setConnected(answer === 'connected');
      },
      () => {
        if (live) setConnected(false);
      },
    );
    return () => {
      live = false;
    };
  }, [scanner]);
  return connected;
}

/** How long the card terminal itself waits for a card or a wallet, in whole seconds: its own countdown, which the pay screen's never outlasts. */
export function useCardWait(): number {
  return Math.round(useStation().host.devices.cardTerminal.declared.cardWaitMs / 1000);
}

/**
 * Whether the card terminal is out of order: its probe, asked every second
 * while the screen is up, failed twice in a row (unplugged, a line that will
 * not open, a USB write that never ends). The first probe it answers clears
 * it. A probe still running is not asked again.
 */
export function useCardTerminalOut(): boolean {
  const { cardTerminal } = useStation().host.devices;
  const [out, setOut] = useState(false);
  useEffect(() => {
    let live = true;
    let asking = false;
    let failed = 0;
    const ask = () => {
      if (asking) return;
      asking = true;
      void cardTerminal
        .probe()
        .then(
          (answer) => answer.reachable,
          () => false,
        )
        .then((reachable) => {
          asking = false;
          failed = reachable ? 0 : failed + 1;
          if (live) setOut(failed >= 2);
        });
    };
    ask();
    const every = setInterval(ask, 1000);
    return () => {
      live = false;
      clearInterval(every);
    };
  }, [cardTerminal]);
  return out;
}

/**
 * A value one diner's order holds between screens (the member scanned, the
 * draft id): the shell clears every one on Start over and on idle. `read`
 * gives what the session holds now, for an answer that lands after the
 * render that asked (the order may have started over since).
 */
export function useSession<T>(key: string): readonly [T | undefined, (value: T | undefined) => void, () => T | undefined] {
  const { session, touchSession } = useStation();
  const value = session.get(key) as T | undefined;
  const set = useCallback(
    (next: T | undefined) => {
      if (next === undefined) session.delete(key);
      else session.set(key, next);
      touchSession();
    },
    [session, key, touchSession],
  );
  const read = useCallback(() => session.get(key) as T | undefined, [session, key]);
  return [value, set, read] as const;
}

/** The shell's side: clear the order session. */
export function useClearSession(): () => void {
  const { session, touchSession } = useStation();
  return useCallback(() => {
    session.clear();
    touchSession();
  }, [session, touchSession]);
}
