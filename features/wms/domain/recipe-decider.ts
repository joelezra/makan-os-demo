import { GROUP_ROW, accept, addDaysToDate, businessDayAt, deciderFor, marketAt, refuse, row, type Instant } from '@makan/contracts';
import { itemList } from '../../menu-item-list/domain/index.ts';
import { market } from '../../organisation/domain/index.ts';
import type { declared } from './manifest.ts';
import { itemOf, itemRows, present, type GroupMarket } from './movement-decide.ts';
import { CalendarDate } from './movement.ts';
import { RecipeEnded, RecipeSet, recipes } from './recipe.ts';

const { on } = deciderFor<typeof declared>();

const nextDayAt = (groupMarket: GroupMarket, at: Instant) => {
  const local = marketAt(undefined, groupMarket);
  const today = businessDayAt(at, { utcOffsetMinutes: local.utcOffsetMinutes, timezone: local.timezone, reportingHour: 0 }).date;
  return CalendarDate.parse(addDaysToDate(today, 1));
};

/**
 * The recipe handlers (wms.md 5.1), each judging its refusals in the order
 * the manifest declares them. A recipe reads the menu item list, the kernel
 * list both the menu and WMS read, and nothing of POS (F18).
 */
export const recipeDecider = {
  'set recipe': on('set recipe', {
    load: (command) => ({ menuItem: row(itemList, command.body.menuItemId), market: row(market, GROUP_ROW), ...itemRows(command.body.lines.map((line) => line.stockItemId)) }),
    decide(state, command) {
      const { body } = command;
      if (state.menuItem === undefined) return refuse('unknown menu item', { menuItemId: body.menuItemId });
      if (!state.menuItem.active) return refuse('menu item ended', { menuItemId: body.menuItemId });
      const tomorrow = nextDayAt(state.market?.market, command.issuedAt);
      if (body.startsOn !== undefined && body.startsOn < tomorrow) return refuse('recipe starts before tomorrow', { startsOn: body.startsOn, tomorrow });
      const twice = body.lines.find((line, index) => body.lines.findIndex((other) => other.stockItemId === line.stockItemId) !== index);
      if (twice !== undefined) return refuse('stock item named twice', { stockItemId: twice.stockItemId });
      const unknown = body.lines.find((line) => itemOf(state, line.stockItemId) === undefined);
      if (unknown !== undefined) return refuse('unknown stock item', { stockItemId: unknown.stockItemId });
      const ended = body.lines.find((line) => itemOf(state, line.stockItemId)?.endedAt !== null);
      if (ended !== undefined) return refuse('stock item ended', { stockItemId: ended.stockItemId });
      const lines = body.lines.map((line) => ({ ...line, baseUnit: present(itemOf(state, line.stockItemId), line.stockItemId).baseUnit }));
      return accept([RecipeSet.emit({ menuItemId: body.menuItemId, startsOn: body.startsOn ?? tomorrow, perGramsSold: body.perGramsSold, lines }, {})]);
    },
  }),

  'end recipe': on('end recipe', {
    load: (command) => ({ menuItem: row(itemList, command.body.menuItemId), recipe: row(recipes, command.body.menuItemId), market: row(market, GROUP_ROW) }),
    decide(state, command) {
      const { body } = command;
      if (state.menuItem === undefined) return refuse('unknown menu item', { menuItemId: body.menuItemId });
      const stopsOn = nextDayAt(state.market?.market, command.issuedAt);
      const inForce = (state.recipe?.versions ?? []).filter((version) => version.startsOn <= stopsOn).at(-1);
      if (inForce?.lines == null) return refuse('no recipe', { menuItemId: body.menuItemId });
      return accept([RecipeEnded.emit({ menuItemId: body.menuItemId, stopsOn }, {})]);
    },
  }),
};
