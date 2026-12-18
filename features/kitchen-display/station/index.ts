import { bindScreens, heldEvents } from '@makan/station/kit';
import { ItemCookingSet, KdsViewSet, KitchenDepartmentSet, feature } from '../domain/index.ts';
import { screens } from '../domain/values.ts';
import { Board } from './board.tsx';
import { KitchenDemo } from './demo.tsx';
import { SAMPLE_DEPARTMENTS, SAMPLE_ITEM_COOKING, SAMPLE_VIEWS } from './demo-orders.ts';

/**
 * The kitchen display's board (station kind `kds`), and a test outlet's
 * sample kitchen: Kampong Mala's departments, the department of each sample
 * menu item, and the demo shop's kds-2 as the soup team's screen, as the
 * command center would set them. Test outlets only (packages/station/src/sample.ts).
 */
export const station = bindScreens(feature.name, screens, { board: Board }, {
  sample: (groupId, { outlet, from }) =>
    heldEvents(groupId, '2026-11-06T09:00:00+08:00', 3, [
      ...SAMPLE_DEPARTMENTS.map((department) => ({ event: KitchenDepartmentSet, payload: department, outlet })),
      ...SAMPLE_ITEM_COOKING.map((item) => ({ event: ItemCookingSet, payload: { ...item, cookSeconds: null }, outlet })),
      ...SAMPLE_VIEWS.map((view) => ({ event: KdsViewSet, payload: view, outlet })),
    ], from),
  demo: KitchenDemo,
});
