import type { TenderCode } from '../commands.ts';
import { BLOCK_GAPS, TANGENT_FORMAT, TANGENT_TENDER_CODES } from '../values.ts';

/**
 * Tangent SalesHourly v2.6 (TRX), as its staging server accepted it on
 * 2026-12-03 (FORMAT-LOCKED): figures in, exact bytes out, pure. The decider
 * renders and hashes these bytes; the landlord endpoint seam only posts them.
 *
 * `{"sales":[{"sale":{...}}, ...]}`, compact, 24 rows per business day (hour
 * 00 to 23, an hour with no sale as zeros), every value a string, amounts
 * with 2 decimals, the date `YYYYMMDD` (the business day's label: each clock
 * hour occurs once in a 24-hour business day), the batch id the business
 * day's ordinal since the feed's first day (the Z report number).
 *
 * Tangent checks only the pattern of each field; it takes a negative gross
 * turnover and tender columns that do not sum to it. We check what it does
 * not, before anything is sent (`gapOf`): a day that fails is a blocked
 * submission, held with its gap named, never sent.
 */
const FORMAT = TANGENT_FORMAT;
const CONTENT_TYPE = 'application/json';
/** Tangent's limit on one request. */
const MOST_BYTES = 128 * 1024;

export type BlockGap = (typeof BLOCK_GAPS)[number];

/** One clock hour with sales (sen; counts whole). The hours a day leaves out are sent as zeros. */
export interface TangentHour {
  readonly hour: number;
  readonly receipts: number;
  readonly grossTurnover: number;
  readonly tax: number;
  readonly discount: number;
  readonly serviceCharge: number;
  /** Persons served: 0, Tangent's value for not captured, at a kiosk that counts no guests. */
  readonly pax: number;
  readonly tenders: Readonly<Partial<Record<TenderCode, number>>>;
}

/** One business day's submission under one machine id. */
export interface TangentDay {
  /** `YYYY-MM-DD`. */
  readonly businessDay: string;
  readonly batchId: number;
  /** The day's gross turnover, which its hours must sum to. */
  readonly grossTurnover: number;
  readonly hours: readonly TangentHour[];
}

export interface TangentDraft {
  /** The machine id the landlord gave: 8 digits, the login's own. */
  readonly machineId: string;
  /** Whether the outlet is SST registered (`gstregistered`). */
  readonly taxRegistered: boolean;
  readonly days: readonly TangentDay[];
}

export interface Rendered {
  readonly format: typeof FORMAT;
  readonly contentType: typeof CONTENT_TYPE;
  /** The bytes for the days that passed every check; null when none did. */
  readonly body: string | null;
  readonly rows: number;
  /** The business days the body carries, in the order given. */
  readonly days: readonly string[];
  /** The days our checks held back, each with its gap. */
  readonly blocked: readonly { readonly businessDay: string; readonly gap: BlockGap }[];
}

const MACHINE_ID = /^\d{8}$/;
const DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Tangent's widths: 12 digits for a count or a batch id, 9 before the point for an amount. */
const MOST_COUNT = 999_999_999_999;
const MOST_AMOUNT_SEN = 99_999_999_999;

const isCount = (n: number, most = MOST_COUNT): boolean => Number.isInteger(n) && n >= 0 && n <= most;
const isAmount = (sen: number): boolean => Number.isInteger(sen) && Math.abs(sen) <= MOST_AMOUNT_SEN;

