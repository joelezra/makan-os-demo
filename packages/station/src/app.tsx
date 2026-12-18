import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import type { StaffId } from '@makan/contracts';
import { keepDayRunning } from './runtime/keep-day.ts';
import {
  Body,
  Choices,
  DemoButtons,
  DemoGroup,
  DemoPanel,
  DemoReading,
  Fact,
  KioskLayout,
  LanguagePills,
  LanguageProvider,
  Panel,
  Problems,
  Reading,
  SHELL_WORDS,
  Stack,
  StationFrame,
  StationProvider,
  Title,
  useClearSession,
  useLanguage,
  useReadRows,
  useRun,
  useScale,
  useShellWords,
  type DemoHeld,
  type IdleTimes,
  type OrderEnd,
  type ReadingTone,
  type ScreenProps,
  type BundledImage,
  type ShellWord,
  type StationHost,
  type TerminalHappening,
} from './kit/index.ts';
import { StationUnavailable } from './closed.tsx';
import { IdlePrompt } from './idle.tsx';
import { stationParts } from './features.gen.ts';
import type { Station } from './runtime/boot.ts';

/** A scale reading proper: what a scale tells its watchers (under range is not one). */
type ScaleReading = Exclude<NonNullable<ReturnType<Station['devices']['scale']['reading']>>, { readonly underRange: true }>;

/** What the scale reads now, as a reading or nothing: under range (dashes on the scale) is no weight. */
const weighed = (now: ReturnType<Station['devices']['scale']['reading']>): ScaleReading | undefined => (now === undefined || 'underRange' in now ? undefined : now);

const IDLE_TIMES_WITHOUT_A_FEATURE: IdleTimes = { askAfterSeconds: 45, countdownSeconds: 20 };

const READ_IDLE_TIMES = stationParts.find((part) => part.idleTimes !== undefined)?.idleTimes;

const DEMO_STAFF = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e2' as StaffId, role: 'owner' } as const;

const DEMO_REPRINT = stationParts.find((part) => part.demoReprint !== undefined)?.demoReprint;

/** A member pass the demo panel's scanner reads (test data, shaped as the member page's QR carries one). */
const DEMO_MEMBER_CODE = 'demo-member-pass-km-test-000004318';

/**
 * The station shell: the frame, and either the feature screens
 * its kind shows, in order (src/features.gen.ts), or the station's own status
 * screen when no feature has a screen for its kind. On a station whose scale
 * and scanner run on their emulators (a laptop, or a test kiosk before its
 * devices are wired), the demo panel that drives them stands beside it.
 */
