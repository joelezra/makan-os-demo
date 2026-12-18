import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command, Option } from 'commander';
import { z } from 'zod';
import { BEARER_CODE_LENGTH, BEARER_CODE_PATTERN, ACCOUNT_ROLES, AccountRole, CrewMemberId, GroupId, Instant, OutletId, StaffId, StockLocationId, cliName, type Actor, type AnyFeature, type Registry } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { OutcomeQuery, type WireOutcome } from '@makan/cloud';
import { emulatorSeams } from '@makan/emulators';
import { flagsOf, inputFrom } from './flags.ts';
import { bearerCodesOf, typedFlags, type FlagSpec } from './help.ts';
import { cell, envelope, envelopeOf, printHuman, type CliEnvelope, type ExitCode } from './output.ts';
import { SafetyRefusal, UsageError } from './errors.ts';
import type { CallAs, Target, TargetSelection } from './target.ts';
import { staffPassword, type PasswordInput } from './password.ts';
import { verify, type RunPos } from './verify.ts';
import type { RecipeLanes } from './recipe-lanes.ts';
import { runCrowd } from './crowd.ts';
import { featureChecks } from './features.gen.ts';
import { EMULATOR_GROUP } from './targets/emulator.ts';

/**
 * Registry -> command tree. The table of CLI standard s2 as code:
 *
 *   feature.commands[kind]        -> pos <feature> <cliName(kind)> [flags from command.schema]
 *   feature.projections[name]     -> pos <feature> show <name> [flags from query schema]
 *   feature.processes[name]       -> pos <feature> drill <name> --scenario <seam scenario>
 *   feature                       -> pos <feature> verify [--check <name>]
 *
 * Hand-written global groups beside them: `pos outcomes`, `pos target probe`, `pos seam <seam> inbox --key <key>` (what an emulator adapter
 * observed: the code "sent" to a phone), `pos staff add --email --role` (a command
 * center sign-in account, added by the staff feature's `add staff` command).
 *
 * The manifest knows nothing of this: the tree reads `schema`, `query`,
 * `seam.scenarios`, `intent` and `refuses`, all declared for the domain's own
 * reasons. `--help` lists each command's refusals, which are its exit-1 answers.
 * Deterministic: features, commands, projections and processes are emitted in
 * sorted order, so `pos --help --json` is a stable snapshot (CLI standard s9).
 */
export interface Io {
  out(text: string): void;
  err(text: string): void;
}

export interface TreeDeps {
  readonly selectTarget: (selection: TargetSelection) => Promise<Target>;
  readonly io: Io;
  setExit(code: ExitCode): void;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Where `pos staff` reads a password: --password-stdin's line, or the hidden prompt when it is a TTY. */
  readonly stdin: PasswordInput;
  /** `pos` run in this process, for the recipe lines `verify` runs. */
  readonly runPos: RunPos;
  /** Runs `verify`'s recipes side by side; without it, one after another through `runPos`. */
  readonly recipeLanes?: RecipeLanes;
}

/** The emulator's group (targets/emulator.ts) when `--group` is not given, and its staff actor when `--as` is not. */
export { EMULATOR_GROUP };
export const EMULATOR_STAFF = FIXTURE_OWNER;
const DEFAULT_STATE = '.pos/emulator';
const GLOBAL_OPTIONS = new Set(['codes-to', 'emulator', 'cloud', 'station', 'read-only', 'group', 'as', 'json', 'command-id', 'state', 'at-station', 'from', 'help', 'check', 'scenario', 'key']);

export function buildTree(registry: Registry, deps: TreeDeps): Command {
  const program = new Command('pos')
    .description('Drive, query and check every feature from one binary (CLI standard). Exit codes: 0 done, 1 refused or failed, 2 usage, 3 unreachable, 4 safety, 5 bug.')
    .option('--emulator', 'target the cloud in this process on PGlite (the default)')
    .option('--cloud <url>', 'target a running cloud over HTTP; staff session from POS_SESSION')
    .option('--station <id>', 'emulator only: the demo shop station (u1, u2, kds-1) that decides a station command, as its own device unless --as, or shows its own views')
    .option('--read-only', 'refuse every write before sending it')
    .option('--group <id>', 'the group (default: the emulator group; POS_GROUP for --cloud)')
    .option('--as <actor>', 'staff (a manager) | staff:<uuid> | cashier | cashier:<uuid> | customer | system:<process> (emulator only) | member:<pass> | supplier:<pass> | crew:<uuid> (emulator only)')
    .option('--at-station <token>', "send the call through the station this binding token binds: staff signed in at it, or with --as customer the station itself")
    .option('--json', 'one JSON envelope on stdout')
    .option('--command-id <uuid>', 'the command id, for an idempotent retry')
    .option('--at <instant>', 'emulator only: the instant the clock reads, as 2026-10-19T12:30:00+08:00')
    .option('--state <dir>', `emulator state directory, or "memory" (default: ${DEFAULT_STATE})`)
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        deps.io.out(text);
      },
      writeErr: (text) => {
        deps.io.err(text);
      },
    });
  for (const feature of [...registry.features].sort((a, b) => a.name.localeCompare(b.name))) featureGroup(program, feature, registry, deps);
  targetGroup(program, deps);
  seamGroup(program, registry, deps);
  staffGroup(program, deps);
  outcomesGroup(program, deps);
  return program;
}

