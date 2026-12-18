import { describe, expect, it } from 'vitest';
import { feature, offerRewardsAtKiosk, offerRewardsCommandId, programmeNow, type CloudCommandRun } from '../index.ts';
import type { CloudShowRun } from '../kiosk-vouchers.ts';
import { aProgramme } from './fixtures.ts';

const bill = { billId: '0192a1b2-0000-7000-8000-00000000b111', receiptNumber: 'U1-20261129-0001', paidSen: 4000 };
const mini = '0192a1b2-0000-7000-8000-00000000ea01';
const kaki = '0192a1b2-0000-7000-8000-00000000ea02';
const offered = (amounts: readonly number[]) => ({
  ...bill,
  stationId: 'u1',
  currency: 'MYR',
  programmeId: '0192a1b2-0000-7000-8000-00000000ea00',
  revision: 3,
  rounding: 'up',
  capPerBillSen: null,
  promisedSen: amounts[0],
  amounts: amounts.map((cashbackSen, i) => ({ tierId: [mini, kaki][i], rateBp: 50, cashbackSen })),
  collectHours: 24,
  collectUntil: '2026-11-30T12:00:00.000+08:00',
  test: false,
  keyId: 1,
  codeKey: 'a'.repeat(64),
});
const accepted = (minted?: readonly string[], amounts: readonly number[] = [20, 60]) => ({ outcome: 'accepted' as const, events: [{ kind: 'bill rewards offered', kindVersion: 1, payload: offered(amounts) }], ...(minted !== undefined && { minted }) });

describe('offering the rewards of a paid kiosk bill', () => {
  it("asks the cloud's CRM once, under a command id of the bill's own (a second ask replays), quoting its revision, and shows the code with what the lowest tier earns", async () => {
    const asked: Parameters<CloudCommandRun>[0][] = [];
    const run: CloudCommandRun = (request) => (asked.push(request), Promise.resolve(accepted(['7K2M9QXR4T'])));
    expect(await offerRewardsAtKiosk(run, bill, { revision: 3 })).toEqual({ outcome: 'offered', code: '7K2M9QXR4T', promisedSen: 20, higherEarnMore: true, collectHours: 24 });
    expect(asked).toEqual([{ feature: feature.name, kind: 'offer bill rewards', body: { ...bill, revision: 3 }, commandId: offerRewardsCommandId(bill.billId) }]);
    expect(offerRewardsCommandId(bill.billId)).toBe(offerRewardsCommandId(bill.billId));
    expect(offerRewardsCommandId(bill.billId)).not.toBe(offerRewardsCommandId('0192a1b2-0000-7000-8000-00000000b112'));
  });

  it('says higher tiers earn more only when one does', async () => {
    const answer = async (amounts: readonly number[]) => offerRewardsAtKiosk(() => Promise.resolve(accepted(['7K2M9QXR4T'], amounts)), bill, { revision: 3 });
    expect(await answer([20, 20])).toMatchObject({ promisedSen: 20, higherEarnMore: false });
    expect(await answer([0, 60])).toMatchObject({ promisedSen: 0, higherEarnMore: true });
  });

  it('leaves the revision to the cloud when it never synced one, and asks nothing when the group has no programme', async () => {
    const asked: Parameters<CloudCommandRun>[0][] = [];
    const run: CloudCommandRun = (request) => (asked.push(request), Promise.resolve(accepted(['7K2M9QXR4T'])));
    await offerRewardsAtKiosk(run, bill, 'unknown');
    expect(asked.map((request) => request.body)).toEqual([bill]);
    expect(await offerRewardsAtKiosk(run, bill, 'no programme')).toEqual({ outcome: 'none' });
    expect(asked).toHaveLength(1);
  });

  it('shows nothing with no cloud, a refusal, or an answer without a code (a replay)', async () => {
    expect(await offerRewardsAtKiosk(undefined, bill, 'unknown')).toEqual({ outcome: 'none' });
    expect(await offerRewardsAtKiosk(() => Promise.resolve({ outcome: 'refused', refusal: 'nothing to earn' }), bill, 'unknown')).toEqual({ outcome: 'none' });
    expect(await offerRewardsAtKiosk(() => Promise.resolve(accepted()), bill, 'unknown')).toEqual({ outcome: 'none' });
  });

  it('says failed when no answer came, so the kiosk may ask again under the same command id', async () => {
    expect(await offerRewardsAtKiosk(() => Promise.resolve({ outcome: 'failed', cause: 'no answer in 4000 ms' }), bill, 'unknown')).toEqual({ outcome: 'failed' });
  });
});

describe('the programme revision in force, as a kiosk reads it', () => {
  const row = (revision: number, rateBp = 50) => ({ live: { ...aProgramme(revision), tiers: aProgramme(revision).tiers.map((tier) => ({ ...tier, gives: rateBp === 0 ? [] : [{ kind: 'cashback', rateBp }] })) }, publishedAt: '2026-11-29T12:00:00+08:00', ladders: [] });
  const answers = (...rows: readonly object[]): CloudShowRun => () => Promise.resolve({ outcome: 'rows', rows: rows as never });

  it('is the one the cloud answers', async () => {
    expect(await programmeNow(answers(row(2)))).toEqual({ revision: 2 });
  });

  it('is none with no programme, or one that gives no cashback at any tier', async () => {
    expect(await programmeNow(answers())).toBe('no programme');
    expect(await programmeNow(answers(row(2, 0)))).toBe('no programme');
  });

  it('is not known with no answer, or one this kiosk cannot read', async () => {
    expect(await programmeNow(() => Promise.resolve({ outcome: 'failed', cause: 'no answer in 4000 ms' }))).toBe(undefined);
    expect(await programmeNow(answers({ live: 'another shape' }))).toBe(undefined);
  });
});
