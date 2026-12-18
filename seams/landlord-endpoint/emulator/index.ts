import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { LANDLORD_ENDPOINT_SCENARIOS, landlordEndpoint, type LandlordEndpointAdapter, type Transmission, type TransmissionAnswer } from '../port/index.ts';

type Scenario = (typeof LANDLORD_ENDPOINT_SCENARIOS)[number];

/** One hourly row as Tangent holds it: every field a string. */
type HeldSale = Readonly<Record<string, string>>;

/** A transmission the emulator received, and what it answered. */
interface ReceivedTransmission {
  readonly key: string;
  readonly machineId: string;
  readonly status: TransmissionAnswer['status'];
  /** The rows it applied (0 unless accepted). */
  readonly rows: number;
}

export interface LandlordEndpointEmulatorState {
  readonly scenario: Scenario;
  readonly received: readonly ReceivedTransmission[];
  /** The last row held per machine id, date and hour (`50100023:20261202:10`): what the landlord holds now. */
  readonly held: Readonly<Record<string, HeldSale>>;
}

export interface LandlordEndpointEmulator extends LandlordEndpointAdapter, EmulatorControls<Scenario, ReceivedTransmission> {
  state(): LandlordEndpointEmulatorState;
  /** The rows the landlord holds for one machine id and date (`YYYYMMDD`), hour 00 first. */
  heldDay(machineId: string, date: string): readonly HeldSale[];
}

/** The fields of one Tangent SalesHourly row, in the order Tangent documents them. */
const TANGENT_FIELDS = ['machineid', 'batchid', 'date', 'hour', 'receiptcount', 'gto', 'gst', 'discount', 'servicecharge', 'noofpax', 'cash', 'tng', 'visa', 'mastercard', 'amex', 'voucher', 'othersamount', 'gstregistered'] as const;
/** Tangent takes a negative amount (probed on staging 2026-12-03): only the pattern is checked. */
const AMOUNT = /^-?\d{1,9}(\.\d{1,2})?$/;
const AMOUNTS = new Set(['gto', 'gst', 'discount', 'servicecharge', 'cash', 'tng', 'visa', 'mastercard', 'amex', 'voucher', 'othersamount']);
const PATTERNS: Readonly<Record<string, { readonly pattern: RegExp; readonly says: string }>> = {
  machineid: { pattern: /^\d{1,8}$/, says: 'MachineID pattern is not matched.' },
  batchid: { pattern: /^\d{1,12}$/, says: 'BatchID pattern not matched' },
  date: { pattern: /^\d{4}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/, says: 'Invalid date pattern. Date is not matched' },
  hour: { pattern: /^([01]\d|2[0-3])$/, says: 'Hour pattern not matched.' },
  receiptcount: { pattern: /^\d{1,12}$/, says: 'Receipt Count pattern not matched' },
  noofpax: { pattern: /^\d{1,12}$/, says: 'NoOfPax pattern not matched' },
  gstregistered: { pattern: /^[YN]$/, says: 'GST Registered pattern not matched. Y or N only' },
};

type Checked = { readonly rows: readonly HeldSale[] } | { readonly code: string; readonly message: string };

const error = (message: string): Checked => ({ code: 'TANGENT_GENERIC_EXCEPTION', message });

/**
 * Tangent's own acceptance rules, as probed on its staging server
 * (2026-12-03, FORMAT-LOCKED): a JSON body `{ sales: [{ sale }] }`, every
 * value a string, each field to its pattern, the machine id of every row the
 * login's own, and 24 rows (hours 00 to 23) for every date it carries. It
 * checks nothing else: a negative amount, or tender columns that do not sum
 * to the gross turnover, it takes.
 */