export function featureGroup(program: Command, feature: AnyFeature, registry: Registry, deps: TreeDeps): Command {
  const group = program.command(feature.name).description(feature.intent);

  for (const [kind, entry] of sortedBy(Object.entries(feature.commands), ([k]) => cliName(k))) {
    const op = cliName(kind);
    // Bearer codes (kit/bearer-code.ts): a field the cloud fills is nobody's to type, and the codes a command mints go to a file, never to the terminal.
    const { mint, scan, sealed } = bearerCodesOf(feature, kind);
    const typed = typedPart(entry.command);
    const cmd = withFlags(group.command(op).description(entry.command.intent), typedFlags(feature, kind, typed));
    if (mint !== undefined) cmd.option('--codes-to <file>', 'where the codes this command makes are written, once, for you alone (required when it makes any; never written over)');
    if (scan !== undefined) {
      const flags = typedFlags(feature, kind, typed).map((flag) => flag.name);
      if (flags.includes('code-from') || flags.includes('serial')) throw new Error(`a field of '${op}' collides with --code-from or --serial`);
      cmd
        .option('--code-from <file>', 'emulator only: the file --codes-to wrote; the code of --serial in it is sent as the scanned code, and never printed')
        .option('--serial <serial>', 'emulator only, with --code-from: the serial whose code is sent, as the file spells it at the start of its line');
    }
    cmd.addHelpText('after', `\nActors: ${entry.command.actorKinds.map((kind) => (kind === 'staff' ? `staff (${entry.command.staff.roles.join(', ')})` : kind)).join(', ')}\nEmits: ${entry.emits.join(', ')}\nRefuses (exit 1): ${entry.refuses.length > 0 ? entry.refuses.join(', ') : 'nothing'}\n`);
    cmd.action(async (opts: Record<string, string | boolean>, self: Command) => {
      const g = resolveGlobals(self, deps);
      const input = inputFrom(typed, opts, typeof opts['from'] === 'string' ? opts['from'] : undefined);
      if (!input.ok) {
        emitOutcome(deps, g, { kind: g.selection.kind }, { outcome: 'invalid', issues: input.issues }, feature.name, op);
        return;
      }
      // A sealed field a --from file names is dropped here as the cloud would drop it.
      const body: unknown = typeof input.value === 'object' && input.value !== null ? Object.fromEntries(Object.entries(input.value).filter(([field]) => !sealed.includes(field))) : input.value;
      if (g.selection.readOnly) throw new SafetyRefusal(`--read-only: '${op}' writes, so it was not sent`);
      // The scanned code never passes through a flag of its own: it is read from the codes file, on the emulator only.
      const scanned = scan === undefined ? undefined : scannedCodeOf(opts, g.selection.kind);
      const sent: unknown = scanned === undefined || scan === undefined ? body : { ...(typeof body === 'object' && body !== null ? body : {}), [scan.from]: scanned };
      const codesTo = typeof opts['codesTo'] === 'string' ? opts['codesTo'] : undefined;
      const minting = mint === undefined ? 0 : mint.countOf(body);
      if (minting > 0 && codesTo === undefined) throw new UsageError(`'${op}' makes ${String(minting)} codes that are given once and kept nowhere: name a file for them with --codes-to <file>; nothing was sent`);
      const file = minting > 0 && codesTo !== undefined ? { path: codesTo, fd: openCodesFile(codesTo), written: false } : undefined;
      try {
        await withTarget(deps, g, async (target) => {
          const outcome = await target.run(feature.name, op, sent, { actor: g.actor, ...passesOf(g), ...(g.station !== undefined && { station: g.station }), ...(g.decidedAt !== undefined && { decidedAt: g.decidedAt }), ...(g.commandId !== undefined && { commandId: g.commandId }) });
          if (file === undefined || mint === undefined || outcome.outcome !== 'accepted') {
            emitOutcome(deps, g, target.info, outcome, feature.name, op);
            return;
          }
          const { minted, ...answered } = outcome;
          if (minted === undefined) {
            // A retry of a command id: the target answered the events it stored the first time, and codes are given once.
            emitOutcome(deps, g, target.info, answered, feature.name, op, {}, [`'${op}' was answered before under this command id: its codes were given then, so no codes were written to ${file.path}`]);
            return;
          }
          writeFileSync(file.fd, mint.fileOf?.(answered.events, minted) ?? `${minted.join('\n')}\n`);
          file.written = true;
          emitOutcome(deps, g, target.info, answered, feature.name, op, { codesTo: { file: file.path, count: minted.length } });
        });
      } finally {
        if (file !== undefined) {
          closeSync(file.fd);
          if (!file.written) rmSync(file.path, { force: true });
        }
      }
    });
  }

  const show = group.command('show').description('read a projection');
  for (const projection of sortedBy(feature.projections, (p) => p.name)) {
    const op = `show ${projection.name}`;
    withFlags(show.command(projection.name).description(projection.intent), flagsOf(projection.query)).action(async (opts: Record<string, string | boolean>, self: Command) => {
      const g = resolveGlobals(self, deps);
      const query = inputFrom(projection.query, opts);
      if (!query.ok) {
        emitOutcome(deps, g, { kind: g.selection.kind }, { outcome: 'invalid', issues: query.issues }, feature.name, op);
        return;
      }
      await withTarget(deps, g, async (target) => {
        emitOutcome(deps, g, target.info, await target.show(feature.name, projection.name, query.value, { actor: g.actor, ...passesOf(g), ...(g.station !== undefined && { station: g.station }), ...(g.decidedAt !== undefined && { decidedAt: g.decidedAt }) }), feature.name, op);
      });
    });
  }

  const drill = group.command('drill').description('arm a seam scenario for the next run of a process');
  for (const process of sortedBy(feature.processes, (p) => p.name)) {
    const seam = process.seam;
    if (seam === null) continue;
    drill
      .command(process.name)
      .description(`${process.intent} (seam: ${seam.name})`)
      .addOption(new Option('--scenario <name>', 'the seam scenario to arm').choices(seam.scenarios).makeOptionMandatory())
      .action(async (opts: { scenario: string }, self: Command) => {
        const g = resolveGlobals(self, deps);
        if (g.selection.readOnly) throw new SafetyRefusal('--read-only: a drill drives the target, so it was not sent');
        await withTarget(deps, g, async (target) => {
          await target.drill(feature.name, process.name, opts.scenario);
          emit(deps, g, envelope(infoOf(target), feature.name, `drill ${process.name}`, true, { armed: opts.scenario, seam: seam.name }), () =>
            `${feature.name} drill ${process.name}: armed '${opts.scenario}' on the ${seam.name} seam; the next run of ${process.name} plays it`,
          );
        });
      });
  }

  group
    .command('verify')
    .description(`run the checks of features/${feature.name}/checks against the target; on the emulator, its recipes too`)
    .option('--check <name>', 'run only the check with this name (or name prefix)')
    // F10's kept reruns pass it (tools/features/src/verify.ts posVerify): recipe-run.ts gives every recipe a fresh emulator, so a rerun of them proves nothing about kept state.
    .option('--no-recipes', 'skip the recipes, which each run on a fresh emulator of their own: a run again on a kept --state need not repeat them')
    .action(async (opts: { check?: string; recipes: boolean }, self: Command) => {
      const g = resolveGlobals(self, deps);
      await withTarget(deps, g, async (target) => {
        const report = await verify(feature.name, target, { registry, groupId: g.selection.groupId, actor: g.actor, runPos: deps.runPos, recipes: opts.recipes, ...(deps.recipeLanes !== undefined && { recipeLanes: deps.recipeLanes }), ...(opts.check !== undefined && { only: opts.check }) });
        const ok = report.failed.length === 0 && report.passed.length > 0 && report.unexercised.length === 0 && report.recipes.failed.length === 0 && report.crowds.failed.length === 0;
        emit(deps, g, envelope(infoOf(target), feature.name, 'verify', ok, report), () =>
          [
            ...report.passed.map((name) => `pass  ${name}`),
            ...report.skipped.map((name) => `skip  ${name} (writes; the target is read-only)`),
            ...report.failed.map(({ name, error }) => `FAIL  ${name}\n      ${error}`),
            ...report.unexercised.map((entry) => `FAIL  no passing check exercised ${entry}`),
            ...report.recipes.passed.map((name) => `pass  recipe: ${name}`),
            ...report.recipes.failed.map(({ name, error }) => `FAIL  recipe: ${name}\n      ${error}`),
            ...report.crowds.passed.map((name) => `pass  crowd: ${name}`),
            ...report.crowds.failed.map(({ name, error }) => `FAIL  crowd: ${name}\n      ${error}`),
            ...report.recipes.pending.map(({ name, journey, holds }) => `PEND  recipe: ${name} (${journey}; ${holds ? 'holds already' : 'does not hold yet'})`),
            `${feature.name} verify on ${target.info.kind}: ${String(report.passed.length)} passed, ${String(report.failed.length)} failed, ${String(report.skipped.length)} skipped; recipes ${String(report.recipes.passed.length)} passed, ${String(report.recipes.failed.length)} failed, ${String(report.recipes.pending.length)} pending; ${report.unexercised.length === 0 ? 'nothing' : String(report.unexercised.length)} unexercised`,
          ].join('\n'),
        );
        deps.setExit(ok ? 0 : 1);
      });
    });

  const crowds = featureChecks.find((entry) => entry.feature.name === feature.name)?.crowds ?? [];
  if (crowds.length > 0) {
    const crowd = group.command('crowd').description(`many people taking one journey at once: features/${feature.name}/checks crowds, with latency and failures`);
    for (const spec of crowds) {
      crowd
        .command(spec.name)
        .description(spec.intent)
        .requiredOption('--count <number>', 'how many people')
        .option('--at-once <number>', 'start them in waves of this many (default: all at once)')
        .option('--code <digits>', 'the code the target\'s one-time code adapter accepts for any phone (staging: its fixed code); without it the emulator\'s inbox is read')
        .action(async (opts: { count: string; atOnce?: string; code?: string }, self: Command) => {
          const g = resolveGlobals(self, deps);
          const count = Number(opts.count);
          const atOnce = Number(opts.atOnce ?? opts.count);
          if (!Number.isInteger(count) || count < 1) throw new UsageError(`--count ${opts.count} is not a whole number of people`);
          if (!Number.isInteger(atOnce) || atOnce < 1) throw new UsageError(`--at-once ${String(opts.atOnce)} is not a whole number of people`);
          await withTarget(deps, g, async (target) => {
            const report = await runCrowd(spec, feature, target, { count, atOnce, staff: g.actor, ...(opts.code !== undefined && { code: opts.code }) });
            const ok = report.failed === 0;
            const ms = (l: { p50: number; p95: number; max: number }) => `p50 ${String(l.p50)} ms, p95 ${String(l.p95)} ms, max ${String(l.max)} ms`;
            emit(deps, g, envelope(infoOf(target), feature.name, `crowd ${spec.name}`, ok, report), () =>
              [
                `${feature.name} crowd ${spec.name} on ${target.info.kind}: ${String(report.passed)} of ${String(report.count)} passed in ${String(report.wallMs)} ms; a person ${ms(report.person)}`,
                ...Object.entries(report.commands).map(([kind, stats]) => `  ${kind.padEnd(28)} ${ms(stats.ms)}; ${Object.entries(stats.answers).map(([outcome, n]) => `${outcome} ${String(n)}`).join(', ')}${stats.retries > 0 ? `; retried ${String(stats.retries)}` : ''}`),
                ...report.failures.map((f) => `FAIL  ${String(f.people)} people (first #${String(f.first)}): ${f.why}`),
              ].join('\n'),
            );
            deps.setExit(ok ? 0 : 1);
          });
        });
    }
  }
  return group;
}

