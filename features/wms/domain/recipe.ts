import { z } from 'zod';
import { GROUP_KIND, MenuItemId, defineCommand, defineEvent, defineProjection } from '@makan/contracts';
import { BaseUnits, CalendarDate } from './movement.ts';
import { BaseUnit, StockItemId } from './setup.ts';
import { MOST_GRAMS_SOLD, MOST_RECIPE_LINES } from './recipe.values.ts';

const PerGramsSold = z.number().int().min(1).max(MOST_GRAMS_SOLD).nullable();

const RecipeLineGiven = z.object({ stockItemId: StockItemId, baseUnits: BaseUnits });

const RecipeLine = RecipeLineGiven.extend({ baseUnit: BaseUnit });

export const SetRecipe = defineCommand({
  kind: 'set recipe',
  intent:
    "Sets what one sale of a menu item uses of stock items (wms.md 5.1): each line a stock item and the quantity it uses, in its base units, per sale or, for a menu item sold by weight, per that many grams sold (per 50 g, per 100 g), so what a sale used is its quantity sold over the basis, times each line. The recipe is the only link between the menu item list (PLU) and the stock items (SKU); a menu item with a recipe is one the owner counts this way, and the self-serve counter never has one. A stock-using option (a soup base, an add-on) is a menu item of its own with its own recipe, never a line of another's. A change applies from the day given, tomorrow if none and never sooner, so no day is worked out under two recipes; it replaces any version that starts on that day or later. Refused, with nothing recorded: a menu item not on the list or taken off it; a start before tomorrow; a stock item not on the list or taken off it; a stock item named on two lines.",
  actorKinds: ['staff', 'system'],
  schema: z.object({ menuItemId: MenuItemId, startsOn: CalendarDate.optional(), perGramsSold: PerGramsSold.default(null), lines: z.array(RecipeLineGiven).min(1).max(MOST_RECIPE_LINES) }),
});

const EndRecipe = defineCommand({
  kind: 'end recipe',
  intent: 'Stops counting a menu item by its recipe (wms.md 5.1), from the next day; the days before keep the recipe they were worked out under, and the menu item may be given a recipe again. A menu item with no recipe in force from the next day is refused.',
  actorKinds: ['staff', 'system'],
  schema: z.object({ menuItemId: MenuItemId }),
});

export const recipeCommands = [SetRecipe, EndRecipe] as const;

export const RecipeSet = defineEvent({
  kind: 'recipe set',
  version: 1,
  intent: "A menu item's recipe was set: the day it starts on, its basis (per sale, or per that many grams sold), each stock item it uses and the quantity, in base units, with the base unit it is in.",
  payload: z.object({ menuItemId: MenuItemId, startsOn: CalendarDate, perGramsSold: PerGramsSold, lines: z.array(RecipeLine).min(1).max(MOST_RECIPE_LINES) }),
  traits: GROUP_KIND,
});

export const RecipeEnded = defineEvent({
  kind: 'recipe ended',
  version: 1,
  intent: "A menu item's recipe ended: the day it stops on is the first day sales of it use no stock items.",
  payload: z.object({ menuItemId: MenuItemId, stopsOn: CalendarDate }),
  traits: GROUP_KIND,
});

export const recipeEvents = [RecipeSet, RecipeEnded] as const;

export const recipeCommandEntries = {
  'set recipe': { command: SetRecipe, emits: ['recipe set'], refuses: ['unknown menu item', 'menu item ended', 'recipe starts before tomorrow', 'stock item named twice', 'unknown stock item', 'stock item ended'] },
  'end recipe': { command: EndRecipe, emits: ['recipe ended'], refuses: ['unknown menu item', 'no recipe'] },
} as const;

export const recipeEventEntries = {
  'recipe set': RecipeSet,
  'recipe ended': RecipeEnded,
} as const;

const RecipeVersion = z.object({ startsOn: CalendarDate, perGramsSold: PerGramsSold, lines: z.array(RecipeLine).nullable() });

/**
 * Each menu item's recipe, as versions by the day each applies from, oldest
 * first: what WMS reads to work out what a sale used. The version in force
 * on a day is the last one from that day or earlier; one with no lines means
 * the menu item was not counted by recipe from then.
 */
export const recipes = defineProjection({
  name: 'menu-item-recipes',
  intent: "Each menu item's recipe: every version, oldest first, with the day it starts on, its basis (per sale, or per that many grams sold) and each stock item it uses and its quantity in base units, or none from the day it ended; what sales are worked out against, on the version in force on the sale's day.",
  consumes: [RecipeSet, RecipeEnded],
  row: z.object({ menuItemId: MenuItemId, versions: z.array(RecipeVersion) }),
  query: z.object({ menuItemId: MenuItemId.optional() }),
  keyOf: (event) => event.payload.menuItemId,
  apply: (row, event) => {
    const { menuItemId } = event.payload;
    const version = event.kind === 'recipe set' ? { startsOn: event.payload.startsOn, perGramsSold: event.payload.perGramsSold, lines: event.payload.lines } : { startsOn: event.payload.stopsOn, perGramsSold: null, lines: null };
    const kept = (row?.versions ?? []).filter((earlier) => earlier.startsOn < version.startsOn);
    return { menuItemId, versions: [...kept, version] };
  },
});

export const recipeProjections = [recipes] as const;
