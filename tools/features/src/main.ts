import { freemem, totalmem } from 'node:os';
import type { Registry } from '@makan/contracts';
import { holdHeavy } from '@makan/gate/lock';
import { check } from './check.ts';
import { REPO_ROOT, filesUnder } from './files.ts';
import { writeGenerated } from './gen.ts';
import { declaredRecipes, pendingRecipes } from './journeys.ts';
import { unitNames } from './layout.ts';
import { newFeature, newSeam } from './new.ts';
import { screenLines } from './screens.ts';
import { syncJourneys } from './sync.ts';
import { posVerify } from './verify.ts';

/**
 * pnpm features new <name>           copy features/_template to features/<name>, then gen
 * pnpm features new-seam <name>      copy seams/_template to seams/<name> (port, contract, emulator, device), then gen
 * pnpm features gen                  write every generated file from the feature and seam folders
 * pnpm features journeys:sync [--repo <dir>] [--ref <ref>]
 *                                    vendor the Journeys table of fnb-pos docs/spec/mvp.md at one commit (default:
 *                                    origin/main of ~/Documents/fnb-pos or $FNB_POS_REPO, after a fetch), then gen
 * pnpm features check [--json] [--allow-pending] [--static] [--feature <name>]...
 *                                    the feature gate (check.ts): findings with a fix line each; with --feature, F10 runs
 *                                    only those features' checks and recipes (the gate's changed-files rule); with
 *                                    --allow-pending, a pending recipe is reported, not a finding (the push tier); with
 *                                    --static, only the rules before F10, no recipe run (the gate's static tier)
 * pnpm features pending [<dir>]      exit 1 when a recipe is declared pending (R-022), which F15 fails `check` on: the
 *                                    gate's unit and browser jobs run it first, so they never pay for a run that cannot
 *                                    make `check` pass, and never go green beside it; <dir> reads another repository
 *
 * Exit 0 clean, 1 findings, 2 usage or a tool error. The registry is
 * imported only after the compositions are written, so a new feature folder
 * is in it.
 */
export interface Io {
  out(text: string): void;
  err(text: string): void;
}

const stdio: Io = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) };
const USAGE = 'usage: pnpm features new <name> | pnpm features new-seam <name> | pnpm features gen | pnpm features journeys:sync [--repo <dir>] [--ref <ref>] | pnpm features check [--json] [--allow-pending] [--static] [--feature <name>]... | pnpm features pending [<dir>]\n';
const registry = async (): Promise<Registry> => ((await import('@makan/domain')) as { registry: Registry }).registry;

async function gen(root: string, io: Io): Promise<void> {
  const written = await writeGenerated(root, filesUnder(root), registry);
  io.out(written.length === 0 ? 'features gen: every generated file is current\n' : written.map((path) => `wrote ${path}\n`).join(''));
}

