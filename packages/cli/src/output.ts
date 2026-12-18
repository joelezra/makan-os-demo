import { envelopeOf, type CliEnvelope as OutcomeEnvelope, type ExitCode, type WireOutcome } from '@makan/cloud';
import { Phone, maskPhone } from '@makan/contracts';

/**
 * The versioned JSON envelope of CLI standard s4, and the exit code of s5.
 * The cloud's HTTP routes answer with this same shape (`envelopeOf` lives in
 * the cloud for that reason), so `--cloud` prints the response unchanged and
 * an agent parses one format everywhere. Operations that are not a command
 * or a query (verify, drill, a seam inbox) use the same envelope with
 * their own `result`.
 */
export { envelopeOf, type ExitCode };
export type CliEnvelope = Omit<OutcomeEnvelope, 'result'> & { readonly result: unknown };

export function envelope(target: CliEnvelope['target'], feature: string, op: string, ok: boolean, result: unknown, warnings: readonly string[] = []): CliEnvelope {
  return { v: 1, ok, target, feature, op, result, warnings };
}

/** Human output: the events with ids and kinds, rows as a table or as records, phones masked. */
export function printHuman(envelope: CliEnvelope): string {
  const head = `${envelope.feature} ${envelope.op} on ${envelope.target.kind}${envelope.target.address === undefined ? '' : ` (${envelope.target.address})`}`;
  const result = envelope.result as WireOutcome;
  switch (result.outcome) {
    case 'accepted':
      return [
        `${head}: accepted, ${plural(result.events.length, 'event')}`,
        ...result.events.map((e) => `  #${String(e.sequence)} ${e.kind} v${String(e.kindVersion)}  ${e.eventId}  ${compact(e.payload)}`),
      ].join('\n');
    case 'refused':
      return [`${head}: refused: ${result.refusal}`, ...Object.entries(result.detail ?? {}).map(([k, v]) => `  ${k}: ${String(v)}`)].join('\n');
    case 'invalid':
      return [`${head}: invalid input`, ...result.issues.map((i) => `  ${i.path === '' ? '(body)' : i.path}: ${i.message}`)].join('\n');
    case 'not allowed':
      return `${head}: not allowed for a ${result.actorKind} actor`;
    case 'unknown command':
      return `${head}: no command '${result.kind}'`;
    case 'unknown group':
      return `${head}: no such group`;
    case 'unknown projection':
      return `${head}: no projection '${result.projection}' in ${result.feature}`;
    case 'unauthenticated':
      return `${head}: not signed in: ${result.refusal}`;
    case 'rate limited':
      return `${head}: too many requests from this address; try again in ${String(result.retryAfterSeconds)} s`;
    case 'rows':
      return [`${head}: ${plural(result.rows.length, 'row')}`, ...rowsAsText(result.rows)].join('\n');
  }
}

function plural(n: number, noun: string): string {
  return `${String(n)} ${noun}${n === 1 ? '' : 's'}`;
}

/** A value for a terminal: phones masked, objects as compact JSON. */
export function cell(value: unknown): string {
  if (typeof value === 'string') return Phone.safeParse(value).success ? maskPhone(Phone.parse(value)) : value;
  if (value === null || value === undefined) return '-';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return compact(value);
}

function compact(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'string' && Phone.safeParse(v).success ? maskPhone(Phone.parse(v)) : v));
}

const TABLE_WIDTH = 160;

function rowsAsText(rows: readonly object[]): string[] {
  if (rows.length === 0) return [];
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cells = rows.map((row) => columns.map((column) => cell((row as Record<string, unknown>)[column])));
  const widths = columns.map((column, i) => Math.max(column.length, ...cells.map((r) => r[i]?.length ?? 0)));
  const flat = rows.every((row) => Object.values(row).every((v) => v === null || typeof v !== 'object'));
  if (flat && widths.reduce((a, b) => a + b + 2, 0) <= TABLE_WIDTH) {
    const line = (values: readonly string[]) => `  ${values.map((v, i) => v.padEnd(widths[i] ?? 0)).join('  ')}`.trimEnd();
    return [line(columns), ...cells.map(line)];
  }
  const label = Math.max(...columns.map((c) => c.length));
  return cells.flatMap((values, index) => [...(index > 0 ? [''] : []), ...columns.map((column, i) => `  ${column.padEnd(label)}  ${values[i] ?? '-'}`)]);
}
