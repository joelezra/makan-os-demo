import { defineRoutes, defineScreens } from '@makan/contracts/client';

/**
 * The values entry: facts code outside the domain reads by value, with no
 * zod (rule R20). business-day has no pages yet: the command center's close
 * and reopen buttons come with the outlet page.
 */
export const routes = defineRoutes({});

/** The longest reason a manager gives, in characters after trimming (business-day-close.md B14). */
export const REASON_MOST = 200;

/** What a station did with a manager's order it did not apply (B12). */
export const IGNORED_BECAUSE = ['another day', 'already closed', 'not closed', 'superseded', 'another outlet', 'not from a manager', 'unreadable'] as const;

/** Why a station could not take an order it holds at all: it names no manager, or its payload does not parse (H4). It is answered, never thrown. */
export const UNREADABLE_BECAUSE = ['not from a manager', 'unreadable'] as const;

/** Who closed a station's day: a manager's order, or the station itself at the auto-close time (B7). */
export const CLOSED_BY = ['manager', 'auto-close'] as const;

/** The two orders a manager gives a business day. */
export const ORDER_KINDS = ['close', 'reopen'] as const;

/** The station screens: none yet. The closed screen ("Closed for today", section 6) comes with the next slice. */
export const screens = defineScreens({});