export function App({ station, hold, photos, samplePhotos, synced, peer }: { readonly station: Station; readonly hold?: (specs: readonly DemoHeld[]) => void; readonly photos: ReturnType<Station['photos']>; readonly samplePhotos?: Readonly<Record<string, BundledImage>>; readonly synced?: string; readonly peer?: StationHost['peer'] }) {
  const host = useMemo<StationHost>(
    () => ({
      binding: station.binding,
      executor: station.executor,
      devices: { scale: station.scale, scanner: station.scanner, cardTerminal: station.cardTerminal },
      deviceActor: { kind: 'device', stationId: station.binding.stationId },
      media: { ...samplePhotos, ...Object.fromEntries(photos) },
      ...(hold !== undefined && { hold }),
      ...(emulated(station) && {
        scan: (code: string) => {
          station.devices.scanner.scan(code);
        },
      }),
      ...(emulated(station) && station.binding.trading.mode === 'test' && DEMO_REPRINT !== undefined && {
        reprint: (billId: string) => station.executor.execute(DEMO_REPRINT.kind, { billId }, DEMO_STAFF),
      }),
      ...(station.binding.adapters['card terminal'] === 'emulator' && {
        armTerminal: (scenario: string) => {
          station.devices['card terminal'].arm(scenario as Parameters<Station['devices']['card terminal']['arm']>[0]);
        },
        armedTerminal: () => station.devices['card terminal'].state().scenario,
        atTerminal: (what: TerminalHappening) => {
          const terminal = station.devices['card terminal'];
          if (what === 'staff finish void') terminal.confirmVoid();
          else terminal.releaseLate();
        },
      }),
      ...(station.command !== undefined && { cloud: station.command }),
      ...(station.show !== undefined && { cloudShow: station.show }),
      newCommandId: () => station.newCommandId(),
      ...(station.siteOrigin !== null && { siteOrigin: station.siteOrigin }),
      oneTimeValues: station.oneTimeValues,
      ...(peer !== undefined && { peer }),
      changed: (listener: () => void) => station.changed(listener),
      effects: () => station.effects(),
      clock: () => station.clock(),
    }),
    [station, hold, photos, samplePhotos, peer],
  );
  // The station keeps its day while nobody taps it: the 30 s order poll and the timer at the day's end (business-day-close.md section 3).
  useEffect(() => keepDayRunning(station, (error) => {
    console.error('the station could not keep its business day', error);
  }), [station]);
  const flow = stationParts.flatMap((part) => Object.entries(part.screens).filter(([, decl]) => decl.kinds.includes(station.binding.kind)).map(([name, decl]) => ({ feature: part.feature, name, Screen: decl.component })));
  return (
    <LanguageProvider>
      <StationProvider host={host} {...(synced !== undefined && { synced })}>
        {flow.length === 0 ? (
          <StationFrame trading={station.binding.trading}>
            <StatusScreen station={station} />
          </StationFrame>
        ) : !station.adapters.ok ? (
          <StationFrame trading={station.binding.trading}>
            <StationUnavailable binding={station.binding} reason="not set up" />
          </StationFrame>
        ) : station.binding.kind === 'kds' ? (
          <Kitchen station={station} flow={flow} demo={peer !== undefined} />
        ) : (
          <Kiosk station={station} flow={flow} demo={emulated(station)} />
        )}
      </StationProvider>
    </LanguageProvider>
  );
}

/** Every seam of this station runs on its emulator (a laptop): only then is the demo panel drawn. */
// The demo panel drives the emulated scale and scanner: it shows whenever those two are emulated, whatever stores the sales or the login (SQLite and the keystore on the kiosk).
const emulated = (station: Station) => station.binding.adapters.scale === 'emulator' && station.binding.adapters.scanner === 'emulator';

type Step = { readonly feature: string; readonly name: string; readonly Screen: ComponentType<ScreenProps> };

/**
 * The order flow: one screen at a time; a tap or a scan counts as activity.
 * Start over and the idle timeout end the open order, clear the session and the language, and go back to the
 * first screen. While the station holds a day step it could not keep, it
 * shows the station-unavailable screen instead (no new sale until it
 * restarts), read again every second and after a command run is accepted
 * or refused as unavailable.
 */
