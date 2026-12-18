// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { renderKiosk, renderSyncedKiosk, rowsOf, terminalByHand, type RenderedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { OrdersWithoutABowlSet, draftPayments } from '../../domain/index.ts';
import { copy } from '../copy.ts';

let kiosk: RenderedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const allowed = { event: OrdersWithoutABowlSet, payload: { allowed: true, was: false }, atStationOutlet: true };
const disabled = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.getAttribute('aria-disabled') === 'true';
const text = (testID: string) => document.querySelector(`[data-testid="${testID}"]`)?.textContent ?? '';

async function onMenu(synced: Parameters<typeof renderKiosk>[2] = []): Promise<RenderedKiosk> {
  kiosk = await renderKiosk(undefined, {}, synced);
  const shown = kiosk;
  await shown.press('start');
  await shown.press('dining-dine-in');
  return shown;
}

/** + on the first drink tile, as a diner taps it. */
async function addDrink(shown: RenderedKiosk | SyncedKiosk): Promise<void> {
  await shown.press('rail-drinks');
  const [tile] = shown.testIDs('count-');
  if (tile === undefined) throw new Error('the sample menu has no drink');
  const plus = document.querySelector<HTMLElement>(`[data-testid="${tile}"] [aria-label^="${copy.en.inc.split('{')[0] ?? ''}"]`);
  if (plus === null) throw new Error('no + on the tile');
  await act(() => {
    plus.click();
    return Promise.resolve();
  });
  await shown.settle();
}

/** Orders without a bowl (Joel 2026-11-29): an outlet setting, off until a manager allows it. */
describe('bill-and-receipt kiosk, orders without a bowl', () => {
  it('an outlet that does not allow them keeps Review off on drinks alone, asking for a bowl', async () => {
    const shown = await onMenu();
    await addDrink(shown);
    expect(disabled('review')).toBe(true);
    expect(text('why-not')).toBe(copy.en.addBowlFirst);
  });

  it('an outlet that allows them keeps Review off on an empty order, asking for something', async () => {
    await onMenu([allowed]);
    expect(disabled('review')).toBe(true);
    expect(text('why-not')).toBe(copy.en.addItemFirst);
  });

  it('allowed, a drink alone is reviewed, asks for the buzzer and no clip, and goes on to pay', async () => {
    const shown = await onMenu([allowed]);
    await addDrink(shown);
    expect(disabled('review')).toBe(false);
    await shown.press('review');
    expect(shown.texts()).toContain(copy.en.taxNoteNoBowl);
    expect(text('change')).toBe(copy.en.addABowl);
    await shown.press('continue');
    expect(shown.texts()).toContain(copy.en.tagsTitleNoBowl);
    expect(shown.testIDs('clip-')).toEqual([]);
    expect(shown.has('pay')).toBe(false);
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.settle();
    expect(shown.has('pay')).toBe(true);
  });
});

/** The manager turns the setting in the command centre while a diner is at the kiosk, and the kiosk syncs it. */
async function setInCommandCentre(shown: SyncedKiosk, to: boolean): Promise<void> {
  const { outletId, businessDay } = shown.station.context();
  if (businessDay === null) throw new Error('the kiosk has no open business day');
  shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-30T10:00:00+08:00', 29, [{ event: OrdersWithoutABowlSet, payload: { allowed: to, was: !to }, outlet: { outletId, businessDay } }], shown.head() + 1));
  await shown.rounds();
}

describe('bill-and-receipt kiosk, the setting changed while a diner orders', () => {
  it('allowed mid-order, Review comes on for the drinks already there; stopped again, it goes off and asks for a bowl', async () => {
    const shown = await renderSyncedKiosk();
    kiosk = shown;
    await shown.press('start');
    await shown.press('dining-dine-in');
    await addDrink(shown);
    expect(disabled('review')).toBe(true);
    await setInCommandCentre(shown, true);
    expect(disabled('review')).toBe(false);
    await setInCommandCentre(shown, false);
    expect(disabled('review')).toBe(true);
    expect(text('why-not')).toBe(copy.en.addBowlFirst);
  });

  it('an order already reviewed is paid and billed under the setting it was reviewed with', async () => {
    const hand = terminalByHand();
    const shown = await renderSyncedKiosk(undefined, hand.devices);
    kiosk = shown;
    await shown.press('start');
    await shown.press('dining-dine-in');
    await setInCommandCentre(shown, true);
    await addDrink(shown);
    await shown.press('review');
    await setInCommandCentre(shown, false);
    await shown.press('continue');
    expect(shown.texts()).toContain(copy.en.tagsTitleNoBowl);
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.rounds();
    await shown.press('pay');
    await shown.press('pay-card');
    expect(hand.answer()).toBe(true);
    await shown.station.effectsIdle();
    await shown.settle();
    expect(text('done-buzzer')).toBe('7');
    const [payment] = (await rowsOf(shown.station, draftPayments)).values();
    expect(payment?.bill).not.toBeNull();
  });
});

describe('bill-and-receipt kiosk, the tags page of an order with no bowl', () => {
  it('shows the buzzer with no step number, says a scanned clip is not needed, and keeps the buzzer picture once scanned and after Back from Pay', async () => {
    const shown = await onMenu([allowed]);
    await addDrink(shown);
    await shown.press('review');
    await shown.press('continue');
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    expect(text('buzzer')).not.toMatch(/^1/);
    shown.station.devices.scanner.scan('KM-CL-DMCC00000003');
    await shown.settle();
    expect(shown.texts()).toContain(copy.en.noClipNeeded);
    shown.station.devices.scanner.scan('KM-BZ-DMBZ00000007');
    await shown.settle();
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    await shown.press('pay');
    await shown.press('back');
    expect(shown.texts()).toContain(copy.en.tagsTitleNoBowl);
    expect(shown.has('scan-demo-buzzer')).toBe(true);
    expect(shown.has('scan-demo-clip')).toBe(false);
    expect(text('buzzer-number')).toBe('7');
    expect(shown.testIDs('clip-')).toEqual([]);
  });
});