export function targetGroup(program: Command, deps: TreeDeps): Command {
  const group = program.command('target').description('the target a command runs against');
  group
    .command('probe')
    .description('reach the selected target and say what answered')
    .action(async (_opts: unknown, self: Command) => {
      const g = resolveGlobals(self, deps);
      await withTarget(deps, g, async (target) => {
        const answer = await target.probe();
        emit(deps, g, envelope(infoOf(target), 'target', 'probe', true, { answer }), () => answer);
      });
    });
  return group;
}

export function seamGroup(program: Command, registry: Registry, deps: TreeDeps): Command {
  const group = program.command('seam').description('seam emulators: arm a scenario, feed a device, read what it reads or what it observed');
  const emulated = new Map(emulatorSeams().map((seam) => [seam.name, seam]));
  const seams = new Map([...registry.seams().map((seam) => [seam.name, seam.scenarios] as const), ...[...emulated.values()].map((seam) => [seam.name, seam.scenarios] as const)]);
  for (const [name, scenarios] of [...seams].sort(([a], [b]) => a.localeCompare(b))) {
    const seamCmd = group.command(cliName(name)).description(`the ${name} seam (scenarios: ${scenarios.join(', ')})`);
    const emulatorOnly = (target: Target, what: string) => {
      if (target.info.kind !== 'emulator') throw new SafetyRefusal(`the ${target.info.kind} target runs real adapters; there is no emulator to ${what}`);
    };
    seamCmd
      .command('inbox')
      .description(`the last thing the ${name} emulator observed for a key (for one-time code: the E.164 phone, e.g. +60123456789)`)
      .requiredOption('--key <value>', 'what to look up')
      .action(async (opts: { key: string }, self: Command) => {
        const g = resolveGlobals(self, deps);
        await withTarget(deps, g, async (target) => {
          if (!target.observe) throw new SafetyRefusal(`the ${target.info.kind} target runs real adapters; there is no inbox to read`);
          const seen = await target.observe(name, opts.key);
          const op = `${cliName(name)} inbox`;
          emit(deps, g, envelope(infoOf(target), 'seam', op, seen !== undefined, seen ?? { observed: null, key: opts.key }), () =>
            seen === undefined
              ? `seam ${op}: nothing observed for ${cell(opts.key)}`
              : [`seam ${op}:`, ...Object.entries(seen).map(([k, v]) => `  ${k.padEnd(14)} ${cell(v)}`)].join('\n'),
          );
          deps.setExit(seen === undefined ? 1 : 0);
        });
      });
    seamCmd
      .command('arm')
      .description(`play a scenario on the ${name} emulator until the next arm (${scenarios.join(', ')})`)
      .argument('<scenario>', scenarios.join(' | '))
      .action(async (scenario: string, _opts: unknown, self: Command) => {
        const g = resolveGlobals(self, deps);
        await withTarget(deps, g, async (target) => {
          emulatorOnly(target, 'arm');
          if (!target.arm) throw new SafetyRefusal(`the ${target.info.kind} target cannot arm a scenario`);
          await target.arm(name, scenario);
          const op = `${cliName(name)} arm`;
          emit(deps, g, envelope(infoOf(target), 'seam', op, true, { armed: scenario }), () => `seam ${op}: ${scenario}`);
        });
      });
    const emulator = emulated.get(name);
    if (emulator?.feed !== undefined) {
      seamCmd
        .command('feed')
        .description(`put a value into the ${name} emulator: ${emulator.feed}`)
        .argument('<value>', emulator.feed)
        .action(async (value: string, _opts: unknown, self: Command) => {
          const g = resolveGlobals(self, deps);
          await withTarget(deps, g, async (target) => {
            emulatorOnly(target, 'feed');
            if (!target.feed) throw new SafetyRefusal(`the ${target.info.kind} target cannot feed an emulator`);
            await target.feed(name, value);
            const op = `${cliName(name)} feed`;
            emit(deps, g, envelope(infoOf(target), 'seam', op, true, { fed: value }), () => `seam ${op}: ${value}`);
          });
        });
    }
    if (emulator?.reads === true) {
      seamCmd
        .command('read')
        .description(`what the ${name} emulator reads now`)
        .action(async (_opts: unknown, self: Command) => {
          const g = resolveGlobals(self, deps);
          await withTarget(deps, g, async (target) => {
            emulatorOnly(target, 'read');
            if (!target.read) throw new SafetyRefusal(`the ${target.info.kind} target cannot read an emulator`);
            const now = await target.read(name);
            const op = `${cliName(name)} read`;
            emit(deps, g, envelope(infoOf(target), 'seam', op, now !== undefined, now ?? { reading: null }), () =>
              now === undefined ? `seam ${op}: reads nothing` : [`seam ${op}:`, ...Object.entries(now).map(([k, v]) => `  ${k.padEnd(14)} ${cell(v)}`)].join('\n'),
            );
            deps.setExit(now === undefined ? 1 : 0);
          });
        });
    }
  }
  return group;
}

