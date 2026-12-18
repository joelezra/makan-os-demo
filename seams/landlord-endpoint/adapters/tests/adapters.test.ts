import { describe, expect, it } from 'vitest';
import type { LANDLORD_ENDPOINT_SCENARIOS } from '../../port/index.ts';
import { landlordEndpointContract, tangentDays } from '../../port/tests/contract.ts';
import { adapters } from '../index.ts';
import { TANGENT_MOST_BYTES, tangentAdapter, type TangentLogin } from '../tangent.ts';

/** Made-up logins: no test, fixture or line of code holds a real one (they live in TANGENT_LOGINS only). */
const MACHINE = '50100023';
const LOGIN: TangentLogin = { username: 'fake-user', password: 'fake-pass' };
const API = new URL('https://tangent.example/posmy/v1/api');

type Scenario = (typeof LANDLORD_ENDPOINT_SCENARIOS)[number];
type Answer = { readonly status: 'accepted'; readonly message: string } | { readonly status: 'rejected'; readonly code: string; readonly message: string };

/**
 * The part of Tangent's own rules the contract reaches (the emulator holds them
 * all): a `YYYYMMDD` date, 24 rows for every date, a row's machine id the login's; a body it
 * takes replaces the rows it holds per date and hour.
 */
function fakeLandlord() {
  let scenario: 'accepted' | 'rejected' | 'double-accepted' = 'accepted';
  const held = new Map<string, Readonly<Record<string, string>>>();
  return {
    arm: (armed: typeof scenario) => {
      scenario = armed;
    },
    heldDay: (machineId: string, date: string) => [...held.entries()].filter(([key]) => key.startsWith(`${machineId}:${date}:`)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, row]) => row),
    take(machineId: string, body: string): Answer {
      if (scenario === 'rejected') return { status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'Error in Tangent API.' };
      const rows = (JSON.parse(body) as { sales: { sale: Record<string, string> }[] }).sales.map((entry) => entry.sale);
      const badDate = rows.findIndex((row) => !/^\d{8}$/.test(row['date'] ?? ''));
      if (badDate >= 0) return { status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: `Invalid date pattern. Date is not matched ${rows[badDate]?.['date'] ?? ''}. Array No: ${String(badDate + 1)}` };
      if (rows.some((row) => row['machineid'] !== machineId)) return { status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'The access Machine ID not tally with the sales data Machine ID' };
      const dates = new Set(rows.map((row) => row['date']));
      if ([...dates].some((date) => rows.filter((row) => row['date'] === date).length !== 24)) return { status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'Every day should have 24 Records. Hour 00 to 23' };
      for (const row of rows) held.set(`${machineId}:${row['date'] ?? ''}:${row['hour'] ?? ''}`, row);
      return { status: 'accepted', message: `total sales records received: ${String(rows.length)}. total sales records created in Tangent :${String(rows.length)} .` };
    },
  };
}

/**
 * Tangent's server, faked over `fetch`: its token endpoint checks the form
 * login, and SalesHourly hands the body to fakeLandlord under the machine id
 * of the token's login, answering as Tangent does, HTTP 200 with
 * `"status":"error"` for a refusal. Every call is recorded.
 */
function fakeTangent(options: { readonly expiresIn?: number } = {}) {
  const landlord = fakeLandlord();
  let scenario: Scenario = 'accepted';
  let issued = 0;
  const tokens = new Map<string, string>();
  const calls: { readonly path: string; readonly headers: Headers; readonly body: string }[] = [];
  const reply = (json: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(json), { status }));
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push({ path: url.pathname, headers: new Headers(init?.headers), body });
    if (scenario === 'unreachable') return Promise.reject(new TypeError('fetch failed'));
    if (scenario === 'timed-out') return Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    if (url.pathname === '/posmy/v1/api/token') {
      const form = new URLSearchParams(body);
      if (scenario === 'login-refused' || form.get('grant_type') !== 'password' || form.get('username') !== LOGIN.username || form.get('password') !== LOGIN.password) {
        return reply({ error: 'invalid_grant', error_description: 'The user name or password is incorrect.' }, 400);
      }
      issued += 1;
      const token = `token-${String(issued)}`;
      tokens.set(token, MACHINE);
      return reply({ access_token: token, token_type: 'bearer', expires_in: options.expiresIn ?? 2999 });
    }
    if (url.pathname === '/posmy/v1/api/SalesHourly') {
      const machineId = tokens.get((new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /, ''));
      if (machineId === undefined) return reply({ status: 'error', errors: [{ status_code: 'TANGENT_GENERIC_EXCEPTION', message: 'ERROR: Invalid Token' }] });
      const answer = landlord.take(machineId, body);
      if (scenario === 'double-accepted') landlord.take(machineId, body);
      return answer.status === 'accepted' ? reply({ status: 'success', message: answer.message }) : reply({ status: 'error', errors: [{ status_code: answer.code, message: answer.message }] });
    }
    return reply({ message: 'not found' }, 404);
  };
  return {
    fetch,
    calls,
    landlord,
    arm(armed: Scenario) {
      scenario = armed;
      // A login the mall withdrew: the tokens it gave stop working too.
      if (armed === 'login-refused') tokens.clear();
      landlord.arm(armed === 'rejected' || armed === 'double-accepted' ? armed : 'accepted');
    },
    forgetTokens: () => {
      tokens.clear();
    },
  };
}

