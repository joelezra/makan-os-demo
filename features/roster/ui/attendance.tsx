import { useState } from 'react';
import { Button, Confirm, Form, Notice, Row, Screen, Section, SelectField, Table, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type Confirmed, type PageProps, type Problem } from '@makan/command-center/kit';
import { DEFAULT_CORRECTION_REASONS, type routes } from '../domain/values.ts';
import { OutletPick } from './outlet-pick.tsx';
import { addDays, format, instantOf, useOffice, wallClockOf } from './office.ts';
import { office } from './office.strings.ts';
import { roster, rosterSends, type RosterRow } from './reads.ts';

type AttendanceRow = RosterRow<'attendance'>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NOTE_LENGTH = 200;

const timesOf = (row: AttendanceRow) => ({ clockedInAt: row.correction?.clockedInAt ?? row.clockedInAt, clockedOutAt: row.correction === null ? row.clockedOutAt : row.correction.clockedOutAt });

/**
 * `/roster/attendance` (routes.rosterAttendance): an outlet's clock-ins and
 * clock-outs over some days, how late each was and where the phone stood,
 * and a correction with its reason, its explanation read on a tap (`reveal
 * attendance explanation`, recorded) and erasable.
 */
export default function RosterAttendancePage({ groupId }: PageProps<typeof routes.rosterAttendance>) {
  const words = office.attendance;
  const { staff, outlets, outletId, pickOutlet, nameOf } = useOffice(groupId);
  const today = format.today();
  const [from, setFrom] = useState(() => addDays(today, -6));
  const [to, setTo] = useState(today);
  const [correcting, setCorrecting] = useState<AttendanceRow | null>(null);
  const [saved, setSaved] = useState(false);
  const attendance = useShown(roster, groupId, 'attendance');
  const settings = useShown(roster, groupId, 'roster-settings');
  const reasons: readonly string[] = settings.rows[0]?.correctionReasons ?? DEFAULT_CORRECTION_REASONS;
  const start = Date.parse(format.startOf(from));
  const end = Date.parse(format.startOf(addDays(to, 1)));
  const shown = attendance.rows
    .filter((row) => row.outletId === outletId)
    .filter((row) => {
      const at = Date.parse(timesOf(row).clockedInAt);
      return at >= start && at < end;
    })
    .sort((a, b) => timesOf(b).clockedInAt.localeCompare(timesOf(a).clockedInAt));

  return (
    <Screen kind="office" wide title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {attendance.state === 'signed out' && <ToSignIn />}
      {attendance.state === 'failed' && <Notice tone="error">{office.common.loadFailed}</Notice>}
      {outlets.state === 'rows' && outlets.rows.length === 0 && <Notice tone="info">{office.common.noOutlets}</Notice>}
      <Row>
        <OutletPick outlets={outlets.rows} outletId={outletId} onPick={pickOutlet} />
        <TextField
          label={words.from}
          type="date"
          width="short"
          value={from}
          onChange={(event) => {
            if (DAY.test(event.target.value)) setFrom(event.target.value);
          }}
        />
        <TextField
          label={words.to}
          type="date"
          width="short"
          value={to}
          onChange={(event) => {
            if (DAY.test(event.target.value)) setTo(event.target.value);
          }}
        />
      </Row>
      {saved && <Notice tone="info">{words.saved}</Notice>}
      {correcting !== null && (
        <Correct
          groupId={groupId}
          row={correcting}
          reasons={reasons}
          name={nameOf(correcting.crewMemberId)}
          onDone={(didSave) => {
            setCorrecting(null);
            setSaved(didSave);
            if (didSave) attendance.reread();
          }}
        />
      )}
      <Section title={words.title} look="plain">
        {shown.length === 0 ? (
          <Text tone="muted">{words.none}</Text>
        ) : (
          <Table
            columns={[
              { label: office.common.crewMember, cell: (row: AttendanceRow) => ({ text: nameOf(row.crewMemberId), ...(row.correction === null ? {} : { note: words.corrected(row.correction.reasonCode) }) }) },
              { label: words.clockedIn, cell: (row: AttendanceRow) => ({ text: format.dateTime(timesOf(row).clockedInAt), tone: 'figures', nowrap: true }) },
              {
                label: words.clockedOut,
                cell: (row: AttendanceRow) => {
                  const out = timesOf(row).clockedOutAt;
                  return out === null ? { text: words.stillIn, tone: 'muted' as const } : { text: format.time(out), tone: 'figures' as const, nowrap: true };
                },
              },
              { label: words.timing, cell: (row: AttendanceRow) => (row.dutyId === null ? { text: words.noShift, tone: 'muted' as const } : row.lateMinutes > 0 ? { text: words.late(row.lateMinutes) } : { text: words.onTime, tone: 'muted' as const }) },
              { label: words.place, cell: (row: AttendanceRow) => ({ text: words.places[row.placeIn], ...(row.placeIn === 'here' ? {} : { tone: 'muted' as const }) }) },
              { label: words.note, cell: (row: AttendanceRow) => ({ text: row.correction?.explained === true ? <ExplanationCell key={row.correction.correctionId} groupId={groupId} row={row} name={nameOf(row.crewMemberId)} onErased={attendance.reread} /> : '' }) },
              {
                label: '',
                cell: (row: AttendanceRow) => ({
                  text: (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSaved(false);
                        setCorrecting(row);
                      }}
                    >
                      {words.correct}
                    </Button>
                  ),
                }),
              },
            ]}
            rows={shown}
            keyOf={(row) => row.attendanceId}
            rowTestId="roster-attendance"
          />
        )}
      </Section>
    </Screen>
  );
}