/**
 * `pos outcomes`: the command outcome log of the group, newest first, every
 * answer with its refusal, actor, station, the ids it named and when it was
 * decided; the body never. Each flag narrows the rows; a manager's read.
 */
export function outcomesGroup(program: Command, deps: TreeDeps): Command {
  const cmd = withFlags(program.command('outcomes').description('the command outcome log: every answered command, refusals included, newest first'), flagsOf(OutcomeQuery));
  cmd.action(async (opts: Record<string, string | boolean>, self: Command) => {
    const g = resolveGlobals(self, deps);
    const query = inputFrom(OutcomeQuery, opts);
    if (!query.ok) {
      emitOutcome(deps, g, { kind: g.selection.kind }, { outcome: 'invalid', issues: query.issues }, 'outcomes', 'list');
      return;
    }
    await withTarget(deps, g, async (target) => {
      emitOutcome(deps, g, target.info, await target.outcomes(query.value, { actor: g.actor, ...passesOf(g), ...(g.station !== undefined && { station: g.station }) }), 'outcomes', 'list');
    });
  });
  cmd
    .command('rejections')
    .description('what the log keeps no row for: requests for a group that does not exist and requests the per-IP limits turned away, counted per route and hour')
    .action(async (_opts: unknown, self: Command) => {
      const g = resolveGlobals(self, deps);
      await withTarget(deps, g, async (target) => {
        emitOutcome(deps, g, target.info, await target.rejections({ actor: g.actor, ...passesOf(g), ...(g.station !== undefined && { station: g.station }) }), 'outcomes', 'rejections');
      });
    });
  return cmd;
}

