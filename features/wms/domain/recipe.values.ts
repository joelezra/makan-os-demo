/** The most stock items one recipe uses: a bound on what a request holds. */
export const MOST_RECIPE_LINES = 50;

/** The most grams sold a recipe's lines may be given per: a bound on what a request holds. */
export const MOST_GRAMS_SOLD = 10_000;

/**
 * The recipes page in the command center (wms.md 5.1): a recipe is the
 * business's choice (rule J02), so the owner sets it there. values.ts
 * gathers it into the feature's routes.
 */
export const RECIPE_ROUTES = {
  recipes: { path: '/stock/recipes', access: 'staff', intent: "Each menu item's recipe: what one sale uses of stock items, per sale or per that many grams sold, with every version and the day it starts on; the owner sets a recipe from tomorrow or a later day, and ends one, and a menu item with none is not counted against stock." },
} as const;
