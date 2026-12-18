#!/usr/bin/env node
import { availableParallelism } from 'node:os';
import { isMainThread } from 'node:worker_threads';
import { CommanderError } from 'commander';
import type { Registry } from '@makan/contracts';
import { registry as features } from '@makan/domain';
import { localWorkers } from '@makan/gate/runner';
import type { ExitCode } from './output.ts';
import { SafetyRefusal, Unreachable, UsageError } from './errors.ts';
import { recipeWorkers } from './recipe-lanes.ts';
import { selectTarget } from './target.ts';
import { helpTree } from './help.ts';
import { buildTree, type Io } from './tree.ts';
import { typedIn, type PasswordInput } from './password.ts';

/** POS_RECIPE_LANES as a lane count, else the test workers (tools/gate/src/runner.ts: a quarter of the CPUs off CI), else undefined (one lane per CPU). */
function recipeLanes(given: string | undefined): number | undefined {
  const lanes = Number(given);
  return Number.isInteger(lanes) && lanes > 0 ? lanes : localWorkers(process.env, availableParallelism());
}

/**
 * `pos`. Walks the registry at start and builds the command tree (tree.ts).
 * Global groups beside the feature groups, hand-written because they are not
 * features: `pos target`, `pos seam` (week 1), `pos staff`
 * (command center accounts: an owner or an outlet manager); `pos issue`,
 * `pos replay`, `pos manager` later.
 *
 * Global flags: --emulator (default) | --cloud <url> | --station <id> [--read-only] (slot),
 *               --group <id>, --as staff[:<id>] | cashier[:<id>] | customer | system:<name>,
 *               --json, --command-id <uuid>, --state <dir> | memory.
 *
 * Exit codes per CLI standard s5: 0 done, 1 refused, 2 usage, 3 unreachable,
 * 4 safety, 5 CLI bug.
 */
export async function main(
  argv: readonly string[],
  io: Io = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) },
  /** Every features/<name>; a test brings fixture features instead. */
  registry: Registry = features,
  /** Where `pos staff` reads a password; a test brings a fake terminal. */
  stdin: PasswordInput = process.stdin,
): Promise<ExitCode> {
  const args = argv.slice(2);
  if (args.includes('--help') && args.includes('--json') && !args.some((arg) => !arg.startsWith('-'))) {
    io.out(`${JSON.stringify(helpTree(registry), null, 2)}\n`);
    return 0;
  }
  let exit: ExitCode = 0;
  const program = buildTree(registry, {
    selectTarget: (selection) => selectTarget(selection, registry),
    io,
    env: process.env,
    stdin,
    setExit: (code) => {
      exit = code;
    },
    // The workers read recipes from the generated composition, so only for the default registry, and never from inside a worker.
    // POS_RECIPE_LANES caps them when several verifies run side by side (`pnpm features check`); else one per CPU.
    ...(registry === features && isMainThread && { recipeLanes: recipeWorkers(recipeLanes(process.env['POS_RECIPE_LANES'])) }),
    async runPos(args, input) {
      let out = '';
      let err = '';
      const code = await main(args, { out: (text) => (out += text), err: (text) => (err += text) }, registry, input === undefined ? undefined : typedIn(input));
      return { code, out, err };
    },
  });
  try {
    await program.parseAsync([...argv]);
    return exit;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 2;
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof UsageError) {
      io.err(`pos: ${message}\n`);
      return 2;
    }
    if (error instanceof Unreachable) {
      io.err(`pos: unreachable: ${message}\n`);
      return 3;
    }
    if (error instanceof SafetyRefusal) {
      io.err(`pos: refused for safety: ${message}\n`);
      return 4;
    }
    io.err(`pos: this is a bug in the CLI, please file it:\n${error instanceof Error ? (error.stack ?? message) : message}\n`);
    return 5;
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv);
}
