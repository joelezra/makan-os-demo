import { countryName, flagOf, type Choice, type MarketFormat, type SheetCell } from '@makan/command-center/kit';
import { GENDERS, UTM_MEDIUMS, countryOfPhone } from '../domain/values.ts';
import type { OutletRow } from '../../organisation/domain/index.ts';
import type { Details, Exported } from './reveal.ts';
import type { CrmRow } from './reads.ts';
import { t } from './strings.ts';

/**
 * What narrows the members list besides the search, over the rows the page
 * read: the source tag, how the member came (the utm medium), the country of
 * their phone, gender, an age band from the year of birth, the birthday's
 * month and the date joined. Gender, age and birthday month read the
 * details a manager's reveal answered (reveal.ts). Sign-up asks all three, so
 * none offers "Not given": a member without one (who joined before it was
 * asked) shows only under "All", as does one whose details have not loaded.
 * The export writes the members the list would show, and more of each:
 * the full phone and the birthday's day, month and year, for a manager
 * only, each export recorded (`export members`, sheetOf below).
 */

/** A member's standing as the export writes it: their tier and the cashback they hold, in minor units (standing-of.ts). */
export interface Held {
  readonly tier: string;
  readonly cashbackSen: number;
}

/** The `members` row as the query route answers it for staff: crm's row, with the masked phone and name the cloud joins. */
export type MemberRow = CrmRow<'members'>;

/** Whole years from the year of birth at the page's business date (its market date): the year only, as no more is shown to staff. */
export const ageOf = (yearOfBirth: number | null | undefined, today: string): number | null => (yearOfBirth == null ? null : Number(today.slice(0, 4)) - yearOfBirth);

/** Any value: no source tag, medium, country or gender can be it. */
export const ALL = '*';
/** A field the member did not give. */
export const NONE = '-';

/** Age bands: from, to (inclusive), or no upper end. */
const BANDS = [
  [0, 17],
  [18, 24],
  [25, 34],
  [35, 44],
  [45, 54],
  [55, null],
] as const;

export interface Filters {
  readonly source: string;
  readonly medium: string;
  readonly country: string;
  readonly gender: string;
  readonly age: string;
  readonly birthMonth: string;
  /** Calendar dates, `YYYY-MM-DD`, or '' for no bound. */
  readonly from: string;
  readonly until: string;
}

export const NO_FILTERS: Filters = { source: ALL, medium: ALL, country: ALL, gender: ALL, age: ALL, birthMonth: ALL, from: '', until: '' };

/** How many filters are on: what the Filters button counts. */
export const activeOf = (filters: Filters) => (Object.keys(NO_FILTERS) as (keyof Filters)[]).filter((key) => filters[key] !== NO_FILTERS[key]).length;

export const countryOf = (member: MemberRow): string | null => (member.identity?.phone == null ? null : countryOfPhone(member.identity.phone));

const bandOf = (year: number | null | undefined, thisYear: number): string => {
  if (year == null) return NONE;
  const age = thisYear - year;
  const band = BANDS.find(([from, to]) => age >= from && (to === null || age <= to));
  return band === undefined ? NONE : String(band[0]);
};

export function matches(member: MemberRow, filters: Filters, format: MarketFormat, thisYear: number, details: Details | undefined): boolean {
  const given = (value: string | number | null | undefined) => (value == null ? NONE : String(value));
  if (filters.source !== ALL && member.source !== filters.source) return false;
  if (filters.medium !== ALL && given(member.utm?.medium) !== filters.medium) return false;
  if (filters.country !== ALL && given(countryOf(member)) !== filters.country) return false;
  if ((filters.gender !== ALL || filters.age !== ALL || filters.birthMonth !== ALL) && details === undefined) return false;
  if (filters.gender !== ALL && given(details?.gender) !== filters.gender) return false;
  if (filters.age !== ALL && bandOf(details?.yearOfBirth, thisYear) !== filters.age) return false;
  if (filters.birthMonth !== ALL && given(details?.birthMonth) !== filters.birthMonth) return false;
  const joined = format.today(new Date(member.joinedAt));
  if (filters.from !== '' && joined < filters.from) return false;
  if (filters.until !== '' && joined > filters.until) return false;
  return true;
}

/** The filters but gender, age band and birthday month: what narrows the members before any reveal. */
export const withoutDetails = (filters: Filters): Filters => ({ ...filters, gender: ALL, age: ALL, birthMonth: ALL });