export async function main(argv: readonly string[], io: Io = stdio, root: string = REPO_ROOT): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === 'new' && rest.length === 1 && rest[0] !== undefined) {
      for (const path of newFeature(root, rest[0])) io.out(`created ${path}\n`);
      await gen(root, io);
      io.out(`next: features/${rest[0]}/domain (the manifest), features/${rest[0]}/FEATURE.md, then \`pnpm features check\`\n`);
      return 0;
    }
    if (command === 'new-seam' && rest.length === 1 && rest[0] !== undefined) {
      for (const path of newSeam(root, rest[0])) io.out(`created ${path}\n`);
      await gen(root, io);
      io.out(`next: seams/${rest[0]}/port (the adapter, its scenarios and traits), port/tests/contract.ts, the device adapter over its hardware line, then name the seam in a station kind's seams (packages/station/src/kinds) or a station effect\n`);
      return 0;
    }
    if (command === 'gen' && rest.length === 0) {
      await gen(root, io);
      return 0;
    }
    const sync = command === 'journeys:sync' ? syncFlags(rest) : null;
    if (sync !== null) {
      const { commit, approved, proposed } = syncJourneys(root, sync);
      io.out(`journeys: fnb-pos ${commit}: ${String(approved.length)} approved, ${String(proposed.length)} proposed (tools/features/journeys.fnb-pos.txt)\n`);
      await gen(root, io);
      return 0;
    }
    if (command === 'pending' && rest.length <= 1) {
      const tree = rest[0] ?? root;
      const files = filesUnder(tree);
      const pending = pendingRecipes(await declaredRecipes(tree, files, unitNames('features', files)));
      if (pending.length === 0) {
        io.out('features pending: none\n');
        return 0;
      }
      io.out(`pending recipe: check cannot pass, so the unit and browser tests were not run (${pending.map((p) => `${p.feature} recipe '${p.name}' will prove ${p.journey}`).join('; ')})\n`);
      return 1;
    }
    const only = command === 'check' ? featureFlags(rest) : null;
    if (command === 'check' && only !== null) {
      const { emulators } = (await import('@makan/emulators')) as { emulators: () => Readonly<Record<string, { arm(scenario: string): void } | undefined>> };
      const memory = peakMemory();
      const { findings, journeys, screens, parity, pending, times } = await check(root, { registry: await registry(), full: true, emulators: emulators(), ...(!rest.includes('--static') && { verify: posVerify(root) }), ...(only.length > 0 && { only }), allowPending: rest.includes('--allow-pending') }).finally(memory.stop);
      if (rest.includes('--json')) io.out(`${JSON.stringify({ v: 1, ok: findings.length === 0, findings, ...(journeys === undefined ? {} : { journeys }), ...(screens === undefined ? {} : { screens }), ...(parity === undefined ? {} : { parity }), ...(pending === undefined ? {} : { pending }) })}\n`);
      else {
        for (const f of findings) io.out(`${f.rule} ${f.file}${f.line === undefined ? '' : `:${String(f.line)}`}: ${f.message}\n    fix: ${f.fix}\n`);
        if (journeys !== undefined) {
          io.out(`journeys: ${String(journeys.proven.length)} of ${String(journeys.proven.length + journeys.unproven.length)} approved proven by a passing recipe, floor ${String(journeys.floor)}; ${String(journeys.proposed.length)} proposed, not counted (fnb-pos ${journeys.commit.slice(0, 7)}, tools/features/journeys.gen.json)\n`);
          for (const j of journeys.unproven) io.out(`  not proven  ${j.id}${journeys.unowned.includes(j.id) ? ` (no feature '${j.id.split('.')[0] ?? ''}' yet)` : ''}: ${j.name}\n`);
          for (const j of journeys.proposed) io.out(`  proposed    ${j.id}: ${j.name}\n`);
        }
        for (const line of screens === undefined ? [] : screenLines(screens)) io.out(`${line}\n`);
        if (parity !== undefined) {
          io.out(`${parity} (tools/features/parity.json)\n`);
        }
        for (const p of pending ?? []) io.out(`pending: ${p.feature} recipe '${p.name}' will prove ${p.journey} (${p.holds ? 'holds already' : 'does not hold yet'}); the merge tier fails until it is a journey\n`);
        if (times !== undefined) {
          const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
          for (const t of times) io.out(`verify: ${t.feature} on ${String(t.recipeLanes)} recipe lane${t.recipeLanes === 1 ? '' : 's'}, ${t.from.toFixed(0)} s to ${t.to.toFixed(0)} s\n`);
          io.out(`verify: ${String(times.length)} features in ${Math.max(0, ...times.map((t) => t.to)).toFixed(0)} s, the machine's memory in use at most ${gb(memory.peak())} of ${gb(totalmem())} GB\n`);
        }
        io.out(`features check: ${String(findings.length)} finding${findings.length === 1 ? '' : 's'}\n`);
      }
      return findings.length === 0 ? 0 : 1;
    }
  } catch (error) {
    // A tool error is one line a person reads: the reason, no stack.
    io.err(`features: ${(error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''}\n`);
    return 2;
  }
  io.err(USAGE);
  return 2;
}

/** `--repo <dir>` and `--ref <ref>`, each at most once, or null for anything else. */
function syncFlags(flags: readonly string[]): { repo?: string; ref?: string } | null {
  const options: { repo?: string; ref?: string } = {};
  for (let i = 0; i < flags.length; i += 2) {
    const flag = flags[i];
    const value = flags[i + 1];
    if ((flag !== '--repo' && flag !== '--ref') || value === undefined || value.startsWith('--')) return null;
    const key = flag === '--repo' ? 'repo' : 'ref';
    if (options[key] !== undefined) return null;
    options[key] = value;
  }
  return options;
}

/** The most memory in use on the machine, sampled each second until `stop`: what the verify lanes hold at once (verify.ts verifyLanes). */
function peakMemory(): { readonly peak: () => number; readonly stop: () => void } {
  let peak = totalmem() - freemem();
  const sample = setInterval(() => (peak = Math.max(peak, totalmem() - freemem())), 1000).unref();
  return {
    peak: () => peak,
    stop: () => {
      clearInterval(sample);
    },
  };
}

/** The names after each `--feature` among `check`'s flags, or null when a flag is none of that, `--json`, `--allow-pending` and `--static`. */
function featureFlags(flags: readonly string[]): readonly string[] | null {
  const names: string[] = [];
  for (let i = 0; i < flags.length; i += 1) {
    const flag = flags[i];
    const name = flags[i + 1];
    if (flag === '--json' || flag === '--allow-pending' || flag === '--static') continue;
    if (flag !== '--feature' || name === undefined || name.startsWith('--')) return null;
    names.push(name);
    i += 1;
  }
  return names;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  // `check` over every feature runs a `pos <f> verify` process per lane, about 1 GB each: off CI it queues for the machine (tools/gate/src/lock.ts), and the verifies inherit the hold. `--static` runs no verify.
  if (args[0] === 'check' && !args.includes('--feature') && !args.includes('--static')) holdHeavy('pnpm features check');
  process.exitCode = await main(args);
}
