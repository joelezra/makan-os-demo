import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { defineRoutes, marketOf, type Market } from '@makan/contracts/client';

/** How many days a crew sign-up link stays open, as the manager who adds it picks: J02 range, default a week (fnb-pos docs/spec/staff-app.md A2). */
export const SIGN_UP_LINK_DAYS = { min: 1, max: 30, default: 7 } as const;

/** Digits in a crew PIN: the sign-up PIN a manager gives with the link, and the PIN a crew member signs in and pays with (A2, A13). */
export const PIN_DIGITS = 6;

/** Wrong PINs before a sign-up link or a crew member's sign-in locks (A2). */
export const MOST_PIN_ATTEMPTS = 5;

/** The crew statuses a crew member moves through: registered and waiting on a manager, approved and working, declined, or ended (A2, A3). */
export const CREW_STATUSES = ['pending', 'admitted', 'declined', 'ended'] as const;
export type CrewStatus = (typeof CREW_STATUSES)[number];

export const routes = defineRoutes({
  crewJoin: { path: '/crew/join/:groupId', access: 'public', intent: "A sign-up link lands here on a new crew member's phone: the PIN their manager gave with the link, their phone number, their name and a PIN of their own; then they wait for a manager to approve them." },
  crewMembers: { path: '/crew/members', access: 'staff', intent: "A manager's crew list: who waits on approval, who works at which outlet, who left; approve, decline or end, and make a sign-up link with its PIN." },
});

/** The names another feature's page reads by (F04): the staff app signs a crew member in and reads their own crew row; the roster pages name crew by their row. */
export const CREW = { feature: 'crew', signIn: 'sign-in-crew-member', signedIn: 'crew member signed in', crewMembers: 'crew-members', colleagues: 'crew-colleagues' } as const;

/** A crew member's pass in a phone's storage, per group: the staff app writes it at sign-in and sends it with every call. */
export const crewPassKey = (groupId: string): string => `makan.crew-pass.${groupId}`;

/** The query a sign-up link's address carries its token under. */
export const SIGN_UP_TOKEN_PARAM = 'link';

/** A phone as a crew member types it, in E.164, read in the group's market when it has no country code; null when it is no valid number. */
export function crewPhoneOf(raw: string, market: Market | undefined): string | null {
  const parsed = parsePhoneNumberFromString(raw.trim(), marketOf(market).phone.country);
  return parsed?.isValid() === true ? parsed.number : null;
}

/** A PIN as typed is exactly PIN_DIGITS digits. */
export const isPin = (typed: string): boolean => new RegExp(`^\\d{${String(PIN_DIGITS)}}$`).test(typed);
