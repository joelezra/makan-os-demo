import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { ORGANISATION } from '../../../organisation/domain/values.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000005');
const staffId = StaffId.parse('0192a1b2-0000-7000-8000-00000000f005');
const TOKEN = 'cashback-test-token';
const KIOSK = 'trx-kiosk-cashback-token-0000000000000';
const now = Instant.parse('2026-11-29T12:00:00+08:00');

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[] };
}

let dataDir: string;
let cloud: Cloud;

const post = async (feature: string, name: string, body: unknown, headers: Record<string, string>): Promise<Answer> =>
  (await (await cloud.app.request(`/api/g/${groupId}/${feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })).json()) as Answer;
const asStaff = async (feature: string, name: string, body: unknown): Promise<Answer> => {
  const answer = await post(feature, name, body, { authorization: `Bearer ${TOKEN}` });
  if (answer.result.outcome !== 'accepted') throw new Error(`${name}: ${JSON.stringify(answer.result)}`);
  return answer;
};

async function aMember(phone: string, pass: string): Promise<Record<string, string>> {
  const started = await post('crm', 'start-sign-up', { phone, source: 'kiosk-cashback' }, {});
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: false, sms: false } };
  const joined = await post('crm', 'join', { challengeId: started.result.events?.[0]?.payload['challengeId'], code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms', consent, pass }, {});
  if (joined.result.outcome !== 'accepted') throw new Error(`join: ${JSON.stringify(joined.result)}`);
  return { authorization: `Pass ${pass}` };
}

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'makan-cashback-'));
  cloud = await buildCloud({
    dataDir,
    identityKeySecret: new TextEncoder().encode('crm-cashback-test-secret'),
    cardCodeKeys: { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('cashback test key one, test data only')]]) },
    staffDevToken: { token: TOKEN, staffId, groupId },
    clock: () => now,
  });
  const idOf = (answer: Answer, field: string) => String(answer.result.events?.[0]?.payload[field]);
  const brandId = idOf(await asStaff(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'Kampong Mala' }), 'brandId');
  const outletId = idOf(await asStaff(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: 'TRX', reportingHour: 4 }), 'outletId');
  await asStaff(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: 'trx-kiosk-1', outletId, name: 'Kiosk 1', role: 'unattended', token: KIOSK });
  await asStaff('crm', 'publish-programme', { expected: 0, programme: { rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: [{ tierId: '0192a1b2-0000-7000-8000-00000000ea01', name: { en: 'Mala Mini' }, fromSpendSen: 0, gives: [{ kind: 'cashback', rateBp: 50 }] }] } });
});
afterEach(async () => {
  await cloud.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('collect bill rewards through the cloud', () => {
  it('two members collecting the same code at the same moment: one gets it once, the other is told another account has it', async () => {
    const offered = await post('crm', 'offer-bill-rewards', { billId: '0192a1b2-0000-7000-8000-00000000fb11', receiptNumber: 'U1-20261129-0001', paidSen: 4300 }, { station: KIOSK });
    const [code] = offered.result.minted ?? [];
    if (code === undefined) throw new Error(`offer bill rewards: ${JSON.stringify(offered.result)}`);
    const aina = await aMember('+60123450181', 'pass-cashback-race-aina-000000000000');
    const ben = await aMember('+60123450182', 'pass-cashback-race-ben-0000000000000');
    const answers = await Promise.all([post('crm', 'collect-bill-rewards', { code }, aina), post('crm', 'collect-bill-rewards', { code }, ben)]);
    const won = answers.filter((answer) => answer.result.events?.some((event) => event.kind === 'bill rewards collected') ?? false);
    const lost = answers.filter((answer) => answer.result.outcome === 'refused');
    expect(won).toHaveLength(1);
    expect(won[0]?.result.events).toMatchObject([{ kind: 'bill rewards collected', payload: { paidSen: 4300 } }, { kind: 'cashback earned', payload: { cashbackSen: 22 } }]);
    expect(lost).toHaveLength(1);
    expect(lost[0]?.result).toMatchObject({ outcome: 'refused', refusal: 'already collected' });
  });
});
