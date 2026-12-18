import type { AnyEmulatorPart, AnySeam, SeamTraits } from '@makan/contracts';
import { emulatorParts } from './seams.gen.ts';

/**
 * The emulator adapter of every seam, from the generated seams.gen.ts
 * (`pnpm features gen` writes it from seams/<seam>/emulator). The default in
 * every automated test, the CLI's --emulator target, the Playwright run and
 * `pnpm dev`. Keyed by each seam's name, so this shell spells no seam: a new
 * seam adds a folder, not a line here.
 */
type Part = (typeof emulatorParts)[number];

/** One emulator adapter per seam, keyed by the seam's name. */
export type Emulators = { readonly [P in Part as P['seam']['name']]: ReturnType<P['create']> };

/** Each adapter's state, keyed like `Emulators`: what the CLI keeps under `--state` between runs. */
export type EmulatorsState = { readonly [P in Part as P['seam']['name']]?: ReturnType<P['state']> };

const parts: readonly AnyEmulatorPart[] = emulatorParts;

/** A fresh emulator per seam; `restored` continues each from an earlier `emulatorsState()`. */
export function emulators(restored: EmulatorsState = {}): Emulators {
  const state = restored as Readonly<Record<string, unknown>>;
  // The keys are the parts' seam names, which is what `Emulators` maps; the entries lose that pairing.
  return Object.fromEntries(parts.map((part) => [part.seam.name, part.create(state[part.seam.name])])) as Emulators;
}

export function emulatorsState(set: Emulators): EmulatorsState {
  const byName = set as Readonly<Record<string, ReturnType<AnyEmulatorPart['create']> | undefined>>;
  const state: Record<string, unknown> = {};
  for (const part of parts) {
    const emulator = byName[part.seam.name];
    if (emulator !== undefined) state[part.seam.name] = part.state(emulator);
  }
  return state;
}

/** The line each emulator asks `pnpm dev` to print (its `banner`), so the banner spells no seam and copies no value. */
export function emulatorBanner(): readonly string[] {
  return parts.flatMap((part) => (part.banner === undefined ? [] : [part.banner]));
}

/** Every seam that has an emulator, with its scenarios and what `feed` takes, for `pos seam`: the list comes from the composition, so no shell spells a seam. */
export function emulatorSeams(): readonly { readonly seam: AnySeam; readonly name: string; readonly scenarios: readonly string[]; readonly traits?: SeamTraits; readonly feed?: string; readonly reads: boolean }[] {
  return parts.map((part) => ({ seam: part.seam, name: part.seam.name, scenarios: part.seam.scenarios, ...(part.traits !== undefined && { traits: part.traits }), ...(part.feed !== undefined && { feed: part.feed.value }), reads: part.now !== undefined }));
}

const partOf = (seam: string): AnyEmulatorPart => {
  const part = parts.find((p) => p.seam.name === seam);
  if (part === undefined) throw new Error(`no emulator for the seam '${seam}'`);
  return part;
};
const emulatorIn = (set: Emulators, seam: string) => {
  const emulator = (set as Readonly<Record<string, ReturnType<AnyEmulatorPart['create']> | undefined>>)[seam];
  if (emulator === undefined) throw new Error(`the emulator set holds no '${seam}'`);
  return emulator;
};

/** Put a value into a device emulator of the set (a weight on the scale, a code under the scanner). Throws for a seam that takes none, or a value it cannot take. */
export function feedEmulator(set: Emulators, seam: string, value: string): void {
  const part = partOf(seam);
  if (part.feed === undefined) throw new Error(`the ${seam} emulator takes nothing from outside`);
  part.feed.give(emulatorIn(set, seam), value);
}

/** What a device emulator of the set reads now; undefined when it reads nothing. Throws for a seam that reads nothing at all. */
export function readEmulator(set: Emulators, seam: string): object | undefined {
  const part = partOf(seam);
  if (part.now === undefined) throw new Error(`the ${seam} emulator has nothing to read`);
  return part.now(emulatorIn(set, seam));
}
