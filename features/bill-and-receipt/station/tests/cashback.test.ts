// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stationStream } from '@makan/contracts';
import { formatMoney, heldEvents, type DemoCloudAnswer, type DemoCloudRequest } from '@makan/station/kit';
import { renderSyncedKiosk, rowsOf, stationTime, terminalByHand, type SyncedKiosk } from '@makan/station/testing';
import { BillRewardsOffered, IdentifyMember, MemberIdentified, OfferBillRewards, offerRewardsCommandId, programme } from '../../../crm/domain/index.ts';
import { HostAdded } from '../../../organisation/domain/index.ts';
import { CASHBACK_TO_COLLECT_WAIT_MS, draftPayments, feature, issuedReceipts, ringgit, tenderAttempts } from '../../domain/index.ts';
import { cashbackBill } from '../cashback.ts';
import { copy } from '../copy.ts';
import { reviewOrder } from './fixtures.ts';

const SITE_ORIGIN = 'https://members.example.test';
const CODE = 'K7QM2XR9TB';
const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
  vi.useRealTimers();
});

const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

const MINI = '0192a1b2-0000-7000-8000-00000000ea01';
const KAKI = '0192a1b2-0000-7000-8000-00000000ea02';
const PROGRAMME = '0192a1b2-0000-7000-8000-00000000ea00';
const revision = (number: number, lowest = 50, higher = 150) => ({
  programmeId: PROGRAMME,
  revision: number,
  currency: 'MYR' as const,
  rounding: 'up' as const,
  collectHours: 24,
  capPerBillSen: null,
  tiers: [[MINI, 0, lowest] as const, [KAKI, 10_000, higher] as const].map(([tierId, fromSpendSen, rateBp]) => ({ tierId, name: { en: `Tier ${String(fromSpendSen)}` }, fromSpendSen, gives: rateBp === 0 ? [] : [{ kind: 'cashback' as const, rateBp }] })),
});
const up = (paidSen: number, rateBp: number) => Math.ceil((paidSen * rateBp) / 10_000);

function aCloud(shown: SyncedKiosk, asked: DemoCloudRequest[], rates: readonly [number, number] = [50, 150]): (request: DemoCloudRequest) => DemoCloudAnswer {
  const { station } = shown;
  const answered = new Set<string>();
  return (request) => {
    const { outletId, businessDay } = station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    const outlet = { outletId, businessDay };
    if (request.kind === IdentifyMember.kind) {
      const payload = { identificationId: request.commandId, memberId: '0192a1b2-0000-7000-8000-00000000a001', memberNumber: 100014, stationId: station.binding.stationId, draftId: (request.body as { readonly draftId?: string }).draftId ?? null };
      return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 11, [{ event: MemberIdentified, payload, outlet }]) };
    }
    if (request.kind !== OfferBillRewards.kind) return { outcome: 'refused', refusal: 'not this command' };
    asked.push(request);
    const { billId, receiptNumber, paidSen } = request.body as { readonly billId: string; readonly receiptNumber: string; readonly paidSen: number };
    const amounts = [{ tierId: MINI, rateBp: rates[0], cashbackSen: up(paidSen, rates[0]) }, { tierId: KAKI, rateBp: rates[1], cashbackSen: up(paidSen, rates[1]) }];
    const payload = { billId, receiptNumber, stationId: station.binding.stationId, paidSen, currency: 'MYR', programmeId: PROGRAMME, revision: 1, rounding: 'up', capPerBillSen: null, promisedSen: amounts[0]?.cashbackSen ?? 0, amounts, collectHours: 24, collectUntil: '2026-11-19T09:00:00.000+08:00', test: false, keyId: 1, codeKey: '0'.repeat(64) };
    const first = !answered.has(request.commandId);
    answered.add(request.commandId);
    return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 13, [{ event: BillRewardsOffered, payload, outlet }]), ...(first && { minted: [CODE] }) };
  };
}

async function aKiosk(answer: (shown: SyncedKiosk) => (request: DemoCloudRequest) => DemoCloudAnswer | Promise<DemoCloudAnswer>, siteOrigin: string | null = SITE_ORIGIN) {
  const hand = terminalByHand();
  const time = stationTime('2026-11-18T09:00:00.000+08:00');
  const shown = await renderSyncedKiosk(undefined, hand.devices, undefined, siteOrigin ?? undefined, { clock: time.clock, after: time.after });
  kiosk = shown;
  shown.cloud.answerCommands(answer(shown));
  return { shown, hand, time };
}