function Correct({ groupId, row, reasons, name, onDone }: { readonly groupId: string; readonly row: AttendanceRow; readonly reasons: readonly string[]; readonly name: string; readonly onDone: (saved: boolean) => void }) {
  const words = office.attendance;
  const times = timesOf(row);
  const [clockedIn, setClockedIn] = useState(wallClockOf(times.clockedInAt));
  const [clockedOut, setClockedOut] = useState(times.clockedOutAt === null ? '' : wallClockOf(times.clockedOutAt));
  const [reasonCode, setReasonCode] = useState(() => (row.correction !== null && reasons.includes(row.correction.reasonCode) ? row.correction.reasonCode : (reasons[0] ?? '')));
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<{ readonly in?: Problem; readonly out?: Problem; readonly reason?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [commandId] = useState(newCommandId);

  const save = async () => {
    const inAt = instantOf(clockedIn);
    const outAt = clockedOut === '' ? null : instantOf(clockedOut);
    const found = {
      ...(inAt === null ? { in: fieldProblem(words.timeMissing) } : {}),
      ...(clockedOut !== '' && outAt === null ? { out: fieldProblem(words.timeMissing) } : {}),
      ...(inAt !== null && outAt !== null && Date.parse(outAt) <= Date.parse(inAt) ? { out: fieldProblem(words.outBeforeIn) } : {}),
      ...(reasons.includes(reasonCode) ? {} : { reason: fieldProblem(words.unknownReason) }),
    };
    setProblem(found);
    if (Object.keys(found).length > 0 || inAt === null) return;
    setBusy(true);
    setFailure(undefined);
    const answer = await rosterSends.issue(groupId, 'correct attendance', { attendanceId: row.attendanceId, outletId: row.outletId, clockedInAt: inAt, clockedOutAt: outAt, reasonCode, explanation: note.trim() === '' ? null : note.trim() }, commandId, { rereads: ['attendance'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    if (answer.outcome === 'refused' && answer.refusal === 'unknown correction reason') {
      setProblem({ reason: fieldProblem(words.unknownReason) });
      return;
    }
    if (answer.outcome !== 'accepted') {
      setFailure(answer.outcome === 'refused' && answer.refusal === 'clock-out before clock-in' ? words.outBeforeIn : office.common.failed);
      return;
    }
    onDone(true);
  };

  return (
    <Section title={words.correctTitle(name)}>
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={office.common.saving} failure={failure}>
        <TextField
          label={words.newIn}
          type="datetime-local"
          width="short"
          error={problem.in}
          value={clockedIn}
          onChange={(event) => {
            setClockedIn(event.target.value);
            setProblem({});
          }}
        />
        <TextField
          label={words.newOut}
          type="datetime-local"
          width="short"
          error={problem.out}
          value={clockedOut}
          onChange={(event) => {
            setClockedOut(event.target.value);
            setProblem({});
          }}
        />
        <SelectField
          label={words.reason}
          hint={words.reasonHint}
          error={problem.reason}
          width="choice"
          value={reasonCode}
          onChange={(event) => {
            setReasonCode(event.target.value);
            setProblem({});
          }}
        >
          {reasons.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.note}
          hint={words.noteHint}
          maxLength={NOTE_LENGTH}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Form>
      <Button
        variant="secondary"
        onClick={() => {
          onDone(false);
        }}
      >
        {words.cancel}
      </Button>
    </Section>
  );
}

function ExplanationCell({ groupId, row, name, onErased }: { readonly groupId: string; readonly row: AttendanceRow; readonly name: string; readonly onErased: () => void }) {
  const words = office.attendance;
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const reveal = async () => {
    setBusy(true);
    setFailed(false);
    const answer = await rosterSends.issue(groupId, 'reveal attendance explanation', { attendanceId: row.attendanceId, outletId: row.outletId }, newCommandId());
    setBusy(false);
    if (answer instanceof Unanswered || answer.outcome !== 'accepted') {
      setFailed(true);
      return;
    }
    const [held] = (answer.revealed ?? []) as readonly { readonly explanation?: unknown }[];
    setShown(typeof held?.explanation === 'string' ? held.explanation : '');
  };

  const eraseNote = async (): Promise<Confirmed> => {
    const answer = await rosterSends.issue(groupId, 'erase attendance explanation', { attendanceId: row.attendanceId, outletId: row.outletId }, newCommandId(), { rereads: ['attendance'] });
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: office.common.failed };
    setShown(null);
    onErased();
    return { close: { tone: 'info', line: words.noteErased } };
  };

  if (shown === null)
    return (
      <Row justify="start">
        <Button variant="secondary" busy={busy} busyLabel={office.common.saving} onClick={() => void reveal()}>
          {words.showNote}
        </Button>
        {failed && <Text tone="muted">{words.noteFailed}</Text>}
      </Row>
    );
  return (
    <Row justify="start">
      <Text>{shown}</Text>
      <Confirm acts={[{ key: 'erase', label: words.eraseNote, ask: words.askErase(name), yes: words.eraseNote }]} keep={office.common.keep} busy={office.common.saving} onConfirm={() => eraseNote()} />
    </Row>
  );
}
