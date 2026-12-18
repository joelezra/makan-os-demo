import type { LandlordEndpointAdapter, Transmission, TransmissionAnswer } from '../port/index.ts';

/**
 * Tangent's SalesHourly API (v2.6, the TRX mall's): a bearer token from
 * `POST {url}/token` (form-encoded `grant_type=password`, one login per
 * machine id), then `POST {url}/SalesHourly` with the body as rendered.
 *
 * Tangent answers its errors with HTTP 200 and `"status":"error"` (probed on
 * staging 2026-12-03), so the adapter reads the body and never the status
 * code: `accepted` only when the body says `success` and both counts it
 * reports equal the rows sent; anything else Tangent said is `rejected` with
 * its words. An answer that is not JSON (a proxy's error page) or no answer is
 * `not transmitted`, which the feed retries.
 *
 * The logins are settings (TANGENT_LOGINS), never in code, an event, a record
 * or a log line. A token is kept until shortly before Tangent's `expires_in`,
 * and fetched again once when Tangent says it is invalid.
 */
export interface TangentLogin {
  readonly username: string;
  readonly password: string;
}

export interface TangentConfig {
  /** Tangent's API root, `https://.../posmy/v1/api`: staging and production differ. */
  readonly url: URL;
  /** One login per machine id. */
  readonly logins: ReadonlyMap<string, TangentLogin>;
  readonly timeoutMs?: number;
  /** Injected in tests; the global `fetch` otherwise. */
  readonly fetch?: typeof fetch;
  /** Injected in tests; `Date.now` otherwise. */
  readonly now?: () => number;
}

/** Tangent's limit on one request. */
export const TANGENT_MOST_BYTES = 128 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
/** A token is fetched again this long before Tangent says it expires. */
const TOKEN_MARGIN_MS = 60_000;

type Answered = { readonly json: unknown } | { readonly failed: 'unreachable' | 'timed out' };

export function tangentAdapter(config: TangentConfig): LandlordEndpointAdapter {
  const send = config.fetch ?? fetch;
  const now = config.now ?? Date.now;
  const tokens = new Map<string, { readonly token: string; readonly until: number }>();
  const endpoint = (path: string): URL => new URL(`${config.url.pathname.replace(/\/$/, '')}/${path}`, config.url);

  async function post(url: URL, headers: Readonly<Record<string, string>>, body: string): Promise<Answered> {
    let response: Response;
    try {
      response = await send(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS) });
    } catch (thrown) {
      return { failed: thrown instanceof DOMException && (thrown.name === 'TimeoutError' || thrown.name === 'AbortError') ? 'timed out' : 'unreachable' };
    }
    const text = await response.text().catch(() => '');
    try {
      return { json: JSON.parse(text) as unknown };
    } catch {
      return { failed: 'unreachable' };
    }
  }

  async function tokenFor(machineId: string, login: TangentLogin, fresh: boolean): Promise<string | TransmissionAnswer> {
    const kept = tokens.get(machineId);
    if (!fresh && kept !== undefined && kept.until > now()) return kept.token;
    tokens.delete(machineId);
    const form = new URLSearchParams({ grant_type: 'password', username: login.username, password: login.password }).toString();
    const answered = await post(endpoint('token'), { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, form);
    if ('failed' in answered) return { status: 'not transmitted', why: answered.failed };
    const { access_token: token, expires_in: expiresIn } = (answered.json ?? {}) as { access_token?: unknown; expires_in?: unknown };
    if (typeof token !== 'string' || token === '') return { status: 'not transmitted', why: 'login refused' };
    const seconds = typeof expiresIn === 'number' && expiresIn > 0 ? expiresIn : 0;
    tokens.set(machineId, { token, until: now() + seconds * 1000 - TOKEN_MARGIN_MS });
    return token;
  }

  async function postSales(transmission: Transmission, token: string): Promise<Answered> {
    return post(endpoint('SalesHourly'), { 'content-type': transmission.contentType, accept: 'application/json', authorization: `Bearer ${token}` }, transmission.body);
  }

  return {
    async transmit(transmission) {
      const login = config.logins.get(transmission.machineId);
      if (login === undefined) return { status: 'not transmitted', why: 'not configured' };
      if (new TextEncoder().encode(transmission.body).length > TANGENT_MOST_BYTES) return { status: 'rejected', code: null, message: `the body is over Tangent's ${String(TANGENT_MOST_BYTES / 1024)} KB limit; nothing was sent` };
      const rows = rowsOf(transmission.body);
      let token = await tokenFor(transmission.machineId, login, false);
      if (typeof token !== 'string') return token;
      let answered = await postSales(transmission, token);
      if ('json' in answered && saysInvalidToken(answered.json)) {
        token = await tokenFor(transmission.machineId, login, true);
        if (typeof token !== 'string') return token;
        answered = await postSales(transmission, token);
      }
      if ('failed' in answered) return { status: 'not transmitted', why: answered.failed };
      return answerOf(answered.json, rows);
    },
  };
}

/** How many rows the body carries, to hold Tangent's counts to. */
function rowsOf(body: string): number {
  try {
    const sales = (JSON.parse(body) as { sales?: unknown }).sales;
    return Array.isArray(sales) ? sales.length : 0;
  } catch {
    return 0;
  }
}

function saysInvalidToken(json: unknown): boolean {
  const { status, errors } = (json ?? {}) as { status?: unknown; errors?: unknown };
  return status === 'error' && Array.isArray(errors) && errors.some((e) => {
    const message = (e as { message?: unknown } | null)?.message;
    return typeof message === 'string' && /invalid token/i.test(message);
  });
}

/**
 * Tangent's answer read from its body: `success` with "received: N ...
 * created in Tangent :M" is accepted only when N and M both equal the rows
 * sent; an error is rejected with its first code and every message it gave.
 */
function answerOf(json: unknown, rows: number): TransmissionAnswer {
  const { status, message, errors } = (json ?? {}) as { status?: unknown; message?: unknown; errors?: unknown };
  if (status === 'success' && typeof message === 'string') {
    const received = /received\s*:\s*(\d+)/i.exec(message)?.[1];
    const stored = /created in Tangent\s*:\s*(\d+)/i.exec(message)?.[1];
    if (received !== undefined && stored !== undefined && Number(received) === rows && Number(stored) === rows) return { status: 'accepted', message, received: Number(received), stored: Number(stored) };
    const counted = received === undefined || stored === undefined ? 'its counts could not be read' : `it received ${received} and stored ${stored}`;
    return { status: 'rejected', code: null, message: `Tangent answered success but ${counted}, of ${String(rows)} rows sent: ${message}` };
  }
  const listed = Array.isArray(errors) ? (errors as readonly ({ status_code?: unknown; message?: unknown } | null)[]) : [];
  const code = listed.map((e) => e?.status_code).find((c): c is string => typeof c === 'string');
  const messages = listed.map((e) => e?.message).filter((m): m is string => typeof m === 'string');
  const said = messages.length > 0 ? messages.join('; ') : typeof message === 'string' ? message : 'Tangent answered without a status it documents';
  return { status: 'rejected', code: code?.trim() ?? null, message: said };
}