/**
 * The gender, age band and birthday month filters as the cloud matches them
 * for an export, so the export reveals only the members they let through.
 * The page offers no "Not given" for these, so it never sends the cloud's
 * noGender, noYearOfBirth or noBirthMonth.
 */
export function detailFilterOf(filters: Filters, thisYear: number): object {
  const band = BANDS.find(([from]) => String(from) === filters.age);
  return {
    ...(filters.gender !== ALL && { gender: filters.gender }),
    ...(band !== undefined && { bornUntil: thisYear - band[0], ...(band[1] !== null && { bornFrom: thisYear - band[1] }) }),
    ...(filters.birthMonth !== ALL && { birthMonth: Number(filters.birthMonth) }),
  };
}

/** A country as the list says it: its flag and name. */
export const countryLabel = (code: string) => `${flagOf(code)} ${countryName(code)}`;

/** The choices of each filter: the fixed sets, and the sources and countries of the members read. */
export function choicesOf(members: readonly MemberRow[], sources: readonly string[]) {
  const f = t.members.filters;
  const countries = [...new Set(members.map(countryOf).filter((code) => code !== null))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  return {
    source: [{ value: ALL, label: t.members.allSources }, ...sources.map((tag) => ({ value: tag, label: tag }))],
    medium: [{ value: ALL, label: f.allMediums }, ...UTM_MEDIUMS.map((medium) => ({ value: medium, label: t.mediums[medium] })), { value: NONE, label: f.noMedium }],
    country: [{ value: ALL, label: f.allCountries }, ...countries.map((code) => ({ value: code, label: countryLabel(code) }))],
    // Sign-up asks every member's gender, year of birth and birthday month, so none offers "Not given".
    gender: [{ value: ALL, label: f.allGenders }, ...GENDERS.map((gender) => ({ value: gender, label: t.join.genders[gender] }))],
    age: [{ value: ALL, label: f.allAges }, ...BANDS.map(([from, to]) => ({ value: String(from), label: f.band(from, to) }))],
    birthMonth: [{ value: ALL, label: f.allMonths }, ...t.join.months.map((label, at) => ({ value: String(at + 1), label }))],
  } satisfies Record<string, readonly Choice<string>[]>;
}

const genderLabel = (gender: string | null | undefined) => (gender == null ? null : (t.join.genders as Readonly<Record<string, string>>)[gender] ?? null);

/** The group's outlets by id, from the organisation's outlets list: the name, when it was added, and whether it is a test outlet. */
export type GroupOutlets = ReadonlyMap<string, Pick<OutletRow, 'name' | 'addedAt' | 'trading'>>;

/**
 * The outlet that recruited a member: the one their join recorded (none when
 * the QR they came by named none). A member who joined before it was kept
 * reads as recruited at the group's only outlet when they joined, test
 * outlets left out; with none or several then, at none.
 */
function recruitedAtOf(member: MemberRow, outlets: GroupOutlets): string | null {
  if (member.recruitedAt !== undefined) return member.recruitedAt;
  const then = [...outlets].filter(([, outlet]) => outlet.trading !== 'test' && outlet.addedAt <= member.joinedAt);
  return then.length === 1 ? (then[0]?.[0] ?? null) : null;
}

const DAY_MS = 86_400_000;
/** A calendar date (`YYYY-MM-DD`) as a count of days, so two subtract to the days between them. */
const dayNumber = (date: string): number => {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
};

/** The outlets a member visited, by name, the most visits first; a tie goes to the one visited last, then by name. */
export function outletsRanked(member: MemberRow, outlets: GroupOutlets): readonly { readonly outletId: string; readonly name: string; readonly visits: number }[] {
  const lastOutletId = member.lastVisit?.outletId;
  return Object.entries(member.visitsByOutlet)
    .map(([outletId, visits]) => ({ outletId, name: outlets.get(outletId)?.name ?? t.members.unknownOutlet, visits }))
    .sort((a, b) => b.visits - a.visits || Number(b.outletId === lastOutletId) - Number(a.outletId === lastOutletId) || a.name.localeCompare(b.name));
}

/**
 * A member's visits as the list says them: the date of the last scan and its
 * outlet, whole calendar days from that date to today (both in the market's
 * zone, as a manager reads them; the business day counts visits only), and
 * the outlet with the most visits (outletsRanked's first).
 */
export function visitsOf(member: MemberRow, outlets: GroupOutlets, format: MarketFormat): { readonly lastDate: string; readonly lastOutlet: string; readonly since: number; readonly mostVisited: string } | null {
  const last = member.lastVisit;
  if (last === null) return null;
  const nameOf = (outletId: string) => outlets.get(outletId)?.name ?? t.members.unknownOutlet;
  const lastDate = format.today(new Date(last.at));
  const since = dayNumber(format.today()) - dayNumber(lastDate);
  return { lastDate, lastOutlet: nameOf(last.outletId), since: Math.max(0, since), mostVisited: outletsRanked(member, outlets)[0]?.name ?? nameOf(last.outletId) };
}

const two = (n: number) => String(n).padStart(2, '0');

/**
 * A birthday as the file's one date cell: year-month-day text
 * (1990-03-14), as the sheet's other dates read, so it sorts and no one
 * mixes up day and month. A member who joined before the year was asked has
 * none: the day and the month's name in the page's language's own order
 * ("14 March", "3月14日", "14 Mac"), never taken for a date.
 */
function birthdayOf(exported: Exported | undefined): string | null {
  if (exported == null || exported.birthDay === null || exported.birthMonth === null) return null;
  if (exported.yearOfBirth !== null) return `${String(exported.yearOfBirth)}-${two(exported.birthMonth)}-${two(exported.birthDay)}`;
  const month = t.join.months[exported.birthMonth - 1];
  return month === undefined ? null : t.members.export.birthdayNoYear(exported.birthDay, month);
}

/**
 * The members as spreadsheet rows, the column names first, for a manager:
 * the full phone, gender, year of birth and birthday as `export members`
 * answered them (reveal.ts), the level and cashback `held` names (a number
 * in the market's currency, so a spreadsheet sums it), the rest as the list
 * shows it. A member the export did not answer for (erased) has those cells
 * blank. One source column: the tag every member has (the utm source copies
 * it, and is blank for a bare link). The recruitment store is the outlet's
 * name (recruitedAtOf), blank for none.
 */
export function sheetOf(members: readonly MemberRow[], format: MarketFormat, exported: ReadonlyMap<string, Exported>, outlets: GroupOutlets, held: ReadonlyMap<string, Held>): readonly (readonly SheetCell[])[] {
  const c = t.members.export.columns;
  const yes = (on: boolean | undefined) => (on === true ? t.members.sheet.yes : t.members.sheet.no);
  const { symbol, minorUnits } = format.facts.currency;
  return [
    [c.memberNumber, c.name, c.phone, c.gender, c.yearOfBirth, c.birthday, c.country, c.level, c.cashback(symbol), c.source, c.medium, c.utmCampaign, c.recruitmentStore, c.joined, c.whatsApp, c.sms, c.vouchers, c.used, c.visits, c.lastVisit, c.lastOutlet, c.daysSince, c.mostVisited],
    ...members.map((member) => {
      const visits = visitsOf(member, outlets, format);
      const erased = member.erasedAt !== null;
      const identity = erased ? undefined : member.identity;
      const shown = erased ? undefined : exported.get(member.memberId);
      const country = erased ? null : countryOf(member);
      const standing = erased ? undefined : held.get(member.memberId);
      const recruiter = recruitedAtOf(member, outlets);
      return [
        member.memberNumber,
        erased ? t.members.erased : (identity?.name ?? null),
        shown?.phone ?? null,
        genderLabel(shown?.gender),
        shown?.yearOfBirth ?? null,
        birthdayOf(shown),
        country === null ? null : countryName(country),
        standing?.tier ?? null,
        standing === undefined ? null : standing.cashbackSen / 10 ** minorUnits,
        member.source,
        member.utm == null ? null : ((t.mediums as Readonly<Record<string, string>>)[member.utm.medium] ?? member.utm.medium),
        member.utm?.campaign ?? null,
        recruiter === null ? null : (outlets.get(recruiter)?.name ?? t.members.unknownOutlet),
        format.today(new Date(member.joinedAt)),
        yes(member.consent?.channels.whatsapp),
        yes(member.consent?.channels.sms),
        member.vouchers,
        member.redeemed,
        member.visits,
        visits?.lastDate ?? null,
        visits?.lastOutlet ?? null,
        visits?.since ?? null,
        visits?.mostVisited ?? null,
      ];
    }),
  ];
}
