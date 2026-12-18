import type { OneTimeCodeFailure } from '../port/index.ts';
import type { HttpVendorOptions, SmsGatewayVendor } from './sms-gateway.ts';

/**
 * iSMS (Mobiweb), the Malaysian SMS gateway: one message per JSON POST to
 * `isms_send_json.php`, the username and password in the body (never in a
 * URL, a header or an error), numbers as `60...` or `65...` without `+`.
 * Mapping and hosts from the iSMS API docs,
 * https://www.isms.com.my/sms-api-documentation.php (read 13 Nov 2026):
 *
 * - 2000 (top level and the recipient's result): sent. iSMS pushed it to the
 *   telco; it says nothing of the handset. A top-level 2000 with no readable
 *   recipient result is sent too: iSMS took it, and the next host would send
 *   and charge again; it logs one line (`warn`) with the host and iSMS's id,
 *   since nothing confirms that recipient. A recipient code under it is read
 *   like a top-level one.
 * - -1000, a non-2xx answer, an unreadable answer, a network failure or no
 *   answer within `timeoutMs` (6 s): the next host of ISMS_HOSTS, each tried
 *   once. A clear server error moves on at once; only a hung host spends its
 *   6 s, so a slow host that answers within them is not sent to twice. Past
 *   the last host, or past `totalMs` (15 s) for the whole send, `gateway
 *   down`: hung hosts reach two or three hosts in 15 s, the fifth only on fast
 *   failures. The cloud's
 *   REACT_TIMEOUT_MS must exceed `totalMs`, or the dispatcher records `timed
 *   out` while a late send still lands with a code nobody stored; index.ts
 *   refuses to build iSMS under that. A retry sends the same message, so a send
 *   that did land twice (a host that timed out after it sent) carries one code
 *   twice: one extra credit, no second code.
 * - Every attempt that does not end in a confirmed send logs one line (`warn`):
 *   the host, `http <status>`, `timeout` or `network`, iSMS's reply code
 *   (`none` when unread, `other` when longer than iSMS's codes of up to four
 *   digits), and the ms it
 *   took. Never the phone, the code, the message or a credential.
 * - Operator codes (credentials, suspension, IP whitelist, credits, terms) and
 *   -1009 (content filtered: the template): `channel not configured`.
 * - Bad request codes (missing parameter, invalid number, too many
 *   recipients), and a number outside Malaysia and Singapore before any call:
 *   `number rejected`.
 *
 * iSMS accepts calls only from a whitelisted IP: the cloud's Cloud NAT egress.
 * Not here: iSMS's delivery report callback (GET with msisdn, trx_id,
 * dn_status). It needs a public route, the sms_id of each send kept to match
 * it, and an event to record it; the seam's delivery carries no message id yet.
 */
export interface IsmsSettings extends HttpVendorOptions {
  readonly username: string;
  readonly password: string;
  /** Upper bound on the whole send across every host; past it the send is `gateway down`. */
  readonly totalMs?: number;
  /** The cloud's log line (AdapterRuntime); a line holds no phone, code or credential. */
  readonly warn?: (line: string) => void;
}

/** One host's call: past it, the next host. */
const ISMS_HOST_TIMEOUT_MS = 6_000;
/** The whole send, every host included. */
export const ISMS_TOTAL_TIMEOUT_MS = 15_000;

/** iSMS answer codes that need an operator: credentials, account, IP whitelist, credits, terms, and -1009 (content filtered: the template). */
const OPERATOR = new Set([-1001, -1002, -1003, -1004, -1009, -1013]);
/** Answer codes for a request iSMS will never take as sent: a missing parameter, an invalid number, too many recipients. */
const BAD_REQUEST = new Set([-1005, -1006, -1007, -1008, -1010, -1012, -1014, -1015]);

/** `unconfirmed`: a top-level 2000 with no per-recipient code; sent, and logged with iSMS's id when it gave one. */
type Verdict = 'sent' | { readonly unconfirmed: string | undefined } | OneTimeCodeFailure | 'retry';

/** iSMS's hosts in its documented failover order, all on the same path; ww2 is the docs' last fallback. */
const ISMS_HOSTS = ['www.isms.com.my', 'ww3.isms.com.my', 'smtpapi.vocotext.com', 'smtpapi2.vocotext.com', 'ww2.isms.com.my'] as const;