const transmission = (body: string, machineId = MACHINE) => ({ protocol: 'tangent' as const, machineId, contentType: 'application/json', body, idempotencyKey: 't1' });

landlordEndpointContract('the Tangent adapter', () => {
  const tangent = fakeTangent();
  const logins = new Map([[MACHINE, LOGIN]]);
  return {
    adapter: tangentAdapter({ url: API, logins, fetch: tangent.fetch }),
    machineId: MACHINE,
    arm: (scenario) => {
      if (scenario === 'not-configured') logins.delete(MACHINE);
      else tangent.arm(scenario);
    },
    held: (machineId, date) => tangent.landlord.heldDay(machineId, date),
  };
});

describe('landlord endpoint adapters: settings', () => {
  it('live needs the API root and the logins; off needs nothing and is the default outside local and test', async () => {
    expect(adapters.real['live']?.fromEnv({})).toEqual({ ok: false, problems: ['needs TANGENT_URL, TANGENT_LOGINS'] });
    expect(adapters.real['live']?.fromEnv({ TANGENT_URL: API.toString(), TANGENT_LOGINS: JSON.stringify({ [MACHINE]: LOGIN }) })).toMatchObject({ ok: true });
    const off = adapters.real['off']?.fromEnv({});
    expect(adapters.outsideDev).toBe('off');
    expect(off?.ok === true ? await off.adapter.transmit(transmission('{}')) : undefined).toEqual({ status: 'not transmitted', why: 'not configured' });
  });

  it('says what is wrong with the logins without repeating them', () => {
    const broken = adapters.real['live']?.fromEnv({ TANGENT_URL: API.toString(), TANGENT_LOGINS: `{"${MACHINE}":{"username":"fake-user","password":"fake-pass"` });
    expect(broken).toEqual({ ok: false, problems: ['TANGENT_LOGINS must be a JSON object of machine id to { username, password }'] });
    const plain = adapters.real['live']?.fromEnv({ TANGENT_URL: 'http://tangent.example/api', TANGENT_LOGINS: '{}' });
    expect(plain?.ok).toBe(false);
    expect(JSON.stringify(plain)).not.toContain('fake-pass');
  });
});

