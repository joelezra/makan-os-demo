import { useRef, useState } from 'react';
import { Button, Confirm, Form, Notice, Row, Screen, Section, SelectField, Table, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type Confirmed, type PageProps, type Problem } from '@makan/command-center/kit';
import type { routes } from '../domain/values.ts';
import { OutletPick } from './outlet-pick.tsx';
import { addDays, format, mondayOf, useOffice } from './office.ts';
import { office } from './office.strings.ts';
import { roster, rosterSends, type RosterRow } from './reads.ts';

type DutyRow = RosterRow<'duties'>;

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `/roster` (routes.rosterPlan): an outlet's week of duties. Add a draft duty
 * for one of its crew, take one off, and publish the week's drafts so each
 * crew member sees theirs in the staff app.
 */
export default function RosterPlanPage({ groupId }: PageProps<typeof routes.rosterPlan>) {
  const words = office.plan;
  const { staff, outlets, members, outletId, pickOutlet, nameOf } = useOffice(groupId);
  const [weekOf, setWeekOf] = useState(() => mondayOf(format.today()));
  const duties = useShown(roster, groupId, 'duties');
  const settings = useShown(roster, groupId, 'roster-settings');
  const lastDay = addDays(weekOf, 6);
  const week = duties.rows
    .filter((duty) => duty.outletId === outletId && !duty.ended && duty.businessDate >= weekOf && duty.businessDate <= lastDay)
    .sort((a, b) => (a.businessDate === b.businessDate ? a.startsAt.localeCompare(b.startsAt) : a.businessDate.localeCompare(b.businessDate)));
  const drafts = week.filter((duty) => !duty.published).length;
  const crewHere = members.rows.filter((row) => row.status === 'admitted' && row.outletId === outletId);
  const roleLabels = settings.rows[0]?.roleLabels ?? [];
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<string>();
  const publishId = useRef<string | null>(null);

  const remove = async (duty: DutyRow): Promise<Confirmed> => {
    const answer = await rosterSends.issue(groupId, 'end duty', { dutyId: duty.dutyId, outletId: duty.outletId }, newCommandId(), { rereads: ['duties'] });
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: office.common.failed };
    duties.reread();
    return { close: { tone: 'info', line: words.removed } };
  };

  const publish = async () => {
    setPublishing(true);
    setPublished(undefined);
    const commandId = (publishId.current ??= newCommandId());
    const answer = await rosterSends.issue(groupId, 'publish roster', { outletId, firstDate: weekOf, lastDate: lastDay }, commandId, { rereads: ['duties'] });
    setPublishing(false);
    if (answer instanceof Unanswered) {
      setPublished(sayNoAnswer(answer));
      return;
    }
    publishId.current = null;
    if (answer.outcome === 'accepted') setPublished(words.publishedWeek(answer.events.length));
    else if (answer.outcome === 'refused' && answer.refusal === 'no draft duties') setPublished(words.nothingToPublish);
    else setPublished(office.common.failed);
    duties.reread();
  };

  return (
    <Screen kind="office" wide title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {duties.state === 'signed out' && <ToSignIn />}
      {duties.state === 'failed' && <Notice tone="error">{office.common.loadFailed}</Notice>}
      {outlets.state === 'rows' && outlets.rows.length === 0 && <Notice tone="info">{office.common.noOutlets}</Notice>}
      <Row>
        <OutletPick outlets={outlets.rows} outletId={outletId} onPick={pickOutlet} />
        <TextField
          label={words.weekOf}
          type="date"
          width="short"
          value={weekOf}
          onChange={(event) => {
            if (DAY.test(event.target.value)) setWeekOf(mondayOf(event.target.value));
          }}
        />
      </Row>
      <Section title={office.common.timeRange(format.dayMonth(weekOf), format.dayMonth(lastDay))}>
        {week.length === 0 ? (
          <Text tone="muted">{words.none}</Text>
        ) : (
          <Table
            columns={[
              { label: words.day, cell: (duty: DutyRow) => ({ text: format.weekDay(duty.businessDate), nowrap: true }) },
              { label: office.common.crewMember, cell: (duty: DutyRow) => ({ text: nameOf(duty.crewMemberId) }) },
              { label: words.time, cell: (duty: DutyRow) => ({ text: office.common.timeRange(duty.startsAt, duty.endsAt), tone: 'figures' }) },
              { label: words.role, cell: (duty: DutyRow) => ({ text: duty.roleLabel ?? words.noRole, ...(duty.roleLabel === null ? { tone: 'muted' as const } : {}) }) },
              { label: words.status, cell: (duty: DutyRow) => ({ text: duty.uncovered ? words.uncovered : duty.published ? words.published : words.draft, ...(duty.published && !duty.uncovered ? {} : { tone: 'muted' as const }) }) },
              {
                label: '',
                cell: (duty: DutyRow) => ({
                  text: <Confirm acts={[{ key: 'remove', label: words.remove, ask: words.askRemove(nameOf(duty.crewMemberId), format.weekDay(duty.businessDate)), yes: words.remove }]} keep={office.common.keep} busy={office.common.saving} onConfirm={() => remove(duty)} />,
                }),
              },
            ]}
            rows={week}
            keyOf={(duty) => duty.dutyId}
            rowTestId="roster-duties"
          />
        )}
        {drafts > 0 && (
          <Row justify="between">
            <Text>{words.publishLead(drafts)}</Text>
            <Button variant="primary" busy={publishing} busyLabel={words.publishing} onClick={() => void publish()}>
              {words.publish}
            </Button>
          </Row>
        )}
        {published !== undefined && <Notice tone="info">{published}</Notice>}
      </Section>
      {outletId !== '' && (crewHere.length === 0 ? <Notice tone="info">{words.noCrew}</Notice> : <AddDuty groupId={groupId} outletId={outletId} weekOf={weekOf} crew={crewHere.map((row) => ({ crewMemberId: row.crewMemberId, name: nameOf(row.crewMemberId) }))} roleLabels={roleLabels.map((setting) => setting.label)} onAdded={duties.reread} />)}
    </Screen>
  );
}