export function ismsGateway(settings: IsmsSettings): SmsGatewayVendor {
  const call = settings.fetch ?? fetch;
  const timeoutMs = settings.timeoutMs ?? ISMS_HOST_TIMEOUT_MS;
  const totalMs = settings.totalMs ?? ISMS_TOTAL_TIMEOUT_MS;
  return {
    async deliver({ to, text }) {
      const dstno = ismsNumber(to);
      if (dstno === undefined) return 'number rejected';
      const body = JSON.stringify({ un: settings.username, pwd: settings.password, type: '1', sendid: '', agreedterm: 'YES', messages: [{ dstno, msg: text }] });
      const whole = abortAfter(totalMs);
      try {
        for (const host of ISMS_HOSTS) {
          if (whole.signal.aborted) break;
          const one = abortAfter(timeoutMs);
          const signal = AbortSignal.any([whole.signal, one.signal]);
          const started = performance.now();
          let status: number | undefined;
          let answer: unknown;
          try {
            const response = await call(`https://${host}/isms_send_json.php`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal });
            status = response.status;
            if (response.ok) answer = await response.json();
          } catch {
            // A refused connection, a hung host or an unreadable body: `how` below tells them apart.
          } finally {
            one.clear();
          }
          const { verdict, code } = classify(answer);
          if (typeof verdict === 'object') {
            settings.warn?.(`one-time code: iSMS 2000 without per-recipient code, host ${host}, trx ${verdict.unconfirmed ?? 'none'}`);
            return 'sent';
          }
          if (verdict === 'sent') return 'sent';
          const how = signal.aborted ? 'timeout' : status === undefined ? 'network' : `http ${String(status)}`;
          settings.warn?.(`one-time code: iSMS attempt failed, host ${host}, ${how}, code ${code}, ${String(Math.round(performance.now() - started))} ms`);
          if (verdict !== 'retry') return verdict;
        }
        return 'gateway down';
      } finally {
        whole.clear();
      }
    },
  };
}

/** A signal that aborts after `ms`, on the timers (AbortSignal.timeout runs on a clock tests cannot move). */
function abortAfter(ms: number): { readonly signal: AbortSignal; clear(): void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('timed out', 'TimeoutError'));
  }, ms);
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
    },
  };
}

/** E.164 to iSMS's form, the digits without `+`: Malaysia (60 and 8 to 10 digits) or Singapore (65 and 8); anything else is no number iSMS takes. */
function ismsNumber(e164: string): string | undefined {
  const digits = e164.slice(1);
  return e164.startsWith('+') && /^(?:60\d{8,10}|65\d{8})$/.test(digits) ? digits : undefined;
}

/** Reads iSMS's answer: under a top-level 2000, the one recipient's code when it has one, else sent; otherwise the top-level code. `code` is the log's word for the one the verdict came from. */
function classify(answer: unknown): { readonly verdict: Verdict; readonly code: string } {
  const top = readCode(answer);
  if (top === undefined) return { verdict: 'retry', code: 'none' };
  if (top !== 2000) return { verdict: verdictOf(top), code: loggedCode(answer, top) };
  const results = (answer as { results?: unknown }).results;
  const first: unknown = Array.isArray(results) ? results[0] : undefined;
  const recipient = readCode(first);
  return recipient === undefined ? { verdict: { unconfirmed: trxOf(first) }, code: loggedCode(answer, top) } : { verdict: verdictOf(recipient), code: loggedCode(first, recipient) };
}

/** iSMS's reply codes are up to four digits and a sign, judged on the code as sent: anything longer (`"012345"` included) is `other`, so a reply echoing a code or a phone cannot put it in the log. */
function loggedCode(value: unknown, code: number): string {
  const raw = (value as { code?: unknown }).code;
  const short = typeof raw === 'number' ? Number.isInteger(raw) && Math.abs(raw) <= 9999 : typeof raw === 'string' && /^-?\d{1,4}$/.test(raw.trim());
  return short ? String(code) : 'other';
}

/** iSMS's message id (`sms_id`) when it is a plain token: anything else stays out of the log, so a stray body cannot carry a phone or a code there. */
function trxOf(result: unknown): string | undefined {
  const id = typeof result === 'object' && result !== null ? (result as { sms_id?: unknown }).sms_id : undefined;
  const text = typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : typeof id === 'string' ? id : '';
  return /^[A-Za-z0-9_-]{1,40}$/.test(text) ? text : undefined;
}

function verdictOf(code: number): Verdict {
  if (code === 2000) return 'sent';
  if (OPERATOR.has(code)) return 'channel not configured';
  if (BAD_REQUEST.has(code)) return 'number rejected';
  return 'retry';
}

/** The `code` of an iSMS answer or result, as a number or a numeric string; undefined when there is none to read. */
function readCode(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const code = (value as { code?: unknown }).code;
  const number = typeof code === 'number' ? code : typeof code === 'string' && code.trim() !== '' ? Number(code) : Number.NaN;
  return Number.isFinite(number) ? number : undefined;
}
