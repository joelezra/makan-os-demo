import { DemoButtons, DemoGroup, useBinding, useHold, useRows } from '@makan/station/kit';
import { ItemMarkedAvailable, ItemMarkedSoldOut, menuItems, soldOutItems } from '../domain/index.ts';
import { MENU_SECTIONS, SELLS_OUT } from '../domain/values.ts';

/**
 * Demo panel only, beside the laptop's kiosk: an item marked sold out or
 * available again, as if the outlet's manager marked it in the command centre
 * and it came down to the station. Shows the kiosk grey the item and refuse it.
 */
export function MenuDemo() {
  const hold = useHold();
  const { outletId } = useBinding();
  const menu = useRows(menuItems);
  const soldOut = new Set<string>((useRows(soldOutItems)?.get(outletId)?.items ?? []).map((item) => item.itemId));
  if (hold === undefined || menu === undefined) return null;
  const items = [...menu.entries()]
    .flatMap(([itemId, item]) => (item.active && item.price !== null && (SELLS_OUT as readonly string[]).includes(item.price.section) ? [{ itemId, name: item.name, rank: MENU_SECTIONS.indexOf(item.price.section), position: item.position ?? 0 }] : []))
    .sort((a, b) => a.rank - b.rank || a.position - b.position);
  return (
    <DemoGroup title="Outlet setting: sold out" note={soldOut.size === 0 ? 'Tap an item to mark it sold out. Tap it again to mark it available.' : `${String(soldOut.size)} sold out. Tap one again to mark it available.`}>
      <DemoButtons
        columns={2}
        choices={items.map(({ itemId, name }) => ({ value: itemId, label: soldOut.has(itemId) ? `${name} (sold out)` : name }))}
        onChoose={(itemId) => {
          hold([{ event: soldOut.has(itemId) ? ItemMarkedAvailable : ItemMarkedSoldOut, payload: { itemId }, atStationOutlet: true }]);
        }}
      />
    </DemoGroup>
  );
}
