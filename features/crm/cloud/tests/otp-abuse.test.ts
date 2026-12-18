import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, OutletId, cliName, type RateLimit } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { BindStation, SetBrand, SetOutlet, feature as organisation } from '../../../organisation/domain/index.ts';
import { feature as crm } from '../../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const TOKEN = 'dev-token-0123456789abcdef';
const staff = { authorization: `Bearer ${TOKEN}` };
const VICTIM = '+60123456789';
const PASS = 'pass-identity-otp-abuse-0000000000000';
const phoneOf = (n: number) => `+6012345${String(1000 + n)}`;

let cloud: Cloud;
let now = Date.parse('2026-10-19T02:00:00.000Z');
const later = (seconds: number) => {
  now += seconds * 1000;
};
const START_ROUTE = `${crm.name}/${cliName('start sign-up')}`;
const boot = async (limit?: RateLimit) => {
  now = Date.parse('2026-10-19T02:00:00.000Z');
  return buildCloud({ identityKeySecret: new TextEncoder().encode('crm-otp-abuse-secret'), staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId }, trustProxyHops: 1, clock: () => Instant.parse(new Date(now).toISOString()), ...(limit !== undefined && { rateLimits: { [START_ROUTE]: limit } }) });
};
const reboot = async (limit: RateLimit) => {
  await cloud.close();
  cloud = await boot(limit);
};
beforeEach(async () => {
  cloud = await boot();
});
afterEach(async () => {
  await cloud.close();
});

