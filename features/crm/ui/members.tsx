import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionDialog, Bars, Button, Chip, Columns, DetailFacts, DetailSection, DetailSheet, Facts, FilterSelect, FilterSheet, Kpi, KpiRow, Loading, MaskedValue, Noted, Notice, Unanswered, sayNoAnswer, Person, RecordTable, Row, Screen, SearchField, Section, SoonFilter, ShareLink, DetailSoon, Stack, Text, Table, TextField, Toolbar, canIssue, canList, currentStaff, fieldProblem, locale, saveXlsx, toSignIn, type MarketFormat, marketFormat, type PageProps, type SignedIn, useDesk, rowsOf, SignedOut } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { SignUpRow } from '../domain/index.ts';
import { SOURCE_TAG_PATTERN, phoneMasked, phoneShown, tierNameIn, type routes } from '../domain/values.ts';
import { FindMember } from './lookup.tsx';
import { UnlockPhone } from './unlock.tsx';
import { formatOf, useFaces } from './face.ts';
import { useStaffFrame } from './station.ts';
import { ALL, NO_FILTERS, activeOf, ageOf, choicesOf, countryLabel, countryOf, detailFilterOf, matches, outletsRanked, sheetOf, visitsOf, withoutDetails, type Filters, type Held, type MemberRow, type GroupOutlets } from './member-filters.ts';
import { exportMembers, useShownDetails, useShownPhones, type Details, type PhoneState } from './reveal.ts';
import { CHANNELS, WithdrawConsent, channelName, consentOf, consentWords } from './consent.tsx';
import { programmeShown, standingNow } from './standing-of.ts';
import { t } from './strings.ts';
import { VoucherCard, type VoucherView } from './vouchers.tsx';
import { joinLinks } from './utm.ts';
import { useGroupHost } from './host.ts';
import { crm, organisation, type CrmRow } from './reads.ts';

/**
 * `/crm/members` (routes.members): the staff page. Signed-in staff of the group
 * only (the session cookie); a 401 or 403 sends the browser to sign-in.
 *
 * Reads four crm projections and organisation's outlets (proposal section 2): the counts
 * from `member-count` (total with how many were erased, by source, by date joined), the funnel from
 * `sign-ups` (and the day's undelivered codes, with the masked phone of each sign-up), the list from `members` with the masked phone and name the
 * cloud joins in for staff (`withIdentity`; no row carries the full phone:
 * a manager's eye beside the masked phone shows one member's through
 * `reveal member phone`, each Show recorded). The list is newest first and pages by member id,
 * 50 at a time: "Show more" reads the members who joined before the last one shown.
 *
 * Laid out as a CRM's list: the figures across the top, a toolbar that
 * narrows the members shown (a search over name, masked phone, member number and source,
 * and the filters sheet: source, how they came, country, gender, age band,
 * birthday month and date joined, over the rows loaded; for a manager,
 * gender and age as columns, revealed once per page view and recorded; last visit, last
 * outlet and spend shown as Soon until kiosk bills come), for a manager an
 * export of the members that match to Excel (every member read; the file
 * holds each one's full phone and birthday, day, month and year, answered
 * by `export members` and recorded as who exported whom, never a value; no
 * one else gets the button, and the cloud refuses theirs), the list (the masked phone, source, the date joined in the market's zone, offers per channel, and visits: how many, the
 * last with its outlet and how long ago, the outlet visited most; outlet
 * names from organisation's `outlets`), and a member's details in a sheet
 * from the right (join date, vouchers held and used, visits by outlet;
 * Points and Tier shown as Soon). Below a desk's width a member is one
 * compact row (the name, the masked phone with the eye, the date joined)
 * and the sheet holds the rest; gender and age are then revealed for the
 * member whose sheet is open, or for the list once a filter by them is set.
 * The sign-up figures and Find a member sit under the list.
 *
 * The Sign-up link button opens the join page's address for a source tag
 * (`?s=`, the tag every member who joins through it carries), for staff to
 * put on a poster, and shows it as a QR code to scan from the screen.
 *
 * The page reads again every 5 seconds while it is visible, and as soon as it
 * is shown again, without the Refresh button's busy state: a member who joins
 * at the table appears by itself, at the top, and the older pages shown stay.
 *
 * Erasure is a support operation, not a button here (`pos crm erase-member`,
 * ruling 8). An erased member stays listed by id: "Erased" and the date, no
 * name, no offers channel; the total says how many are erased.
 */

/** The `code-budget` row: the codes tried on its day, those not delivered, and the daily budget in force. */
type CodesToday = CrmRow<'code-budget'>;

/** What the dashboard reads of the `member-count` row, all zero before the first member joins (no row yet); `market` dates the joins. */
type MemberCount = Pick<CrmRow<'member-count'>, 'total' | 'erased' | 'bySource' | 'byDate' | 'joined'> & Partial<CrmRow<'member-count'>>;

/**
 * What the dashboard counts: real members only. The total is every member not
 * erased; the members who joined this week, by source and by date joined count
 * those not erased who joined on or after the group's `countFrom` (crm
 * settings, a launch day), and every date when it set none.
 */
interface Counts {
  readonly total: number;
  /** The first market date counted this week: a week ago, or `countFrom` when it is later. */
  readonly weekFrom: string;
  readonly week: number;
  readonly bySource: Readonly<Record<string, number>>;
  readonly byDate: Readonly<Record<string, number>>;
}
/** A `sign-ups` row read by its challenge id: the masked phone of its phone challenge joined in, null once that record is gone. */