/**
 * `pos staff add --email <email> --role <role>` and `pos staff set-password
 * --email <email>`: the sign-in accounts of the selected group. Each writes
 * the credentials and issues the staff feature's command (`add staff`,
 * `reset staff password`), so only an owner may, and the log names who
 * (fnb-pos docs/spec/staff-roles.md R9, R12). The role is always named
 * (CLD-03). The password never rides a flag (shell history): it comes from
 * --password-stdin, POS_STAFF_PASSWORD or a hidden prompt (password.ts).
 */
export function staffGroup(program: Command, deps: TreeDeps): Command {
  // The staff feature's group, when the registry has it, also holds the sign-in accounts.
  const group = program.commands.find((command) => command.name() === 'staff') ?? program.command('staff').description("the group's staff accounts and their sign-in");
  group
    .command('add')
    .description('add an email and password account that signs in to the command center: an owner, an operations manager of every outlet, an outlet manager of the outlets named, or a warehouse manager of the warehouses named; an owner adds it')
    .requiredOption('--email <address>', 'the email the person signs in with')
    .requiredOption('--role <role>', 'owner (the whole group), operations-manager (runs every outlet, without the owner\'s keys), outlet-manager (only the outlets named) or warehouse-manager (only the warehouses named)')
    .option('--outlet-ids <ids>', "an outlet manager's outlets, comma separated; none for an owner or an operations manager")
    .option('--stock-location-ids <ids>', "a warehouse manager's warehouses, comma separated; none for any other role")
    .option('--password-stdin', PASSWORD_STDIN)
    .action(async (opts: { email: string; passwordStdin?: true; role: string; outletIds?: string; stockLocationIds?: string }, self: Command) => {
      const g = resolveGlobals(self, deps);
      if (g.selection.readOnly) throw new SafetyRefusal('--read-only: adding an account writes, so it was not sent');
      const role = AccountRole.safeParse(opts.role);
      if (!role.success) throw new UsageError(`--role ${opts.role}: expected ${ACCOUNT_ROLES.join(', ')}`);
      const outletIds = (opts.outletIds ?? '').split(',').map((id) => id.trim()).filter((id) => id !== '').map((id) => {
        const outletId = OutletId.safeParse(id);
        if (!outletId.success) throw new UsageError(`--outlet-ids ${id}: expected an outlet id`);
        return outletId.data;
      });
      const stockLocationIds = (opts.stockLocationIds ?? '').split(',').map((id) => id.trim()).filter((id) => id !== '').map((id) => {
        const stockLocationId = StockLocationId.safeParse(id);
        if (!stockLocationId.success) throw new UsageError(`--stock-location-ids ${id}: expected a stock location id`);
        return stockLocationId.data;
      });
      const password = await passwordOf('pos staff add', opts, deps);
      await withTarget(deps, g, async (target) => {
        const answer = await target.addStaffAccount(opts.email, password, role.data, { outletIds, stockLocationIds }, g.actor);
        const exit: ExitCode = answer.outcome === 'added' ? 0 : answer.outcome === 'refused' ? 1 : answer.outcome === 'invalid' ? 2 : 4;
        emit(deps, g, envelope(infoOf(target), 'staff', 'add', exit === 0, answer), () => {
          switch (answer.outcome) {
            case 'added':
              return `staff add on ${target.info.kind}: ${answer.email} signs in as ${{ owner: `an owner of ${answer.groupId}`, 'operations-manager': `an operations manager of ${answer.groupId}`, 'outlet-manager': `an outlet manager of ${answer.outletIds.join(', ')} in ${answer.groupId}`, 'warehouse-manager': `a warehouse manager of ${answer.groupId}` }[answer.role]}`;
            case 'refused':
              return `staff add on ${target.info.kind}: refused: ${answer.refusal}`;
            case 'invalid':
              return [`staff add on ${target.info.kind}: invalid input`, ...answer.issues.map((i) => `  ${i.path}: ${i.message}`)].join('\n');
            case 'unauthenticated':
              return `staff add on ${target.info.kind}: not signed in: ${answer.refusal}`;
            case 'not allowed':
              return `staff add on ${target.info.kind}: not allowed for a ${answer.actorKind}: only an owner adds staff`;
            case 'unknown group':
              return `staff add on ${target.info.kind}: no one opened this group`;
            case 'unknown command':
              return `staff add on ${target.info.kind}: this cloud has no '${answer.kind}' command`;
          }
        });
        deps.setExit(exit);
      });
    });
  group
    .command('set-password')
    .description("set a new password for a staff account of the group; the account's sessions end, so its old sign-in stops working")
    .requiredOption('--email <address>', 'the email the person signs in with')
    .option('--password-stdin', PASSWORD_STDIN)
    .action(async (opts: { email: string; passwordStdin?: true }, self: Command) => {
      const g = resolveGlobals(self, deps);
      if (g.selection.readOnly) throw new SafetyRefusal('--read-only: setting a password writes, so it was not sent');
      const password = await passwordOf('pos staff set-password', opts, deps);
      await withTarget(deps, g, async (target) => {
        const answer = await target.setStaffPassword(opts.email, password, g.actor);
        const exit: ExitCode = answer.outcome === 'password set' ? 0 : answer.outcome === 'refused' ? 1 : answer.outcome === 'invalid' ? 2 : 4;
        emit(deps, g, envelope(infoOf(target), 'staff', 'set-password', exit === 0, answer), () => {
          switch (answer.outcome) {
            case 'password set':
              return `staff set-password on ${target.info.kind}: ${answer.email} has a new password; its sessions ended`;
            case 'refused':
              return `staff set-password on ${target.info.kind}: refused: ${answer.refusal}`;
            case 'invalid':
              return [`staff set-password on ${target.info.kind}: invalid input`, ...answer.issues.map((i) => `  ${i.path}: ${i.message}`)].join('\n');
            case 'unauthenticated':
              return `staff set-password on ${target.info.kind}: not signed in: ${answer.refusal}`;
            case 'not allowed':
              return `staff set-password on ${target.info.kind}: not allowed for a ${answer.actorKind}: only an owner sets staff passwords`;
            case 'unknown group':
              return `staff set-password on ${target.info.kind}: no one opened this group`;
            case 'unknown command':
              return `staff set-password on ${target.info.kind}: this cloud has no '${answer.kind}' command`;
          }
        });
        deps.setExit(exit);
      });
    });
  return group;
}

