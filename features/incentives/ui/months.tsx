import { useState } from 'react';
import { Button, Form, Notice, Screen, Section, Table, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type PageProps, type Problem } from '@makan/command-center/kit';
import { MONTH_PATTERN, type routes } from '../domain/values.ts';
import { format, incentives, incentivesSends, useOffice, type IncentivesRow } from './reads.ts';
import { t } from './strings.ts';

type MonthRow = IncentivesRow<'incentive-months'>;
type Total = MonthRow['totals'][number];

const lastMonthOf = (today: string): string => {
  const [year = 0, month = 1] = today.split('-').map(Number);
  return month === 1 ? `${String(year - 1)}-12` : `${String(year)}-${String(month - 1).padStart(2, '0')}`;
};

/**
 * `/incentives/months` (routes.incentiveMonths): close a month that is over
 * to list each crew member's total for payroll, sign off a month that waits
 * for it, and read each closed month's totals (A11).
 */
export default function IncentiveMonthsPage({ groupId }: PageProps<typeof routes.incentiveMonths>) {
  const words = t.months;
  const { staff, nameOf } = useOffice(groupId);
  const shown = useShown(incentives, groupId, 'incentive-months');
  const [month, setMonth] = useState(() => lastMonthOf(format.today()));
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState<string>();
  const months = [...shown.rows].sort((a, b) => b.month.localeCompare(a.month));

  const send = async (kind: 'close incentive month' | 'sign off incentive month', which: string) => {
    setBusy(true);
    setFailure(undefined);
    setDone(undefined);
    const answer = await incentivesSends.issue(groupId, kind, { month: which }, newCommandId(), { rereads: ['incentive-months'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    if (answer.outcome !== 'accepted') {
      setFailure(answer.outcome === 'refused' && answer.refusal === 'month not over' ? words.notOver : t.common.failed);
      return;
    }
    setDone(kind === 'close incentive month' ? words.closed : words.signedOff);
    shown.reread();
  };

  return (
    <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {shown.state === 'signed out' && <ToSignIn />}
      {shown.state === 'failed' && <Notice tone="error">{t.common.loadFailed}</Notice>}
      <Section title={words.open}>
        <Form
          onSubmit={() => {
            if (!MONTH_PATTERN.test(month)) {
              setProblem(fieldProblem(words.notOver));
              return;
            }
            void send('close incentive month', month);
          }}
          submit={words.close}
          busy={busy}
          busyLabel={words.closing}
          failure={failure}
        >
          <TextField
            label={words.month}
            type="month"
            width="short"
            error={problem}
            value={month}
            onChange={(event) => {
              setMonth(event.target.value);
              setProblem(undefined);
            }}
          />
        </Form>
      </Section>
      {done !== undefined && <Notice tone="info">{done}</Notice>}
      {months.length === 0 && <Text tone="muted">{words.none}</Text>}
      {months.map((row) => (
        <Section key={row.month} title={`${row.month} · ${words.states[row.state]}`} lead={`${words.total}: ${format.money(row.totals.reduce((sum, total) => sum + total.earnedSen, 0))}`} look="plain">
          <Table
            columns={[
              { label: words.crewMember, cell: (total: Total) => ({ text: nameOf(total.crewMemberId) }) },
              { label: words.earned, cell: (total: Total) => ({ text: format.money(total.earnedSen), tone: 'figures', nowrap: true }) },
            ]}
            rows={row.totals}
            keyOf={(total) => total.crewMemberId}
            rowTestId="incentive-month-total"
          />
          {row.state === 'awaiting sign-off' && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                void send('sign off incentive month', row.month);
              }}
            >
              {words.signOff}
            </Button>
          )}
        </Section>
      ))}
    </Screen>
  );
}
