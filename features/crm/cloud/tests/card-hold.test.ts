import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId } from '@makan/contracts';
import { buildCloud, pgliteSql, type Cloud } from '@makan/cloud';
import { ORGANISATION } from '../../../organisation/domain/values.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

/** Boots PGlite and prints a run through HTTP: 30 s, not 5 (vitest.config.ts). */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * A cash voucher card through the cloud, as an unattended station sends it
 * (fnb-pos docs/spec/cash-voucher-cards.md, X4): the station's `hold card`
 * carries the card's code in clear, the cloud swaps it for the card's print
 * run and serial before anything is decided or stored, and no table keeps
 * the code. The codes here are minted by this test's own cloud under a test
 * key: test data only, never a real card's.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000004');
const staffId = StaffId.parse('0192a1b2-0000-7000-8000-00000000f004');
const TOKEN = 'card-hold-test-token';
const KIOSK_1 = 'trx-kiosk-1-token-000000000000000000';
const KIOSK_2 = 'trx-kiosk-2-token-000000000000000000';
const staff = { authorization: `Bearer ${TOKEN}` };
const draft1 = '0192a1b2-0000-7000-8000-00000000fd01';
const draft2 = '0192a1b2-0000-7000-8000-00000000fd02';

const now = Instant.parse('2026-11-15T12:00:00+08:00');
let dataDir: string;
let cloud: Cloud;
let codes: readonly string[];
let printRunId: string;

