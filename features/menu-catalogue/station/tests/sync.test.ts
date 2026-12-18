import { describe, expect, it } from 'vitest';
import { heldEvents } from '@makan/station/kit';
import { syncedStation } from '@makan/station/testing';
import { ItemCreated, ItemDeactivated } from '../../../menu-item-list/domain/index.ts';
import { ListingSet, PriceOrTariffChanged, menuItems } from '../../domain/index.ts';

/**
 * Journey menu-catalogue.menu-reaches-kiosk (fnb-pos docs/spec/station-sync.md
 * section 7): a new item, a price change or a removed item the owner records in
 * the cloud reaches the outlet's kiosk on its next sync.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const at = '2026-11-18T09:00:00+08:00';
const rice = '0192a1b2-0000-7000-8000-000000002001';
const egg = '0192a1b2-0000-7000-8000-000000002002';
const onTheList = (itemId: string, name: string) => ({ event: ItemCreated, payload: { itemId, name, code: null, category: null, pieceGrams: null } });
const onSale = (itemId: string, position: number, unitPrice: number) => ({ event: ListingSet, payload: { itemId, listingId: itemId, price: { section: 'add-on', unitPrice }, position, orderSources: ['unattended', 'cashier'], optionGroups: [] } });
type MenuRow = { readonly name: string; readonly price: { readonly unitPrice?: number }; readonly active: boolean };

describe('the menu reaches a synced kiosk', () => {
  it('shows a new item, a new price and a removed item once the kiosk syncs', async () => {
    const first = heldEvents(groupId, at, 7, [onTheList(rice, 'White rice'), onSale(rice, 1, 150)]);
    const kiosk = await syncedStation(first);
    const rows = async () => (await kiosk.station.executor.rows(menuItems)) as ReadonlyMap<string, MenuRow>;
    expect((await rows()).get(rice)).toMatchObject({ name: 'White rice', price: { unitPrice: 150 }, active: true });

    kiosk.publish(
      heldEvents(
        groupId,
        at,
        7,
        [onTheList(egg, 'Fried egg'), onSale(egg, 2, 180), { event: PriceOrTariffChanged, payload: { itemId: rice, price: { section: 'add-on', unitPrice: 170 }, was: { section: 'add-on', unitPrice: 150 } } }],
        3,
      ),
    );
    expect((await rows()).has(egg)).toBe(false);
    await kiosk.catchUp();
    expect((await rows()).get(egg)).toMatchObject({ name: 'Fried egg', active: true });
    expect((await rows()).get(rice)).toMatchObject({ price: { unitPrice: 170 } });

    kiosk.publish(heldEvents(groupId, at, 7, [{ event: ItemDeactivated, payload: { itemId: egg } }], 6));
    await kiosk.catchUp();
    expect((await rows()).get(egg)).toMatchObject({ active: false });
  });
});
