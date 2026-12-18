import { defineRoutes } from '@makan/contracts/client';
import { ACCOUNTS_ROUTES } from './accounts.values.ts';
import { RECIPE_ROUTES } from './recipe.values.ts';
import { SALES_ROUTES } from './sales.values.ts';
import { SET_UP_ROUTES } from './setup.values.ts';
import { STOCK_PAGE_ROUTES } from './stock-pages.values.ts';
import { STOCK_STATION_ROUTES } from './stock-station.values.ts';

/**
 * wms's values entry: facts code outside the domain reads by value, with no
 * zod (rule R20). It only gathers each area's values module, so two areas'
 * PRs never edit the same file; `routes` gathers each area's pages (the
 * set-up's: setup.values.ts SET_UP_ROUTES; recipes: recipe.values.ts; accounts: accounts.values.ts; sales in: sales.values.ts; waste, counts and stock on hand: stock-pages.values.ts; the stock station app's: stock-station.values.ts).
 */
export const routes = defineRoutes({ ...SET_UP_ROUTES, ...RECIPE_ROUTES, ...ACCOUNTS_ROUTES, ...SALES_ROUTES, ...STOCK_PAGE_ROUTES, ...STOCK_STATION_ROUTES });

export * from './setup.values.ts';
export * from './recipe.values.ts';
export * from './accounts.values.ts';
export * from './location-check.values.ts';
export * from './sales.values.ts';
export * from './stock-pages.values.ts';
export * from './stock-station.values.ts';
export { DOCUMENT_KINDS, MOST_LINE_SEN, MOST_MOVEMENT_LINES, MOST_PROOF, MOST_STOCK_IN_CHARS } from './stock-in.values.ts';
export { STARTING_WASTE_REASONS, WASTE_PHOTO_LONGEST_SIDE, wasteQuantityTyped } from './waste.values.ts';
export { lastDayOf, monthAfter } from './stock-month.values.ts';
