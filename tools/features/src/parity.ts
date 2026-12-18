import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Finding } from './check.ts';
import type { Journey, JourneyReport } from './journeys.ts';

/**
 * The parity ledger (../parity.json): one row per capability of the parity
 * matrix (Restosuite and FeedMe against makan-os), and rows of our own. A
 * row says what makan-os does today and names the journeys that prove it,
 * so the ledger is the feature map the tests answer to: F14 refuses a row
 * claimed built without a proof, a proof the product does not list, and,
 * once the recipes ran, a proof no passing recipe proves.
 */
const FILE = 'tools/features/parity.json';

const Row = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  area: z.string().min(1),
  capability: z.string().min(1),
  /** Absent on a row of our own (`source: 'ours'`): an enhancement neither reference has. */
  restosuite: z.string().min(1).optional(),
  feedme: z.string().min(1).optional(),
  source: z.literal('ours').optional(),
  status: z.enum(['built', 'partial', 'none']),
  ours: z.string(),
  priority: z.enum(['p1', 'p2', 'p3', 'skip', 'ahead', 'met']),
  gap: z.string(),
  proof: z.array(z.string()),
});
const LedgerFile = z.strictObject({
  '//': z.string(),
  rows: z.array(Row).refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, 'row ids are unique'),
});

export type ParityRow = z.infer<typeof Row>;

/** The ledger, parsed at the boundary: a malformed file is a tool error (exit 2) whose message is one line. */
export function parityLedger(): readonly ParityRow[] {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(new URL('../parity.json', import.meta.url), 'utf8'));
  } catch (error) {
    throw new Error(`${FILE}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const parsed = LedgerFile.safeParse(json);
  if (!parsed.success) throw new Error(`${FILE}: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`).join('; ')}`);
  return parsed.data.rows;
}

/** F14, before the recipes run: a built row names a proof, and every proof is a journey the product lists. */
export function parityRule(rows: readonly ParityRow[], list: readonly Journey[]): readonly Finding[] {
  const ids = new Set(list.map((journey) => journey.id));
  return rows.flatMap((row): Finding[] => [
    ...(row.status === 'built' && row.proof.length === 0
      ? [{ rule: 'F14' as const, file: FILE, message: `'${row.id}' is built but names no proof`, fix: 'name the journeys (tools/features/journeys.gen.json) whose passing recipes prove it, or mark it partial' }]
      : []),
    ...row.proof
      .filter((id) => !ids.has(id))
      .map((id) => ({ rule: 'F14' as const, file: FILE, message: `'${row.id}' names the proof '${id}', which tools/features/journeys.gen.json does not list`, fix: 'name a listed journey; a new journey goes in the Journeys table of fnb-pos docs/spec/mvp.md first, then `pnpm features journeys:sync`' })),
  ]);
}

/** F14, after the recipes ran: every proof a row names is a journey a passing recipe proves, so no row claims more than the code holds. */
export function parityProofRule(rows: readonly ParityRow[], report: JourneyReport): readonly Finding[] {
  const proven = new Set(report.proven.map((journey) => journey.id));
  return rows.flatMap((row) =>
    row.proof
      .filter((id) => !proven.has(id))
      .map((id): Finding => ({ rule: 'F14', file: FILE, message: `'${row.id}' (${row.status}) rests on '${id}', which no passing recipe proves`, fix: `make that journey's recipe pass and assert its promise, or lower the row's status and drop the proof` })),
  );
}

/** The ledger in numbers, for the report: rows by status, and the open gaps by priority. */
export function paritySummary(rows: readonly ParityRow[]): string {
  const count = <K extends string>(keys: readonly K[], of: (row: ParityRow) => K) => keys.map((key) => `${String(rows.filter((row) => of(row) === key).length)} ${key}`).join(', ');
  const open = rows.filter((row) => row.status !== 'built');
  return `parity: ${String(rows.length)} capabilities (${count(['built', 'partial', 'none'], (row) => row.status)}); open by priority: ${['p1', 'p2', 'p3'].map((p) => `${String(open.filter((row) => row.priority === p).length)} ${p}`).join(', ')}`;
}
