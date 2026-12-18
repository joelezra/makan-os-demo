import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ORGANISATION } from '../../../organisation/domain/values.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000006');
const TOKEN = 'voucher-revoke-race-test-token-000000';
const KIOSK = 'trx-kiosk-1-race-token-0000000000000';
const staff = { authorization: `Bearer ${TOKEN}` };
const kiosk = { station: KIOSK };
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const profile = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'en' } as const;
const ROUNDS = 16;
const STAGGERS_MS = 4;
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const SAME_INSTANT = Instant.parse('2026-11-18T12:00:00+08:00');

interface Result {
  readonly outcome: string;
  readonly refusal?: string;
  readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[];
  readonly rows?: readonly Record<string, unknown>[];
}

let cloud: Cloud;

const send = async (name: string, body: unknown, headers: Record<string, string>): Promise<Result> => {
  const response = await cloud.app.request(`/api/g/${groupId}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  return ((await response.json()) as { readonly result: Result }).result;
};
const accepted = async (name: string, body: unknown, headers: Record<string, string>): Promise<Result> => {
  const result = await send(name, body, headers);
  if (result.outcome !== 'accepted') throw new Error(`${name}: ${JSON.stringify(result)}`);
  return result;
};
const payloadOf = (result: Result, field: string) => String(result.events?.[0]?.payload[field]);
const show = async (projection: string, query: string): Promise<readonly Record<string, unknown>[]> => {
  const response = await cloud.app.request(`/api/g/${groupId}/crm/show/${projection}?${query}`, { headers: staff });
  return ((await response.json()) as { readonly result: Result }).result.rows ?? [];
};

const passOf = (round: number) => `pass-revoke-race-member-${String(round).padStart(4, '0')}-0000000000`;
const phoneOf = (round: number) => `+60123450${String(round).padStart(3, '0')}`;
const draftOf = (round: number) => `0192a1b2-0000-7000-8000-0000000fd${String(round).padStart(3, '0')}`;

async function aMemberWithTheOpeningVoucher(round: number): Promise<string> {
  const started = await accepted('crm/start-sign-up', { phone: phoneOf(round), source: 'poster-a' }, {});
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phoneOf(round))}`)).json()) as { readonly code: string };
  const joined = await accepted('crm/join', { ...profile, challengeId: payloadOf(started, 'challengeId'), code, consent, pass: passOf(round) }, {});
  const issued = joined.events?.find((event) => event.kind === 'voucher issued');
  return String(issued?.payload['voucherId']);
}

beforeEach(async () => {
  cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('crm-voucher-revoke-race-secret'), staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId }, clock: () => SAME_INSTANT, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
  const brand = await accepted(`${ORGANISATION.feature}/${ORGANISATION.setBrand}`, { name: 'Kampong Mala' }, staff);
  const outlet = await accepted(`${ORGANISATION.feature}/${ORGANISATION.setOutlet}`, { brandId: payloadOf(brand, 'brandId'), name: 'TRX', reportingHour: 4 }, staff);
  await accepted(`${ORGANISATION.feature}/${ORGANISATION.bindStation}`, { stationId: 'trx-kiosk-1', outletId: payloadOf(outlet, 'outletId'), name: 'Kiosk 1', role: 'unattended', token: KIOSK }, staff);
  const offer = await accepted('crm/publish-offer', { name: 'RM 10 Cash Voucher', terms: { benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }, staff);
  await accepted('crm/set-campaign', { offerIds: [payloadOf(offer, 'offerId')], campaign: { name: 'RM 10 on joining', distribution: { kind: 'on join' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }, staff);
});
afterEach(async () => {
  await cloud.close();
});

describe('revoke voucher and a kiosk\'s hold voucher sent together, decided in the same instant (fnb-pos kiosk-vouchers.md :413, :816)', () => {
  it(`in ${String(ROUNDS)} rounds, each sent while the other is in flight and both orders decided, whichever the cloud decides first, no hold stands on the revoked voucher: a hold decided first ends with the revoke as voucher hold lapsed, and one decided after is refused revoked`, async () => {
    const orders = new Set<string>();
    for (let round = 0; round < ROUNDS; round += 1) {
      const voucherId = await aMemberWithTheOpeningVoucher(round);
      const scan = await accepted('crm/identify-member', { pass: passOf(round), draftId: draftOf(round) }, kiosk);
      const hold = () => send('crm/hold-voucher', { voucherId, draftId: draftOf(round), identificationId: payloadOf(scan, 'identificationId'), orderType: 'dine in' }, kiosk);
      const revoke = () => send('crm/revoke-voucher', { voucherId, reason: 'issued in error' }, staff);
      const holdSentFirst = round % 2 === 0;
      const sentSecondAfterMs = Math.floor(round / 2) % STAGGERS_MS;
      const first = holdSentFirst ? hold() : revoke();
      const second = after(sentSecondAfterMs).then(holdSentFirst ? revoke : hold);
      const [held, revoked] = holdSentFirst ? await Promise.all([first, second]) : (await Promise.all([first, second])).toReversed();
      if (held === undefined || revoked === undefined) throw new Error('both answered');
      expect(revoked.outcome).toBe('accepted');
      if (held.outcome === 'accepted') {
        orders.add('hold first');
        expect(held.events?.map((event) => event.kind)).toEqual(['voucher held']);
        expect(revoked.events?.map((event) => event.kind)).toEqual(['voucher revoked', 'voucher hold lapsed']);
      } else {
        orders.add('revoke first');
        expect(held).toMatchObject({ outcome: 'refused', refusal: 'revoked' });
        expect(revoked.events?.map((event) => event.kind)).toEqual(['voucher revoked']);
      }
      expect((await show('voucher-holds', `voucherId=${voucherId}`)).filter((row) => row['hold'] !== null)).toEqual([]);
      expect(JSON.stringify(await show('open-voucher-holds', ''))).not.toContain(voucherId);
      expect(await show('vouchers', `voucherId=${voucherId}`)).toMatchObject([{ voucherId, status: 'revoked' }]);
      expect(await send('crm/keep-draft-holds', { draftId: draftOf(round), paying: false }, kiosk)).toMatchObject({ outcome: 'refused' });
    }
    expect([...orders].sort()).toEqual(['hold first', 'revoke first']);
  });
});
