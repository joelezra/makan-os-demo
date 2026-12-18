// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents, type DemoCloudAnswer, type DemoCloudRequest } from '@makan/station/kit';
import { formatMoney } from '@makan/station/kit';
import { renderSyncedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { GiveCardBack, GiveVoucherBack, HoldVoucher, IdentifyMember, KeepDraftHolds, MemberIdentified, VoucherHeld, memberVouchers } from '../../../crm/domain/index.ts';
import { drafts } from '../../domain/index.ts';
import { copy } from '../copy.ts';
import type { DraftRow } from '../order-state.ts';

/**
 * A member's vouchers through the cloud (fnb-pos docs/spec/kiosk-vouchers.md
 * section 4; Joel 2026-11-29: real CRM holds at the kiosk, and Start over and
 * idle free a voucher and a cash voucher card alike): the member QR is
 * identified for the order's draft, the kiosk lists the member's vouchers by
 * that scan, holds the one picked, and gives it back by itself once the order
 * ends unpaid. Ids are test data.
 */
const PASS = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9v4318';
const MEMBER = '0192a1b2-0000-7000-8000-00000000a001';
const OPENING = '0192a1b2-0000-7000-8000-0000000e0c01';
const ELSEWHERE = '0192a1b2-0000-7000-8000-0000000e0c02';
const SWAPPED = '0192a1b2-0000-7000-8000-0000000e0c03';
const offer = { offerId: '0192a1b2-0000-7000-8000-0000000e0f01', revision: 1 };
const benefit = { kind: 'free grams', grams: 100 } as const;

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

interface CrmLater {
  readonly keepRefused?: (body: { readonly paying: boolean }) => string | undefined;
  readonly holdAgain?: 'held' | 'revoked';
  readonly holdAgainAnsweredAfter?: Promise<void>;
}

/** A cloud whose CRM knows PASS, lists its member's two vouchers (one another order holds), and takes every hold, keep and give-back; `asked` keeps each command. */
async function aKioskWithCrm(later: CrmLater = {}): Promise<{ readonly shown: SyncedKiosk; readonly asked: DemoCloudRequest[] }> {
  const shown = await renderSyncedKiosk();
  kiosk = shown;
  const asked: DemoCloudRequest[] = [];
  const { station } = shown;
  const outlet = () => {
    const { outletId, businessDay } = station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    return { outletId, businessDay };
  };
  const answer = async (request: DemoCloudRequest): Promise<DemoCloudAnswer> => {
    asked.push(request);
    const body = request.body as Record<string, string>;
    const stationId = station.binding.stationId;
    switch (request.kind) {
      case IdentifyMember.kind:
        return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 11, [{ event: MemberIdentified, payload: { identificationId: request.commandId, memberId: MEMBER, memberNumber: 100014, stationId, draftId: body['draftId'] ?? null }, outlet: outlet() }]) };
      case HoldVoucher.kind: {
        const again = asked.filter((one) => one.kind === HoldVoucher.kind).length > 1;
        if (again) await later.holdAgainAnsweredAfter;
        if (again && later.holdAgain === 'revoked') return { outcome: 'refused', refusal: 'revoked' };
        const terms = { offer, name: 'Opening voucher', benefit, faceSen: null, minSpendSen: null, minSpendGrams: null, foodOnly: true, orderTypes: ['dine in', 'takeaway'] };
        const payload = { voucherId: body['voucherId'], memberId: MEMBER, draftId: body['draftId'], stationId, identificationId: body['identificationId'], orderType: body['orderType'], terms, holdSeconds: 330 };
        return { outcome: 'accepted', events: heldEvents(station.binding.groupId, '2026-11-18T09:00:00+08:00', 12, [{ event: VoucherHeld, payload, outlet: outlet() }]) };
      }
      case KeepDraftHolds.kind: {
        const refusal = later.keepRefused?.(request.body as { readonly paying: boolean });
        return refusal === undefined ? { outcome: 'accepted', events: [] } : { outcome: 'refused', refusal };
      }
      case GiveVoucherBack.kind:
      case GiveCardBack.kind:
        return { outcome: 'accepted', events: [] };
      default:
        return { outcome: 'refused', refusal: 'not this command' };
    }
  };
  shown.cloud.answerCommands(answer);
  shown.cloud.answerShows((request) => {
    if (request.projection !== memberVouchers.name) return { outcome: 'failed', cause: 'not this projection' };
    const entry = (voucherId: string, hold: { draftId: string; stationId: string } | null) => ({ voucherId, offer, name: 'Opening voucher', terms: { benefit, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] }, validFrom: null, expiresAt: null, hold });
    const identification = asked.find((request) => request.kind === IdentifyMember.kind);
    const draftId = (identification?.body as { draftId?: string } | undefined)?.draftId ?? null;
    return { outcome: 'rows', rows: [{ memberId: MEMBER, stationId: station.binding.stationId, identificationId: request.query['identificationId'], draftId, vouchers: [entry(OPENING, null), entry(ELSEWHERE, { draftId: '0192a1b2-0000-7000-8000-0000000d0999', stationId: 'u2' })] }] };
  });
  return { shown, asked };
}

