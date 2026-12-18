import { useState } from 'react';
import { marketFormat, useShown, useStaffSession } from '@makan/command-center/kit';
import { CREW } from '../../crew/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { crew, organisation, type CrewRow } from './reads.ts';
import { office } from './office.strings.ts';

/** The market's formats, shared by the managers' roster pages. */
export const format = marketFormat();

/** What every managers' roster page reads first: who is signed in, the outlets they hold and the one chosen, and the crew's names. */
export function useOffice(groupId: string) {
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const outlets = useShown(organisation, groupId, ORGANISATION.outlets, { limit: 500 });
  const members = useShown(crew, groupId, CREW.crewMembers);
  const [picked, setPicked] = useState('');
  const outletId = picked === '' ? (outlets.rows[0]?.outletId ?? '') : picked;
  const nameOf = (crewMemberId: string): string => members.rows.find((row: CrewRow) => row.crewMemberId === crewMemberId)?.identity?.name ?? office.common.unnamed;
  const outletName = (id: string): string => outlets.rows.find((outlet) => outlet.outletId === id)?.name ?? '';
  return { staff, outlets, members, outletId, pickOutlet: setPicked, nameOf, outletName };
}

const DAY_MS = 86_400_000;
const daysSinceEpoch = (calendarDate: string): number => {
  const [year = 0, month = 1, day = 1] = calendarDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};
const calendarDateOf = (days: number): string => new Date(days * DAY_MS).toISOString().slice(0, 10);

/** A calendar date some days after another, both ISO YYYY-MM-DD. */
export const addDays = (calendarDate: string, days: number): string => calendarDateOf(daysSinceEpoch(calendarDate) + days);

/** The Monday on or before a calendar date. */
export const mondayOf = (calendarDate: string): string => {
  const days = daysSinceEpoch(calendarDate);
  return calendarDateOf(days - ((days + 3) % 7));
};

const offsetMs = format.facts.utcOffsetMinutes * 60_000;

/** An instant as the market's wall clock writes it in a datetime-local field, YYYY-MM-DDTHH:MM. */
export const wallClockOf = (instant: string): string => new Date(Date.parse(instant) + offsetMs).toISOString().slice(0, 16);

/** A datetime-local field's YYYY-MM-DDTHH:MM, read on the market's wall clock, as an instant; null when it is not one. */
export const instantOf = (wallClock: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wallClock)) return null;
  const [date = '', time = ''] = wallClock.split('T');
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const at = daysSinceEpoch(date) * DAY_MS + (hours * 60 + minutes) * 60_000;
  return Number.isNaN(at) ? null : new Date(at - offsetMs).toISOString();
};