const PAGE = 50;
const FUNNEL_PAGE = 500;
/** The undelivered codes the dialog lists, the latest first: each reads its masked phone, so a bad day costs at most this many reads. */
const UNDELIVERED_SHOWN = 50;
const DATES_SHOWN = 14;
const POLL_MS = 5000;
const MAX_LIMIT = 500;
const WEEK_DAYS = 7;
const DAY_MS = 86_400_000;



/** Every erased member's row, page by page (newest first): read again only when member-count's `erased` changes. */
async function allErased(groupId: string): Promise<readonly MemberRow[]> {
  const all: MemberRow[] = [];
  for (;;) {
    const page = rowsOf(await crm.show(groupId, 'members', { erased: 'true', limit: MAX_LIMIT, after: all.at(-1)?.memberId }));
    all.push(...page);
    if (page.length < MAX_LIMIT) return all;
  }
}

async function allSignUps(groupId: string): Promise<readonly SignUpRow[]> {
  const all: SignUpRow[] = [];
  for (;;) {
    const page = rowsOf(await crm.show(groupId, 'sign-ups', { limit: FUNNEL_PAGE, after: all.at(-1)?.challengeId }));
    all.push(...page);
    if (page.length < FUNNEL_PAGE) return all;
  }
}

/**
 * The list after a read of the newest `limit` members. When the read stopped
 * short of the oldest member shown (more joined since than it could hold),
 * the older rows already shown stay below it, so a read again never takes
 * away a page "Show more" added and never lists a member twice.
 */
function readAgain(before: Loaded | null, newest: readonly MemberRow[], limit: number): Pick<Loaded, 'members' | 'more'> {
  const last = newest.at(-1);
  if (newest.length < limit || last === undefined) return { members: newest, more: false };
  const older = (before?.members ?? []).filter((member) => member.memberId < last.memberId);
  return { members: [...newest, ...older], more: older.length > 0 ? (before?.more ?? true) : true };
}

interface Loaded {
  readonly members: readonly MemberRow[];
  readonly more: boolean;
  readonly count: MemberCount;
  readonly codesToday: CodesToday | null;
  readonly signUps: readonly SignUpRow[];
  /** The erased members' rows (`members` with `erased`): a few, taken out of every count. */
  readonly erased: readonly MemberRow[];
  /** The market date the dashboard counts from (crm settings), null for every date. */
  readonly countFrom: string | null;
  readonly outlets: GroupOutlets;
}