async function paidByCard({ shown, hand }: Awaited<ReturnType<typeof aKiosk>>, { member = false } = {}): Promise<void> {
  await shown.press('start');
  await shown.press('dining-dine-in');
  if (member) {
    shown.station.devices.scanner.scan(PASS);
    await shown.rounds();
    expect(shown.has('member-chip')).toBe(true);
  }
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has no base');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has no spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.rounds();
  await reviewOrder(shown);
  await shown.press('continue');
  for (const control of ['demo-KM-BZ-DMBZ00000007', 'demo-KM-CL-DMCC00000012']) {
    if (!shown.has(control)) await shown.press('demo-toggle');
    await shown.press(control);
  }
  await shown.press('pay');
  if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  await shown.press('pay-card');
  expect(hand.answer()).toBe(true);
  await shown.station.effectsIdle();
  await shown.settle();
  expect(shown.texts()).toContain(copy.en.endTitle);
}

async function wait({ shown, time }: Awaited<ReturnType<typeof aKiosk>>, seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second += 1) {
    await act(() => vi.advanceTimersByTimeAsync(1000));
    await time.advance(1000, shown.station);
    await shown.settle();
  }
}

const qrLink = () => document.querySelector('[data-testid="done-cashback"]')?.getAttribute('data-value') ?? '';