interface Answer {
  readonly status: number;
  readonly body: { readonly ok: boolean; readonly result: { readonly outcome: string; readonly refusal?: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] } };
}
const command = async (name: string, body: unknown, from: string, headers: Record<string, string> = {}): Promise<Answer> => {
  const response = await cloud.app.request(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': from, ...headers } });
  return { status: response.status, body: (await response.json()) as Answer['body'] };
};
const start = (phone: string, from = '198.51.100.7', headers: Record<string, string> = {}) => command('start-sign-up', { phone, source: 'poster-a' }, from, headers);
const challengeOf = (answer: Answer) => answer.body.result.events?.[0]?.payload['challengeId'];
const verify = (challengeId: unknown, code: string) => command('verify-sign-up-code', { challengeId, code, pass: PASS }, '203.0.113.66');
const deliver = () => cloud.dispatcher.runOnce(groupId);
const staffCommand = async (feature: string, kind: string, body: unknown) => {
  const response = await cloud.app.request(`/api/g/${groupId}/${feature}/${cliName(kind)}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.1', ...staff } });
  return (await response.json()) as Answer['body'];
};
const STATION_TOKEN = 'otp-abuse-station-token-000000000000';
async function bindStation(): Promise<void> {
  const brand = await staffCommand(organisation.name, SetBrand.kind, { name: 'Kampong Mala' });
  const brandId = brand.result.events?.[0]?.payload['brandId'];
  const outlet = await staffCommand(organisation.name, SetOutlet.kind, { brandId, name: 'TRX', reportingHour: 4 });
  const outletId = outlet.result.events?.[0]?.payload['outletId'];
  const bound = await staffCommand(organisation.name, BindStation.kind, { stationId: 'trx-voucher', outletId, name: 'Voucher station', role: 'voucher', token: STATION_TOKEN });
  expect(bound.ok).toBe(true);
}

describe('one-time code abuse over HTTP', () => {
  it('one address walking many phones is turned away past 30 code requests an hour; another address keeps its own count', async () => {
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n))).status).toBe(200);
    later(30 * 60);
    const limited = await start(phoneOf(30));
    expect(limited.status).toBe(429);
    expect(limited.body.result).toMatchObject({ outcome: 'rate limited' });
    expect((await start(phoneOf(31), '198.51.100.8')).status).toBe(200);
  });

  it('one IPv6 /64 is one address: rotating its low 64 bits does not escape the limit; the next /64 is another address', async () => {
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n), `2001:db8:1:2::${(n + 1).toString(16)}`)).status).toBe(200);
    expect((await start(phoneOf(30), '2001:db8:1:2:ffff:ffff:ffff:fffe')).status).toBe(429);
    expect((await start(phoneOf(31), '2001:db8:1:3::1')).status).toBe(200);
  });

  it('staff signing guests up at the counter are counted on their own session, not on the venue address the guests share', async () => {
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n), '198.51.100.40')).status).toBe(200);
    expect((await start(phoneOf(30), '198.51.100.40')).status).toBe(429);
    expect((await start(phoneOf(31), '198.51.100.40', staff)).status).toBe(200);
  });

  it("requests queued before their sends cannot overshoot the day's budget: a code is counted when it is asked for", async () => {
    const settings = { channel: 'sms', codeTtlMinutes: DEFAULT_CRM_SETTINGS.codeTtlMinutes, maxAttempts: DEFAULT_CRM_SETTINGS.maxAttempts, noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, maxCodesPerDay: 2 };
    expect((await command('change-crm-settings', { settings }, '198.51.100.1', staff)).status).toBe(200);
    expect((await start(phoneOf(1), '198.51.100.11')).status).toBe(200);
    expect((await start(phoneOf(2), '198.51.100.12')).status).toBe(200);
    const third = await start(phoneOf(3), '198.51.100.13');
    expect(third.body.result).toMatchObject({ outcome: 'refused', refusal: 'code budget spent' });
    await deliver();
    const budget = await cloud.app.request(`/api/g/${groupId}/crm/show/code-budget`, { headers: { ...staff, 'x-forwarded-for': '198.51.100.1' } });
    expect(((await budget.json()) as Answer['body']).result.rows).toMatchObject([{ codes: 2, budget: 2 }]);
  });

  it("a stranger asking again for a phone does not void the code it is waiting for: the code works until the new one arrives", async () => {
    const challengeId = challengeOf(await start(VICTIM));
    await deliver();
    later(31);
    expect((await start(VICTIM, '203.0.113.99')).status).toBe(200);
    expect((await verify(challengeId, '123456')).body.result.events?.map((e) => e.kind)).toEqual(['sign-up code verified']);
  });

  it('wrong guesses are counted per phone for the day: asking for a new code does not reset them, and past five the phone is locked until the next day', async () => {
    const challengeId = challengeOf(await start(VICTIM));
    await deliver();
    for (let n = 1; n <= 4; n++) expect((await verify(challengeId, '000000')).body.result.events).toMatchObject([{ kind: 'sign-up code rejected', payload: { attempt: n } }]);
    later(31);
    expect((await start(VICTIM, '203.0.113.99')).status).toBe(200);
    await deliver();
    expect((await verify(challengeId, '000000')).body.result.events).toMatchObject([{ kind: 'sign-up code rejected', payload: { attempt: 5 } }]);
    expect((await verify(challengeId, '123456')).body.result).toMatchObject({ outcome: 'refused', refusal: 'too many attempts' });
    later(31);
    expect((await start(VICTIM, '203.0.113.98')).body.result).toMatchObject({ outcome: 'refused', refusal: 'too many codes' });
  });

  it('one address asking 30 an hour all day is stopped at 300 a day', async () => {
    for (let hour = 0; hour < 10; hour++) {
      for (let n = 0; n < 30; n++) expect((await start(phoneOf(hour * 30 + n))).status).toBe(200);
      later(61 * 60);
    }
    expect((await start(phoneOf(300))).status).toBe(429);
    expect((await start(phoneOf(301), '198.51.100.8')).status).toBe(200);
  }, 60_000);

  it('one IPv6 /48 rotating its /64s is stopped at ten times the address limit; the next /48 keeps its own count', async () => {
    await reboot({ max: 2, windowMs: 60 * 60_000 });
    for (let n = 0; n < 20; n++) expect((await start(phoneOf(n), `2001:db8:7:${(n + 1).toString(16)}::1`)).status).toBe(200);
    expect((await start(phoneOf(20), '2001:db8:7:ff::1')).status).toBe(429);
    expect((await start(phoneOf(21), '2001:db8:8:1::1')).status).toBe(200);
  });

  it('one IPv6 /48 rotating its /64s is stopped at ten times the daily cap, hours apart; the next /48 keeps its own count', async () => {
    await reboot({ max: 2, windowMs: 60 * 60_000, perDay: 3 });
    for (let n = 0; n < 20; n++) expect((await start(phoneOf(n), `2001:db8:7:${(n + 1).toString(16)}::1`)).status).toBe(200);
    later(61 * 60);
    for (let n = 20; n < 30; n++) expect((await start(phoneOf(n), `2001:db8:7:${(n + 1).toString(16)}::1`)).status).toBe(200);
    later(61 * 60);
    expect((await start(phoneOf(30), '2001:db8:7:ff::1')).status).toBe(429);
    expect((await start(phoneOf(31), '2001:db8:8:1::1')).status).toBe(200);
  });

  it('one address is stopped at its daily cap, hours apart, and the next day it may ask again', async () => {
    await reboot({ max: 2, windowMs: 60 * 60_000, perDay: 3 });
    expect((await start(phoneOf(1))).status).toBe(200);
    expect((await start(phoneOf(2))).status).toBe(200);
    later(61 * 60);
    expect((await start(phoneOf(3))).status).toBe(200);
    later(61 * 60);
    const capped = await start(phoneOf(4));
    expect(capped.status).toBe(429);
    later(22 * 60 * 60);
    expect((await start(phoneOf(5))).status).toBe(200);
  });

  it('staff at the counter are capped too: at ten times the address limit', async () => {
    await reboot({ max: 2, windowMs: 60 * 60_000 });
    for (let n = 0; n < 20; n++) expect((await start(phoneOf(n), `198.51.100.${String(n + 1)}`, staff)).status).toBe(200);
    expect((await start(phoneOf(20), '198.51.100.99', staff)).status).toBe(429);
  });

  it('staff signed in with a session cookie are counted on their session, like the CLI token', async () => {
    const manager = await signedIn(cloud, { email: 'counter@example.com', password: 'counter-password-0001', groupId, role: 'owner', by: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } });
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n), '198.51.100.41')).status).toBe(200);
    expect((await start(phoneOf(30), '198.51.100.41')).status).toBe(429);
    expect((await start(phoneOf(31), '198.51.100.41', manager.headers)).status).toBe(200);
  });

  it('a staff cookie that holds no session is counted on the address', async () => {
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n), '198.51.100.43')).status).toBe(200);
    expect((await start(phoneOf(30), '198.51.100.43', { cookie: 'makan_staff=junk' })).status).toBe(429);
  });

  it('a bound station is counted on its own identity, not on its address; a Station header no station holds is counted on the address', async () => {
    await bindStation();
    for (let n = 0; n < 30; n++) expect((await start(phoneOf(n), '198.51.100.42')).status).toBe(200);
    expect((await start(phoneOf(30), '198.51.100.42', { station: 'no-such-station-token-0000000000000' })).status).toBe(429);
    expect(await start(phoneOf(31), '198.51.100.42', { station: STATION_TOKEN })).toMatchObject({ status: 403, body: { result: { outcome: 'not allowed', actorKind: 'device' } } });
  });

  it('a phone locked for its wrong guesses asks for a code again on the next market day, and the page is told why it waits', async () => {
    const challengeId = challengeOf(await start(VICTIM));
    await deliver();
    for (let n = 1; n <= 5; n++) await verify(challengeId, '000000');
    later(31);
    expect((await start(VICTIM, '203.0.113.97')).body.result).toMatchObject({ outcome: 'refused', refusal: 'too many codes', detail: { wrongCodes: true } });
    now = Date.parse('2026-10-19T16:00:30.000Z');
    expect((await start(VICTIM, '203.0.113.96')).status).toBe(200);
  });

  it('an outlet manager unlocks a phone locked by wrong guesses from the command centre, recorded under their name and time; the public page cannot', async () => {
    const challengeId = challengeOf(await start(VICTIM));
    await deliver();
    for (let n = 1; n <= 5; n++) await verify(challengeId, '000000');
    later(31);
    expect((await start(VICTIM, '203.0.113.95')).body.result).toMatchObject({ outcome: 'refused', refusal: 'too many codes', detail: { wrongCodes: true } });
    expect((await command('unlock-sign-up-phone', { phone: VICTIM }, '203.0.113.95')).body.result).toMatchObject({ outcome: 'not allowed' });

    const brand = await staffCommand(organisation.name, SetBrand.kind, { name: 'Kampong Mala' });
    const outlet = await staffCommand(organisation.name, SetOutlet.kind, { brandId: brand.result.events?.[0]?.payload['brandId'], name: 'TRX', reportingHour: 4 });
    const outletId = OutletId.parse(outlet.result.events?.[0]?.payload['outletId']);
    const manager = await signedIn(cloud, { email: 'trx-manager@example.com', password: 'trx-manager-password-01', groupId, role: 'outlet-manager', outletIds: [outletId], by: { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' } });
    later(60);
    const unlocked = await command('unlock-sign-up-phone', { phone: VICTIM }, '198.51.100.44', manager.headers);
    expect(unlocked.body.result).toMatchObject({ outcome: 'accepted', events: [{ kind: 'sign-up phone unlocked', payload: { challengeId }, actor: { kind: 'staff', staffId: manager.staffId }, eventTime: new Date(now).toISOString() }] });

    expect((await start(VICTIM, '203.0.113.94')).status).toBe(200);
    await deliver();
    expect((await verify(challengeId, '123456')).body.result.events).toMatchObject([{ kind: 'sign-up code verified' }]);
    expect((await command('unlock-sign-up-phone', { phone: VICTIM }, '198.51.100.44', manager.headers)).body.result).toMatchObject({ outcome: 'refused', refusal: 'phone not locked' });
  });

  it('a phone gets at most three codes an hour', async () => {
    for (let n = 0; n < 3; n++) {
      expect((await start(VICTIM, `198.51.100.${String(50 + n)}`)).status).toBe(200);
      await deliver();
      later(31);
    }
    expect((await start(VICTIM, '198.51.100.60')).body.result).toMatchObject({ outcome: 'refused', refusal: 'too many codes' });
  });
});
