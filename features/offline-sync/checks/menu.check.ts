import { defineChecks } from '@makan/cli/kit';
import { feature as menuCatalogue } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { feature } from '../domain/index.ts';

/** On any target: the menu a station keeps and sells from while offline reads, whatever it holds. */
export const menuChecks = defineChecks(feature, (check) => [
  check('the menu a station sells from offline reads', { writes: false }, async (t) => {
    t.expect(Array.isArray(await t.alongside(menuCatalogue).show(MENU.menuItems))).toBe(true);
  }),
]);
