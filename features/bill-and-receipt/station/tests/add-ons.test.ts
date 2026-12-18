// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { renderKiosk, renderSyncedKiosk, rowsOf, type RenderedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { OptionGroupSet } from '../../../menu-catalogue/domain/index.ts';
import { drafts } from '../../domain/index.ts';
import { copy } from '../copy.ts';
import { picksToSend } from '../order.tsx';

let kiosk: RenderedKiosk | SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const MALA_SOUP = '0192a1b2-0000-7000-8000-000000001701';
const MILD = '0192a1b2-0000-7000-8000-000000001705';
const SCRAMBLED_EGG = '0192a1b2-0000-7000-8000-000000001a11';
const CHEESE = '0192a1b2-0000-7000-8000-000000001a12';
const ADD_ONS = '0192a1b2-0000-7000-8000-000000001901';

async function stepper(shown: RenderedKiosk, optionId: string, label: 'Add one' | 'Remove one'): Promise<HTMLElement> {
  const button = document.querySelector<HTMLElement>(`[data-testid="option-${optionId}"] [aria-label^="${label}"]`);
  if (button === null) throw new Error(`option ${optionId} has no ${label}`);
  await act(() => {
    button.click();
    return Promise.resolve();
  });
  await shown.settle();
  return button;
}

async function malaSoupSheet(): Promise<RenderedKiosk> {
  const shown = await renderKiosk();
  kiosk = shown;
  await shown.press('start');
  await shown.press('dining-dine-in');
  shown.station.devices.scale.place(0);
  await shown.settle();
  shown.station.devices.scale.place(486);
  await shown.settle();
  await shown.press(`base-${MALA_SOUP}`);
  await shown.press(`spice-${MILD}`);
  return shown;
}

describe('bill-and-receipt kiosk, add-ons on a bowl taken with + and −, up to two of each (Joel 2026-12-15)', () => {
  it('the soup sheet offers Add-ons and Lotus root, and a third egg is not offered', async () => {
    const shown = await malaSoupSheet();
    expect(shown.texts()).toContain('Add-ons');
    expect(shown.texts()).toContain('Lotus root');
    await stepper(shown, SCRAMBLED_EGG, 'Add one');
    const egg = await stepper(shown, SCRAMBLED_EGG, 'Add one');
    expect(egg.getAttribute('aria-disabled')).toBe('true');
  });

  it('two eggs and a cheese at RM3.00 each add RM9.00 to a 486 g bowl at RM34.02, and are their own lines under the bowl at review, with their counts', async () => {
    const shown = await malaSoupSheet();
    await stepper(shown, SCRAMBLED_EGG, 'Add one');
    await stepper(shown, SCRAMBLED_EGG, 'Add one');
    await stepper(shown, CHEESE, 'Add one');
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    expect(shown.has('bowl-sheet')).toBe(false);
    expect(shown.texts()).toContain('RM43.02');
    await shown.press('review');
    expect(shown.texts()).toContain('Scrambled egg x2');
    expect(shown.texts()).toContain('Cheese x1');
    expect(shown.texts()).toContain('RM6.00');
  });

  it('cheese taken off the menu while the sheet holds one: Add to order says the choices changed, keeps the sheet open and adds no bowl', async () => {
    const shown = await renderSyncedKiosk();
    kiosk = shown;
    await shown.press('start');
    await shown.press('dining-dine-in');
    shown.station.devices.scale.place(0);
    await shown.rounds();
    shown.station.devices.scale.place(486);
    await shown.rounds();
    await shown.press(`base-${MALA_SOUP}`);
    await shown.press(`spice-${MILD}`);
    await stepper(shown, CHEESE, 'Add one');
    const eggOnly = { optionGroupId: ADD_ONS, name: 'Add-ons', nameMs: null, nameZh: null, min: 0, max: 4, mostOfOne: 2, defaultOption: null, shownAs: 'chips', onlyWith: null, options: [{ optionId: SCRAMBLED_EGG, name: 'Scrambled egg', nameMs: null, nameZh: null, price: 300, usesItem: null }] };
    shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-30T10:00:00+08:00', 16, [{ event: OptionGroupSet, payload: eggOnly }], shown.head() + 1));
    await shown.rounds();
    await shown.press('bowl-add');
    expect(shown.has('bowl-sheet')).toBe(true);
    expect(shown.texts()).toContain(copy.en.choicesChanged);
    const [draft] = (await rowsOf(shown.station, drafts)).values();
    expect(draft?.bowls).toEqual([]);
  });

  it('a group that needs a pick says Required, never Optional, and Add to order waits until it is picked (Joel 2026-12-16)', async () => {
    const shown = await renderSyncedKiosk();
    kiosk = shown;
    const pickOne = { optionGroupId: ADD_ONS, name: 'Add-ons', nameMs: null, nameZh: null, min: 1, max: 1, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: null, options: [{ optionId: SCRAMBLED_EGG, name: 'Scrambled egg', nameMs: null, nameZh: null, price: 300, usesItem: null }, { optionId: CHEESE, name: 'Cheese', nameMs: null, nameZh: null, price: 300, usesItem: null }] };
    shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-30T10:00:00+08:00', 16, [{ event: OptionGroupSet, payload: pickOne }], shown.head() + 1));
    await shown.rounds();
    await shown.press('start');
    await shown.press('dining-dine-in');
    shown.station.devices.scale.place(0);
    await shown.rounds();
    shown.station.devices.scale.place(486);
    await shown.rounds();
    await shown.press(`base-${MALA_SOUP}`);
    await shown.press(`spice-${MILD}`);
    expect(shown.texts()).toContain(copy.en.requiredOne);
    expect(shown.texts()).not.toContain(copy.en.optionalOne);
    const add = () => document.querySelector<HTMLElement>('[data-testid="bowl-add"]');
    expect(add()?.getAttribute('aria-disabled')).toBe('true');
    await shown.press(`option-${CHEESE}`);
    expect(add()?.getAttribute('aria-disabled')).not.toBe('true');
    await shown.press('bowl-add');
    if (shown.has('drink-offer')) await shown.press('offer-no');
    const [draft] = (await rowsOf(shown.station, drafts)).values();
    expect(draft?.bowls[0]?.choices).toEqual([{ optionGroupId: ADD_ONS, optionId: CHEESE, name: 'Cheese', price: 300, count: 1 }]);
  });

  it('a soup picked again on Add (its spice setting changed) clears the draft’s picks, so the sheet’s paid add-ons are sent again and never left off the bowl', () => {
    const cheese = { [CHEESE]: { optionGroupId: ADD_ONS, count: 1 } };
    expect(picksToSend(true, cheese, cheese)).toBe(true);
    expect(picksToSend(true, {}, cheese)).toBe(false);
    expect(picksToSend(false, cheese, cheese)).toBe(false);
    expect(picksToSend(false, cheese, {})).toBe(true);
  });
});