function tangentRules(body: string, machineId: string): Checked {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return error('Wrong JSON Format');
  }
  const sales = (parsed as { sales?: unknown } | null)?.sales;
  if (!Array.isArray(sales) || sales.length === 0) return error('Wrong JSON Format');
  const rows: HeldSale[] = [];
  for (const [index, entry] of sales.entries()) {
    const sale = (entry as { sale?: unknown } | null)?.sale;
    if (typeof sale !== 'object' || sale === null) return error('Wrong JSON Format');
    const fields = sale as Readonly<Record<string, unknown>>;
    const row: Record<string, string> = {};
    for (const field of TANGENT_FIELDS) {
      const value = fields[field];
      if (typeof value !== 'string') return error(`Json Schema Validation Error: ${field} StringExpected. Array No: ${String(index + 1)}`);
      const rule = AMOUNTS.has(field) ? { pattern: AMOUNT, says: `${field} amount pattern not matched` } : PATTERNS[field];
      if (rule !== undefined && !rule.pattern.test(value)) return error(`${rule.says} ${value}. Array No: ${String(index + 1)}`);
      row[field] = value;
    }
    if (row['machineid'] !== machineId) return error('The access Machine ID not tally with the sales data Machine ID');
    rows.push(row);
  }
  const hoursByDate = new Map<string, Set<string>>();
  for (const row of rows) {
    const date = row['date'] ?? '';
    const hours = hoursByDate.get(date) ?? new Set<string>();
    hours.add(row['hour'] ?? '');
    hoursByDate.set(date, hours);
  }
  for (const [date, hours] of hoursByDate) {
    if (hours.size !== 24 || rows.filter((row) => row['date'] === date).length !== 24) return error('Every day should have 24 Records. Hour 00 to 23');
  }
  return { rows };
}

const heldKey = (row: HeldSale): string => `${row['machineid'] ?? ''}:${row['date'] ?? ''}:${row['hour'] ?? ''}`;

const NOT_TRANSMITTED: Readonly<Record<'timed-out' | 'unreachable' | 'login-refused' | 'not-configured', TransmissionAnswer>> = {
  'timed-out': { status: 'not transmitted', why: 'timed out' },
  unreachable: { status: 'not transmitted', why: 'unreachable' },
  'login-refused': { status: 'not transmitted', why: 'login refused' },
  'not-configured': { status: 'not transmitted', why: 'not configured' },
};

/**
 * A Tangent server with no network, scripted per scenario. `accepted` applies
 * Tangent's own rules (tangentRules): a body it would refuse is `rejected`
 * with its words, and one it takes replaces the rows it holds per machine id,
 * date and hour, so a check reads that the landlord holds one figure per day.
 * `double-accepted` applies the transmission twice and answers accepted, as
 * a landlord that processed a retried request again: it still holds one
 * figure per hour. `rejected` refuses whatever comes; the rest never reach it.
 */
export function landlordEndpointEmulator(restored?: LandlordEndpointEmulatorState): LandlordEndpointEmulator {
  let scenario: Scenario = restored?.scenario ?? 'accepted';
  let received: ReceivedTransmission[] = [...(restored?.received ?? [])];
  let held: Record<string, HeldSale> = { ...restored?.held };
  const log = (transmission: Transmission, answer: TransmissionAnswer, rows: number): TransmissionAnswer => {
    received.push({ key: transmission.idempotencyKey, machineId: transmission.machineId, status: answer.status, rows });
    return answer;
  };
  return {
    transmit(transmission) {
      switch (scenario) {
        case 'timed-out':
        case 'unreachable':
        case 'login-refused':
        case 'not-configured':
          return Promise.resolve(log(transmission, NOT_TRANSMITTED[scenario], 0));
        case 'rejected':
          return Promise.resolve(log(transmission, { status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'Error in Tangent API.' }, 0));
        case 'accepted':
        case 'double-accepted': {
          const checked = tangentRules(transmission.body, transmission.machineId);
          if ('code' in checked) return Promise.resolve(log(transmission, { status: 'rejected', code: checked.code, message: checked.message }, 0));
          const times = scenario === 'double-accepted' ? 2 : 1;
          for (let time = 0; time < times; time += 1) {
            for (const row of checked.rows) held = { ...held, [heldKey(row)]: row };
            log(transmission, acceptance(checked.rows.length), checked.rows.length);
          }
          return Promise.resolve(acceptance(checked.rows.length));
        }
      }
    },
    heldDay: (machineId, date) =>
      Object.entries(held)
        .filter(([key]) => key.startsWith(`${machineId}:${date}:`))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, row]) => row),
    arm(armed) {
      if (!(LANDLORD_ENDPOINT_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the ${landlordEndpoint.name} emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...received],
    state: () => ({ scenario, received: [...received], held: { ...held } }),
    reset() {
      scenario = 'accepted';
      received = [];
      held = {};
    },
  };
}

/** Tangent's success message, as its staging server words it. */
function acceptance(rows: number): TransmissionAnswer {
  return { status: 'accepted', message: `total sales records received: ${String(rows)}. total sales records created in Tangent :${String(rows)} .`, received: rows, stored: rows };
}

export const emulator = defineEmulator({
  seam: landlordEndpoint,
  create: (restored?: LandlordEndpointEmulatorState) => landlordEndpointEmulator(restored),
  state: (emulator: LandlordEndpointEmulator) => emulator.state(),
});