/** Start, dine in, then the member QR on the member step: the order page with the voucher prompt. */
async function scannedIn(shown: SyncedKiosk): Promise<void> {
  await shown.press('start');
  await shown.press('dining-dine-in');
  shown.station.devices.scanner.scan(PASS);
  await shown.rounds();
}

async function draftOf(shown: SyncedKiosk): Promise<{ readonly draftId: string; readonly row: DraftRow }> {
  const [entry] = [...(await shown.station.executor.rows(drafts)).entries()] as [string, DraftRow][];
  if (entry === undefined) throw new Error('the kiosk has no draft');
  return { draftId: entry[0], row: entry[1] };
}

const bodiesOf = (asked: readonly DemoCloudRequest[], kind: string) => asked.filter((request) => request.kind === kind).map((request) => request.body);

describe('bill-and-receipt kiosk, a member uses a voucher CRM holds', () => {
  it("identifies the member QR for the order's draft, lists their vouchers by that scan but the one another order holds, and holds the one picked", async () => {
    const { shown, asked } = await aKioskWithCrm();
    await scannedIn(shown);
    const { draftId } = await draftOf(shown);
    expect(bodiesOf(asked, IdentifyMember.kind)).toEqual([{ pass: PASS, draftId }]);
    expect(shown.testIDs('voucher-0')).toEqual([`voucher-${OPENING}`]);
    await shown.press(`voucher-${OPENING}`);
    await shown.press('voucher-yes');
    await shown.rounds();
    const identificationId = asked.find((request) => request.kind === IdentifyMember.kind)?.commandId;
    expect(bodiesOf(asked, HoldVoucher.kind)).toEqual([{ voucherId: OPENING, draftId, identificationId, orderType: 'dine in' }]);
    expect((await draftOf(shown)).row.discount).toMatchObject({ kind: 'voucher', voucher: { voucherId: OPENING, benefit } });
    expect(shown.has('voucher-chip')).toBe(true);
  });

  it('Start over gives the held voucher back to CRM by itself, with the reason, once', async () => {
    const { shown, asked } = await aKioskWithCrm();
    await scannedIn(shown);
    const { draftId } = await draftOf(shown);
    await shown.press(`voucher-${OPENING}`);
    await shown.press('voucher-yes');
    await shown.rounds();
    await shown.press('start-over');
    await shown.station.effectsIdle();
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([{ voucherId: OPENING, draftId, reason: 'started over' }]);
  });

  it('a cash voucher card on the order goes back the same way on Start over, by print run and serial', async () => {
    const { shown, asked } = await aKioskWithCrm();
    await shown.press('start');
    await shown.press('dining-dine-in');
    const { draftId } = await draftOf(shown);
    const card = { printRunId: '0192a1b2-0000-7000-8000-0000000c0001', serial: 42 };
    const applied = await shown.station.executor.execute('apply card', { draftId, card: { ...card, serialText: 'KM-CV-0042', offer, faceSen: 1000, minSpendSen: null, minSpendGrams: null, foodOnly: false } }, { kind: 'device', stationId: shown.station.binding.stationId });
    expect(applied.outcome).toBe('accepted');
    await shown.press('start-over');
    await shown.station.effectsIdle();
    expect(bodiesOf(asked, GiveCardBack.kind)).toEqual([{ card, draftId, reason: 'started over' }]);
  });
});

const BOWL_486_LESS_100_FREE_ROUNDED_SEN = 2700;
const textOf = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

async function heldThenBowl(shown: SyncedKiosk): Promise<void> {
  await scannedIn(shown);
  await shown.press(`voucher-${OPENING}`);
  await shown.press('voucher-yes');
  await shown.rounds();
  const [base] = shown.testIDs('base-');
  if (base === undefined) throw new Error('the sample menu has a soup');
  await shown.press(base);
  const [spice] = shown.testIDs('spice-');
  if (spice === undefined) throw new Error('the sample menu has a spice');
  await shown.press(spice);
  shown.station.devices.scale.place(486);
  await shown.rounds();
  await shown.press('bowl-add');
  await shown.press('offer-no');
  await shown.rounds();
}

