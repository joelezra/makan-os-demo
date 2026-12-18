import { defineRoutes, defineScreens } from '@makan/contracts/client';

/**
 * The values entry: facts code outside the domain reads by value (the pages,
 * the checks, the feature map), with no zod (rule R20). Routes are data: the
 * ui surface binds a page to each.
 */
export const routes = defineRoutes({
  tally: { path: '/template/tally', access: 'staff', intent: "Staff see the group's tally." },
});

/** Screens are data too: the station surface binds a screen component to each (bindScreens, rule T10), shown on the station kinds it names. */
export const screens = defineScreens({
  tally: { kinds: ['kds'], intent: "Staff see the group's tally on a station." },
});