export default function MembersPage({ groupId }: PageProps<typeof routes.members>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const faces = useFaces(groupId);
  const format = formatOf(faces);
  const frame = useStaffFrame(groupId, staff);
  const [data, setData] = useState<Loaded | null>(null);
  /** `counter`: staff who may not list members (a cashier) find one by phone, and see nothing else. */
  const [state, setState] = useState<'loading' | 'refreshing' | 'idle' | 'failed' | 'counter'>('loading');
  const [failure, setFailure] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);
  /** How many members are shown, so a read again keeps the pages "Show more" added. */
  const shown = useRef(0);
  const inFlight = useRef(false);
  const erasedRead = useRef<{ readonly erased: number; readonly rows: readonly MemberRow[] } | null>(null);

  /** `silent` is the timed read: no busy state, and a failure keeps what is shown until the next one. */
  const load = useCallback(
    async (mode: 'loading' | 'refreshing' | 'silent') => {
      if (inFlight.current && mode === 'silent') return;
      inFlight.current = true;
      if (mode !== 'silent') setState(mode);
      const limit = Math.min(MAX_LIMIT, Math.max(PAGE, Math.ceil(shown.current / PAGE) * PAGE));
      try {
        const who = await currentStaff();
        if (who === null) throw new SignedOut();
        setStaff(who);
        if (!canList(who, 'crm', 'members')) {
          setState('counter');
          return;
        }
        const [members, { count, erased }, signUps, codesToday, countFrom, outlets] = await Promise.all([
          crm.show(groupId, 'members', { limit }).then((o) => rowsOf(o)),
          crm.show(groupId, 'member-count').then(async (o) => {
            const read: MemberCount = rowsOf(o)[0] ?? { total: 0, erased: 0, bySource: {}, byDate: {}, joined: {} };
            // The erased rows are read only when the number erased changed: a poll reads one member-count row, not the members.
            if (erasedRead.current?.erased !== read.erased) erasedRead.current = { erased: read.erased, rows: read.erased === 0 ? [] : await allErased(groupId) };
            return { count: read, erased: erasedRead.current.rows };
          }),
          allSignUps(groupId),
          crm.show(groupId, 'code-budget').then((o) => rowsOf(o)[0] ?? null),
          // The date the dashboard counts from, when the group set one; a staff who cannot read the settings sees every date.
          crm.show(groupId, 'crm-settings').then((o) => (o.outcome === 'rows' ? (o.rows[0]?.settings.countFrom ?? null) : null)),
          organisation.show(groupId, ORGANISATION.outlets, { limit: MAX_LIMIT }).then((o) => new Map(rowsOf(o).map(({ outletId, name, addedAt, trading }) => [outletId, { name, addedAt, trading }]))),
        ]);
        setData((before) => {
          const next = { ...readAgain(before, members, limit), count, erased, signUps, codesToday, countFrom, outlets };
          shown.current = next.members.length;
          return next;
        });
        setState('idle');
      } catch (error) {
        if (error instanceof SignedOut) {
          toSignIn();
          return;
        }
        if (mode === 'silent') return;
        setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.members.loadFailed);
        setState('failed');
      } finally {
        inFlight.current = false;
      }
    },
    [groupId],
  );

  useEffect(() => {
    void load('loading');
  }, [load]);

  useEffect(() => {
    const readIfShown = () => {
      if (!document.hidden) void load('silent');
    };
    const timer = setInterval(readIfShown, POLL_MS);
    document.addEventListener('visibilitychange', readIfShown);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', readIfShown);
    };
  }, [load]);

  const showMore = async () => {
    if (data === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = rowsOf(await crm.show(groupId, 'members', { limit: PAGE, after: data.members.at(-1)?.memberId }));
      // Functional, so a timed read that landed meanwhile is kept; the id check keeps a row from showing twice.
      setData((before) => {
        if (before === null) return before;
        const held = new Set(before.members.map((member) => member.memberId));
        const members = [...before.members, ...next.filter((member) => !held.has(member.memberId))];
        shown.current = members.length;
        return { ...before, members, more: next.length === PAGE };
      });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.members.loadFailed);
    } finally {
      setLoadingMore(false);
    }
  };

  const counts = useMemo(() => (data === null ? null : countsOf(data.count, data.erased, data.countFrom, format.today(new Date(Date.now() - (WEEK_DAYS - 1) * DAY_MS)))), [data, format]);
  const funnel = useMemo(() => (data === null ? [] : countedSignUps(data.signUps, data.erased, data.countFrom, format)), [data, format]);
  const shownMembers = useMemo(() => (data === null ? [] : data.members.filter((member) => member.erasedAt === null && (data.countFrom === null || format.today(new Date(member.joinedAt)) >= data.countFrom))), [data, format]);
  return (
    <Screen
      kind="office"
      wide
      title={t.members.title}
      {...(counts !== null && state !== 'counter' && { summary: t.members.summary(counts.total, counts.week, format.count) })}
      staff={frame}
      actions={
        state !== 'loading' && (
          <>
            {state !== 'counter' && (
              <Button variant="secondary" icon="refresh" busy={state === 'refreshing'} busyLabel={t.members.refreshing} onClick={() => void load('refreshing')}>
                {t.members.refresh}
              </Button>
            )}
            <ActionDialog label={t.members.shareTitle} icon="qr" title={t.members.shareTitle} description={t.members.shareLead}>
              <SignUpLink groupId={groupId} />
            </ActionDialog>
            {canIssue(staff, 'crm', 'unlock-sign-up-phone') && (
              <ActionDialog label={t.unlock.open} icon="unlock" variant="secondary" title={t.unlock.title} description={t.unlock.lead}>
                <UnlockPhone groupId={groupId} format={format} />
              </ActionDialog>
            )}
          </>
        )
      }
    >
      {state === 'counter' && <FindMember groupId={groupId} format={format} byNumber={false} revokes={canIssue(staff, 'crm', 'revoke-voucher')} />}
      {state === 'loading' && <Loading label={t.members.loading} />}
      {state === 'failed' && failure !== undefined && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void load('loading')}>
              {t.members.retry}
            </Button>
          }
        >
          {failure}
        </Notice>
      )}
      {data !== null && state !== 'loading' && state !== 'counter' && (
        <>
          {data.codesToday?.day === format.today() && data.codesToday.codes >= data.codesToday.budget && <Notice tone="warning">{t.members.codesPaused(format.count(data.codesToday.budget))}</Notice>}
          {data.codesToday?.day === format.today() && data.codesToday.codes < data.codesToday.budget && data.codesToday.codes * 2 >= data.codesToday.budget && (
            <Notice tone={data.codesToday.codes * 5 >= data.codesToday.budget * 4 ? 'warning' : 'info'}>{t.members.codesNearing(format.count(data.codesToday.codes), format.count(data.codesToday.budget))}</Notice>
          )}
          {data.codesToday?.day === format.today() && data.codesToday.notDelivered > 0 && (
            <Notice tone="warning" action={<Undelivered groupId={groupId} signUps={data.signUps} format={format} />}>
              {t.members.codesNotDelivered(format.count(data.codesToday.notDelivered), format.count(data.codesToday.codes))}
            </Notice>
          )}
          {counts !== null && <Figures counts={counts} signUps={funnel} members={shownMembers} format={format} />}
          <MemberList groupId={groupId} members={data.members} count={data.count} outlets={data.outlets} reveals={canIssue(staff, 'crm', 'reveal-member-details')} revealsPhone={canIssue(staff, 'crm', 'reveal-member-phone')} exports={canIssue(staff, 'crm', 'export-members')} withdraws={canIssue(staff, 'crm', 'withdraw-consent')} onChanged={() => load('refreshing')} format={format} />
          {data.more && (
            <Row justify="start">
              <Button variant="secondary" busy={loadingMore} busyLabel={t.members.loading} onClick={() => void showMore()}>
                {t.members.showMore}
              </Button>
            </Row>
          )}
          <Columns>
            {[
              <>
                <Funnel signUps={funnel} format={format} />
                <FindMember groupId={groupId} format={format} revokes={canIssue(staff, 'crm', 'revoke-voucher')} />
              </>,
              counts !== null && <BySourceAndDate counts={counts} format={format} />,
            ]}
          </Columns>
        </>
      )}
    </Screen>
  );
}

function countsOf(count: MemberCount, erased: readonly MemberRow[], countFrom: string | null, weekStart: string): Counts {
  const weekFrom = countFrom !== null && countFrom > weekStart ? countFrom : weekStart;
  const bySource: Record<string, number> = {};
  const byDate: Record<string, number> = {};
  let week = 0;
  const add = (date: string, source: string, members: number) => {
    if (countFrom !== null && date < countFrom) return;
    bySource[source] = (bySource[source] ?? 0) + members;
    byDate[date] = (byDate[date] ?? 0) + members;
    if (date >= weekFrom) week += members;
  };
  for (const [date, sources] of Object.entries(count.joined)) for (const [source, members] of Object.entries(sources)) add(date, source, members);
  const joinedOn = marketFormat(marketOf(count.market)).today;
  for (const member of erased) add(joinedOn(new Date(member.joinedAt)), member.source, -1);
  return { total: count.total - count.erased, weekFrom, week, bySource: counted(bySource), byDate: counted(byDate) };
}