function Kiosk({ station, flow, demo }: { readonly station: Station; readonly flow: readonly Step[]; readonly demo: boolean }) {
  const [at, setAt] = useState(0);
  const { choose } = useLanguage();
  const run = useRun();
  const read = useReadRows();
  const clear = useClearSession();
  const touched = useRef(Date.now());
  // A screen following the diner at a device (the card terminal on a sale): no idle start over until it lets go.
  const idleHeld = useRef(false);
  const idleTimes = useRef(IDLE_TIMES_WITHOUT_A_FEATURE);
  const [idleLeft, setIdleLeft] = useState<number>();
  const idleShown = useRef<number>(undefined);
  const showIdleLeft = useCallback((seconds: number | undefined) => {
    if (idleShown.current === seconds) return;
    idleShown.current = seconds;
    setIdleLeft(seconds);
  }, []);
  const keep = useCallback(() => {
    touched.current = Date.now();
    showIdleLeft(undefined);
  }, [showIdleLeft]);
  const holdIdle = useCallback(
    (held: boolean) => {
      idleHeld.current = held;
      keep();
    },
    [keep],
  );
  const onOrder = useRef(false);
  onOrder.current = at > 0;
  const ordering = at > 0;
  useEffect(() => {
    if (!ordering || READ_IDLE_TIMES === undefined) return undefined;
    let live = true;
    void READ_IDLE_TIMES(read, station.binding.outletId).then((times) => {
      if (live) idleTimes.current = times;
    });
    return () => {
      live = false;
    };
  }, [ordering, read, station]);
  const [, seeHeld] = useState(0);
  const held = station.executor.held();
  const scaleDown = useScaleDownWhileAsking(station.scale, station.binding.kind === 'unattended' && at === 0);
  const step = flow[at] ?? flow[0];
  const startOver = useCallback(
    async (why: OrderEnd) => {
      keep();
      idleHeld.current = false;
      // Leave the screen first: a wait it holds (a payment) stops before the resets, so its answer cannot land mid-way.
      setAt(0);
      for (const part of stationParts) await part.reset?.({ run: (kind, body) => run(kind, body), rows: read }, why);
      clear();
      choose('en');
      setAt(0);
    },
    [run, read, clear, choose, keep],
  );
  useEffect(
    () =>
      station.scanner.watch(() => {
        keep();
      }),
    [station, keep],
  );
  useEffect(() => {
    let steady: number | undefined;
    return station.devices.scale.watch((reading) => {
      if (!reading.stable || reading.netGrams === steady) return;
      steady = reading.netGrams;
      keep();
    });
  }, [station, keep]);
  useEffect(() => {
    const every = setInterval(() => {
      seeHeld(station.executor.held().length);
      if (idleHeld.current) {
        keep();
        return;
      }
      const idleFor = Date.now() - touched.current;
      const { askAfterSeconds, countdownSeconds } = idleTimes.current;
      const endsAt = (askAfterSeconds + countdownSeconds) * 1000;
      if (idleFor >= endsAt) void startOver('idle');
      else if (onOrder.current && idleFor > askAfterSeconds * 1000) showIdleLeft(Math.ceil((endsAt - idleFor) / 1000));
    }, 1000);
    return () => {
      clearInterval(every);
    };
  }, [startOver, station, keep, showIdleLeft]);
  if (step === undefined) return null;
  const go = (name: string) => {
    const next = flow.findIndex((s) => s.feature === step.feature && s.name === name);
    if (next < 0) throw new Error(`${step.feature} has no screen '${name}' for this station`);
    setAt(next);
  };
  const Screen = step.Screen;
  return (
    <KioskLayout
      onActivity={keep}
      kiosk={
        <StationFrame trading={station.binding.trading}>
          {held.length > 0 ? <StationUnavailable binding={station.binding} reason="day held" /> : scaleDown ? <StationUnavailable binding={station.binding} reason="scale down" /> : <Screen go={go} startOver={() => void startOver('started over')} holdIdle={holdIdle} />}
          {idleLeft !== undefined && <IdlePrompt seconds={idleLeft} onContinue={keep} />}
        </StationFrame>
      }
      {...(demo && { panel: <Demo station={station} /> })}
    />
  );
}

/**
 * A kitchen display: its one board, never started over (a kitchen screen has
 * no diner to time out), with the demo panel beside it when a demo kiosk runs
 * in the page: each feature's demo controls, no scale or scanner (a KDS has
 * neither). While the station holds a day step it could not keep, the
 * unavailable screen stands in.
 */
function Kitchen({ station, flow, demo }: { readonly station: Station; readonly flow: readonly Step[]; readonly demo: boolean }) {
  const [, seeHeld] = useState(0);
  useEffect(() => {
    const every = setInterval(() => {
      seeHeld(station.executor.held().length);
    }, 1000);
    return () => {
      clearInterval(every);
    };
  }, [station]);
  const step = flow[0];
  if (step === undefined) return null;
  const Screen = step.Screen;
  const held = station.executor.held();
  return (
    <KioskLayout
      onActivity={() => undefined}
      kiosk={
        <StationFrame trading={station.binding.trading}>
          {held.length > 0 ? <StationUnavailable binding={station.binding} reason="day held" /> : <Screen go={() => undefined} startOver={() => undefined} holdIdle={() => undefined} />}
        </StationFrame>
      }
      {...(demo && {
        panel: (
          <DemoPanel note="Prototype data on a test outlet. The kiosk u1 runs in this page and sends its paid orders to this screen over the emulated shop LAN, as the real kiosks do.">
            <DemoGroup title="Demo controls" note="Not on the kitchen screen. Stands in for the kiosks and the command centre." />
            {stationParts.map((part) => (part.demo === undefined || !Object.values(part.screens).some((decl) => decl.kinds.includes(station.binding.kind)) ? null : <part.demo key={part.feature} />))}
          </DemoPanel>
        ),
      })}
    />
  );
}