describe('the Tangent adapter', () => {
  it('logs in with the form Tangent documents, then posts the bytes as given with the bearer token', async () => {
    const tangent = fakeTangent();
    const body = tangentDays(MACHINE, ['20261202']);
    await tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch: tangent.fetch }).transmit(transmission(body));
    const [token, sales] = tangent.calls;
    expect(token?.path).toBe('/posmy/v1/api/token');
    expect(token?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(new URLSearchParams(token?.body))).toEqual({ grant_type: 'password', username: 'fake-user', password: 'fake-pass' });
    expect(sales?.path).toBe('/posmy/v1/api/SalesHourly');
    expect(sales?.headers.get('authorization')).toBe('Bearer token-1');
    expect(sales?.body).toBe(body);
  });

  it('keeps a token until shortly before it expires, and logs in again after', async () => {
    let now = 0;
    const tangent = fakeTangent({ expiresIn: 120 });
    const adapter = tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch: tangent.fetch, now: () => now });
    const body = tangentDays(MACHINE, ['20261202']);
    await adapter.transmit(transmission(body));
    await adapter.transmit(transmission(body));
    expect(tangent.calls.filter((call) => call.path.endsWith('/token'))).toHaveLength(1);
    now = 61_000;
    await adapter.transmit(transmission(body));
    expect(tangent.calls.filter((call) => call.path.endsWith('/token'))).toHaveLength(2);
  });

  it('logs in again once when Tangent says the token is invalid', async () => {
    const tangent = fakeTangent();
    const adapter = tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch: tangent.fetch });
    const body = tangentDays(MACHINE, ['20261202']);
    await adapter.transmit(transmission(body));
    tangent.forgetTokens();
    expect(await adapter.transmit(transmission(body))).toMatchObject({ status: 'accepted', received: 24 });
    expect(tangent.calls.map((call) => call.path.split('/').at(-1))).toEqual(['token', 'SalesHourly', 'SalesHourly', 'token', 'SalesHourly']);
  });

  it('reads the body and never the status code', async () => {
    const answers = [
      { status: 500, json: { status: 'success', message: 'total sales records received: 24. total sales records created in Tangent :24 .' } },
      { status: 200, json: { status: 'error', errors: [{ status_code: ' TANGENT_GENERIC_EXCEPTION', message: 'ERROR: GTO pattern not matched' }] } },
      { status: 200, json: { status: 'success', message: 'total sales records received: 24. total sales records created in Tangent :23 .' } },
      { status: 200, json: { status: 'success', message: 'total sales records received: 25. total sales records created in Tangent :25 .' } },
      { status: 200, json: { status: 'success', message: 'saved' } },
    ];
    let call = 0;
    const fetch = (input: string | URL | Request): Promise<Response> => {
      const path = new URL(input instanceof Request ? input.url : input.toString()).pathname;
      if (path.endsWith('/token')) return Promise.resolve(new Response(JSON.stringify({ access_token: 'tok', expires_in: 2999 })));
      const answer = answers[call++];
      return Promise.resolve(new Response(JSON.stringify(answer?.json), { status: answer?.status ?? 200 }));
    };
    const adapter = tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch });
    const body = tangentDays(MACHINE, ['20261202']);
    expect(await adapter.transmit(transmission(body))).toMatchObject({ status: 'accepted', received: 24, stored: 24 });
    expect(await adapter.transmit(transmission(body))).toEqual({ status: 'rejected', code: 'TANGENT_GENERIC_EXCEPTION', message: 'ERROR: GTO pattern not matched' });
    expect(await adapter.transmit(transmission(body))).toMatchObject({ status: 'rejected', code: null, message: 'Tangent answered success but it received 24 and stored 23, of 24 rows sent: total sales records received: 24. total sales records created in Tangent :23 .' });
    expect(await adapter.transmit(transmission(body))).toMatchObject({ status: 'rejected', code: null, message: 'Tangent answered success but it received 25 and stored 25, of 24 rows sent: total sales records received: 25. total sales records created in Tangent :25 .' });
    expect(await adapter.transmit(transmission(body))).toMatchObject({ status: 'rejected', code: null, message: 'Tangent answered success but its counts could not be read, of 24 rows sent: saved' });
  });

  it('an answer that is not JSON is not transmitted, so the feed tries again', async () => {
    const fetch = (input: string | URL | Request): Promise<Response> => {
      const path = new URL(input instanceof Request ? input.url : input.toString()).pathname;
      return Promise.resolve(path.endsWith('/token') ? new Response(JSON.stringify({ access_token: 'tok', expires_in: 2999 })) : new Response('<html>502 Bad Gateway</html>', { status: 502 }));
    };
    expect(await tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch }).transmit(transmission(tangentDays(MACHINE, ['20261202'])))).toEqual({ status: 'not transmitted', why: 'unreachable' });
  });

  it("refuses a body over Tangent's 128 KB before sending anything", async () => {
    const tangent = fakeTangent();
    const answer = await tangentAdapter({ url: API, logins: new Map([[MACHINE, LOGIN]]), fetch: tangent.fetch }).transmit(transmission('x'.repeat(TANGENT_MOST_BYTES + 1)));
    expect(answer).toMatchObject({ status: 'rejected', code: null });
    expect(tangent.calls).toEqual([]);
  });
});