/** Why a day cannot be sent as it is, or null: the checks Tangent does not make, and the format it would misread. */
export function gapOf(day: TangentDay, machineId: string): BlockGap | null {
  if (!MACHINE_ID.test(machineId) || !DATE.test(day.businessDay) || !isCount(day.batchId) || day.batchId < 1) return 'not in format';
  const seen = new Set<number>();
  for (const hour of day.hours) {
    if (!Number.isInteger(hour.hour) || hour.hour < 0 || hour.hour > 23 || seen.has(hour.hour)) return 'not in format';
    seen.add(hour.hour);
    if (!isCount(hour.receipts) || !isCount(hour.pax)) return 'not in format';
    const amounts = [hour.grossTurnover, hour.tax, hour.discount, hour.serviceCharge, ...TANGENT_TENDER_CODES.map((code) => hour.tenders[code] ?? 0)];
    if (!amounts.every(isAmount)) return 'not in format';
  }
  for (const hour of day.hours) {
    if (hour.grossTurnover < 0 || TANGENT_TENDER_CODES.some((code) => (hour.tenders[code] ?? 0) < 0)) return 'negative gross turnover';
  }
  if (day.grossTurnover < 0) return 'negative gross turnover';
  for (const hour of day.hours) {
    const columns = TANGENT_TENDER_CODES.reduce((sum, code) => sum + (hour.tenders[code] ?? 0), 0);
    if (columns !== hour.grossTurnover) return 'tenders do not sum';
  }
  // The hours foot to the day: a day whose total is not its hours' is held on the same gap.
  if (day.hours.reduce((sum, hour) => sum + hour.grossTurnover, 0) !== day.grossTurnover) return 'tenders do not sum';
  return null;
}

/** sen as Tangent writes an amount: `1234` reads `12.34`, `-5` reads `-0.05`. */
export function amountOf(sen: number): string {
  const sign = sen < 0 ? '-' : '';
  const size = Math.abs(sen);
  return `${sign}${String(Math.floor(size / 100))}.${String(size % 100).padStart(2, '0')}`;
}

const NO_SALE: Omit<TangentHour, 'hour'> = { receipts: 0, grossTurnover: 0, tax: 0, discount: 0, serviceCharge: 0, pax: 0, tenders: {} };

/**
 * One row, written by hand rather than serialised: the fields in Tangent's
 * order, and every value from an alphabet that needs no escaping (digits, a
 * point, a minus, Y or N), which `gapOf` held each input to.
 */
function rowOf(machineId: string, day: TangentDay, hour: number, taxRegistered: boolean): string {
  const figures = day.hours.find((held) => held.hour === hour) ?? NO_SALE;
  const fields: readonly (readonly [string, string])[] = [
    ['machineid', machineId],
    ['batchid', String(day.batchId)],
    ['date', day.businessDay.replaceAll('-', '')],
    ['hour', String(hour).padStart(2, '0')],
    ['receiptcount', String(figures.receipts)],
    ['gto', amountOf(figures.grossTurnover)],
    ['gst', amountOf(figures.tax)],
    ['discount', amountOf(figures.discount)],
    ['servicecharge', amountOf(figures.serviceCharge)],
    ['noofpax', String(figures.pax)],
    ...TANGENT_TENDER_CODES.map((code) => [code, amountOf(figures.tenders[code] ?? 0)] as const),
    ['gstregistered', taxRegistered ? 'Y' : 'N'],
  ];
  return `{"sale":{${fields.map(([name, value]) => `"${name}":"${value}"`).join(',')}}}`;
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** The bytes for the days that pass every check, 24 rows each; the rest blocked with their gap. Over Tangent's 128 KB, every day is blocked `over size` (the caller sends fewer days at a time). */
export function render(draft: TangentDraft): Rendered {
  const blocked: { businessDay: string; gap: BlockGap }[] = [];
  const passing: TangentDay[] = [];
  for (const day of draft.days) {
    const gap = gapOf(day, draft.machineId);
    if (gap === null) passing.push(day);
    else blocked.push({ businessDay: day.businessDay, gap });
  }
  const none = { format: FORMAT, contentType: CONTENT_TYPE, body: null, rows: 0, days: [] } as const;
  if (passing.length === 0) return { ...none, blocked };
  const rows = passing.flatMap((day) => HOURS.map((hour) => rowOf(draft.machineId, day, hour, draft.taxRegistered)));
  const body = `{"sales":[${rows.join(',')}]}`;
  // Every character is ASCII, so its length is its size in bytes.
  if (body.length > MOST_BYTES) return { ...none, blocked: [...blocked, ...passing.map((day) => ({ businessDay: day.businessDay, gap: 'over size' as const }))] };
  return { format: FORMAT, contentType: CONTENT_TYPE, body, rows: rows.length, days: passing.map((day) => day.businessDay), blocked };
}