/** The demo panel: the emulated scale and scanner, and each feature's demo controls (an outlet setting). Only beside an emulated scale and scanner. */
function Demo({ station }: { readonly station: Station }) {
  const { scale, scanner } = station.devices;
  const reading = useScale();
  const [scenario, setScenario] = useState(scale.state().scenario);
  return (
    <DemoPanel note="Sample photos (CC0 or public domain) on some items; the other photo boxes are placeholders. Station sync brings the client's own item pictures. Malay and 中文 copy wait for the client's native check. Sample menu and prices.">
      <DemoGroup title="Demo controls" note="Not on the kiosk. Stands in for the scale, the scanner and the outlet settings." />
      <DemoGroup title="Emulated scale">
        <DemoReading>{reading === undefined ? 'Unplugged' : 'underRange' in reading ? '------' : `${String(reading.netGrams)} g`}</DemoReading>
        <DemoButtons
          choices={[...BOWLS.map((grams) => ({ value: String(grams), label: `Bowl ${String(grams)} g` })), { value: '0', label: 'Lift bowl' }]}
          onChoose={(grams) => {
            scale.place(Number(grams));
          }}
        />
        <DemoButtons
          choices={SCALE_SCENARIO_WORDS.map(([value, label]) => ({ value, label: SHELL_WORDS.en[label] }))}
          chosen={scenario}
          onChoose={(value) => {
            scale.arm(value);
            setScenario(value);
          }}
        />
      </DemoGroup>
      <DemoGroup title="Emulated scanner">
        <DemoButtons choices={[{ value: DEMO_MEMBER_CODE, label: 'Scan member QR' }]} columns={1}
          onChoose={(code) => {
            scanner.scan(code);
          }}
        />
      </DemoGroup>
      {stationParts.map((part) => (part.demo === undefined ? null : <part.demo key={part.feature} />))}
    </DemoPanel>
  );
}

/** The bowls the demo panel puts on the scale (board): 150 g is under the minimum bowl unless the demo sets it to 150 g; 230 g and 380 g together pass 600 g. */
const BOWLS = [150, 230, 380, 486, 712] as const;

function StatusScreen({ station }: { readonly station: Station }) {
  const word = useShellWords();
  const { binding, devices, adapters } = station;
  const reading = useWatched<ScaleReading | undefined>(devices.scale, weighed(devices.scale.reading()));
  const scanned = useWatched<string | undefined>(devices.scanner, devices.scanner.observed().at(-1)?.code);
  const health = useProbe(devices.scale);
  const steady = useLastSteady(devices.scale);
  const [scenario, setScenario] = useState(devices.scale.state().scenario);
  const [placed, setPlaced] = useState(devices.scale.state().netGrams);
  return (
    <Stack>
      <LanguagePills />
      <Title>{word('ready')}</Title>
      {!adapters.ok && <Problems title={word('closedForSales')} problems={[word('notSetUpStaff')]} />}
      <Panel label={word('scale')}>
        <Body tone="muted">{word('placeBowl')}</Body>
        <Reading testID="scale-reading" {...shown(health === 'disconnected' ? undefined : reading, steady, word)} />
      </Panel>
      <Panel label={word('scanner')}>
        <Fact label={word('lastScan')} value={scanned ?? word('nothingScanned')} />
      </Panel>
      <Panel label={word('station')}>
        <Fact label={word('outlet')} value={binding.outletName} />
        <Fact label={word('station')} value={`${binding.stationName} (${binding.stationId})`} />
      </Panel>
      <Panel label={word('emulator')}>
        <Body tone="muted">{word('putWeight')}</Body>
        <Choices choices={[0, 180, 412, 1250].map((grams) => ({ value: String(grams), label: `${String(grams)} g` }))}
          chosen={String(placed)}
          onChoose={(grams) => {
            devices.scale.place(Number(grams));
            setPlaced(Number(grams));
          }}
        />
        <Body tone="muted">{word('scaleScenario')}</Body>
        <Choices
          choices={SCALE_SCENARIO_WORDS.map(([value, label]) => ({ value, label: word(label) }))}
          chosen={scenario}
          onChoose={(value) => {
            devices.scale.arm(value);
            setScenario(value);
          }}
        />
        <Body tone="muted">{word('scanCode')}</Body>
        <Choices choices={[{ value: 'KM-MEMBER-0001', label: 'KM-MEMBER-0001' }]} onChoose={(code) => {
            devices.scanner.scan(code);
          }}
        />
      </Panel>
    </Stack>
  );
}

