// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { renderSyncedKiosk, rowsOf, type SyncedKiosk } from '@makan/station/testing';
import { ItemMarkedSoldOut } from '../../../menu-catalogue/domain/index.ts';
import { drafts } from '../../domain/index.ts';
import { copy } from '../copy.ts';

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

const addDisabled = () => document.querySelector('[data-testid="bowl-add"]')?.getAttribute('aria-disabled') === 'true';

/** A synced kiosk on its order page, the last bowl lifted off and a new one on the scale. */
async function onOrderPage(): Promise<SyncedKiosk> {
  const shown = await renderSyncedKiosk();
  kiosk = shown;
  await shown.press('start');
  await shown.press('dining-dine-in');
  shown.station.devices.scale.place(0);
  await shown.rounds();
  shown.station.devices.scale.place(486);
  await shown.rounds();
  return shown;
}

/** The manager marks the item sold out in the command centre, and the kiosk syncs it. */
async function markSoldOut(shown: SyncedKiosk, itemId: string): Promise<void> {
  const { outletId, businessDay } = shown.station.context();
  if (businessDay === null) throw new Error('the kiosk has no open business day');
  shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-30T10:00:00+08:00', 16, [{ event: ItemMarkedSoldOut, payload: { itemId }, outlet: { outletId, businessDay } }], shown.head() + 1));
  await shown.rounds();
}

async function theDraft(shown: SyncedKiosk) {
  const [draft] = (await rowsOf(shown.station, drafts)).values();
  if (draft === undefined) throw new Error('the kiosk has no draft');
  return draft;
}

async function pickFirstSpice(shown: SyncedKiosk): Promise<void> {
  const [spice] = shown.testIDs('spice-');
  if (spice !== undefined) await shown.press(spice);
}

describe('a soup sold out while its sheet is open', () => {
  it('shows the sheet sold out, keeps Add off, and adds no bowl', async () => {
    const shown = await onOrderPage();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    await pickFirstSpice(shown);
    expect(addDisabled()).toBe(false);
    await markSoldOut(shown, base.slice('base-'.length));
    expect(shown.has('bowl-sheet')).toBe(true);
    expect(shown.texts()).toContain(copy.en.soldOut);
    expect(shown.texts()).toContain(copy.en.soupSoldOut);
    expect(shown.texts()).not.toContain(copy.en.needSoup);
    expect(addDisabled()).toBe(true);
    await shown.press('bowl-add');
    expect((await theDraft(shown)).bowls).toEqual([]);
  });

  it('never bills a soup the draft picked before it sold out', async () => {
    const shown = await onOrderPage();
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    const itemId = base.slice('base-'.length);
    // The draft already holds the soup (an Add refused for a reading that was not steady leaves it so).
    const [draftId] = (await rowsOf(shown.station, drafts)).keys();
    if (draftId === undefined) throw new Error('the kiosk has no draft');
    const device = { kind: 'device', stationId: shown.station.binding.stationId } as const;
    expect((await shown.station.executor.execute('pick base', { draftId, itemId }, device)).outcome).toBe('accepted');
    await markSoldOut(shown, itemId);
    // Its tile no longer opens a sheet, and the kiosk's own order logic refuses the bowl too, whatever a screen shows.
    await shown.press(base);
    expect(shown.has('bowl-sheet')).toBe(false);
    const weighed = await shown.station.executor.execute('weigh bowl', { draftId }, device);
    expect(weighed.outcome === 'refused' && weighed.refusal).toBe('sold out');
    expect((await theDraft(shown)).bowls).toEqual([]);
  });
});