describe('bill-and-receipt kiosk, the cashback QR after paying', () => {
  it("offers the bill's cashback on the money paid, and shows what the lowest tier earns and that higher ones earn more, with the QR to the group's join page", async () => {
    const asked: DemoCloudRequest[] = [];
    const k = await aKiosk((shown) => aCloud(shown, asked));
    await paidByCard(k);
    const [payment] = (await rowsOf(k.shown.station, draftPayments)).values();
    const attempt = (await rowsOf(k.shown.station, tenderAttempts)).get(payment?.latest ?? '');
    expect(asked).toHaveLength(1);
    expect(asked[0]?.body).toEqual({ billId: payment?.bill?.billId, receiptNumber: payment?.bill?.receiptNumber, paidSen: attempt?.bill.due });
    expect(asked[0]?.commandId).toBe(offerRewardsCommandId(payment?.bill?.billId ?? ''));
    expect(k.shown.has('done-cashback')).toBe(true);
    expect(k.shown.texts()).toContain(copy.en.cashbackTitle.replace('{amount}', formatMoney('MY', up(attempt?.bill.due ?? 0, 50))));
    expect(k.shown.texts()).toContain(copy.en.cashbackHigher);
    expect(qrLink()).toBe(`${SITE_ORIGIN}/join/${k.shown.station.binding.groupId}?s=kiosk-cashback#${CODE}`);
  });

  it('keeps the QR its full 30 s with no idle ask over it, even with the outlet idle times at their shortest', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const k = await aKiosk((shown) => aCloud(shown, []));
    const { outletId, businessDay } = k.shown.station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    const shortest = { askAfterSeconds: 10, countdownSeconds: 5, was: { askAfterSeconds: 45, countdownSeconds: 20 } };
    k.shown.publish(heldEvents(k.shown.station.binding.groupId, '2026-11-18T08:59:00+08:00', 21, [{ event: feature.events['station idle times set'], payload: shortest, outlet: { outletId, businessDay } }], k.shown.head() + 1));
    await k.shown.rounds();
    await paidByCard(k);
    expect(k.shown.has('done-cashback')).toBe(true);
    await wait(k, 28);
    expect(k.shown.has('idle-prompt')).toBe(false);
    expect(k.shown.has('done-cashback')).toBe(true);
    await wait(k, 3);
    expect(k.shown.has('start')).toBe(true);
  });

  it('with a lowest tier that gives none, names no amount and still shows the QR', async () => {
    const k = await aKiosk((shown) => aCloud(shown, [], [0, 150]));
    await paidByCard(k);
    expect(k.shown.texts()).toContain(copy.en.cashbackMemberTitle);
    expect(k.shown.texts()).not.toContain(copy.en.cashbackHigher);
    expect(k.shown.has('done-cashback')).toBe(true);
  });

  describe('the first receipt', () => {
    const printedLines = (k: Awaited<ReturnType<typeof aKiosk>>) => k.shown.station.devices.printer.observed().map((print) => print.document.lines);

    it('prints the same link as a QR under what the bill earns, and keeps the price per 50 g', async () => {
      const k = await aKiosk((shown) => aCloud(shown, []));
      await paidByCard(k);
      const [lines, ...more] = printedLines(k);
      expect(more).toEqual([]);
      expect(lines).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'qr', data: qrLink() })]));
      expect(JSON.stringify(lines)).toContain('/50g');
    });

    it(`prints without the QR when the cloud gives no answer in ${String(CASHBACK_TO_COLLECT_WAIT_MS / 1000)} s, and never asks for a second code`, async () => {
      const asked: DemoCloudRequest[] = [];
      let answer: (() => void) | undefined;
      const k = await aKiosk((shown) => {
        const cloud = aCloud(shown, asked);
        return (request) => {
          const answered = cloud(request);
          return request.kind !== OfferBillRewards.kind ? answered : new Promise((resolve) => { answer = () => { resolve(answered); }; });
        };
      });
      await paidByCard(k);
      expect(printedLines(k)).toEqual([]);
      await wait(k, CASHBACK_TO_COLLECT_WAIT_MS / 1000);
      const [lines] = printedLines(k);
      expect(lines?.some((line) => line.kind === 'qr')).toBe(false);
      answer?.();
      await k.shown.settle();
      await k.shown.station.effectsIdle();
      expect(asked).toHaveLength(1);
      expect(printedLines(k)).toHaveLength(1);
      expect(k.shown.has('done-cashback')).toBe(true);
    });

    it('prints at once without the QR or any cashback amount when the cloud is out of reach, and the screen names none either', async () => {
      const k = await aKiosk(() => () => ({ outcome: 'failed', cause: 'no answer in 4000 ms' }));
      await paidByCard(k);
      const [lines, ...more] = printedLines(k);
      expect(more).toEqual([]);
      expect(lines?.some((line) => line.kind === 'qr')).toBe(false);
      expect(JSON.stringify(lines)).not.toContain('cashback');
      expect(k.shown.has('done-cashback')).toBe(false);
      expect(k.shown.texts().some((shown) => shown.includes('cashback'))).toBe(false);
    });
  });

  describe('the programme revision it quotes', () => {
    const quoted = (asked: readonly DemoCloudRequest[]) => asked.map((request) => (request.body as { readonly revision?: number }).revision);
    const row = (number: number, lowest?: number, higher?: number) => ({ live: revision(number, lowest, higher), publishedAt: '2026-11-18T08:00:00+08:00', ladders: [] });

    it('is the one in force as the cloud answers at payment, with no restart after a publish; a programme that gives nothing is asked nothing', async () => {
      const asked: DemoCloudRequest[] = [];
      const k = await aKiosk((shown) => aCloud(shown, asked));
      let live = row(1);
      k.shown.cloud.answerShows((request) => (request.projection === programme.name ? { outcome: 'rows', rows: [live] } : { outcome: 'rows', rows: [] }));
      await paidByCard(k);
      expect(quoted(asked)).toEqual([1]);
      await wait(k, 1);
      await k.shown.press('done-tap');
      vi.useRealTimers();
      live = row(2, 100);
      await paidByCard(k);
      expect(quoted(asked)).toEqual([1, 2]);
      await wait(k, 1);
      await k.shown.press('done-tap');
      vi.useRealTimers();
      live = row(3, 0, 0);
      await paidByCard(k);
      expect(quoted(asked)).toEqual([1, 2]);
      expect(k.shown.has('done-cashback')).toBe(false);
    });

    it("is left to the cloud when the cloud does not answer the read, and the amount shown and printed is the cloud's answer for the revision in force", async () => {
      const asked: DemoCloudRequest[] = [];
      const k = await aKiosk((shown) => aCloud(shown, asked, [70, 150]));
      k.shown.cloud.answerShows(() => ({ outcome: 'failed', cause: 'no answer in 4000 ms' }));
      await paidByCard(k);
      expect(quoted(asked)).toEqual([undefined]);
      const earnedSen = up((asked[0]?.body as { readonly paidSen: number }).paidSen, 70);
      expect(k.shown.texts()).toContain(copy.en.cashbackTitle.replace('{amount}', formatMoney('MY', earnedSen)));
      const printed = k.shown.station.devices.printer.observed().map((print) => JSON.stringify(print.document.lines));
      expect(printed).toHaveLength(1);
      expect(printed[0]).toContain(`Earn ${ringgit(earnedSen)} cashback on this order`);
    });
  });

  it('stays 30 s with the QR, then goes back to Start by itself', async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    await paidByCard(k);
    await wait(k, 29);
    expect(k.shown.has('done-cashback')).toBe(true);
    await wait(k, 1);
    expect(k.shown.has('start')).toBe(true);
  });

  it('a tap on the QR card starts no new order; a tap beside it does', async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    await paidByCard(k);
    await wait(k, 1);
    await k.shown.press('done-cashback');
    expect(k.shown.has('done-cashback')).toBe(true);
    await k.shown.press('done-tap');
    expect(k.shown.has('start')).toBe(true);
  });

  it("opens the join page on the group's own host when it holds one, with no group id in the path", async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    const { shown } = k;
    shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-18T08:00:00+08:00', 21, [{ event: HostAdded, payload: { host: 'member.kampongmala.test' } }], shown.head() + 1));
    await shown.rounds();
    await paidByCard(k);
    expect(qrLink()).toBe(`https://member.kampongmala.test/join?s=kiosk-cashback#${CODE}`);
  });

  it('asks again under the same command id when the cloud does not answer, and gives a QR that comes late its full 30 s', async () => {
    const asked: DemoCloudRequest[] = [];
    let silent = 2;
    const k = await aKiosk((shown) => {
      const cloud = aCloud(shown, asked);
      return (request) => {
        if (request.kind === OfferBillRewards.kind && silent > 0) {
          silent -= 1;
          asked.push(request);
          return { outcome: 'failed', cause: 'no answer in 4000 ms' };
        }
        return cloud(request);
      };
    });
    await paidByCard(k);
    expect(k.shown.has('done-cashback')).toBe(false);
    await wait(k, 1);
    expect(k.shown.has('done-cashback')).toBe(false);
    await wait(k, 2);
    expect(k.shown.has('done-cashback')).toBe(true);
    expect(new Set(asked.map((request) => request.commandId)).size).toBe(1);
    expect(asked).toHaveLength(3);
    await wait(k, 29);
    expect(k.shown.has('done-cashback')).toBe(true);
    await wait(k, 1);
    expect(k.shown.has('start')).toBe(true);
  });

  it('with no answer in 10 s shows no QR, stops asking, and goes back to Start', async () => {
    const asked: DemoCloudRequest[] = [];
    const k = await aKiosk(() => (request) => {
      if (request.kind === OfferBillRewards.kind) asked.push(request);
      return { outcome: 'failed', cause: 'no answer in 4000 ms' };
    });
    await paidByCard(k);
    await wait(k, 9);
    expect(k.shown.has('done-cashback')).toBe(false);
    await wait(k, 1);
    expect(k.shown.has('start')).toBe(true);
    const tries = asked.length;
    expect(new Set(asked.map((request) => request.commandId)).size).toBe(1);
    await wait(k, 30);
    expect(asked).toHaveLength(tries);
  });

  it('shows no QR and goes back after 10 s when the cloud refuses the offer (a bill that earns nothing)', async () => {
    const k = await aKiosk(() => () => ({ outcome: 'refused', refusal: 'nothing to earn' }));
    await paidByCard(k);
    expect(k.shown.has('done-cashback')).toBe(false);
    await wait(k, 10);
    expect(k.shown.has('start')).toBe(true);
  });

  it('shows the QR on an order whose member QR was scanned for a voucher too: the scan picks the voucher, the QR earns the bill', async () => {
    const asked: DemoCloudRequest[] = [];
    const k = await aKiosk((shown) => aCloud(shown, asked));
    await paidByCard(k, { member: true });
    expect(asked).toHaveLength(1);
    expect(k.shown.has('done-cashback')).toBe(true);
  });

  it('asks nothing on a kiosk with no public site to send a diner to', async () => {
    const asked: DemoCloudRequest[] = [];
    const k = await aKiosk((shown) => aCloud(shown, asked), null);
    await paidByCard(k);
    expect(asked).toEqual([]);
    expect(k.shown.has('done-cashback')).toBe(false);
    expect(text('done-buzzer')).toBe('7');
  });

  it('keeps the code in memory only: nothing stored, in the event log, the rows or the station\'s local storage, holds it after a whole sale', async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    await paidByCard(k);
    expect(qrLink()).toContain(CODE);
    const { station } = k.shown;
    const events = await station.store.read(stationStream(station.binding.stationId, station.binding.series), 0, 100_000);
    expect(JSON.stringify(events)).not.toContain(CODE);
    const rows = [await rowsOf(station, draftPayments), await rowsOf(station, tenderAttempts), await rowsOf(station, issuedReceipts)].map((held) => [...held.values()]);
    expect(JSON.stringify(rows)).not.toContain(CODE);
    expect(JSON.stringify(Object.entries(globalThis.localStorage))).not.toContain(CODE);
  });

  it('forgets the code once the screen moves on and the receipt has printed', async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    await paidByCard(k);
    expect(k.shown.station.oneTimeValues.size()).toBe(1);
    await wait(k, 1);
    await k.shown.press('done-tap');
    expect(k.shown.station.oneTimeValues.size()).toBe(0);
  });

  it("offers nothing on a bill with no attempt (an RM0.00 bill confirmed without paying): nothing was paid", async () => {
    const k = await aKiosk((shown) => aCloud(shown, []));
    await paidByCard(k);
    const [payment] = (await rowsOf(k.shown.station, draftPayments)).values();
    const attempts = await rowsOf(k.shown.station, tenderAttempts);
    expect(cashbackBill(payment, attempts)?.paidSen).toBeGreaterThan(0);
    if (payment === undefined) throw new Error('no payment');
    expect(cashbackBill({ ...payment, latest: null }, attempts)).toBeUndefined();
  });
});