/** Each scale scenario the emulator plays, with the shell word the panel shows for it. */
const SCALE_SCENARIO_WORDS = [
  ['stable', 'scenarioStable'],
  ['unstable', 'scenarioUnstable'],
  ['disconnected', 'scenarioDisconnected'],
  ['checksum-error', 'scenarioChecksum'],
  ['under-range', 'scenarioUnderRange'],
] as const satisfies readonly (readonly [string, ShellWord])[];

/** The latest value a device hands its watchers, starting from what it reads now. */
function useWatched<T>(device: { watch(on: (value: NonNullable<T>) => void): () => void }, initial: T): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const stop = device.watch((next) => {
      setValue(next);
    });
    return () => {
      stop();
    };
  }, [device]);
  return value;
}

/** The last weight the scale gave steady and checksum-clean, 0 before any. */
function useLastSteady(scale: Station['devices']['scale']): number {
  const steadyOf = (reading: ScaleReading | undefined) => (reading?.stable === true && reading.checksumOk ? reading.netGrams : undefined);
  const [grams, setGrams] = useState(() => steadyOf(weighed(scale.reading())) ?? 0);
  useEffect(() => {
    const stop = scale.watch((next) => {
      const settled = steadyOf(next);
      if (settled !== undefined) setGrams(settled);
    });
    return () => {
      stop();
    };
  }, [scale]);
  return grams;
}

const SILENT_PROBES_BEFORE_SCALE_DOWN = 2;

function useScaleDownWhileAsking(scale: { probe(): Promise<'connected' | 'disconnected'>; watch(on: () => void): () => void }, asking: boolean): boolean {
  const [down, setDown] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    if (!asking) return undefined;
    let live = true;
    const tell = (now: boolean) => {
      if (!live || shown.current === now) return;
      shown.current = now;
      setDown(now);
    };
    let silent = 0;
    const ask = () => {
      void scale.probe().then((answer) => {
        silent = answer === 'disconnected' ? silent + 1 : 0;
        tell(silent >= SILENT_PROBES_BEFORE_SCALE_DOWN);
      });
    };
    ask();
    const every = setInterval(ask, 1000);
    const stop = scale.watch(() => {
      silent = 0;
      tell(false);
    });
    return () => {
      live = false;
      clearInterval(every);
      stop();
    };
  }, [scale, asking]);
  return asking && down;
}

/**
 * A device's health: a disconnected scale sends no reading, so only its
 * probe says so, asked every second; any reading it sends proves it connected.
 */
function useProbe(device: { probe(): Promise<'connected' | 'disconnected'>; watch(on: () => void): () => void }): 'connected' | 'disconnected' | undefined {
  const [health, setHealth] = useState<'connected' | 'disconnected'>();
  useEffect(() => {
    let live = true;
    const ask = () => {
      void device.probe().then((answer) => {
        if (live) setHealth(answer);
      });
    };
    ask();
    const every = setInterval(ask, 1000);
    const stop = device.watch(() => {
      setHealth('connected');
    });
    return () => {
      live = false;
      clearInterval(every);
      stop();
    };
  }, [device]);
  return health;
}

function shown(reading: ScaleReading | undefined, lastSteady: number, word: (w: ShellWord) => string): { value: string; unit: string; status: string; tone: ReadingTone } {
  if (reading === undefined) return { value: String(lastSteady), unit: 'g', status: word('scaleOff'), tone: 'fault' };
  if (!reading.checksumOk) return { value: String(reading.netGrams), unit: 'g', status: word('scaleError'), tone: 'fault' };
  return { value: String(reading.netGrams), unit: 'g', status: word(reading.stable ? 'steady' : 'settling'), tone: reading.stable ? 'ok' : 'pending' };
}