describe('bill-and-receipt kiosk, a held voucher CRM no longer holds (fnb-pos kiosk-vouchers.md :413, :654)', () => {
  it('revoked by the owner while the diner orders: the keep finds the hold gone, the hold sent again is refused revoked, and the voucher comes off with "This voucher is no longer valid"', async () => {
    const { shown, asked } = await aKioskWithCrm({ keepRefused: () => 'hold lapsed', holdAgain: 'revoked' });
    await heldThenBowl(shown);
    const { draftId, row } = await draftOf(shown);
    const [first, second] = bodiesOf(asked, HoldVoucher.kind);
    expect(second).toEqual(first);
    expect(row.discount ?? null).toBeNull();
    expect(shown.has('voucher-chip')).toBe(false);
    expect(textOf('toast')).toBe(copy.en.voucherRevoked);
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([{ voucherId: OPENING, draftId, reason: 'hold refused' }]);
  });

  it('lapsed by the sweep while the voucher is still the member\'s: the hold sent again takes it, and the voucher stays on the order with no word', async () => {
    const { shown, asked } = await aKioskWithCrm({ keepRefused: () => 'hold lapsed', holdAgain: 'held' });
    await heldThenBowl(shown);
    expect(bodiesOf(asked, HoldVoucher.kind)).toHaveLength(2);
    expect((await draftOf(shown)).row.discount).toMatchObject({ kind: 'voucher', voucher: { voucherId: OPENING } });
    expect(shown.has('voucher-chip')).toBe(true);
    expect(textOf('toast')).toBe(copy.en.memberAdded);
  });

  it('lapsed by the sweep, and the hold sent again answered only after the diner pressed Start over: the kiosk gives that hold back, so no hold stands on the ended order', async () => {
    let answerHoldAgain = () => {};
    const holdAgainAnsweredAfter = new Promise<void>((resolve) => {
      answerHoldAgain = resolve;
    });
    const { shown, asked } = await aKioskWithCrm({ keepRefused: () => 'hold lapsed', holdAgain: 'held', holdAgainAnsweredAfter });
    await heldThenBowl(shown);
    const { draftId } = await draftOf(shown);
    expect(bodiesOf(asked, HoldVoucher.kind)).toHaveLength(2);
    await shown.press('start-over');
    await shown.station.effectsIdle();
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([{ voucherId: OPENING, draftId, reason: 'started over' }]);
    answerHoldAgain();
    await shown.rounds();
    await shown.station.effectsIdle();
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([
      { voucherId: OPENING, draftId, reason: 'started over' },
      { voucherId: OPENING, draftId, reason: 'started over' },
    ]);
  });

  it('revoked, and the hold sent again refused only after the diner swapped to another voucher: the voucher the diner picked stays on the order, with no word', async () => {
    let answerHoldAgain = () => {};
    const holdAgainAnsweredAfter = new Promise<void>((resolve) => {
      answerHoldAgain = resolve;
    });
    const { shown, asked } = await aKioskWithCrm({ keepRefused: () => 'hold lapsed', holdAgain: 'revoked', holdAgainAnsweredAfter });
    await heldThenBowl(shown);
    const { draftId, row } = await draftOf(shown);
    expect(bodiesOf(asked, HoldVoucher.kind)).toHaveLength(2);
    if (row.discount?.kind !== 'voucher') throw new Error('the order holds the opening voucher');
    const swapped = { ...row.discount.voucher, voucherId: SWAPPED, name: 'Swapped voucher' };
    const applied = await shown.station.executor.execute('apply voucher', { draftId, voucher: swapped }, { kind: 'device', stationId: shown.station.binding.stationId });
    expect(applied.outcome).toBe('accepted');
    await shown.rounds();
    answerHoldAgain();
    await shown.rounds();
    await shown.station.effectsIdle();
    expect((await draftOf(shown)).row.discount).toMatchObject({ kind: 'voucher', voucher: { voucherId: SWAPPED } });
    expect(textOf('toast')).toBe(copy.en.memberAdded);
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([]);
  });

  it('revoked once the payment opened: the pay screen\'s paying keep is refused, and the bill keeps its voucher and its price (486 g at RM3.50 per 50 g less 100 g free is RM27.02, asked as RM27.00)', async () => {
    const { shown, asked } = await aKioskWithCrm({ keepRefused: ({ paying }) => (paying ? 'hold lapsed' : undefined), holdAgain: 'held' });
    await heldThenBowl(shown);
    await shown.press('review');
    await shown.press('continue');
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.rounds();
    shown.station.devices.scanner.scan('KM-CL-DMCC00000012');
    await shown.rounds();
    await shown.press('pay');
    await shown.rounds();
    const { draftId, row } = await draftOf(shown);
    expect(bodiesOf(asked, KeepDraftHolds.kind)).toContainEqual({ draftId, paying: true });
    expect(row.discount).toMatchObject({ kind: 'voucher', voucher: { voucherId: OPENING } });
    expect(bodiesOf(asked, GiveVoucherBack.kind)).toEqual([]);
    expect(shown.texts()).toContain(formatMoney('MY', BOWL_486_LESS_100_FREE_ROUNDED_SEN));
  });
});
