import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BEARER_CODE_PATTERN, BearerCodeKey, GROUP_KIND, MintedKeys, RecordId, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProjection, recordIdOf, refuse } from '@makan/contracts';
import { main } from '../src/main.ts';

/** Each `pos` call boots the emulated cloud on PGlite: slower than a unit test. */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * `--codes-to <file>`: a command the cloud mints bearer codes for
 * (kit/bearer-code.ts) answers them once. The CLI puts them in a file only
 * the caller reads and never on the terminal, and refuses to send such a
 * command with nowhere to put them. On a fixture feature (a raffle's stubs),
 * so the CLI and its tests name no real feature.
 */
const PrintStubs = defineCommand({
  kind: 'print stubs',
  intent: 'Make raffle stubs, each with a code the cloud draws, or plain ones.',
  actorKinds: ['staff'],
  schema: z.object({ count: z.number().int().min(1).max(100), plain: z.boolean().optional(), sheet: z.boolean().optional(), minted: MintedKeys.optional() }),
});
const StubsPrinted = defineEvent({
  kind: 'stubs printed',
  version: 1,
  intent: 'A batch of stubs, each with the keyed hash of its code.',
  payload: z.object({ batchId: RecordId, sheet: z.boolean(), keyId: z.number().int().nullable(), stubs: z.array(z.object({ serial: z.number().int(), codeKey: BearerCodeKey })) }),
  traits: GROUP_KIND,
});
/** A stub handed in at the draw: the caller sends its code as scanned, and the cloud names the stub. */
const SpendStub = defineCommand({
  kind: 'spend stub',
  intent: 'Hand in a raffle stub by its code.',
  actorKinds: ['staff'],
  schema: z.object({ late: z.boolean().optional(), stub: z.object({ batchId: RecordId, serial: z.number().int() }).nullable().optional() }),
});
const StubSpent = defineEvent({
  kind: 'stub spent',
  version: 1,
  intent: 'A stub was handed in.',
  payload: z.object({ batchId: RecordId, serial: z.number().int() }),
  traits: GROUP_KIND,
});
const stubBatches = defineProjection({
  name: 'stub-batches',
  intent: 'Per batch: how many stubs.',
  consumes: [StubsPrinted],
  row: z.object({ batchId: RecordId, stubs: z.number().int() }),
  query: z.object({ batchId: RecordId.optional(), limit: z.number().int().min(1).max(500).default(100) }),
  keyOf: (event) => event.payload.batchId,
  apply: (_current, event) => ({ batchId: event.payload.batchId, stubs: event.payload.stubs.length }),
});
const declared = declareFeature([PrintStubs, SpendStub] as const, [StubsPrinted, StubSpent] as const)({
  name: 'raffle',
  pillar: 'none',
  intent: 'Fixture: stubs with bearer codes.',
  commands: { 'print stubs': { command: PrintStubs, emits: ['stubs printed'], refuses: ['codes not made', 'too many stubs'] }, 'spend stub': { command: SpendStub, emits: ['stub spent'], refuses: ['unknown stub'] } },
  events: { 'stubs printed': StubsPrinted, 'stub spent': StubSpent },
});
const { on, define } = deciderFor<typeof declared>();
const raffle = defineFeature(declared, {
  decider: define({
    'print stubs': on('print stubs', {
      load: () => ({}),
      decide(_state, command) {
        const { count, plain, sheet, minted } = command.body;
        const batchId = recordIdOf(command.commandId);
        if (count > 50) return refuse('too many stubs');
        if (plain === true) return accept([StubsPrinted.emit({ batchId, sheet: false, keyId: null, stubs: [] }, {})]);
        if (minted?.keys.length !== count) return refuse('codes not made');
        return accept([StubsPrinted.emit({ batchId, sheet: sheet === true, keyId: minted.keyId, stubs: minted.keys.map((codeKey, at) => ({ serial: at + 1, codeKey })) }, {})]);
      },
    }),
    'spend stub': on('spend stub', {
      load: () => ({}),
      decide(_state, command) {
        const { stub } = command.body;
        return stub === undefined || stub === null ? refuse('unknown stub') : accept([StubSpent.emit(stub, {})]);
      },
    }),
  }),
  records: [],
  projections: [stubBatches],
  processes: [],
  seams: [],
  bearerCodes: {
    mint: [
      {
        command: PrintStubs,
        countOf: (body) => ((body as { plain?: boolean }).plain === true ? 0 : (body as { count: number }).count),
        into: 'minted',
        fileOf: (events, codes) => ((events[0]?.payload as { sheet: boolean } | undefined)?.sheet === true ? `stub,code\n${codes.map((code, at) => `S-${String(at + 1)},RAF-${code}`).join('\n')}\n` : `${codes.join('\n')}\n`),
      },
    ],
    resolve: [{ command: SpendStub, from: 'code', into: 'stub' }],
    index: [
      {
        event: StubsPrinted,
        entriesOf: (payload) => {
          const { batchId, keyId, stubs } = payload as z.infer<typeof StubsPrinted.payload>;
          return keyId === null ? [] : stubs.map((stub) => ({ keyId, codeKey: stub.codeKey, ref: { batchId, serial: stub.serial } }));
        },
      },
    ],
  },
  consumes: [],
});
const fixtures = buildRegistry([raffle]);

let state: string;
beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), 'pos-codes-to-'));
});
afterEach(() => {
  rmSync(state, { recursive: true, force: true });
});

