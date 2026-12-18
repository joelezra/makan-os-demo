// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { fill, heldEvents } from '@makan/station/kit';
import { renderSyncedKiosk, type SyncedKiosk } from '@makan/station/testing';
import { MinimumWeightSet } from '../../domain/index.ts';
import { copy } from '../copy.ts';

let kiosk: SyncedKiosk | undefined;
afterEach(async () => {
  await kiosk?.unmount();
  kiosk = undefined;
});

/**
 * Journey bill-and-receipt.settings-reach-kiosk on the screen (fnb-pos
 * docs/spec/station-sync.md section 7): an outlet setting the manager changes
 * in the cloud shows on a kiosk that is already selling, on its next sync
 * round, with no tap to redraw it.
 */
describe('bill-and-receipt kiosk, synced with its cloud', () => {
  it('asks for more grams by the new minimum bowl once the cloud sets it, while the diner has a bowl on the scale', async () => {
    kiosk = await renderSyncedKiosk();
    const shown = kiosk;
    await shown.press('start');
    await shown.press('dining-dine-in');
    const [base] = shown.testIDs('base-');
    if (base === undefined) throw new Error('the sample menu has no base');
    await shown.press(base);
    shown.station.devices.scale.place(150);
    await shown.settle();
    expect(shown.texts()).toContain(fill(copy.en.addMore, { n: 50 }));
    const { outletId, businessDay } = shown.station.context();
    if (businessDay === null) throw new Error('the kiosk has no open business day');
    shown.publish(heldEvents(shown.station.binding.groupId, '2026-11-18T09:00:00+08:00', 9, [{ event: MinimumWeightSet, payload: { grams: 250, was: 200 }, outlet: { outletId, businessDay } }], shown.head() + 1));
    await shown.rounds();
    expect(shown.texts()).toContain(fill(copy.en.addMore, { n: 100 }));
  });
});
