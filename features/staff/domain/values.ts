import { defineRoutes } from '@makan/contracts/client';

/**
 * staff's values entry: facts code outside the domain reads by value, with no
 * zod (rule R20). Its one page is the command center's Staff page (fnb-pos
 * docs/spec/staff-roles.md section 3, "The command center").
 */
export const routes = defineRoutes({
  staff: { path: '/staff', access: 'staff', intent: "An owner or an operations manager lists the group's staff accounts, adds one with its role and its outlets or warehouses, changes an account's role and its outlets or warehouses, and ends an account." },
});

/** The most outlets one command names for an outlet manager: a bound on what a request carries, far past any group's outlets. */
export const MOST_OUTLETS = 200;

/** The most stock locations one command names for a warehouse manager: a bound on what a request carries, far past any group's warehouses. */
export const MOST_STOCK_LOCATIONS = 200;