const PASSWORD_STDIN = 'read the password from the first line of stdin, before POS_STAFF_PASSWORD; with neither, a terminal is asked twice, echoing nothing';

const passwordOf = (command: string, opts: { passwordStdin?: true }, deps: TreeDeps) =>
  staffPassword({
    command,
    passwordStdin: opts.passwordStdin === true,
    env: deps.env,
    stdin: deps.stdin,
    prompt: (text) => {
      deps.io.err(text);
    },
  });

// --- plumbing ----------------------------------------------------------------

interface Globals {
  readonly selection: TargetSelection;
  readonly actor: Actor;
  readonly pass?: string;
  readonly supplierPass?: string;
  readonly station?: string;
  readonly decidedAt?: string;
  readonly json: boolean;
  readonly commandId?: string;
}

/**
 * The part of a command's body a person types: a field the station fills
 * from a device (`fromDevice`, the scale's reading) has no flag and is not
 * asked for, so no line types a weight (mvp.md rule 10).
 */
function typedPart(command: { readonly schema: Parameters<typeof flagsOf>[0]; readonly fromDevice?: Readonly<Record<string, string>> }): Parameters<typeof flagsOf>[0] {
  const filled = Object.keys(command.fromDevice ?? {});
  if (filled.length === 0) return command.schema;
  if (!(command.schema instanceof z.ZodObject)) throw new Error('a command that reads a device has an object body');
  return command.schema.omit(Object.fromEntries(filled.map((field) => [field, true])) as Record<string, true> & Record<number, never>);
}

