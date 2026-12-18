import { useRef, useState } from 'react';
import { Button, Confirm, Notice, Row, Screen, Section, Table, Text, ToSignIn, Unanswered, newCommandId, sayNoAnswer, useShown, type Confirmed, type PageProps } from '@makan/command-center/kit';
import type { routes } from '../domain/values.ts';
import { OutletPick } from './outlet-pick.tsx';
import { format, useOffice } from './office.ts';
import { office } from './office.strings.ts';
import { roster, rosterSends, type RosterRow } from './reads.ts';

type LeaveRow = RosterRow<'leave-requests'>;
type OfferRow = RosterRow<'duty-offers'>;
type LeaveAct = 'grant' | 'decline';
type SwapAct = 'approve' | 'refuse';

/**
 * `/roster/requests` (routes.rosterRequests): what an outlet's crew asked a
 * manager to decide. Leave to grant or decline, its note read on a tap
 * (`reveal leave reason`, recorded) and erasable, and duty offers a colleague
 * accepted, to approve (the duty moves) or decline (it stays).
 */
export default function RosterRequestsPage({ groupId }: PageProps<typeof routes.rosterRequests>) {
  const words = office.requests;
  const { staff, outlets, outletId, pickOutlet, nameOf } = useOffice(groupId);
  const leave = useShown(roster, groupId, 'leave-requests');
  const offers = useShown(roster, groupId, 'duty-offers');
  const duties = useShown(roster, groupId, 'duties');
  const pending = useRef(new Map<string, string>());
  const asked = leave.rows.filter((row) => row.outletId === outletId && row.status === 'asked').sort((a, b) => a.firstDate.localeCompare(b.firstDate));
  const taken = offers.rows.filter((row) => row.outletId === outletId && row.status === 'taken');
  const dutyOf = (dutyId: string) => duties.rows.find((duty) => duty.dutyId === dutyId);
  const daysOf = (row: LeaveRow): string => (row.firstDate === row.lastDate ? format.weekDay(row.firstDate) : office.common.timeRange(format.dayMonth(row.firstDate), format.dayMonth(row.lastDate)));

  const commandIdFor = (slot: string): string => {
    const held = pending.current.get(slot) ?? newCommandId();
    pending.current.set(slot, held);
    return held;
  };

  const decideLeave = async (key: LeaveAct, row: LeaveRow): Promise<Confirmed> => {
    const slot = `${key}:${row.leaveId}`;
    const body = { leaveId: row.leaveId, outletId: row.outletId };
    const options = { rereads: ['leave-requests' as const] };
    const answer = key === 'grant' ? await rosterSends.issue(groupId, 'grant leave', body, commandIdFor(slot), options) : await rosterSends.issue(groupId, 'decline leave', body, commandIdFor(slot), options);
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    pending.current.delete(slot);
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: office.common.failed };
    leave.reread();
    return { close: { tone: 'info', line: key === 'grant' ? words.granted : words.declined } };
  };

  const decideSwap = async (key: SwapAct, row: OfferRow): Promise<Confirmed> => {
    const slot = `${key}:${row.offerId}`;
    const body = { offerId: row.offerId, outletId: row.outletId };
    const options = { rereads: ['duty-offers' as const, 'duties' as const] };
    const answer = key === 'approve' ? await rosterSends.issue(groupId, 'approve duty swap', body, commandIdFor(slot), options) : await rosterSends.issue(groupId, 'decline duty swap', body, commandIdFor(slot), options);
    if (answer instanceof Unanswered) return { stay: sayNoAnswer(answer) };
    pending.current.delete(slot);
    if (answer.outcome === 'unauthenticated') return { leaving: true };
    if (answer.outcome !== 'accepted' && answer.outcome !== 'refused') return { stay: office.common.failed };
    offers.reread();
    duties.reread();
    return { close: { tone: 'info', line: key === 'approve' ? words.approved : words.refused } };
  };

  return (
    <Screen kind="office" wide title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {leave.state === 'signed out' && <ToSignIn />}
      {(leave.state === 'failed' || offers.state === 'failed') && <Notice tone="error">{office.common.loadFailed}</Notice>}
      {outlets.state === 'rows' && outlets.rows.length === 0 && <Notice tone="info">{office.common.noOutlets}</Notice>}
      <OutletPick outlets={outlets.rows} outletId={outletId} onPick={pickOutlet} />
      <Section title={words.leave}>
        {asked.length === 0 ? (
          <Text tone="muted">{words.noLeave}</Text>
        ) : (
          <Table
            columns={[
              { label: office.common.crewMember, cell: (row: LeaveRow) => ({ text: nameOf(row.crewMemberId) }) },
              { label: words.days, cell: (row: LeaveRow) => ({ text: daysOf(row), nowrap: true }) },
              { label: words.kind, cell: (row: LeaveRow) => ({ text: row.kind }) },
              { label: words.note, cell: (row: LeaveRow) => ({ text: row.noted ? <LeaveReasonCell groupId={groupId} row={row} name={nameOf(row.crewMemberId)} onErased={leave.reread} /> : '' }) },
              {
                label: '',
                cell: (row: LeaveRow) => {
                  const name = nameOf(row.crewMemberId);
                  return {
                    text: (
                      <Confirm
                        acts={[
                          { key: 'grant', label: words.grant, ask: words.askGrant(name), yes: words.grant },
                          { key: 'decline', label: words.decline, ask: words.askDecline(name), yes: words.decline },
                        ]}
                        keep={office.common.keep}
                        busy={office.common.saving}
                        onConfirm={(key) => decideLeave(key, row)}
                      />
                    ),
                  };
                },
              },
            ]}
            rows={asked}
            keyOf={(row) => row.leaveId}
            rowTestId="roster-leave"
          />
        )}
      </Section>
      <Section title={words.swaps}>
        {taken.length === 0 ? (
          <Text tone="muted">{words.noSwaps}</Text>
        ) : (
          <Table
            columns={[
              {
                label: words.shift,
                cell: (row: OfferRow) => {
                  const duty = dutyOf(row.dutyId);
                  return duty === undefined ? { text: '' } : { text: `${format.weekDay(duty.businessDate)} ${office.common.timeRange(duty.startsAt, duty.endsAt)}`, nowrap: true };
                },
              },
              { label: words.from, cell: (row: OfferRow) => ({ text: nameOf(row.fromCrewMemberId) }) },
              { label: words.to, cell: (row: OfferRow) => ({ text: nameOf(row.toCrewMemberId) }) },
              {
                label: '',
                cell: (row: OfferRow) => {
                  const from = nameOf(row.fromCrewMemberId);
                  const to = nameOf(row.toCrewMemberId);
                  return {
                    text: (
                      <Confirm
                        acts={[
                          { key: 'approve', label: words.approve, ask: words.askApprove(from, to), yes: words.approve },
                          { key: 'refuse', label: words.refuse, ask: words.askRefuse(from, to), yes: words.refuse },
                        ]}
                        keep={office.common.keep}
                        busy={office.common.saving}
                        onConfirm={(key) => decideSwap(key, row)}
                      />
                    ),
                  };
                },
              },
            ]}
            rows={taken}
            keyOf={(row) => row.offerId}
            rowTestId="roster-swaps"
          />
        )}
      </Section>
    </Screen>
  );
}

function LeaveReasonCell({ groupId, row, name, onErased }: { readonly groupId: string; readonly row: LeaveRow; readonly name: string; readonly onErased: () => void }) {
  const words = office.requests;
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const reveal = async () => {
    setBusy(true);
    setFailed(false);
    const answer = await rosterSends.issue(groupId, 'reveal leave reason', { leaveId: row.leaveId, outletId: row.outletId }, newCommandId());
    setBusy(false);
    if (answer instanceof Unanswered || answer.outcome !== 'accepted') {
      setFailed(true);
      return;
    }
    const [held] = (answer.revealed ?? []) as readonly { readonly note?: unknown }[];
    setShown(typeof held?.note === 'string' ? held.note : '');
  };

  const eraseNote = async (): Promise<Confirmed> => {
    const answer = await rosterSends.issue(groupId, 'erase leave reason', { leaveId: row.leaveId, outletId: row.outletId }, newCommandId(), { rereads: ['leave-requests'] });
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
