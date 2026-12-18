import { describe, expect, it, vi } from 'vitest';
import { Phone, personal } from '@makan/contracts';
import { ismsGateway } from '../isms.ts';
import { smsGatewayAdapter } from '../sms-gateway.ts';

/**
 * The iSMS vendor against a fake iSMS (an injected `fetch`): the request it
 * posts, how each answer code reads, the failover order across iSMS's hosts,
 * the per-call timeout, the numbers it takes, and that the password reaches
 * nothing but the request body. No real network call: the fake answers.
 */
const USERNAME = 'km-user';
const PASSWORD = 'pw-do-not-leak-7731';

/** `after`: the answer lands that many ms after the call, unless the call is aborted first. */
type Answer = Response | 'throw' | 'hang' | { readonly after: number; readonly answer: Response };

function fakeIsms(answer: (host: string, call: number) => Answer) {
  const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = [];
  const fetch = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const href = url instanceof Request ? url.url : url.toString();
    calls.push({ url: href, body: JSON.parse(init?.body as string) as Record<string, unknown>, headers: new Headers(init?.headers) });
    const answered = answer(new URL(href).host, calls.length);
    if (answered === 'throw') return Promise.reject(new TypeError('fetch failed'));
    if (answered instanceof Response) return Promise.resolve(answered);
    return new Promise((resolve, reject) => {
      const timer = answered === 'hang' ? undefined : setTimeout(() => {
        resolve(answered.answer);
      }, answered.after);
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new DOMException('aborted', 'TimeoutError'));
      });
    });
  };
  return { calls, fetch };
}

/** iSMS's answer: the top-level code and the one recipient's result. */
const answer = (code: number, resultCode: number = code) =>
  new Response(JSON.stringify({ code, results: [{ dstno: '60123456789', code: resultCode, sms_id: '1700000001' }] }), { status: 200, headers: { 'content-type': 'application/json' } });

const adapter = (fetch: typeof globalThis.fetch, timeoutMs = 1_000) =>
  smsGatewayAdapter({ template: (code) => `Your OTP code is ${code}.`, vendor: ismsGateway({ username: USERNAME, password: PASSWORD, fetch, timeoutMs }) });

const send = (fetch: typeof globalThis.fetch, phone = '+60123456789', timeoutMs?: number) =>
  adapter(fetch, timeoutMs).send({ to: personal(Phone).parse(phone), channel: 'sms', idempotencyKey: 'e1' });