/** Adds each flag as a commander option; a sealed field (kit/bearer-code.ts) is filtered out before, by typedFlags. */
function withFlags(cmd: Command, flags: readonly FlagSpec[]): Command {
  for (const flag of flags) {
    if (flag.type === 'file') continue;
    if (GLOBAL_OPTIONS.has(flag.name)) throw new Error(`the field behind --${flag.name} of '${cmd.name()}' collides with a global option`);
    const note = `${flag.required ? 'required' : 'optional'}${flag.personal ? ', personal' : ''}`;
    if (flag.type === 'boolean') cmd.option(`--${flag.name}`, note);
    else if (flag.type === 'enum') cmd.addOption(new Option(`--${flag.name} <value>`, note).choices(flag.values ?? []));
    else cmd.option(`--${flag.name} <${flag.type === 'number' ? 'number' : flag.type === 'list' ? 'a,b' : 'value'}>`, note);
  }
  const fromFile = flags.filter((flag) => flag.type === 'file').map((flag) => flag.name);
  if (fromFile.length > 0) cmd.option('--from <file.json>', `a JSON object with ${fromFile.join(', ')} (any field; flags win)`);
  return cmd;
}

function resolveGlobals(cmd: Command, deps: TreeDeps): Globals {
  const o = cmd.optsWithGlobals<{ emulator?: true; cloud?: string; station?: string; readOnly?: true; group?: string; as?: string; json?: true; commandId?: string; state?: string; at?: string; atStation?: string }>();
  const chosen = [o.emulator && '--emulator', o.cloud !== undefined && '--cloud'].filter(Boolean);
  if (chosen.length > 1) throw new UsageError(`choose one target, not ${chosen.join(' and ')}`);
  const kind = o.cloud !== undefined ? 'cloud' : 'emulator';
  if (o.station !== undefined && kind !== 'emulator') throw new UsageError('--station names a station of the emulator target; a cloud has no station in its process');
  const rawGroup = o.group ?? deps.env['POS_GROUP'] ?? (kind === 'emulator' ? EMULATOR_GROUP : undefined);
  if (rawGroup === undefined) throw new UsageError(`--${kind} needs --group <id> (or POS_GROUP)`);
  const groupId = GroupId.safeParse(rawGroup);
  if (!groupId.success) throw new UsageError(`--group ${rawGroup} is not a group id (a UUID)`);
  const session = deps.env['POS_SESSION'];
  const stateDir = kind !== 'emulator' || o.state === 'memory' ? undefined : resolve(o.state ?? DEFAULT_STATE);
  if (o.at !== undefined && kind !== 'emulator') throw new UsageError('--at sets the emulator clock; a cloud keeps its own');
  const at = o.at === undefined ? undefined : Instant.safeParse(o.at);
  if (at !== undefined && !at.success) throw new UsageError(`--at ${String(o.at)} is not an instant with an offset`);
  const selection: TargetSelection = {
    kind,
    readOnly: o.readOnly === true,
    groupId: groupId.data,
    ...(o.cloud !== undefined && { address: o.cloud }),
    ...(stateDir !== undefined && { stateDir }),
    ...(session !== undefined && { session }),
    ...(at?.success === true && { at: at.data }),
  };
  return {
    selection,
    // With --station and no --as, the station itself issues the command: its device (the emulator target maps a customer there to it).
    actor: actorOf(o.as ?? ((kind === 'cloud' && session === undefined) || o.station !== undefined ? 'customer' : 'staff')),
    ...(o.as?.startsWith('member:') === true && { pass: o.as.slice('member:'.length) }),
    ...(o.as?.startsWith('supplier:') === true && { supplierPass: o.as.slice('supplier:'.length) }),
    ...(o.atStation !== undefined && { station: o.atStation }),
    ...(o.station !== undefined && { decidedAt: o.station }),
    json: o.json === true,
    ...(o.commandId !== undefined && { commandId: o.commandId }),
  };
}

function passesOf(g: Globals): Partial<Pick<CallAs, 'pass' | 'supplierPass'>> {
  return { ...(g.pass !== undefined && { pass: g.pass }), ...(g.supplierPass !== undefined && { supplierPass: g.supplierPass }) };
}

