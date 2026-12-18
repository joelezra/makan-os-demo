import { StorageFull, checkAdapters, type AdapterCheck, type AdapterOf, type AnyStationEffect, type AdapterSettingsBySeam, type ChosenAdapters, type RealAdapter, type StationKindName, type TradingMode } from '@makan/contracts';
import type { Emulators } from '@makan/emulators';
import { stationKinds } from '../kinds/index.ts';
import { stationPorts } from '../ports.gen.ts';
import { deviceParts } from '../seams.gen.ts';

type Port = (typeof stationPorts)[number];

/** Each seam a station runs, by its name, typed by its port (seams/<s>/port/station.ts, composed in ports.gen.ts): what the runtime holds, whichever adapter answers. */
export type StationAdapters = { readonly [P in Port as P['seam']['name']]: AdapterOf<P['seam']> };
export type StationSeam = keyof StationAdapters;

/** The adapter a binding picks for a seam, or why it did not start and the port's offline adapter in its place. */
export type Picked<A> = { readonly adapter: A } | { readonly problems: readonly string[]; readonly adapter: A };

/** What a station picks its adapters from: the names its binding chose per seam, and each device adapter's own settings. */
export interface AdapterChoice {
  readonly adapters: ChosenAdapters;
  readonly settings?: AdapterSettingsBySeam;
}

/** The seams every station kind runs, whatever else its kind and its effects add: its own store and login, the cloud link and the shop LAN. */
export const EVERY_KIND = ['station event store', 'station login', 'cloud link', 'peer transport'] as const satisfies readonly StationSeam[];

const ports = new Map<string, Port>(stationPorts.map((port) => [port.seam.name, port]));
const isStationSeam = (seam: string): seam is StationSeam => ports.has(seam);

// The entries pair each seam name with its own port's adapter, which Object.fromEntries cannot type.
const offline = Object.fromEntries(stationPorts.map((port) => [port.seam.name, port.offline])) as unknown as StationAdapters;
const devices = Object.fromEntries(deviceParts.map((part) => [part.seam.name, part.real])) as unknown as { readonly [N in StationSeam]?: Readonly<Record<string, RealAdapter<StationAdapters[N]>>> };

/** The port's offline adapter: what a station holds for a seam it does not run, or one whose adapter did not start. */
export function offlineAdapter<N extends StationSeam>(seam: N): StationAdapters[N] {
  return offline[seam];
}

/**
 * The adapter a binding picks for a seam (STN-08): its emulator for
 * `emulator` (or none chosen, which the adapter check refuses), else the
 * named device adapter of this build (src/seams.gen.ts), built from the
 * binding's settings for that seam. One that is unknown, cannot start here or
 * throws as it builds is a problem, with the port's offline adapter in its
 * place: never the emulator, and never a throw but a full disk (StorageFull).
 */
export function pickAdapter<N extends StationSeam>(seam: N, binding: AdapterChoice, emulators: Emulators): Picked<StationAdapters[N]> {
  const emulated: StationAdapters = emulators;
  const chosen = binding.adapters[seam];
  if (chosen === undefined || chosen === 'emulator') return { adapter: emulated[seam] };
  const real = devices[seam]?.[chosen];
  if (real === undefined) return { problems: [`${seam} names the adapter '${chosen}', which this station does not have`], adapter: offline[seam] };
  try {
    const built = real.fromEnv(binding.settings?.[seam] ?? {});
    return built.ok ? { adapter: built.adapter } : { problems: built.problems, adapter: offline[seam] };
  } catch (error) {
    // A full disk is no broken adapter: the boot shows the full-disk screen and builds it again once there is space (bootWhenStored).
    if (error instanceof StorageFull) throw error;
    return { problems: [`${seam} '${chosen}' did not start: ${error instanceof Error ? error.message : String(error)}`], adapter: offline[seam] };
  }
}

/**
 * The seams a station of `kind` runs (F16 checks each): every kind's, its
 * kind's own (src/kinds), and the seam of each station effect that names the
 * kind. An effect on a seam no station port declares is a problem.
 */
export function stationSeams(kind: StationKindName, effects: readonly AnyStationEffect[]): { readonly seams: readonly StationSeam[]; readonly problems: readonly string[] } {
  const seams = new Set<StationSeam>(EVERY_KIND);
  const problems: string[] = [];
  for (const seam of stationKinds[kind].seams) {
    if (isStationSeam(seam)) seams.add(seam);
    else problems.push(`the ${kind} kind runs the seam '${seam}', which has no station port (seams/<seam>/port/station.ts)`);
  }
  for (const effect of effects) {
    if (!effect.kinds.includes(kind)) continue;
    if (isStationSeam(effect.seam.name)) seams.add(effect.seam.name);
    else problems.push(`the station effect '${effect.name}' calls the ${effect.seam.name}, which has no station port (seams/<seam>/port/station.ts)`);
  }
  return { seams: [...seams].sort(), problems };
}

/** F16 for a binding over the seams it runs: each has an adapter, and on a live outlet none is an emulator. A device adapter of this build is live. */
export function checkStationAdapters(trading: TradingMode, chosen: ChosenAdapters, seams: readonly StationSeam[]): AdapterCheck {
  return checkAdapters(
    trading,
    chosen,
    seams.map((seam) => {
      const port = ports.get(seam);
      if (port === undefined) throw new Error(`no station port for the seam '${seam}'`);
      return { seam: port.seam, traits: port.traits, modeOf: (adapter: string) => (devices[seam]?.[adapter] === undefined ? ('emulator' as const) : ('live' as const)) };
    }),
  );
}
