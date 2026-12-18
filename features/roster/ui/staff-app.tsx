import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Form,
  Notice,
  Row,
  Screen,
  Section,
  SelectField,
  Slot,
  Table,
  Text,
  TextField,
  Unanswered,
  command,
  fieldProblem,
  marketFormat,
  newCommandId,
  newSecret,
  sayNoAnswer,
  useShown,
  type AsCrew,
  type PageProps,
  type Problem,
} from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import { CREW, crewPhoneOf, isPin } from '../../crew/domain/values.ts';
import { DEFAULT_LEAVE_KINDS, MOST_LEAVE_DAYS, READING_WAIT_MS, type routes } from '../domain/values.ts';
import { forgetCrewPass, keepCrewPass, storedCrewPass } from './pass.ts';
import { crew, roster, rosterSends, type RosterRow } from './reads.ts';
import { t } from './strings.ts';
import { Swaps } from './swaps.tsx';

const format = marketFormat();
const words = t.app;

interface Reading {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyMetres: number;
  readonly readAt: string;
}

function readPhone(): Promise<Reading | null> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMetres: Math.min(100_000, Math.round(position.coords.accuracy)), readAt: new Date(position.timestamp).toISOString() });
      },
      () => {
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: READING_WAIT_MS, maximumAge: 0 },
    );
  });
}

type Duty = RosterRow<'crew-duties'>;

const ahead = (duties: readonly Duty[], today: string): readonly Duty[] => duties.filter((duty) => !duty.ended && !duty.uncovered && duty.businessDate >= today).sort((a, b) => `${a.businessDate} ${a.startsAt}`.localeCompare(`${b.businessDate} ${b.startsAt}`));

const dutyNow = (duties: readonly Duty[], today: string, clockedFor: ReadonlySet<string>): Duty | undefined => ahead(duties, today).find((duty) => duty.businessDate === today && !clockedFor.has(duty.dutyId));

/**
 * `/s/:groupId` (routes.staffApp): the staff app on a crew member's phone.
 * Signed out, the phone number and PIN (`sign in crew member`, the phone
 * minting the pass it keeps). Signed in, every read and command carries the
 * pass: whether they are clocked in, clock in or out (the phone's location
 * sent when it gives one, never required), the shifts ahead, swapping a
 * shift with a colleague, and leave.
 */
export default function StaffAppPage({ params: { groupId } }: PageProps<typeof routes.staffApp>) {
  const [pass, setPass] = useState<string | null>(() => storedCrewPass(groupId));
  const signOut = () => {
    forgetCrewPass(groupId);
    setPass(null);
  };
  if (pass === null)
    return (
      <SignIn
        groupId={groupId}
        onPass={(kept) => {
          keepCrewPass(groupId, kept);
          setPass(kept);
        }}
      />
    );
  return <Home groupId={groupId} as={{ crewPass: pass }} onSignOut={signOut} />;
}

