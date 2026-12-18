import type { Outcome, QueryResult } from '../runtime/group-runtime.ts';

/**
 * The versioned JSON envelope of CLI standard s4 and the exit code of s5,
 * here because the cloud's routes answer with it and the CLI depends on the
 * cloud, not the other way round. `pos --cloud` prints a response as it came;
 * `pos --emulator` builds the same envelope from the same outcome.
 *
 * `result` is the outcome itself, as JSON: `accepted` with its events,
 * `refused` with the refusal, `invalid` with the issues, `rows` with the rows
 * (the projection object stays behind; the reader has the registry).
 */
export interface CliEnvelope {
  readonly v: 1;
  readonly ok: boolean;
  readonly target: { readonly kind: 'emulator' | 'cloud' | 'station'; readonly address?: string };
  readonly feature: string;
  readonly op: string;
  readonly result: WireOutcome;
  readonly warnings: readonly string[];
}

export type ExitCode = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * An outcome as it crosses the wire. `unauthenticated` (no actor could be
 * made of the request) and `rate limited` (too many requests from one
 * address, rate-limit.ts) are the HTTP layer's own.
 */
export type WireOutcome =
  | Exclude<Outcome | QueryResult, { readonly outcome: 'rows' | 'accepted' }>
  /** `revealed`: on the answer of one of a feature's identity reveals only (kit/feature.ts IdentityReveal), a row per member its event names. */
  | (Extract<Outcome, { readonly outcome: 'accepted' }> & { readonly revealed?: readonly object[] })
  | { readonly outcome: 'rows'; readonly rows: readonly object[] }
  | { readonly outcome: 'unauthenticated'; readonly refusal: string }
  | { readonly outcome: 'rate limited'; readonly retryAfterSeconds: number };

const EXIT: Readonly<Record<WireOutcome['outcome'], ExitCode>> = {
  accepted: 0,
  rows: 0,
  refused: 1,
  invalid: 2,
  'unknown command': 2,
  'unknown group': 2,
  'unknown projection': 2,
  'not allowed': 4,
  unauthenticated: 4,
  'rate limited': 3,
};

const STATUS: Readonly<Record<WireOutcome['outcome'], 200 | 400 | 401 | 403 | 404 | 409 | 429>> = {
  accepted: 200,
  rows: 200,
  refused: 409,
  invalid: 400,
  'unknown command': 404,
  'unknown group': 404,
  'unknown projection': 404,
  'not allowed': 403,
  unauthenticated: 401,
  'rate limited': 429,
};

export function wireOutcome(outcome: Outcome | QueryResult | WireOutcome): WireOutcome {
  return outcome.outcome === 'rows' ? { outcome: 'rows', rows: outcome.rows } : outcome;
}

export function envelopeOf(
  outcome: Outcome | QueryResult | WireOutcome,
  ctx: { readonly target: CliEnvelope['target']; readonly feature: string; readonly op: string; readonly warnings?: readonly string[] },
): { readonly envelope: CliEnvelope; readonly exit: ExitCode; readonly status: (typeof STATUS)[keyof typeof STATUS] } {
  const result = wireOutcome(outcome);
  const exit = EXIT[result.outcome];
  return {
    envelope: { v: 1, ok: exit === 0, target: ctx.target, feature: ctx.feature, op: ctx.op, result, warnings: ctx.warnings ?? [] },
    exit,
    status: STATUS[result.outcome],
  };
}