function actorOf(spec: string): Actor {
  const [kind, id] = spec.split(/:(.*)/s);
  if (kind === 'customer' && id === undefined) return { kind: 'customer' };
  if ((kind === 'member' || kind === 'supplier') && id !== undefined && id !== '') return { kind: 'customer' };
  if (kind === 'staff') {
    // The role the runtime gates on is the staff list's for this account (R11); the one named here is only the envelope's until it restamps it.
    const staffId = StaffId.safeParse(id ?? EMULATOR_STAFF);
    if (staffId.success) return { kind: 'staff', staffId: staffId.data, role: 'owner' };
  }
  if (kind === 'system' && id !== undefined && id !== '') return { kind: 'system', process: id };
  const crewMemberId = kind === 'crew' ? CrewMemberId.safeParse(id) : undefined;
  if (crewMemberId?.success === true) return { kind: 'crew', crewMemberId: crewMemberId.data };
  throw new UsageError(`--as ${spec}: expected staff (the emulator's owner), staff:<uuid>, customer, system:<process>, member:<pass>, supplier:<pass> or crew:<uuid>`);
}

/**
 * The code `--code-from <file> --serial <serial>` names: the line of the file that starts with the serial, and on it
 * the field that ends in a code. For the emulator alone: a real cloud's codes are worth money, and a file of them is
 * never read into a command. No message here holds a code or a line of the file: a serial, a line number, the path.
 */
function scannedCodeOf(opts: Record<string, string | boolean>, target: TargetSelection['kind']): string | undefined {
  const path = typeof opts['codeFrom'] === 'string' ? opts['codeFrom'] : undefined;
  const serial = typeof opts['serial'] === 'string' ? opts['serial'] : undefined;
  if (path === undefined && serial === undefined) return undefined;
  if (target !== 'emulator') throw new SafetyRefusal('--code-from reads a code from a file and sends it: for the emulator only, never a real cloud; nothing was read or sent');
  if (path === undefined || serial === undefined) throw new UsageError('--code-from <file> and --serial <serial> go together: the file of codes, and the serial whose code is sent; nothing was sent');
  let lines: string[];
  try {
    lines = readFileSync(path, 'utf8').split(/\r?\n/);
  } catch (error) {
    throw new UsageError(`--code-from ${path}: the file cannot be read (${(error as NodeJS.ErrnoException).code ?? 'error'}); nothing was sent`);
  }
  const at = lines.findIndex((line) => line.split(',')[0] === serial);
  if (at === -1) throw new UsageError(`--code-from ${path}: no line starts with the serial ${serial}; nothing was sent`);
  const code = (lines[at] ?? '')
    .split(',')
    .slice(1)
    .map((field) => field.slice(-BEARER_CODE_LENGTH))
    .find((tail) => BEARER_CODE_PATTERN.test(tail));
  if (code === undefined) throw new UsageError(`--code-from ${path}: line ${String(at + 1)} (serial ${serial}) holds no code; nothing was sent`);
  return code;
}

/** Made before anything is sent, so a file that cannot be made costs no codes; never over one that is there, and for the caller alone. */
function openCodesFile(path: string): number {
  try {
    return openSync(path, 'wx', 0o600);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new UsageError(`--codes-to ${path}: ${code === 'EEXIST' ? 'the file is there already and is never written over' : `the file cannot be made (${code ?? String(error)})`}; nothing was sent`);
  }
}

async function withTarget(deps: TreeDeps, g: Globals, work: (target: Target) => Promise<void>): Promise<void> {
  const target = await deps.selectTarget(g.selection);
  try {
    await work(target);
  } finally {
    await target.close();
  }
}

function infoOf(target: Target): CliEnvelope['target'] {
  return { kind: target.info.kind, ...(target.info.address !== undefined && { address: target.info.address }) };
}

/** `extra`: what the CLI itself adds to the result (where it wrote a command's codes); `warnings`: lines for the caller beside the answer. */
function emitOutcome(
  deps: TreeDeps,
  g: Globals,
  info: { readonly kind: CliEnvelope['target']['kind']; readonly address?: string },
  outcome: WireOutcome,
  feature: string,
  op: string,
  extra: Readonly<Record<string, unknown>> = {},
  warnings: readonly string[] = [],
): void {
  const { envelope: answered, exit } = envelopeOf(outcome, { target: { kind: info.kind, ...(info.address !== undefined && { address: info.address }) }, feature, op });
  const built = { ...answered, result: { ...answered.result, ...extra }, warnings: [...answered.warnings, ...warnings] };
  emit(deps, g, built, () => [printHuman(built), ...Object.entries(extra).map(([name, value]) => `${name}: ${JSON.stringify(value)}`), ...warnings.map((warning) => `warning: ${warning}`)].join('\n'));
  deps.setExit(exit);
}

function emit(deps: TreeDeps, g: Globals, built: CliEnvelope, human: () => string): void {
  deps.io.out(`${g.json ? JSON.stringify(built) : human()}\n`);
}

function sortedBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...items].sort((a, b) => key(a).localeCompare(key(b)));
}