function SignIn({ groupId, onPass }: { readonly groupId: string; readonly onPass: (pass: string) => void }) {
  const example = marketOf(undefined).phone.example;
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [problems, setProblems] = useState<{ readonly phone?: Problem; readonly pin?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const submit = async () => {
    const e164 = crewPhoneOf(phone, undefined);
    const found = { ...(e164 === null ? { phone: fieldProblem(words.phoneInvalid(example)) } : {}), ...(isPin(pin) ? {} : { pin: fieldProblem(words.pinInvalid) }) };
    setProblems(found);
    setFailure(undefined);
    if (e164 === null || !isPin(pin)) return;
    const kept = newSecret();
    setBusy(true);
    try {
      const answer = await command(groupId, CREW.feature, CREW.signIn, { phone: e164, pin, pass: kept }, newCommandId());
      if (answer.outcome === 'accepted' && answer.events.some((event) => event.kind === CREW.signedIn)) onPass(kept);
      else if (answer.outcome === 'accepted') setFailure(words.notFound);
      else if (answer.outcome === 'refused' && answer.refusal === 'pin locked') setFailure(words.locked);
      else setFailure(words.signInFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.signInFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="guest" title={words.title} lead={words.signInLead}>
      <Form onSubmit={() => void submit()} submit={words.signIn} busy={busy} busyLabel={words.signingIn} failure={failure}>
        <TextField
          label={words.phone}
          hint={words.phoneHint(example)}
          error={problems.phone}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
        <TextField
          label={words.pin}
          error={problems.pin}
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          width="short"
          value={pin}
          onChange={(event) => {
            setPin(event.target.value);
          }}
        />
      </Form>
    </Screen>
  );
}

type Said = { readonly tone: 'info' | 'warning' | 'error'; readonly lines: readonly string[] } | null;

function Home({ groupId, as, onSignOut }: { readonly groupId: string; readonly as: AsCrew; readonly onSignOut: () => void }) {
  const me = useShown(crew, groupId, CREW.crewMembers, undefined, { as });
  const onDuty = useShown(roster, groupId, 'crew-on-duty', undefined, { as, every: 60_000 });
  const duties = useShown(roster, groupId, 'crew-duties', undefined, { as });
  const attendance = useShown(roster, groupId, 'attendance', undefined, { as });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const pending = useRef<string | null>(null);
  const leaving = useRef<string | null>(null);
  const row = me.rows[0];

  useEffect(() => {
    if (me.state === 'signed out') onSignOut();
  }, [me.state]);

  if (row !== undefined && row.status !== 'admitted')
    return (
      <Screen kind="guest" title={words.title}>
        <Notice tone="warning">{words.ended}</Notice>
        <Row justify="start">
          <Button variant="secondary" onClick={onSignOut}>
            {words.signOut}
          </Button>
        </Row>
      </Screen>
    );

  const today = format.today();
  const clockedFor = new Set(attendance.rows.flatMap((held) => (held.dutyId === null ? [] : [held.dutyId])));
  const open = onDuty.rows[0]?.attendanceId ?? null;
  const since = attendance.rows.find((held) => held.attendanceId === open);
  const shifts = ahead(duties.rows, today);
  const next = shifts[0];

  const clockIn = async () => {
    if (row === undefined) return;
    pending.current ??= newCommandId();
    setBusy(true);
    setSaid(null);
    const reading = await readPhone();
    const answer = await rosterSends.issue(groupId, 'clock in', { attendanceId: pending.current, outletId: row.outletId, dutyId: dutyNow(duties.rows, today, clockedFor)?.dutyId ?? null, reading }, pending.current, { as, rereads: ['crew-on-duty', 'attendance'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setSaid({ tone: 'error', lines: [sayNoAnswer(answer)] });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'accepted') {
      const event = answer.events[0];
      const payload = (event?.payload ?? {}) as { readonly lateMinutes?: number; readonly place?: string };
      const lines = [words.clockedIn(format.time(event?.eventTime ?? new Date()))];
      if ((payload.lateMinutes ?? 0) > 0) lines.push(words.late(payload.lateMinutes ?? 0));
      if (payload.place === 'away') lines.push(words.away);
      if (payload.place === 'no reading') lines.push(words.noReading);
      setSaid({ tone: lines.length > 1 ? 'warning' : 'info', lines });
      return;
    }
    if (answer.outcome === 'refused' && (answer.refusal === 'crew member already clocked in' || answer.refusal === 'attendance already recorded')) {
      onDuty.reread();
      return;
    }
    if (answer.outcome === 'refused' && answer.refusal === 'crew member not admitted') {
      me.reread();
      return;
    }
    setSaid({ tone: 'error', lines: [words.clockFailed] });
  };

  const clockOut = async () => {
    if (row === undefined || open === null) return;
    leaving.current ??= newCommandId();
    setBusy(true);
    setSaid(null);
    const reading = await readPhone();
    const answer = await rosterSends.issue(groupId, 'clock out', { attendanceId: open, outletId: row.outletId, reading }, leaving.current, { as, rereads: ['crew-on-duty', 'attendance'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setSaid({ tone: 'error', lines: [sayNoAnswer(answer)] });
      return;
    }
    leaving.current = null;
    if (answer.outcome === 'accepted') {
      const event = answer.events[0];
      const payload = (event?.payload ?? {}) as { readonly place?: string };
      const lines = [words.clockedOut(format.time(event?.eventTime ?? new Date()))];
      if (payload.place === 'away') lines.push(words.away);
      setSaid({ tone: 'info', lines });
      return;
    }
    if (answer.outcome === 'refused' && answer.refusal === 'attendance already clocked out') {
      onDuty.reread();
      return;
    }
    setSaid({ tone: 'error', lines: [words.clockFailed] });
  };

  const name = row?.identity?.name ?? '';
  return (
    <Screen
      kind="guest"
      title={name === '' ? words.title : words.hello(name)}
      lead={words.helloLead}
      actions={
        <Button variant="secondary" onClick={onSignOut}>
          {words.signOut}
        </Button>
      }
    >
      {(me.state === 'failed' || duties.state === 'failed') && <Notice tone="error">{words.loadFailed}</Notice>}
      <Section title={words.now}>
        <Text>{open !== null && since !== undefined ? words.clockedInSince(format.time(since.clockedInAt)) : words.notClockedIn}</Text>
        {open === null && next !== undefined && <Text tone="muted">{words.nextShift(next.businessDate === today ? format.weekDay(today) : `${format.weekDay(next.businessDate)} ${format.dayMonth(next.businessDate)}`, next.startsAt, next.endsAt)}</Text>}
        {said !== null && (
          <Notice tone={said.tone}>
            {said.lines.map((line, index) => (index === 0 ? line : [<br key={line} />, line]))}
          </Notice>
        )}
        {row !== undefined && onDuty.state !== 'reading' && (
          <Row justify="start">
            {open === null ? (
              <Button main wide busy={busy} busyLabel={words.locating} onClick={() => void clockIn()}>
                {words.clockIn}
              </Button>
            ) : (
              <Button main wide busy={busy} busyLabel={words.locating} onClick={() => void clockOut()}>
                {words.clockOut}
              </Button>
            )}
          </Row>
        )}
      </Section>
      <Section title={words.earnings}>
        <Slot name="staff app" props={{ groupId, as }} label={words.earnings} empty={words.noEarnings} />
      </Section>
      <Section title={words.shifts}>
        {shifts.length === 0 ? (
          <Text tone="muted">{words.noShifts}</Text>
        ) : (
          <Table
            columns={[
              { label: words.day, cell: (duty: Duty) => ({ text: `${format.weekDay(duty.businessDate)} ${format.dayMonth(duty.businessDate)}`, ...(duty.changedBy === null ? {} : { note: words.changed }) }) },
              { label: words.time, cell: (duty: Duty) => ({ text: words.timeRange(duty.startsAt, duty.endsAt), tone: 'figures' }) },
              { label: words.role, cell: (duty: Duty) => ({ text: duty.roleLabel ?? '', tone: 'muted' }) },
            ]}
            rows={shifts}
            keyOf={(duty) => duty.dutyId}
            rowTestId="staff-app-shift"
          />
        )}
      </Section>
      {row !== undefined && <Swaps groupId={groupId} as={as} me={row.crewMemberId} shifts={shifts} />}
      {row !== undefined && <Leave groupId={groupId} as={as} outletId={row.outletId} today={today} />}
    </Screen>
  );
}

function Leave({ groupId, as, outletId, today }: { readonly groupId: string; readonly as: AsCrew; readonly outletId: string; readonly today: string }) {
  const settings = useShown(roster, groupId, 'roster-settings', undefined, { as });
  const requests = useShown(roster, groupId, 'leave-requests', undefined, { as });
  const kinds: readonly string[] = settings.rows[0]?.leaveKinds ?? DEFAULT_LEAVE_KINDS;
  const mostDays = settings.rows[0]?.mostLeaveDays ?? MOST_LEAVE_DAYS.default;
  const [kind, setKind] = useState('');
  const [firstDate, setFirstDate] = useState(today);
  const [lastDate, setLastDate] = useState(today);
  const [note, setNote] = useState('');
  const [problems, setProblems] = useState<{ readonly firstDate?: Problem; readonly lastDate?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [sent, setSent] = useState(false);
  const pending = useRef<string | null>(null);
  const chosen = kind === '' ? (kinds[0] ?? '') : kind;

  const submit = async () => {
    const found = { ...(firstDate === '' ? { firstDate: fieldProblem(words.dateMissing) } : {}), ...(lastDate === '' ? { lastDate: fieldProblem(words.dateMissing) } : lastDate < firstDate ? { lastDate: fieldProblem(words.daysOutOfOrder) } : {}) };
    setProblems(found);
    setFailure(undefined);
    setSent(false);
    if (Object.keys(found).length > 0) return;
    pending.current ??= newCommandId();
    setBusy(true);
    const answer = await rosterSends.issue(groupId, 'ask for leave', { leaveId: pending.current, outletId, firstDate, lastDate, kind: chosen, note: note.trim() === '' ? null : note.trim() }, pending.current, { as, rereads: ['leave-requests'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    pending.current = null;
    if (answer.outcome === 'accepted' || (answer.outcome === 'refused' && answer.refusal === 'leave already asked')) {
      setSent(true);
      setNote('');
      return;
    }
    if (answer.outcome === 'refused' && answer.refusal === 'too many days') setProblems({ lastDate: fieldProblem(words.tooManyDays(mostDays)) });
    else if (answer.outcome === 'refused' && answer.refusal === 'days out of order') setProblems({ lastDate: fieldProblem(words.daysOutOfOrder) });
    else setFailure(words.leaveFailed);
  };

  const mine = [...requests.rows].sort((a, b) => b.firstDate.localeCompare(a.firstDate));
  return (
    <Section title={words.leave} lead={words.leaveLead}>
      {sent && <Notice tone="info">{words.leaveAsked}</Notice>}
      <Form onSubmit={() => void submit()} submit={words.askLeave} busy={busy} busyLabel={words.asking} failure={failure} submitVariant="secondary">
        <SelectField
          label={words.leaveKind}
          value={chosen}
          onChange={(event) => {
            setKind(event.target.value);
          }}
        >
          {kinds.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.firstDate}
          error={problems.firstDate}
          type="date"
          value={firstDate}
          onChange={(event) => {
            setFirstDate(event.target.value);
            if (lastDate < event.target.value) setLastDate(event.target.value);
          }}
        />
        <TextField
          label={words.lastDate}
          error={problems.lastDate}
          type="date"
          value={lastDate}
          onChange={(event) => {
            setLastDate(event.target.value);
          }}
        />
        <TextField
          label={words.note}
          optionalLabel={words.optional}
          value={note}
          maxLength={200}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Form>
      {mine.length > 0 && (
        <Table
          columns={[
            { label: words.leaveKind, cell: (request) => ({ text: request.kind }) },
            { label: words.day, cell: (request) => ({ text: words.leaveRange(format.dayMonth(request.firstDate), format.dayMonth(request.lastDate)), tone: 'figures' }) },
            { label: words.yourLeave, cell: (request) => ({ text: words.leaveStatuses[request.status], ...(request.status === 'asked' ? { tone: 'muted' as const } : {}) }) },
          ]}
          rows={mine}
          keyOf={(request) => request.leaveId}
          rowTestId="staff-app-leave"
        />
      )}
    </Section>
  );
}