async function pos(...args: string[]) {
  let out = '';
  let err = '';
  const code = await main(['node', 'pos', ...args, '--json', '--state', join(state, 'emulator')], { out: (text) => (out += text), err: (text) => (err += text) }, fixtures);
  const envelope = out.startsWith('{') ? (JSON.parse(out) as { ok: boolean; warnings: string[]; result: Record<string, unknown> & { events?: { payload: Record<string, unknown> }[]; rows?: Record<string, unknown>[] } }) : undefined;
  return { code, out, err, envelope };
}
const batches = async () => (await pos('raffle', 'show', 'stub-batches')).envelope?.result.rows ?? [];

describe('pos <feature> <command> --codes-to', () => {
  it('writes the minted codes to the file, for the caller alone, and prints none of them', async () => {
    const file = join(state, 'stubs.txt');
    const made = await pos('raffle', 'print-stubs', '--count', '3', '--codes-to', file);
    expect(made.code).toBe(0);
    const codes = readFileSync(file, 'utf8').trimEnd().split('\n');
    expect(codes).toHaveLength(3);
    for (const code of codes) expect(code).toMatch(BEARER_CODE_PATTERN);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    for (const code of codes) expect(`${made.out}${made.err}`).not.toContain(code);
    expect(made.envelope?.result).toMatchObject({ outcome: 'accepted', codesTo: { file, count: 3 } });
    expect(made.envelope?.result['minted']).toBeUndefined();
    expect(made.envelope?.result.events?.[0]?.payload['stubs']).toHaveLength(3);
  });

  it('writes the file the feature shapes for its codes, when it declares one', async () => {
    const file = join(state, 'sheet.csv');
    expect((await pos('raffle', 'print-stubs', '--count', '2', '--sheet', '--codes-to', file)).code).toBe(0);
    const [header, first, second, ...rest] = readFileSync(file, 'utf8').split('\n');
    expect(header).toBe('stub,code');
    expect(first).toMatch(/^S-1,RAF-[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(second).toMatch(/^S-2,RAF-[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(rest).toEqual(['']);
  });

  it('sends nothing when codes would be minted with nowhere to put them: a usage error, and no batch', async () => {
    const made = await pos('raffle', 'print-stubs', '--count', '3');
    expect(made.code).toBe(2);
    expect(made.err).toContain('--codes-to');
    expect(await batches()).toEqual([]);
  });

  it('never writes over a file that is there, and sends nothing', async () => {
    const file = join(state, 'kept.txt');
    writeFileSync(file, 'the codes of an earlier batch\n');
    const made = await pos('raffle', 'print-stubs', '--count', '3', '--codes-to', file);
    expect(made.code).toBe(2);
    expect(readFileSync(file, 'utf8')).toBe('the codes of an earlier batch\n');
    expect(await batches()).toEqual([]);
  });

  it('sends nothing when the file cannot be made: a usage error, and no batch', async () => {
    const file = join(state, 'missing', 'stubs.txt');
    const made = await pos('raffle', 'print-stubs', '--count', '3', '--codes-to', file);
    expect(made.code).toBe(2);
    expect(made.err).toContain('nothing was sent');
    expect(existsSync(file)).toBe(false);
    expect(await batches()).toEqual([]);
  });

  it('leaves no file behind when the command is refused', async () => {
    const file = join(state, 'refused.txt');
    const made = await pos('raffle', 'print-stubs', '--count', '60', '--codes-to', file);
    expect(made.code).toBe(1);
    expect(made.envelope?.result).toMatchObject({ outcome: 'refused' });
    expect(existsSync(file)).toBe(false);
    expect(await batches()).toEqual([]);
  });

  it('keeps the codes file once it holds the codes, even when the answer cannot be printed', async () => {
    const file = join(state, 'kept-codes.txt');
    const code = await main(['node', 'pos', 'raffle', 'print-stubs', '--count', '3', '--codes-to', file, '--json', '--state', join(state, 'emulator')], {
      out: () => {
        throw new Error('the terminal is gone');
      },
      err: () => undefined,
    }, fixtures);
    expect(code).not.toBe(0);
    const codes = readFileSync(file, 'utf8').trimEnd().split('\n');
    expect(codes).toHaveLength(3);
    for (const minted of codes) expect(minted).toMatch(BEARER_CODE_PATTERN);
    expect(await batches()).toHaveLength(1);
  });

  it('writes no file for a retry of a command id: its codes were given the first time', async () => {
    const commandId = '0192a1b2-0000-7000-8000-00000000aa01';
    const first = join(state, 'first.txt');
    const second = join(state, 'second.txt');
    expect((await pos('raffle', 'print-stubs', '--count', '2', '--codes-to', first, '--command-id', commandId)).code).toBe(0);
    const retry = await pos('raffle', 'print-stubs', '--count', '2', '--codes-to', second, '--command-id', commandId);
    expect(retry.code).toBe(0);
    expect(existsSync(second)).toBe(false);
    expect(retry.envelope?.result['codesTo']).toBeUndefined();
    expect(retry.envelope?.warnings).toEqual([expect.stringContaining('no codes')]);
    expect(await batches()).toHaveLength(1);
  });

  it('asks for no file when the body mints no code, and takes none for a command that never mints', async () => {
    expect((await pos('raffle', 'print-stubs', '--count', '3', '--plain')).code).toBe(0);
    const made = await pos('raffle', 'print-stubs', '--count', '3', '--plain', '--codes-to', join(state, 'unused.txt'));
    expect(made.code).toBe(0);
    expect(existsSync(join(state, 'unused.txt'))).toBe(false);
  });

  it('lists no field the cloud fills in the help an agent reads, and lists --codes-to', async () => {
    let out = '';
    expect(await main(['node', 'pos', '--help', '--json'], { out: (text) => (out += text), err: () => undefined }, fixtures)).toBe(0);
    const help = JSON.parse(out) as { features: { name: string; commands: { name: string; flags: { name: string; required: boolean }[] }[] }[] };
    const flags = help.features.find((feature) => feature.name === 'raffle')?.commands.find((command) => command.name === 'print-stubs')?.flags.map((flag) => flag.name);
    expect(flags).toEqual(expect.arrayContaining(['count', 'plain', 'sheet', 'codes-to']));
    expect(flags).not.toContain('minted');
  });

  it('does not offer the field the cloud fills as something to type', async () => {
    const help = await pos('raffle', 'print-stubs', '--help');
    expect(help.out).toContain('--codes-to');
    expect(help.out).not.toContain('minted');
  });
});

/**
 * `--code-from <file> --serial <serial>`: a command that takes a scanned code
 * (kit/bearer-code.ts `resolve`) has no flag to type one, since a code typed
 * on a command line lands in a shell history. On the emulator only, the CLI
 * reads the code of one serial from the file `--codes-to` wrote and sends it
 * as the scan, so a check or a recipe can act as the scanner. It never prints
 * the code, and never sends one to a real cloud.
 */
describe('pos <feature> <command> --code-from --serial', () => {
  const sheetOf = async () => {
    const file = join(state, 'stubs.csv');
    expect((await pos('raffle', 'print-stubs', '--count', '3', '--sheet', '--codes-to', file)).code).toBe(0);
    const codes = readFileSync(file, 'utf8').trim().split('\n').slice(1).map((line) => line.slice(-10));
    expect(codes).toHaveLength(3);
    for (const code of codes) expect(code).toMatch(BEARER_CODE_PATTERN);
    return { file, codes };
  };
  const leaks = (run: { out: string; err: string }, codes: readonly string[]) => codes.filter((code) => `${run.out}${run.err}`.toUpperCase().includes(code));

  it('sends the code of the serial as the scan: the cloud names the stub, and the code is printed nowhere', async () => {
    const { file, codes } = await sheetOf();
    const spent = await pos('raffle', 'spend-stub', '--code-from', file, '--serial', 'S-2');
    expect(spent.code).toBe(0);
    expect(spent.envelope?.result.events?.[0]?.payload).toMatchObject({ serial: 2 });
    expect(leaks(spent, codes)).toEqual([]);
  });

  it('is refused for a real cloud, before anything is read or sent: a safety refusal that names no code', async () => {
    const { file, codes } = await sheetOf();
    const refused = await pos('raffle', 'spend-stub', '--code-from', file, '--serial', 'S-2', '--cloud', 'http://127.0.0.1:9', '--group', '0192a1b2-0000-7000-8000-000000000001');
    expect(refused.code).toBe(4);
    expect(`${refused.out}${refused.err}`).toContain('--code-from');
    expect(leaks(refused, codes)).toEqual([]);
    const cloud = ['--cloud', 'http://127.0.0.1:9', '--group', '0192a1b2-0000-7000-8000-000000000001'];
    expect((await pos('raffle', 'spend-stub', '--code-from', join(state, 'nowhere.csv'), '--serial', 'S-2', ...cloud)).code).toBe(4);
    expect((await pos('raffle', 'spend-stub', '--code-from', join(state, 'nowhere.csv'), ...cloud)).code).toBe(4);
    expect((await pos('raffle', 'spend-stub', '--serial', 'S-2', ...cloud)).code).toBe(4);
  });

  it('names the serial, never a code, when the file has no such serial; and the line, when the line holds no code', async () => {
    const { file, codes } = await sheetOf();
    const missing = await pos('raffle', 'spend-stub', '--code-from', file, '--serial', 'S-9');
    expect(missing.code).toBe(2);
    expect(`${missing.out}${missing.err}`).toContain('S-9');
    expect(leaks(missing, codes)).toEqual([]);
    const broken = join(state, 'broken.csv');
    writeFileSync(broken, `stub,code\nS-1,RAF-${codes[0] ?? ''}\nS-2,not-a-code\n`);
    const noCode = await pos('raffle', 'spend-stub', '--code-from', broken, '--serial', 'S-2');
    expect(noCode.code).toBe(2);
    expect(`${noCode.out}${noCode.err}`).toContain('line 3');
    expect(`${noCode.out}${noCode.err}`).not.toContain('not-a-code');
    expect(leaks(noCode, codes)).toEqual([]);
  });

  it('is a usage error with no file there, or with one of the two flags alone, and sends nothing', async () => {
    const { file } = await sheetOf();
    expect((await pos('raffle', 'spend-stub', '--code-from', join(state, 'nowhere.csv'), '--serial', 'S-1')).code).toBe(2);
    expect((await pos('raffle', 'spend-stub', '--code-from', file)).code).toBe(2);
    expect((await pos('raffle', 'spend-stub', '--serial', 'S-1')).code).toBe(2);
  });

  it('sends no code without the flags: the command is answered as a scan of nothing', async () => {
    await sheetOf();
    expect((await pos('raffle', 'spend-stub')).envelope?.result).toMatchObject({ outcome: 'refused', refusal: 'unknown stub' });
  });

  it('offers the two flags only on a command that takes a scanned code, and never the field the cloud fills', async () => {
    const help = await pos('raffle', 'spend-stub', '--help');
    expect(help.out).toContain('--code-from');
    expect(help.out).toContain('--serial');
    expect(help.out).not.toContain('--stub');
    expect((await pos('raffle', 'print-stubs', '--help')).out).not.toContain('--code-from');
    let out = '';
    expect(await main(['node', 'pos', '--help', '--json'], { out: (text) => (out += text), err: () => undefined }, fixtures)).toBe(0);
    const listed = JSON.parse(out) as { features: { name: string; commands: { name: string; flags: { name: string }[] }[] }[] };
    const flags = listed.features.find((feature) => feature.name === 'raffle')?.commands.find((command) => command.name === 'spend-stub')?.flags.map((flag) => flag.name);
    expect(flags).toEqual(expect.arrayContaining(['late', 'code-from', 'serial']));
    expect(flags).not.toContain('stub');
  });
});