const counted = (members: Readonly<Record<string, number>>): Record<string, number> => Object.fromEntries(Object.entries(members).filter(([, n]) => n > 0));

function countedSignUps(signUps: readonly SignUpRow[], erased: readonly MemberRow[], countFrom: string | null, format: MarketFormat): readonly SignUpRow[] {
  const gone = new Set(erased.map((member) => member.memberId));
  return signUps.filter((row) => (row.joinedAs === null || !gone.has(row.joinedAs)) && (countFrom === null || format.today(new Date(row.startedAt)) >= countFrom));
}

/**
 * The day's undelivered codes behind the warning's count, for a manager (the
 * only staff who read `sign-ups`): each sign-up whose latest failed attempt
 * fell on today's market date, newest first and the latest 50 only (with how
 * many more), with what happened since. The
 * funnel's rows carry no phone; the dialog, once open, reads each row again by
 * its challenge id for the masked phone the cloud joins in by key.
 */
function Undelivered({ groupId, signUps, format }: { readonly groupId: string; readonly signUps: readonly SignUpRow[]; readonly format: MarketFormat }) {
  const u = t.members.undelivered;
  const today = format.today();
  const rows = signUps
    .flatMap((row) => (row.lastFailure !== null && format.today(new Date(row.lastFailure.at)) === today ? [{ ...row, lastFailure: row.lastFailure }] : []))
    .sort((a, b) => b.lastFailure.at.localeCompare(a.lastFailure.at));
  return (
    <ActionDialog label={u.open} variant="secondary" title={u.title} description={u.lead}>
      <UndeliveredTable groupId={groupId} rows={rows.slice(0, UNDELIVERED_SHOWN)} format={format} />
      {rows.length > UNDELIVERED_SHOWN && <Text tone="muted">{u.more(format.count(rows.length - UNDELIVERED_SHOWN))}</Text>}
    </ActionDialog>
  );
}

