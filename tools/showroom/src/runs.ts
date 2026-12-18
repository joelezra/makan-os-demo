import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RunRequest, RunStep, type Run } from './contract.ts';

export interface Runner {
  readonly argv: readonly string[];
  readonly cwd: string;
}

const RUN_ID = /^[0-9a-z]+-[0-9a-f]{8}$/;
const EVIDENCE_FILE = /^[\w.-]+\.png$/;

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const keyOf = (request: RunRequest) => hash([request.journey, request.recipe, Object.entries(request.inputs).sort()]);

export function runs(dir: string, runner: Runner) {
  mkdirSync(dir, { recursive: true });

  const parse = (id: string): Run | undefined => {
    if (!RUN_ID.test(id) || !existsSync(join(dir, id, 'request.json'))) return undefined;
    const meta = JSON.parse(readFileSync(join(dir, id, 'request.json'), 'utf8')) as { request: unknown; startedAt: string; commit?: string };
    const request = RunRequest.parse(meta.request);
    const out = existsSync(join(dir, id, 'out.log')) ? readFileSync(join(dir, id, 'out.log'), 'utf8') : '';
    const steps: RunStep[] = [];
    let total: number | undefined;
    let result: Run['result'];
    let signature: string | undefined;
    for (const line of out.split('\n')) {
      if (line.startsWith('START ')) total = (JSON.parse(line.slice(6)) as { steps?: number }).steps;
      else if (line.startsWith('STEP ')) steps.push(RunStep.parse(JSON.parse(line.slice(5))));
      else if (line.startsWith('SIGNATURE ')) signature = line.slice(10);
      else {
        const verdict = /^RESULT: (PASS|FAIL|ERROR|BLOCKED) ?(.*)$/.exec(line);
        if (verdict !== null) result = { verdict: verdict[1] as 'PASS', summary: verdict[2] ?? '' };
      }
    }
    if (result === undefined && existsSync(join(dir, id, 'exit.json'))) result = { verdict: 'ERROR', summary: out.trim().split('\n').at(-1) ?? 'the run stopped' };
    const outcome = result === undefined ? undefined : hash([result.verdict, steps.map((step) => [step.n, step.held, step.kinds ?? step.recorded, step.refused, step.shown])]);
    return { id, request, startedAt: meta.startedAt, ...(meta.commit !== undefined && { commit: meta.commit }), steps, ...(total !== undefined && { total }), ...(result !== undefined && { result }), ...(signature !== undefined && { signature }), ...(outcome !== undefined && { outcome }) };
  };

  const all = () => readdirSync(dir).flatMap((id) => parse(id) ?? []).sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));

  return {
    start(request: RunRequest, commit: string): string {
      const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
      const folder = join(dir, id);
      mkdirSync(folder);
      writeFileSync(join(folder, 'request.json'), `${JSON.stringify({ request, startedAt: new Date().toISOString(), commit }, null, 2)}\n`);
      writeFileSync(join(folder, 'inputs.json'), JSON.stringify(request.inputs));
      const log = createWriteStream(join(folder, 'out.log'));
      const [command = '', ...args] = runner.argv;
      const child = spawn(command, [...args, request.journey, '--recipe', request.recipe, '--inputs', join(folder, 'inputs.json')], {
        cwd: runner.cwd,
        env: { ...process.env, KITCHEN_CONTRACT: '1', KITCHEN_EVIDENCE: folder, KITCHEN_SEED: 'showroom' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.pipe(log);
      child.stderr.on('data', () => undefined);
      // The exit marker tells a reader the log is whole, so it waits for the log's own close too: the child can close before its piped lines are on disk.
      const exited = new Promise<number | null>((resolve) => child.on('close', resolve));
      void Promise.all([exited, once(log, 'close')]).then(([code]) => {
        writeFileSync(join(folder, 'exit.json'), JSON.stringify({ code }));
      });
      return id;
    },
    read(id: string): Run | undefined {
      const run = parse(id);
      if (run?.outcome === undefined) return run;
      const before = all().find((other) => other.id !== id && other.startedAt < run.startedAt && other.outcome !== undefined && keyOf(other.request) === keyOf(run.request));
      return before === undefined ? run : { ...run, before: { id: before.id, startedAt: before.startedAt, same: before.outcome === run.outcome, ...(before.commit !== undefined && { commit: before.commit }) } };
    },
    evidence(id: string, file: string): string | undefined {
      const path = join(dir, id, file);
      return RUN_ID.test(id) && EVIDENCE_FILE.test(file) && existsSync(path) ? path : undefined;
    },
  };
}
