import { useRef, useState } from 'react';
import { Button, Form, Notice, Row, Section, SelectField, Table, Text, Unanswered, marketFormat, newCommandId, sayNoAnswer, useShown, type AsCrew } from '@makan/command-center/kit';
import { CREW } from '../../crew/domain/values.ts';
import { crew, roster, rosterSends, type RosterRow } from './reads.ts';
import { t } from './strings.ts';

const format = marketFormat();
const words = t.swaps;
const app = t.app;

type Duty = RosterRow<'crew-duties'>;
type Offer = RosterRow<'duty-offers'>;
type Answer = 'take' | 'decline' | 'take back';
type Said = { readonly tone: 'info' | 'error'; readonly line: string } | null;

const OPEN = new Set(['offered', 'taken']);
const dayOf = (duty: { readonly businessDate: string }): string => `${format.weekDay(duty.businessDate)} ${format.dayMonth(duty.businessDate)}`;

/**
 * Swapping shifts in the staff app (A7): offer one of your shifts ahead to a
 * colleague at your outlet, take back an offer, and take or decline a shift a
 * colleague offered you. A taken offer waits on a manager. Colleagues are
 * named by name only.
 */
export function Swaps({ groupId, as, me, shifts }: { readonly groupId: string; readonly as: AsCrew; readonly me: string; readonly shifts: readonly Duty[] }) {
  const colleagues = useShown(crew, groupId, CREW.colleagues, undefined, { as });
  const made = useShown(roster, groupId, 'duty-offers', undefined, { as });
  const received = useShown(roster, groupId, 'duty-offers-received', undefined, { as });
  const details = useShown(roster, groupId, 'offered-duties', undefined, { as });
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useRef(new Map<string, string>());
  const [dutyId, setDutyId] = useState('');
  const [toCrewMemberId, setTo] = useState('');

  const nameOf = (crewMemberId: string): string => colleagues.rows.find((row) => row.crewMemberId === crewMemberId)?.identity?.name ?? words.aColleague;
  const others = colleagues.rows.filter((row) => row.crewMemberId !== me && row.outletId !== null);
  const mine = made.rows.filter((offer) => OPEN.has(offer.status));
  const offeredAlready = new Set(mine.map((offer) => offer.dutyId));
  const free = shifts.filter((duty) => !offeredAlready.has(duty.dutyId));
  const toYou = received.rows.filter((offer) => OPEN.has(offer.status));
  const chosenDuty = free.some((duty) => duty.dutyId === dutyId) ? dutyId : (free[0]?.dutyId ?? '');
  const chosenTo = others.some((row) => row.crewMemberId === toCrewMemberId) ? toCrewMemberId : (others[0]?.crewMemberId ?? '');
  const shiftOf = (id: string): Duty | RosterRow<'offered-duties'> | undefined => shifts.find((duty) => duty.dutyId === id) ?? details.rows.find((duty) => duty.dutyId === id);

  const refresh = () => {
    made.reread();
    received.reread();
    details.reread();
  };

  const offer = async () => {
    if (chosenDuty === '' || chosenTo === '') return;
    const slot = `offer:${chosenDuty}:${chosenTo}`;
    const offerId = pending.current.get(slot) ?? newCommandId();
    pending.current.set(slot, offerId);
    setBusy(slot);
    setSaid(null);
    const answer = await rosterSends.issue(groupId, 'offer duty', { offerId, dutyId: chosenDuty, toCrewMemberId: chosenTo }, offerId, { as, rereads: ['duty-offers'] });
    setBusy(null);
    if (answer instanceof Unanswered) {
      setSaid({ tone: 'error', line: sayNoAnswer(answer) });
      return;
    }
    pending.current.delete(slot);
    if (answer.outcome === 'accepted' || (answer.outcome === 'refused' && answer.refusal === 'duty offer already made')) setSaid({ tone: 'info', line: words.offered(nameOf(chosenTo)) });
    else setSaid({ tone: 'error', line: words.failed });
    refresh();
  };

  const answer = async (key: Answer, held: Offer) => {
    const slot = `${key}:${held.offerId}`;
    const commandId = pending.current.get(slot) ?? newCommandId();
    pending.current.set(slot, commandId);
    setBusy(slot);
    setSaid(null);
    const body = { offerId: held.offerId };
    const options = { as, rereads: ['duty-offers' as const, 'duty-offers-received' as const] };
    const sent = key === 'take' ? await rosterSends.issue(groupId, 'take duty offer', body, commandId, options) : key === 'decline' ? await rosterSends.issue(groupId, 'decline duty offer', body, commandId, options) : await rosterSends.issue(groupId, 'withdraw duty offer', body, commandId, options);
    setBusy(null);
    if (sent instanceof Unanswered) {
      setSaid({ tone: 'error', line: sayNoAnswer(sent) });
      return;
    }
    pending.current.delete(slot);
    if (sent.outcome === 'refused' && sent.refusal === 'duty offer already answered') setSaid({ tone: 'info', line: words.answered });
    else if (sent.outcome !== 'accepted') setSaid({ tone: 'error', line: words.failed });
    refresh();
  };

  const act = (key: Answer, held: Offer, label: string, variant: 'primary' | 'secondary') => (
    <Button variant={variant} busy={busy === `${key}:${held.offerId}`} busyLabel={words.sending} disabled={busy !== null} onClick={() => void answer(key, held)}>
      {label}
    </Button>
  );
  const dayCell = (held: Offer) => {
    const duty = shiftOf(held.dutyId);
    return { text: duty === undefined ? '' : `${dayOf(duty)}, ${app.timeRange(duty.startsAt, duty.endsAt)}` };
  };

  return (
    <Section title={words.title} lead={words.lead}>
      {said !== null && <Notice tone={said.tone}>{said.line}</Notice>}
      {toYou.length > 0 && (
        <Section title={words.toYou} look="plain">
          <Table
            columns={[
              { label: words.shift, cell: dayCell },
              { label: words.colleague, cell: (held: Offer) => ({ text: words.from(nameOf(held.fromCrewMemberId)) }) },
              {
                label: '',
                cell: (held: Offer) => ({
                  text:
                    held.status === 'taken' ? (
                      words.youTook
                    ) : (
                      <Row justify="start">
                        {act('take', held, words.take, 'primary')}
                        {act('decline', held, words.decline, 'secondary')}
                      </Row>
                    ),
                }),
              },
            ]}
            rows={toYou}
            keyOf={(held) => held.offerId}
            rowTestId="staff-app-offer-to-you"
          />
        </Section>
      )}
      {free.length > 0 &&
        (others.length === 0 ? (
          <Text tone="muted">{words.noColleagues}</Text>
        ) : (
          <Form onSubmit={() => void offer()} submit={words.offer} busy={busy?.startsWith('offer:') === true} busyLabel={words.sending} submitVariant="secondary">
            <SelectField
              label={words.shift}
              value={chosenDuty}
              onChange={(event) => {
                setDutyId(event.target.value);
              }}
            >
              {free.map((duty) => (
                <option key={duty.dutyId} value={duty.dutyId}>
                  {`${dayOf(duty)}, ${app.timeRange(duty.startsAt, duty.endsAt)}`}
                </option>
              ))}
            </SelectField>
            <SelectField
              label={words.colleague}
              value={chosenTo}
              onChange={(event) => {
                setTo(event.target.value);
              }}
            >
              {others.map((row) => (
                <option key={row.crewMemberId} value={row.crewMemberId}>
                  {row.identity?.name ?? words.aColleague}
                </option>
              ))}
            </SelectField>
          </Form>
        ))}
      {mine.length > 0 && (
        <Section title={words.yours} look="plain">
          <Table
            columns={[
              { label: words.shift, cell: dayCell },
              { label: words.colleague, cell: (held: Offer) => ({ text: held.status === 'taken' ? words.takenBy(nameOf(held.toCrewMemberId)) : words.waitingOn(nameOf(held.toCrewMemberId)), tone: 'muted' }) },
              { label: '', cell: (held: Offer) => ({ text: act('take back', held, words.takeBack, 'secondary') }) },
            ]}
            rows={mine}
            keyOf={(held) => held.offerId}
            rowTestId="staff-app-offer-made"
          />
        </Section>
      )}
    </Section>
  );
}
