import { cliName, type Actor, type AnyFeature, type CommandId } from '@makan/contracts';
import { idMinter, type WireOutcome } from '@makan/cloud';
import { Unreachable } from './errors.ts';
import type { Crowd, CrowdContext, MemberByPass } from './kit.ts';
import type { CallAs, Target } from './target.ts';

/**
 * `pos <feature> crowd <name> --count N [--code C]`: a feature's crowd
 * (kit.ts `Crowd`) against the target. `setup` runs once as the target's
 * staff; then every person starts at the same moment, each with a phone no
 * other person of the run holds (or, with `atOnce`, in waves of that many,
 * each starting when the last has finished). The report holds, per command, how many
 * answers of each outcome came back and the latency of each (p50, p95,
 * max), the same for a whole person, and every failure with its why.
 *
 * Retries: a command the target did not answer (Unreachable: no answer, a
 * dropped connection, a gateway error without an envelope) is sent again with
 * the same command id, as the public page does (command-center kit/api.ts):
 * after 0.5, 1, 2, 4, then every 8 s, for up to RETRY_FOR_MS; each retry is
 * counted. A retry that lands is answered once by the runtime
 * (replayed from the command's events), so a crowd run against a cloud whose
 * instance dies mid-run still makes each person once.
 */
export interface CrowdReport {
  readonly crowd: string;
  readonly count: number;
  readonly passed: number;
  readonly failed: number;
  readonly wallMs: number;
  /** Per command kind: answers by outcome (a refusal by its name), retries, and the latency of every answer. */
  readonly commands: Readonly<Record<string, { readonly answers: Readonly<Record<string, number>>; readonly retries: number; readonly ms: Latency }>>;
  /** A whole person, start to finish, for those who passed. */
  readonly person: Latency;
  /** Distinct failure reasons, each with how many people hit it and the first index. */
  readonly failures: readonly { readonly why: string; readonly people: number; readonly first: number }[];
}

export interface Latency {
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

/** The public page's retry (command-center kit/api.ts RETRY_FOR_MS and its backoff): a crowd meets a restart as phones do. */
const RETRY_FOR_MS = 60_000;
const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000] as const;

export async function runCrowd(crowd: Crowd, feature: AnyFeature, target: Target, options: { readonly count: number; readonly staff: Actor; readonly code?: string; readonly atOnce?: number }): Promise<CrowdReport> {
  const ids = idMinter();
  const answers = new Map<string, { answers: Map<string, number>; retries: number; ms: number[] }>();
  const of = (kind: string) => {
    const found = answers.get(kind) ?? { answers: new Map<string, number>(), retries: 0, ms: [] };
    answers.set(kind, found);
    return found;
  };
  const context = (defaultActor: Actor, record: boolean): CrowdContext<AnyFeature> => ({
    async run(kind, input, as) {
      if (!(kind in feature.commands)) throw new Error(`${feature.name} declares no command '${kind}'`);
      const call: CallAs = callAs(defaultActor, as);
      const commandId: CommandId = ids.commandId();
      const begun = performance.now();
      for (let attempt = 0; ; attempt += 1) {
        const started = performance.now();
        try {
          const outcome: WireOutcome = await target.run(feature.name, cliName(kind), input, { ...call, commandId });
          if (record) {
            const stats = of(kind);
            stats.ms.push(performance.now() - started);
            const key = outcome.outcome === 'refused' ? `refused: ${outcome.refusal}` : outcome.outcome;
            stats.answers.set(key, (stats.answers.get(key) ?? 0) + 1);
          }
          return outcome;
        } catch (error) {
          const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 8_000;
          if (!(error instanceof Unreachable) || performance.now() - begun + wait > RETRY_FOR_MS) throw error;
          if (record) of(kind).retries += 1;
          await sleep(wait);
        }
      }
    },
    async observe(seam, key) {
      return target.observe?.(seam.name, key);
    },
    wait: sleep,
  });

  const prepared = await crowd.setup(context(options.staff, false), options.count);
  const base = phoneBase(options.count);
  const totals: number[] = [];
  const failed = new Map<string, { people: number; first: number }>();
  const started = performance.now();
  const person = async (index: number) => {
    const begun = performance.now();
    try {
      await crowd.person(context({ kind: 'customer' }, true), prepared, { index, phone: `+6011${String(base + index).padStart(8, '0')}`, ...(options.code !== undefined && { code: options.code }) });
      totals.push(performance.now() - begun);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      const seen = failed.get(why);
      failed.set(why, { people: (seen?.people ?? 0) + 1, first: Math.min(seen?.first ?? index, index) });
    }
  };
  const wave = Math.min(options.count, options.atOnce ?? options.count);
  for (let first = 0; first < options.count; first += wave) await Promise.all(Array.from({ length: Math.min(wave, options.count - first) }, (_, n) => person(first + n)));
  return {
    crowd: crowd.name,
    count: options.count,
    passed: totals.length,
    failed: options.count - totals.length,
    wallMs: Math.round(performance.now() - started),
    commands: Object.fromEntries([...answers].map(([kind, stats]) => [kind, { answers: Object.fromEntries(stats.answers), retries: stats.retries, ms: latency(stats.ms) }])),
    person: latency(totals),
    failures: [...failed].map(([why, { people, first }]) => ({ why, people, first })).sort((a, b) => b.people - a.people),
  };
}

/** Nearest-rank percentiles, in whole milliseconds; zeros for no samples. */
export function latency(samples: readonly number[]): Latency {
  if (samples.length === 0) return { p50: 0, p95: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
  return { p50: rank(50), p95: rank(95), max: Math.round(sorted[sorted.length - 1] ?? 0) };
}

/**
 * The first of `count` consecutive +6011 numbers (eight digits after the 11):
 * a random block, so two runs, or a run and the members of earlier ones,
 * share a phone only by a one in a hundred thousand chance per block.
 */
function phoneBase(count: number): number {
  const blocks = Math.floor(100_000_000 / Math.max(1, count));
  const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
  return (n % blocks) * count;
}

function callAs(actor: Actor, as: Actor | MemberByPass | undefined): CallAs {
  if (as === undefined) return { actor };
  if ('pass' in as) return { actor, pass: as.pass };
  return { actor: as };
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