function AddDuty({ groupId, outletId, weekOf, crew, roleLabels, onAdded }: { readonly groupId: string; readonly outletId: string; readonly weekOf: string; readonly crew: readonly { readonly crewMemberId: string; readonly name: string }[]; readonly roleLabels: readonly string[]; readonly onAdded: () => void }) {
  const words = office.plan;
  const [crewMemberId, setCrewMemberId] = useState('');
  const [day, setDay] = useState(weekOf);
  const [startsAt, setStartsAt] = useState('10:00');
  const [endsAt, setEndsAt] = useState('18:00');
  const [roleLabel, setRoleLabel] = useState('');
  const [problem, setProblem] = useState<{ readonly startsAt?: Problem; readonly endsAt?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [added, setAdded] = useState(false);
  const pending = useRef<string | null>(null);
  const who = crewMemberId === '' ? (crew[0]?.crewMemberId ?? '') : crewMemberId;

  const add = async () => {
    const found = { ...(TIME.test(startsAt) ? {} : { startsAt: fieldProblem(words.timeInvalid) }), ...(TIME.test(endsAt) ? {} : { endsAt: fieldProblem(words.timeInvalid) }) };
    setProblem(found);
    if (Object.keys(found).length > 0 || who === '' || !DAY.test(day)) return;
    setBusy(true);
    setFailure(undefined);
    setAdded(false);
    const dutyId = (pending.current ??= newCommandId());
    const answer = await rosterSends.issue(groupId, 'add duty', { dutyId, outletId, crewMemberId: who, businessDate: day, startsAt, endsAt, roleLabel: roleLabel === '' ? null : roleLabel }, dutyId, { rereads: ['duties'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    pending.current = null;
    if (answer.outcome !== 'accepted') {
      setFailure(office.common.failed);
      return;
    }
    setAdded(true);
    onAdded();
  };

  return (
    <Section title={words.add}>
      <Form onSubmit={() => void add()} submit={words.add} busy={busy} busyLabel={words.adding} failure={failure} submitVariant="secondary">
        <SelectField
          label={office.common.crewMember}
          value={who}
          onChange={(event) => {
            setCrewMemberId(event.target.value);
          }}
        >
          {crew.map((member) => (
            <option key={member.crewMemberId} value={member.crewMemberId}>
              {member.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.date}
          type="date"
          width="short"
          value={day}
          onChange={(event) => {
            setDay(event.target.value);
          }}
        />
        <TextField
          label={words.startsAt}
          type="time"
          width="short"
          error={problem.startsAt}
          value={startsAt}
          onChange={(event) => {
            setStartsAt(event.target.value);
            setProblem({});
          }}
        />
        <TextField
          label={words.endsAt}
          type="time"
          width="short"
          error={problem.endsAt}
          value={endsAt}
          onChange={(event) => {
            setEndsAt(event.target.value);
            setProblem({});
          }}
        />
        {roleLabels.length > 0 && (
          <SelectField
            label={words.role}
            value={roleLabel}
            onChange={(event) => {
              setRoleLabel(event.target.value);
            }}
          >
            <option value="">{words.noRole}</option>
            {roleLabels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
      </Form>
      {added && <Notice tone="info">{words.added}</Notice>}
    </Section>
  );
}