function UndeliveredTable({ groupId, rows, format }: { readonly groupId: string; readonly rows: readonly (SignUpRow & { readonly lastFailure: NonNullable<SignUpRow['lastFailure']> })[]; readonly format: MarketFormat }) {
  const u = t.members.undelivered;
  const [phones, setPhones] = useState<ReadonlyMap<string, string | null>>(new Map());
  const ids = rows.map((row) => row.challengeId).join(',');
  useEffect(() => {
    let live = true;
    const missing = ids.split(',').filter((id) => id !== '' && !phones.has(id));
    for (const challengeId of missing) {
      crm.show(groupId, 'sign-ups', { challengeId })
        .then((outcome) => {
          const phone = rowsOf(outcome)[0]?.identity?.phone ?? null;
          if (live) setPhones((before) => new Map(before).set(challengeId, phone));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [groupId, ids]);
  const since = (row: SignUpRow) => (row.joinedAs !== null ? u.since.joined : row.lastDeliveryFailure === null ? u.since.gotCode : u.since.noCode);
  const phoneOf = (row: SignUpRow) => {
    const phone = phones.get(row.challengeId);
    return phone === undefined ? '' : (phone ?? u.noPhone);
  };
  return (
    <Table
      rows={rows}
      keyOf={(row) => row.challengeId}
      rowTestId="undelivered-code"
      columns={[
        { label: u.columns.phone, cell: (row) => ({ text: phoneOf(row), tone: 'figures' }) },
        { label: u.columns.time, cell: (row) => ({ text: format.time(row.lastFailure.at), tone: 'figures' }) },
        { label: u.columns.reason, cell: (row) => ({ text: u.reasons[row.lastFailure.reason] }) },
        { label: u.columns.source, cell: (row) => ({ text: <Chip>{row.source}</Chip> }) },
        { label: u.columns.since, cell: (row) => ({ text: since(row) }) },
      ]}
    />
  );
}

const joinedOf = (signUps: readonly SignUpRow[]) => signUps.filter((row) => row.joinedAs !== null).length;
const percentOf = (part: number, whole: number, format: MarketFormat) => `${format.count(whole === 0 ? 0 : Math.round((part / whole) * 100))}%`;
const offersBy = (member: MemberRow): readonly string[] => [member.consent?.channels.whatsapp === true && t.channels.whatsApp, member.consent?.channels.sms === true && t.channels.sms].filter((channel) => channel !== false);

/**
 * The four figures. Total, erased and joined this week are the group's
 * counts; the conversion is the sign-up funnel's; the share who agree to
 * offers is of the members shown, said as such, since the counts carry no
 * consent.
 */
function Figures({ counts, signUps, members, format }: { readonly counts: Counts; readonly signUps: readonly SignUpRow[]; readonly members: readonly MemberRow[]; readonly format: MarketFormat }) {
  const joined = joinedOf(signUps);
  const agreeing = members.filter((member) => offersBy(member).length > 0).length;
  return (
    <KpiRow>
      <Kpi
        label={t.members.totalMembers}
        value={format.count(counts.total)}
        testId="member-count"
      />
      <Kpi label={t.members.kpiWeek} value={format.count(counts.week)} note={t.members.kpiWeekNote(format.dayMonth(counts.weekFrom))} testId="member-count-week" noteTestId="member-count-week-from" />
      <Kpi label={t.members.kpiConversion} value={percentOf(joined, signUps.length, format)} note={t.members.kpiConversionNote(format.count(joined), format.count(signUps.length))} />
      <Kpi label={t.members.kpiConsent} value={percentOf(agreeing, members.length, format)} note={t.members.kpiConsentNote(format.count(members.length))} />
    </KpiRow>
  );
}

function Funnel({ signUps, format }: { readonly signUps: readonly SignUpRow[]; readonly format: MarketFormat }) {
  const funnel = [
    { label: t.members.funnelStarted, value: signUps.length },
    { label: t.members.funnelSent, value: signUps.filter((row) => row.codesSent > 0).length },
    { label: t.members.funnelJoined, value: joinedOf(signUps) },
  ];
  return (
    <Section title={t.members.funnel}>
      <Bars items={funnel} max={funnel[0]?.value ?? 0} count={format.count} empty={t.members.noData} />
      <Facts
        items={[
          { label: t.members.funnelNotDelivered, value: signUps.filter((row) => row.lastDeliveryFailure !== null).length },
          { label: t.members.funnelWrongCodes, value: signUps.reduce((sum, row) => sum + row.wrongCodes, 0) },
        ]}
      />
    </Section>
  );
}

function BySourceAndDate({ counts, format }: { readonly counts: Counts; readonly format: MarketFormat }) {
  const sources = Object.entries(counts.bySource).sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  const dates = Object.entries(counts.byDate)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-DATES_SHOWN);
  return (
    <>
      <Section title={t.members.bySource}>
        <Bars items={sources.map(([label, value]) => ({ label, value }))} count={format.count} empty={t.members.noData} />
      </Section>
      <Section title={t.members.byDate}>
        <Bars items={dates.map(([date, value]) => ({ label: format.dayMonth(date), value }))} count={format.count} empty={t.members.noData} />
      </Section>
    </>
  );
}

function SignUpLink({ groupId }: { readonly groupId: string }) {
  const [tag, setTag] = useState('');
  const valid = SOURCE_TAG_PATTERN.test(tag);
  const problem = useMemo(() => (tag !== '' && !valid ? fieldProblem(t.members.shareTagInvalid) : undefined), [tag, valid]);
  const host = useGroupHost(groupId);
  const links = valid ? joinLinks(groupId, host, { s: tag }, tag) : null;

  return (
    <Stack>
      <TextField
        label={t.members.shareTagLabel}
        hint={t.members.shareTagHint}
        error={problem}
        name="source"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={40}
        value={tag}
        onChange={(event) => {
          setTag(event.target.value.trim());
        }}
      />
      {tag === '' && <Text tone="muted">{t.members.shareEmpty}</Text>}
      {links !== null && (
        <ShareLink
          link={links.link}
          qrLink={links.qr}
          testId="sign-up-link"
          words={{ copy: t.members.shareCopy, copied: t.members.shareCopied, failed: t.members.shareCopyFailed }}
          qr={{ label: t.members.shareQrLabel(links.link), caption: t.members.shareQrHint, testId: 'sign-up-qr' }}
        />
      )}
    </Stack>
  );
}

/** How a member is named in the list and the sheet: their name (or "Not given"); an erased member by "Erased". The phone has its own column, the number and the erasure date are in the sheet. */
function personOf(member: MemberRow): { readonly name: string; readonly muted: boolean } {
  if (member.erasedAt !== null) return { name: t.members.erased, muted: true };
  const name = member.identity?.name ?? null;
  return { name: name ?? t.members.noName, muted: name === null };
}

type MembershipRead = CrmRow<'membership'>;

async function standingsOf(groupId: string): Promise<ReadonlyMap<string, Held>> {
  const [rows, programme, former] = await Promise.all([
    (async () => {
      const read: MembershipRead[] = [];
      for (;;) {
        const page = rowsOf(await crm.show(groupId, 'membership', { limit: MAX_LIMIT, after: read.at(-1)?.memberId }));
        read.push(...page);
        if (page.length < MAX_LIMIT) return read;
      }
    })(),
    crm.show(groupId, 'programme').then((o) => (o.outcome === 'rows' ? o.rows[0] : undefined)),
    crm.show(groupId, 'former-tiers').then((o) => (o.outcome === 'rows' ? o.rows[0] : undefined)),
  ]);
  return new Map(rows.map((row) => {
    const { tier, cashbackSen } = standingNow(programmeShown(programme, former), row);
    return [row.memberId, { tier: tier === null ? '' : tierNameIn(tier.name, locale()), cashbackSen }];
  }));
}

/** What a search matches a member on: the name, the masked phone (as the cloud writes it, and on a phone as its row groups it), the member number and the source tag. */
function searchedOf(member: MemberRow, grouped: string | undefined): readonly string[] {
  return [personOf(member).name, member.identity?.phone ?? '', grouped ?? '', member.memberNumber === null ? '' : String(member.memberNumber), member.source];
}

/**
 * A member's phone: masked, and for a manager (`phones`) the eye that shows
 * the full phone, one recorded reveal per Show (reveal.ts useShownPhones).
 * An erased member reads "Erased", with no eye. `grouped` (a phone's row and
 * sheet) is the masked phone in the groups the shown one has, so the eye
 * changes stars to digits and moves nothing.
 */
function PhoneCell({ member, phones, grouped }: { readonly member: MemberRow; readonly phones: ShownPhones | null; readonly grouped: string | undefined }) {
  const state: PhoneState = phones?.phoneOf(member.memberId) ?? { kind: 'masked' };
  const given = member.identity?.phone;
  if (member.erasedAt !== null || given == null || state.kind === 'erased') return <Text inline tone="muted">{t.members.erased}</Text>;
  const masked = grouped ?? given;
  if (phones === null) return <Text inline>{masked}</Text>;
  const name = personOf(member).name;
  return (
    <MaskedValue
      masked={masked}
      value={state.kind === 'shown' ? phoneShown(state.phone) : null}
      busy={state.kind === 'asking'}
      failed={state.kind === 'failed' ? t.members.phoneFailed : undefined}
      showLabel={t.members.showPhone(name)}
      hideLabel={t.members.hidePhone(name)}
      onShow={() => {
        phones.show(member.memberId);
      }}
      onHide={() => {
        phones.hide(member.memberId);
      }}
    />
  );
}

type ShownPhones = ReturnType<typeof useShownPhones>;

/** A personal cell (gender, age): what the reveal answered, "Not given", or the reveal's state while it has not answered. */
function DetailCell({ member, details, failed, value }: { readonly member: MemberRow; readonly details: Details | undefined; readonly failed: boolean; readonly value: (details: Details) => string | null }) {
  if (member.erasedAt !== null) return <Text inline tone="muted">{t.members.erased}</Text>;
  if (details === undefined) return <Text inline tone="muted">{failed ? t.members.revealFailed : t.members.revealing}</Text>;
  const shown = value(details);
  return shown === null ? <Text inline tone="muted">{t.members.noName}</Text> : <Text inline>{shown}</Text>;
}

const genderOf = (details: Details) => (details.gender === null ? null : ((t.join.genders as Readonly<Record<string, string>>)[details.gender] ?? details.gender));

function MemberList({ groupId, members, count, outlets, reveals, revealsPhone, exports, withdraws, onChanged, format }: { readonly groupId: string; readonly members: readonly MemberRow[]; readonly count: MemberCount; readonly outlets: GroupOutlets; readonly reveals: boolean; readonly revealsPhone: boolean; readonly exports: boolean; readonly withdraws: boolean; readonly onChanged: () => Promise<void>; readonly format: MarketFormat }) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [exporting, setExporting] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [openId, setOpenId] = useState<string | null>(null);
  /** The member the sheet shows: kept while it slides away after closing. */
  const [sheetFor, setSheetFor] = useState<MemberRow | null>(null);
  /** At a desk's width the list is a table with every column; below it a row holds the name, phone and date joined, and the sheet the rest. */
  const desk = useDesk();
  /**
   * The gender, year and birthday month of the members on screen, revealed once per page view, for a manager only (reveal.ts):
   * every member listed at a desk, whose table shows them; on a phone the member whose sheet is open, and every member
   * listed once a filter by them is set (the list then says who matches). No reveal is recorded for what is not on screen.
   */
  const filtersByDetails = filters.gender !== ALL || filters.age !== ALL || filters.birthMonth !== ALL;
  const shownIds = useMemo(
    () => members.filter((member) => member.erasedAt === null && (desk || filtersByDetails || member.memberId === openId)).map((member) => member.memberId),
    [members, desk, filtersByDetails, openId],
  );
  const { details, failed } = useShownDetails(groupId, reveals, shownIds);
  /** On a phone, each member's masked phone in the groups of the shown one, which the row and sheet write and a search matches. */
  const groupedPhones = useMemo(
    () => (desk ? null : new Map(members.flatMap((member) => (member.identity?.phone == null ? [] : [[member.memberId, phoneMasked(member.identity.phone)] as const])))),
    [members, desk],
  );
  /** The full phones a manager asked to see, one recorded reveal each; null for staff who may not. */
  const shownPhones = useShownPhones(groupId);
  const phones = revealsPhone ? shownPhones : null;

  if (members.length === 0) {
    return (
      <Section>
        <Text tone="muted">{t.members.noMembers}</Text>
      </Section>
    );
  }
  const today = format.today();
  const thisYear = Number(today.slice(0, 4));
  const words = search.trim().toLowerCase();
  const shownOf = (rows: readonly MemberRow[], detailsOf: (memberId: string) => Details | undefined, by: Filters = filters) =>
    rows.filter((member) => {
      if (!matches(member, by, format, thisYear, detailsOf(member.memberId))) return false;
      if (words === '') return true;
      return searchedOf(member, groupedPhones?.get(member.memberId)).some((text) => text.toLowerCase().includes(words));
    });
  const matching = shownOf(members, (memberId) => details.get(memberId));
  const sources = Object.keys(count.bySource).sort((a, b) => a.localeCompare(b));
  const choices = choicesOf(members, sources);
  const opened = members.find((member) => member.memberId === openId) ?? sheetFor;
  const c = t.members.columns;
  const f = t.members.filters;
  const offered = (member: MemberRow, channel: (typeof CHANNELS)[number]) => {
    const consent = consentOf(member, channel);
    if (consent.kind === 'withdrawn') return <Noted value={t.members.sheet.no} note={t.members.withdrawnOn(format.dateShort(consent.at))} />;
    return consent.kind === 'yes' ? <Chip tone="ok">{t.members.sheet.yes}</Chip> : <Text inline tone="muted">{t.members.sheet.no}</Text>;
  };
  const none = (text: string) => <Text inline tone="muted">{text}</Text>;
  const visitCells = new Map(
    matching.map((member) => {
      const visits = visitsOf(member, outlets, format);
      return [
        member.memberId,
        {
          last: visits === null ? none(t.members.never) : <Noted value={format.day(visits.lastDate)} note={visits.lastOutlet} />,
          since: visits === null ? none(t.members.noValue) : <Text inline>{t.members.sinceDays(visits.since, format.count)}</Text>,
          most: visits === null ? none(t.members.noValue) : <Text inline>{visits.mostVisited}</Text>,
        },
      ] as const;
    }),
  );
  const set = (key: keyof Filters) => (value: string) => {
    setFilters({ ...filters, [key]: value });
  };

  /** Every member the group has, read page by page, then the ones the search and filters let through. */
  const exportXlsx = async () => {
    setExporting('busy');
    try {
      const all: MemberRow[] = [];
      for (;;) {
        const page = rowsOf(await crm.show(groupId, 'members', { limit: MAX_LIMIT, after: all.at(-1)?.memberId }));
        all.push(...page);
        if (page.length < MAX_LIMIT) break;
      }
      // What the file holds of each member: the members the other filters and the search let through, one export id over their pages, narrowed on the server by the detail filters, so only the members exported leave the cloud, each page recorded.
      const candidates = shownOf(all, () => undefined, withoutDetails(filters))
        .filter((member) => member.erasedAt === null)
        .map((member) => member.memberId);
      const [exported, held] = await Promise.all([exportMembers(groupId, candidates, detailFilterOf(filters, thisYear)), standingsOf(groupId)]);
      const listed = shownOf(all, (memberId) => exported.get(memberId));
      await saveXlsx(t.members.export.fileName(today), sheetOf(listed, format, exported, outlets, held));
      setExporting('idle');
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setExporting('failed');
    }
  };

  return (
    <Stack gap="tight">
      <Toolbar end={<Text inline tone="muted">{t.members.showing(format.count(matching.length), format.count(members.length))}</Text>}>
        <SearchField label={t.members.search} value={search} onValue={setSearch} />
        <FilterSheet
          label={f.label}
          active={activeOf(filters)}
          clear={f.clear}
          done={f.done(format.count(matching.length))}
          onClear={() => {
            setFilters(NO_FILTERS);
          }}
        >
          <FilterSelect labelled label={t.members.sourceFilter} value={filters.source} onValue={set('source')} options={choices.source} />
          <FilterSelect labelled label={f.medium} value={filters.medium} onValue={set('medium')} options={choices.medium} />
          <FilterSelect labelled label={f.country} value={filters.country} onValue={set('country')} options={choices.country} />
          <FilterSelect labelled label={f.gender} value={filters.gender} onValue={set('gender')} options={choices.gender} />
          <FilterSelect labelled label={f.age} value={filters.age} onValue={set('age')} options={choices.age} />
          <FilterSelect labelled label={f.birthMonth} value={filters.birthMonth} onValue={set('birthMonth')} options={choices.birthMonth} />
          <TextField
            label={f.joinedFrom}
            type="date"
            name="joined-from"
            value={filters.from}
            onChange={(event) => {
              set('from')(event.target.value);
            }}
          />
          <TextField
            label={f.joinedUntil}
            type="date"
            name="joined-until"
            value={filters.until}
            onChange={(event) => {
              set('until')(event.target.value);
            }}
          />
          <SoonFilter label={f.lastVisit} lead={f.soonLead} />
          <SoonFilter label={f.lastOutlet} lead={f.soonLead} />
          <SoonFilter label={f.spend} lead={f.soonLead} />
        </FilterSheet>
        {exports && (
          <Button variant="secondary" icon="download" busy={exporting === 'busy'} busyLabel={t.members.export.busy} onClick={() => void exportXlsx()}>
            {t.members.export.label}
          </Button>
        )}
      </Toolbar>
      {exporting === 'failed' && <Notice tone="error">{t.members.export.failed}</Notice>}
      {matching.length === 0 ? (
        <Section>
          <Text tone="muted">{t.members.noMatch}</Text>
        </Section>
      ) : (
        <RecordTable
          rows={matching}
          keyOf={(member) => member.memberId}
          selected={openId}
          phone="lines"
          open={{
            label: (member) => t.members.open(personOf(member).name),
            onOpen: (member) => {
              setOpenId(member.memberId);
              setSheetFor(member);
            },
          }}
          columns={[
            { label: c.member, cell: (member) => <Person {...personOf(member)} /> },
            { label: c.phone, whole: true, line: 'under', cell: (member) => <PhoneCell member={member} phones={phones} grouped={groupedPhones?.get(member.memberId)} /> },
            { label: c.source, cell: (member) => <SourceOf member={member} /> },
            { label: c.joined, line: 'end', cell: (member) => (desk ? <Text inline>{format.date(member.joinedAt)}</Text> : <Text inline tone="caption">{format.dateShort(member.joinedAt)}</Text>) },
            ...(reveals
              ? [
                  { label: c.gender, cell: (member: MemberRow) => <DetailCell member={member} details={details.get(member.memberId)} failed={failed.has(member.memberId)} value={genderOf} /> },
                  {
                    label: c.age,
                    cell: (member: MemberRow) => (
                      <DetailCell
                        member={member}
                        details={details.get(member.memberId)}
                        failed={failed.has(member.memberId)}
                        value={(shown) => {
                          const age = ageOf(shown.yearOfBirth, today);
                          return age === null ? null : format.count(age);
                        }}
                      />
                    ),
                  },
                ]
              : []),
            { label: c.whatsApp, cell: (member) => offered(member, 'whatsapp') },
            { label: c.sms, cell: (member) => offered(member, 'sms') },
            { label: c.visits, cell: (member) => <Text inline tone="figures">{format.count(member.visits)}</Text> },
            { label: c.lastVisit, wrap: true, cell: (member) => visitCells.get(member.memberId)?.last },
            { label: c.since, cell: (member) => visitCells.get(member.memberId)?.since },
            { label: c.mostVisited, wrap: true, cell: (member) => visitCells.get(member.memberId)?.most },
          ]}
        />
      )}
      <DetailSheet
        open={openId !== null}
        onClose={() => {
          setOpenId(null);
        }}
        title={opened === null ? '' : <Person large {...personOf(opened)} />}
      >
        {opened !== null && <MemberDetails groupId={groupId} member={opened} details={reveals ? details.get(opened.memberId) : undefined} phones={phones} grouped={groupedPhones?.get(opened.memberId)} outlets={outlets} withdraws={withdraws} onChanged={onChanged} format={format} />}
      </DetailSheet>
    </Stack>
  );
}

/** The source tag, and how the member came by it (the utm medium) when the link said. */
function SourceOf({ member }: { readonly member: MemberRow }) {
  const medium = member.utm?.medium;
  return (
    <Row gap="tight">
      <Chip>{member.source}</Chip>
      {medium !== undefined && <Text inline tone="muted">{(t.mediums as Readonly<Record<string, string>>)[medium] ?? medium}</Text>}
    </Row>
  );
}

/** Everything the page holds about one member, their vouchers read when the sheet opens, and where points, tier and visits will be. */
function MemberDetails({ groupId, member, details, phones, grouped, outlets, withdraws, onChanged, format }: { readonly groupId: string; readonly member: MemberRow; readonly details: Details | undefined; readonly phones: ShownPhones | null; readonly grouped: string | undefined; readonly outlets: GroupOutlets; readonly withdraws: boolean; readonly onChanged: () => Promise<void>; readonly format: MarketFormat }) {
  const s = t.members.sheet;
  const [vouchers, setVouchers] = useState<readonly VoucherView[] | 'loading' | 'failed'>('loading');
  useEffect(() => {
    setVouchers('loading');
    void crm.show(groupId, 'vouchers', { memberId: member.memberId, limit: 100 }).then(
      (outcome) => {
        if (outcome.outcome === 'unauthenticated') toSignIn();
        else setVouchers(outcome.outcome === 'rows' ? [...outcome.rows].sort((a, b) => Number(b.status === 'usable') - Number(a.status === 'usable')) : 'failed');
      },
      () => {
        setVouchers('failed');
      },
    );
  }, [groupId, member.memberId]);
  /** A profile field: what the member gave, "Not given" when nothing (a member who joined before it was asked), "Erased" after an erasure. */
  const given = (value: string | null | undefined) => (member.erasedAt !== null ? t.members.erased : (value ?? t.members.noName));
  const country = member.erasedAt === null ? countryOf(member) : null;

  return (
    <>
      <DetailSection title={s.profile}>
        <DetailFacts
          items={[
            ...(member.memberNumber === null ? [] : [{ label: s.memberNumber, value: String(member.memberNumber) }]),
            { label: s.name, value: member.erasedAt === null ? (member.identity?.name ?? t.members.noName) : t.members.erased },
            { label: s.phone, whole: true, value: member.erasedAt === null ? <PhoneCell member={member} phones={phones} grouped={grouped} /> : t.members.erasedOn(format.date(member.erasedAt)) },
            // A manager's reveal answered these; staff who may not reveal get none of the rows.
            ...(details === undefined
              ? []
              : [
                  { label: s.gender, value: given(genderOf(details)) },
                  { label: s.yearOfBirth, value: given(details.yearOfBirth === null ? null : String(details.yearOfBirth)) },
                  { label: t.join.birthdayLabel, value: given(details.birthMonth === null ? null : (t.join.months[details.birthMonth - 1] ?? null)) },
                ]),
            { label: s.country, value: given(country === null ? null : countryLabel(country)) },
            { label: s.source, value: <SourceOf member={member} /> },
            ...(member.utm == null ? [] : [{ label: s.campaign, value: `${member.utm.campaign} · ${member.utm.source}` }]),
            { label: s.joined, value: format.dateTime(member.joinedAt) },
            ...CHANNELS.map((channel) => ({ label: `${s.offers} ${channelName(channel)}`, value: consentWords(consentOf(member, channel), format) })),
          ]}
        />
        {withdraws && <WithdrawConsent key={member.memberId} groupId={groupId} member={member} onChanged={onChanged} />}
      </DetailSection>
      <DetailSection title={s.vouchers} aside={member.vouchers > 0 && <Chip tone="brand">{s.vouchersCount(member.vouchers, member.redeemed)}</Chip>}>
        {vouchers === 'loading' && <Loading label={s.vouchersLoading} />}
        {vouchers === 'failed' && <Notice tone="error">{s.vouchersFailed}</Notice>}
        {typeof vouchers === 'object' &&
          (vouchers.length === 0 ? (
            <Text tone="muted">{s.noVouchers}</Text>
          ) : (
            <Stack gap="tight">
              {vouchers.map((voucher) => (
                <VoucherCard key={voucher.voucherId} voucher={voucher} format={format} />
              ))}
            </Stack>
          ))}
      </DetailSection>
      <Visits member={member} outlets={outlets} format={format} />
      <DetailSoon
        items={[
          { title: s.points, lead: s.pointsLead },
          { title: s.tier, lead: s.tierLead },
        ]}
      />
    </>
  );
}

/** The member's visits: the last one and where, how long ago, the outlet they visit most, and the count at each outlet, most first. */
function Visits({ member, outlets, format }: { readonly member: MemberRow; readonly outlets: GroupOutlets; readonly format: MarketFormat }) {
  const s = t.members.sheet;
  const visits = visitsOf(member, outlets, format);
  const byOutlet = outletsRanked(member, outlets).map(({ name, visits: count }) => ({ label: name, value: count }));
  return (
    <DetailSection title={s.visits} testId="member-visits" aside={member.visits > 0 && <Chip tone="brand">{s.visitsCount(member.visits, format.count)}</Chip>}>
      {visits === null ? (
        <Text tone="muted">{s.noVisits}</Text>
      ) : (
        <>
          <DetailFacts
            items={[
              { label: s.lastVisit, value: format.day(visits.lastDate) },
              { label: t.members.columns.since, value: t.members.sinceDays(visits.since, format.count) },
              { label: t.members.export.columns.lastOutlet, value: visits.lastOutlet },
              { label: s.mostVisited, value: visits.mostVisited },
            ]}
          />
          <Bars items={byOutlet} count={format.count} empty={t.members.noData} />
        </>
      )}
    </DetailSection>
  );
}