interface Answer {
  readonly result: { readonly outcome: string; readonly refusal?: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly kind: string; readonly payload: Record<string, unknown> }[]; readonly rows?: readonly Record<string, unknown>[] };
}
const post = async (feature: string, name: string, body: unknown, headers: Record<string, string>): Promise<Answer> =>
  (await (await cloud.app.request(`/api/g/${groupId}/${feature}/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })).json()) as Answer;
const asStaff = async (feature: string, name: string, body: unknown): Promise<Answer> => {
  const answer = await post(feature, name, body, staff);
  if (answer.result.outcome !== 'accepted') throw new Error(`${name}: ${JSON.stringify(answer.result)}`);
  return answer;
};
const holdCard = (code: string, over: Record<string, unknown> = {}, token = KIOSK_1) => post('crm', 'hold-card', { draftId: draft1, orderType: 'dine in', code, ...over }, { station: token });

/** Every row of every table that could keep a value, as one text, read with the cloud shut. */
async function everythingStored(): Promise<string> {
  await cloud.close();
  const sql = await pgliteSql(dataDir);
  try {
    const tables = await sql.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' order by 1");
    const dumps = await Promise.all(tables.map(async ({ name }) => (await sql.query<{ line: string }>(`select t::text as line from "${name}" t`)).map((row) => row.line).join('\n')));
    return dumps.join('\n');
  } finally {
    await sql.end();
    cloud = await boot();
  }
}

const boot = () =>
  buildCloud({
    dataDir,
    identityKeySecret: new TextEncoder().encode('crm-card-hold-test-secret'),
    cardCodeKeys: { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('card hold test key one, test data only')]]) },
    staffDevToken: { token: TOKEN, staffId, groupId },
    clock: () => now,
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
  });

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'makan-card-hold-'));
  cloud = await boot();
  const idOf = (answer: Answer, field: string) => String(answer.result.events?.[0]?.payload[field]);
  const brandId = idOf(await asStaff(ORGANISATION.feature, ORGANISATION.setBrand, { name: 'Kampong Mala' }), 'brandId');
  const outletId = idOf(await asStaff(ORGANISATION.feature, ORGANISATION.setOutlet, { brandId, name: 'TRX', reportingHour: 4 }), 'outletId');
  await asStaff(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: 'trx-kiosk-1', outletId, name: 'Kiosk 1', role: 'unattended', token: KIOSK_1 });
  await asStaff(ORGANISATION.feature, ORGANISATION.bindStation, { stationId: 'trx-kiosk-2', outletId, name: 'Kiosk 2', role: 'unattended', token: KIOSK_2 });
  const rm50 = idOf(await asStaff('crm', 'publish-offer', { name: 'RM50 Cash Voucher', terms: { benefit: { kind: 'amount off', sen: 5000 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }), 'offerId');
  const kc = idOf(await asStaff('crm', 'set-campaign', { offerIds: [rm50], campaign: { name: 'Pre-opening cash voucher', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }), 'campaignId');
  const run = await asStaff('crm', 'print-cards', { campaignId: kc, prefix: 'KM-CV-', digits: 4, ranges: [{ count: 3, offerId: rm50 }], kind: 'cash voucher card', lastDay: '2027-03-31', orderTypes: ['dine in'] });
  codes = run.result.minted ?? [];
  printRunId = String(run.result.events?.[0]?.payload['printRunId']);
});
afterEach(async () => {
  await cloud.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function aMember(phone: string, pass: string): Promise<{ readonly authorization: string }> {
  const started = await post('crm', 'start-sign-up', { phone, source: 'kiosk-cashback' }, {});
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: false, sms: false } };
  const joined = await post('crm', 'join', { challengeId: started.result.events?.[0]?.payload['challengeId'], code, name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms', consent, pass }, {});
  if (joined.result.outcome !== 'accepted') throw new Error(`join: ${JSON.stringify(joined.result)}`);
  return { authorization: `Pass ${pass}` };
}

describe('a code of one kind given as the other', () => {
  it("a bill's cashback code scanned as a card is a code no card has, counted; a card's code collected as cashback names no bill", async () => {
    await asStaff('crm', 'publish-programme', { expected: 0, programme: { rounding: 'up', collectHours: 24, capPerBillSen: null, tiers: [{ tierId: '0192a1b2-0000-7000-8000-00000000ea01', name: { en: 'Mala Mini' }, fromSpendSen: 0, gives: [{ kind: 'cashback', rateBp: 50 }] }] } });
    const offered = await post('crm', 'offer-bill-rewards', { billId: '0192a1b2-0000-7000-8000-00000000fb01', receiptNumber: 'U1-20261115-0001', paidSen: 4300 }, { station: KIOSK_1 });
    const [cashbackCode] = offered.result.minted ?? [];
    if (cashbackCode === undefined) throw new Error(`offer bill rewards: ${JSON.stringify(offered.result)}`);
    expect((await holdCard(cashbackCode)).result).toMatchObject({ outcome: 'accepted', events: [{ kind: 'unrecognised card scanned', payload: { count: 1 } }] });
    const member = await aMember('+60123450177', 'pass-cashback-wrong-kind-000000000000');
    expect((await post('crm', 'collect-bill-rewards', { code: codes[0] }, member)).result).toMatchObject({ outcome: 'refused', refusal: 'unknown reward code' });
    expect((await post('crm', 'collect-bill-rewards', { code: cashbackCode }, member)).result).toMatchObject({ outcome: 'accepted', events: [{ kind: 'bill rewards collected' }, { kind: 'cashback earned' }] });
    expect((await holdCard(codes[0] ?? '')).result).toMatchObject({ outcome: 'accepted', events: [{ kind: 'card held' }] });
  });
});

describe('hold card through the cloud', () => {
  it('finds the card a station scanned from its code alone, and holds it for the draft', async () => {
    expect(codes).toHaveLength(3);
    const held = await holdCard(codes[1] ?? '');
    expect(held.result.outcome).toBe('accepted');
    expect(held.result.events).toMatchObject([{ kind: 'card held', payload: { printRunId, serial: 2, serialText: 'KM-CV-0002', draftId: draft1, stationId: 'trx-kiosk-1', faceSen: 5000, holdSeconds: 330 } }]);
    // The other station is refused the same card while the hold stands, and a resend from the first changes nothing.
    const elsewhere = await holdCard(codes[1] ?? '', { draftId: draft2 }, KIOSK_2);
    expect(elsewhere.result).toMatchObject({ outcome: 'refused', refusal: 'held on another order' });
    expect((await holdCard(codes[1] ?? '')).result).toMatchObject({ outcome: 'accepted', events: [] });
  });

  it('throws away a card a caller names itself: only a scanned code names one', async () => {
    const forged = await post('crm', 'hold-card', { draftId: draft1, orderType: 'dine in', card: { printRunId, serial: 1 } }, { station: KIOSK_1 });
    expect(forged.result.events?.some((event) => event.kind === 'card held') ?? false).toBe(false);
  });

  it('answers a code no card has, or one spelled any other way than the ten canonical characters, with no hold: hashed never, counted, and kept nowhere', async () => {
    const real = codes[0] ?? '';
    const strange = ['ZZZZZZZZZZ', real.toLowerCase(), `KMV-${real}`, `${real.slice(0, 9)}U`, real.slice(0, 9)];
    for (const [at, code] of strange.entries()) {
      const answer = await holdCard(code);
      expect(answer.result.outcome).toBe('accepted');
      expect(answer.result.events).toMatchObject([{ kind: 'unrecognised card scanned', payload: { stationId: 'trx-kiosk-1', count: at + 1 } }]);
    }
    const stored = await everythingStored();
    expect(stored).toContain('unrecognised card scanned');
    for (const code of [...codes, 'ZZZZZZZZZZ']) {
      expect(stored.toUpperCase()).not.toContain(code);
      expect(stored).not.toContain(createHash('sha256').update(code).digest('hex'));
    }
  });

  it('stops a station that keeps sending unknown codes: after 10 in the window, a real card is refused there too, and still held at the other station', async () => {
    for (let n = 0; n < 10; n += 1) expect((await holdCard('ZZZZZZZZZZ')).result.outcome).toBe('accepted');
    expect((await holdCard('ZZZZZZZZZZ')).result).toMatchObject({ outcome: 'refused', refusal: 'too many unknown codes' });
    expect((await holdCard(codes[0] ?? '')).result).toMatchObject({ outcome: 'refused', refusal: 'too many unknown codes' });
    expect((await holdCard(codes[0] ?? '', {}, KIOSK_2)).result).toMatchObject({ outcome: 'accepted', events: [{ kind: 'card held' }] });
  });

  it('keeps one order to one card whatever the station sends: a second scan on the draft is refused, and only one card is ever redeemed for it', async () => {
    const redeemCard = (serial: number, receiptNumber: string) => post('crm', 'redeem-card-at-payment', { card: { printRunId, serial }, draftId: draft1, receiptNumber, discountSen: 5000 }, { station: KIOSK_1 });
    expect((await holdCard(codes[0] ?? '')).result.events).toMatchObject([{ kind: 'card held', payload: { serial: 1 } }]);
    // A second card scanned on the same draft, at this kiosk or replayed from the other, holds nothing.
    expect((await holdCard(codes[1] ?? '')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    expect((await holdCard(codes[1] ?? '', {}, KIOSK_2)).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    // A redeem naming a card the draft never held is refused; the card it holds is redeemed once.
    expect((await redeemCard(2, 'U1-20261115-0001')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    expect((await redeemCard(1, 'U1-20261115-0001')).result.events).toMatchObject([{ kind: 'card redeemed', payload: { serial: 1, discountSen: 5000 } }]);
    // After it paid with one card the draft gets no other: not by a scan, not by a redeem.
    expect((await holdCard(codes[1] ?? '')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    expect((await redeemCard(2, 'U1-20261115-0002')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    expect((await redeemCard(3, 'U1-20261115-0001')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    // Card 2 is still unused: another order holds it.
    expect((await holdCard(codes[1] ?? '', { draftId: draft2 }, KIOSK_2)).result.events).toMatchObject([{ kind: 'card held', payload: { serial: 2 } }]);
  });

  it('takes one card off one receipt: a second draft naming the same receipt for another card is refused, and that card stays unused', async () => {
    const redeemCard = (serial: number, draftId: string, receiptNumber: string) => post('crm', 'redeem-card-at-payment', { card: { printRunId, serial }, draftId, receiptNumber, discountSen: 5000 }, { station: KIOSK_1 });
    expect((await holdCard(codes[0] ?? '')).result.events).toMatchObject([{ kind: 'card held', payload: { serial: 1 } }]);
    expect((await redeemCard(1, draft1, 'U1-20261115-0123')).result.events).toMatchObject([{ kind: 'card redeemed', payload: { serial: 1 } }]);
    expect((await holdCard(codes[1] ?? '', { draftId: draft2 })).result.events).toMatchObject([{ kind: 'card held', payload: { serial: 2 } }]);
    expect((await redeemCard(2, draft2, 'U1-20261115-0123')).result).toMatchObject({ outcome: 'refused', refusal: 'second card' });
    expect((await redeemCard(1, draft1, 'U1-20261115-0123')).result).toMatchObject({ outcome: 'accepted', events: [] });
    expect((await redeemCard(2, draft2, 'U1-20261115-0124')).result.events).toMatchObject([{ kind: 'card redeemed', payload: { serial: 2 } }]);
  });

  it('is not for staff or a stranger: only a bound station may ask', async () => {
    expect((await post('crm', 'hold-card', { draftId: draft1, orderType: 'dine in', code: codes[0] }, {})).result.outcome).not.toBe('accepted');
    expect((await post('crm', 'hold-card', { draftId: draft1, orderType: 'dine in', code: codes[0] }, staff)).result.outcome).not.toBe('accepted');
  });

  it('keeps no code anywhere after a hold, a resend and a refusal: not in an event, a stored command, an outcome row or a projection row, in clear or hashed without the key', async () => {
    await holdCard(codes[1] ?? '');
    await holdCard(codes[1] ?? '');
    await holdCard(codes[1] ?? '', { draftId: draft2 }, KIOSK_2);
    const stored = await everythingStored();
    expect(stored).toContain('card held');
    expect(stored).toContain('held on another order');
    for (const code of codes) {
      expect(stored).not.toContain(code);
      expect(stored.toUpperCase()).not.toContain(code);
      expect(stored).not.toContain(createHash('sha256').update(code).digest('hex'));
      expect(stored).not.toContain(Buffer.from(code).toString('hex'));
      expect(stored).not.toContain(Buffer.from(code).toString('base64'));
    }
  });
});