describe('iSMS vendor', () => {
  it('posts one message as JSON to the first iSMS host and answers sent on code 2000', async () => {
    const isms = fakeIsms(() => answer(2000));
    const delivery = await send(isms.fetch);
    expect(delivery.status).toBe('sent');
    const code = delivery.status === 'sent' ? delivery.code : '';
    expect(isms.calls).toHaveLength(1);
    const [call] = isms.calls;
    expect(call?.url).toBe('https://www.isms.com.my/isms_send_json.php');
    expect(call?.headers.get('content-type')).toBe('application/json');
    expect(call?.body).toEqual({
      un: USERNAME,
      pwd: PASSWORD,
      type: '1',
      sendid: '',
      agreedterm: 'YES',
      messages: [{ dstno: '60123456789', msg: `Your OTP code is ${code}.` }],
    });
  });

  /** Codes from the iSMS API docs (sms-gateways-my.md, "Adapter mapping: iSMS"): each stops at the first host. */
  it.each([
    [-1001, 'channel not configured'], // authentication failed
    [-1002, 'channel not configured'], // account suspended
    [-1003, 'channel not configured'], // IP not whitelisted
    [-1004, 'channel not configured'], // insufficient credits
    [-1013, 'channel not configured'], // terms not agreed
    [-1009, 'channel not configured'], // filtered content: the template needs an operator
    [-1005, 'number rejected'], // bad request
    [-1006, 'number rejected'], // bad request
    [-1007, 'number rejected'], // bad request
    [-1008, 'number rejected'], // invalid number
    [-1010, 'number rejected'], // too many recipients
    [-1012, 'number rejected'], // bad request
    [-1014, 'number rejected'], // bad request
    [-1015, 'number rejected'], // bad request
  ] as const)('code %i is not delivered, %s, with no failover', async (code, reason) => {
    const isms = fakeIsms(() => answer(code));
    expect(await send(isms.fetch)).toEqual({ status: 'not delivered', reason });
    expect(isms.calls).toHaveLength(1);
  });

  it.each([
    ['+60123456789', '60123456789'],
    ['+601123456789', '601123456789'],
    ['+6591234567', '6591234567'],
  ])('sends %s as %s, with no +', async (phone, dstno) => {
    const isms = fakeIsms(() => answer(2000));
    expect((await send(isms.fetch, phone)).status).toBe('sent');
    expect(isms.calls[0]?.body['messages']).toEqual([expect.objectContaining({ dstno })]);
  });

  it.each(['+6281234567890', '+14155550100', '+44201234567', '+6012345', '+659123456', '+65912345678'])('rejects %s without calling iSMS: only Malaysian and Singaporean numbers', async (phone) => {
    const isms = fakeIsms(() => answer(2000));
    expect(await send(isms.fetch, phone)).toEqual({ status: 'not delivered', reason: 'number rejected' });
    expect(isms.calls).toHaveLength(0);
  });

  /** iSMS's documented order (https://www.isms.com.my/sms-api-documentation.php), ww2 last as its fallback. */
  const HOSTS = ['www.isms.com.my', 'ww3.isms.com.my', 'smtpapi.vocotext.com', 'smtpapi2.vocotext.com', 'ww2.isms.com.my'];

  it.each([
    ['code -1000 (unknown)', () => answer(-1000)],
    ['an HTTP 503', () => new Response('busy', { status: 503 })],
    ['an answer that is not JSON', () => new Response('<html>oops</html>', { status: 200 })],
    ['a network failure', () => 'throw' as const],
    ['no answer within the timeout', () => 'hang' as const],
  ])('%s moves to the next host; the second host sends', async (_name, failure: () => Answer) => {
    const isms = fakeIsms((host) => (host === HOSTS[0] ? failure() : answer(2000)));
    expect((await send(isms.fetch, '+60123456789', 20)).status).toBe('sent');
    expect(isms.calls.map((call) => new URL(call.url).host)).toEqual(HOSTS.slice(0, 2));
  });

  it('tries every iSMS host once, in order, on the same path, then is gateway down', async () => {
    const isms = fakeIsms(() => answer(-1000));
    expect(await send(isms.fetch)).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(isms.calls.map((call) => call.url)).toEqual(HOSTS.map((host) => `https://${host}/isms_send_json.php`));
  });

  it('every host hanging ends in gateway down within the per-call timeouts', async () => {
    const isms = fakeIsms(() => 'hang');
    const started = performance.now();
    expect(await send(isms.fetch, '+60123456789', 20)).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(isms.calls).toHaveLength(5);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  const capped = (fetch: typeof globalThis.fetch, timeoutMs: number, totalMs: number) =>
    smsGatewayAdapter({ template: (code) => `Your OTP code is ${code}.`, vendor: ismsGateway({ username: USERNAME, password: PASSWORD, fetch, timeoutMs, totalMs }) }).send({
      to: personal(Phone).parse('+60123456789'),
      channel: 'sms',
      idempotencyKey: 'e1',
    });

  it('the whole send stops at the total cap, even inside one host\'s timeout, and is gateway down', async () => {
    const isms = fakeIsms(() => 'hang');
    const started = performance.now();
    expect(await capped(isms.fetch, 5_000, 60)).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(isms.calls).toHaveLength(1);
  });

  it('no host is tried once the total cap is spent', async () => {
    const isms = fakeIsms(() => 'hang');
    expect(await capped(isms.fetch, 40, 100)).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(isms.calls.length).toBeLessThanOrEqual(3);
  });

  /** Runs one send on fake timers with the default timeouts; `at` holds when each host's call started, in ms from the send. */
  const onTheClock = async (answers: (host: string, call: number) => Answer, runFor: number) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const started = performance.now();
    const at: number[] = [];
    const aborted: number[] = [];
    const lines: string[] = [];
    const isms = fakeIsms(answers);
    const timed = (url: string | URL | Request, init?: RequestInit) => {
      at.push(Math.round(performance.now() - started));
      init?.signal?.addEventListener('abort', () => aborted.push(Math.round(performance.now() - started)));
      return isms.fetch(url, init);
    };
    try {
      const sending = smsGatewayAdapter({ template: (code) => `Your OTP code is ${code}.`, vendor: ismsGateway({ username: USERNAME, password: PASSWORD, fetch: timed, warn: (line) => lines.push(line) }) }).send({
        to: personal(Phone).parse('+60123456789'),
        channel: 'sms',
        idempotencyKey: 'e1',
      });
      await vi.advanceTimersByTimeAsync(runFor);
      return { delivery: await sending, calls: isms.calls, at, aborted, lines };
    } finally {
      vi.useRealTimers();
    }
  };

  it('by default each host gets 6 s and the whole send 15 s: hung hosts reach a third host, cut at 15 s', async () => {
    const run = await onTheClock(() => 'hang', 16_000);
    expect(run.delivery).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(run.calls.map((call) => new URL(call.url).host)).toEqual(HOSTS.slice(0, 3));
    expect(run.aborted).toEqual([6_000, 12_000, 15_000]);
  });

  it('a slow first host that answers in 5 s delivers on that host, with no second send', async () => {
    const run = await onTheClock(() => ({ after: 5_000, answer: answer(2000) }), 16_000);
    expect(run.delivery.status).toBe('sent');
    expect(run.calls.map((call) => new URL(call.url).host)).toEqual([HOSTS[0]]);
    expect(run.lines).toEqual([]);
  });

  it('a hung first host fails over at 6 s, and the second host delivers', async () => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? 'hang' : answer(2000)), 16_000);
    expect(run.delivery.status).toBe('sent');
    expect(run.at).toEqual([0, 6_000]);
  });

  it.each([
    ['an HTTP 502', () => new Response('bad gateway', { status: 502 })],
    ['a refused connection', () => 'throw' as const],
  ])('%s fails over at once, without waiting out the host timeout', async (_name, failure: () => Answer) => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? failure() : answer(2000)), 16_000);
    expect(run.delivery.status).toBe('sent');
    expect(run.at).toEqual([0, 0]);
  });

  it('after a first host times out, the second carries the identical message, so a duplicate SMS holds the same code', async () => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? 'hang' : answer(2000)), 16_000);
    const code = run.delivery.status === 'sent' ? run.delivery.code : 'none';
    expect(run.calls).toHaveLength(2);
    expect(run.calls[1]?.body).toEqual(run.calls[0]?.body);
    expect(run.calls[0]?.body['messages']).toEqual([{ dstno: '60123456789', msg: `Your OTP code is ${code}.` }]);
  });

  it('a send sent on a later host carries the same message as the first try', async () => {
    const isms = fakeIsms((_host, call) => (call < 3 ? 'throw' : answer(2000)));
    await send(isms.fetch);
    expect(new Set(isms.calls.map((call) => JSON.stringify(call.body))).size).toBe(1);
  });

  it('never throws and never carries the password, whatever iSMS or the network does', async () => {
    const leaky = (_url: string | URL | Request, init?: RequestInit) => Promise.reject(new Error(`request failed: ${init?.body as string}`));
    const failures: (typeof globalThis.fetch)[] = [leaky, fakeIsms(() => answer(-1001)).fetch, fakeIsms(() => new Response('{"code":-1000}', { status: 500 })).fetch, fakeIsms(() => 'hang').fetch];
    for (const fetch of failures) {
      const delivery = await send(fetch, '+60123456789', 20);
      expect(delivery.status).toBe('not delivered');
      expect(JSON.stringify(delivery)).not.toContain(PASSWORD);
    }
  });

  it('a recipient result other than 2000 under a top-level 2000 reads as that result', async () => {
    const isms = fakeIsms(() => answer(2000, -1008));
    expect(await send(isms.fetch)).toEqual({ status: 'not delivered', reason: 'number rejected' });
  });

  it.each([
    ['no results', { code: 2000 }],
    ['empty results', { code: 2000, results: [] }],
    ['a result with no code', { code: 2000, results: [{ dstno: '60123456789' }] }],
    ['a result that is not an object', { code: '2000', results: ['ok'] }],
    ['results that are not a list', { code: 2000, results: 'garbage' }],
    ['a result code that is not a number', { code: 2000, results: [{ code: 'n/a' }] }],
  ])('a top-level 2000 with %s sends exactly once: sent, and no second host is tried', async (_name, body) => {
    const isms = fakeIsms(() => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    expect((await send(isms.fetch)).status).toBe('sent');
    expect(isms.calls.map((call) => new URL(call.url).host)).toEqual([HOSTS[0]]);
  });

  const logged = async (answers: (host: string, call: number) => Answer) => {
    const lines: string[] = [];
    const isms = fakeIsms(answers);
    const delivery = await smsGatewayAdapter({ template: (code) => `Your OTP code is ${code}.`, vendor: ismsGateway({ username: USERNAME, password: PASSWORD, fetch: isms.fetch, warn: (line) => lines.push(line) }) }).send({
      to: personal(Phone).parse('+60123456789'),
      channel: 'sms',
      idempotencyKey: 'e1',
    });
    return { delivery, lines };
  };
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

  it('a top-level 2000 without a per-recipient code logs one line naming the case, the host and the trx id, with no phone, code or password', async () => {
    const { delivery, lines } = await logged((_host, call) => (call === 1 ? 'throw' : json({ code: 2000, results: [{ sms_id: '1700000042' }] })));
    expect(delivery.status).toBe('sent');
    expect(lines.map((line) => line.replace(/\d+ ms$/, 'N ms'))).toEqual([
      'one-time code: iSMS attempt failed, host www.isms.com.my, network, code none, N ms',
      'one-time code: iSMS 2000 without per-recipient code, host ww3.isms.com.my, trx 1700000042',
    ]);
    const code = delivery.status === 'sent' ? delivery.code : 'none';
    // The trx id is masked first: the random six-digit code can sit inside 1700000042 by chance.
    for (const secret of ['60123456789', code, PASSWORD]) expect(lines.join('\n').replace('1700000042', '<trx>')).not.toContain(secret);
  });

  it('the line says trx none when iSMS gave no id, and never copies an id that is not a plain token', async () => {
    expect((await logged(() => json({ code: 2000 }))).lines).toEqual(['one-time code: iSMS 2000 without per-recipient code, host www.isms.com.my, trx none']);
    expect((await logged(() => json({ code: 2000, results: [{ sms_id: '+60123456789 123456' }] }))).lines).toEqual(['one-time code: iSMS 2000 without per-recipient code, host www.isms.com.my, trx none']);
  });

  it('a confirmed send logs nothing', async () => {
    expect((await logged(() => answer(2000))).lines).toEqual([]);
  });

  /** The phone (as dialled and as iSMS takes it), the code, the message text and the credentials: none may reach a log line. */
  const secretsOf = (delivery: Awaited<ReturnType<typeof logged>>['delivery'], code = delivery.status === 'sent' ? delivery.code : '') =>
    ['+60123456789', '60123456789', ...(code === '' ? [] : [code, `Your OTP code is ${code}.`]), 'Your OTP code is', USERNAME, PASSWORD];

  it('a host that times out logs exactly one line: the host, timeout, no code, the ms it took', async () => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? 'hang' : answer(2000)), 16_000);
    expect(run.lines).toEqual(['one-time code: iSMS attempt failed, host www.isms.com.my, timeout, code none, 6000 ms']);
    for (const secret of secretsOf(run.delivery)) expect(run.lines.join('\n')).not.toContain(secret);
  });

  it('an HTTP 5xx logs exactly one line with its status', async () => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? new Response('{"code":-1000}', { status: 503 }) : answer(2000)), 16_000);
    expect(run.lines).toEqual(['one-time code: iSMS attempt failed, host www.isms.com.my, http 503, code none, 0 ms']);
    for (const secret of secretsOf(run.delivery)) expect(run.lines.join('\n')).not.toContain(secret);
  });

  it('an iSMS code the adapter does not know logs exactly one line with that code', async () => {
    const run = await onTheClock((host) => (host === HOSTS[0] ? { after: 1_234, answer: answer(-1000) } : answer(2000)), 16_000);
    expect(run.lines).toEqual(['one-time code: iSMS attempt failed, host www.isms.com.my, http 200, code -1000, 1234 ms']);
    for (const secret of secretsOf(run.delivery)) expect(run.lines.join('\n')).not.toContain(secret);
  });

  it('a network failure logs network; a recipient code under a top-level 2000 logs the recipient code', async () => {
    const run = await onTheClock((_host, call) => (call === 1 ? 'throw' : call === 2 ? answer(2000, -1999) : answer(2000)), 16_000);
    expect(run.lines).toEqual([
      'one-time code: iSMS attempt failed, host www.isms.com.my, network, code none, 0 ms',
      'one-time code: iSMS attempt failed, host ww3.isms.com.my, http 200, code -1999, 0 ms',
    ]);
  });

  it('an answer that ends the send unsent logs its line too, so an operator code shows which', async () => {
    const run = await onTheClock(() => answer(-1003), 16_000);
    expect(run.delivery).toEqual({ status: 'not delivered', reason: 'channel not configured' });
    expect(run.lines).toEqual(['one-time code: iSMS attempt failed, host www.isms.com.my, http 200, code -1003, 0 ms']);
  });

  it('every host down logs one line per host tried, and none carries the phone, the code, the text or a credential', async () => {
    const { delivery, lines } = await logged(() => new Response(`{"code":-1000,"echo":"+60123456789 ${PASSWORD}"}`, { status: 500 }));
    expect(delivery).toEqual({ status: 'not delivered', reason: 'gateway down' });
    expect(lines).toHaveLength(5);
    expect(lines.map((line) => line.replace(/\d+ ms$/, 'N ms'))).toEqual(HOSTS.map((host) => `one-time code: iSMS attempt failed, host ${host}, http 500, code none, N ms`));
    for (const secret of secretsOf(delivery)) expect(lines.join('\n')).not.toContain(secret);
  });

  it.each(['{"code":123456}', '{"code":"012345"}', '{"code":"001234"}', '{"code":2000,"results":[{"code":"012345"}]}'])(
    'a reply code longer than iSMS\'s four digits never reaches the line, so an echoed code or phone cannot: %s',
    async (reply) => {
      const run = await onTheClock((_host, call) => (call === 1 ? new Response(reply, { status: 200 }) : answer(2000)), 16_000);
      expect(run.lines).toEqual(['one-time code: iSMS attempt failed, host www.isms.com.my, http 200, code other, 0 ms']);
    },
  );
});
