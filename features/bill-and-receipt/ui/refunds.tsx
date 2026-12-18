import { useEffect, useState } from 'react';
import { ChoiceField, Form, Notice, Row, Screen, Section, SelectField, Table, Text, TextField, Unanswered, command, currentStaff, fieldProblem, marketFormat, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type PageProps, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketAt } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { DEFAULT_REFUND_REASONS, replayRefund, type LinePicked, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('bill-and-receipt');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type Bill = ShownRow<typeof feature, 'bill-refunds'>;
type MadeAt = 'terminal' | 'acquirer site';

const TERMINAL_INVOICE = /^[0-9A-Z]{1,20}$/;
const SITE_REFERENCE = /^[0-9A-Za-z-]{1,40}$/;

interface Held {
  readonly bills: readonly Bill[];
  readonly reasons: readonly string[];
  readonly formats: ReadonlyMap<string, MarketFormat>;
}

async function held(groupId: string): Promise<Held | null> {
  const [bills, reasons, outlets, market] = await Promise.all([
    reads.show(groupId, 'bill-refunds', { limit: 100 }),
    reads.show(groupId, 'refund-reasons'),
    organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }),
    organisation.show(groupId, ORGANISATION.market).then(rowsOf),
  ]);
  if (bills.outcome !== 'rows' || reasons.outcome !== 'rows') return null;
  const formats = new Map(outlets.outcome === 'rows' ? outlets.rows.map((outlet) => [outlet.outletId, marketFormat(marketAt(outlet, market[0]?.market))] as const) : []);
  return { bills: bills.rows, reasons: rowsOf(reasons)[0]?.reasons ?? DEFAULT_REFUND_REASONS, formats };
}

function choicesFor(line: Bill['lines'][number], format: MarketFormat): readonly { readonly value: number; readonly label: string }[] {
  const words = t.refunds;
  const left = line.quantity - line.refundedQuantity;
  const none = { value: 0, label: words.notRefunded };
  if (left <= 0) return [];
  if (line.kind === 'weighed') return [none, { value: line.quantity, label: words.wholeBowl(format.count(line.quantity)) }];
  return [none, ...Array.from({ length: left }, (_, at) => ({ value: at + 1, label: format.count(at + 1) }))];
}

/**
 * `/payments/refunds` (routes.refunds): the bills the kiosks uploaded, newest
 * first, with what each collected and what was refunded, and the form where a
 * manager records a refund made on the card terminal or in the acquirer's
 * site (`record refund`): the lines it repays, a reason from the refund
 * reason list, and the reference. The amount shown is replayed from the
 * bill; the cloud replays it again. The bill stands.
 */
export default function RefundsPage({ groupId }: PageProps<typeof routes.refunds>) {
  const words = t.refunds;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [data, setData] = useState<Held | null>();
  const [billId, setBillId] = useState('');
  const [picked, setPicked] = useState<Readonly<Record<string, number>>>({});
  const [reason, setReason] = useState('');
  const [madeAt, setMadeAt] = useState<MadeAt>('terminal');
  const [reference, setReference] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const load = (keep?: string) =>
    held(groupId).then(
      (next) => {
        setData(next);
        const first = next?.bills[0];
        if (keep === undefined && first !== undefined) setBillId(first.billId);
        setReason((was) => (next?.reasons.includes(was) === true ? was : (next?.reasons[0] ?? '')));
      },
      () => {
        setData(null);
      },
    );

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  const bill = data?.bills.find((row) => row.billId === billId);
  const formatOf = (row: Bill) => data?.formats.get(row.outletId) ?? marketFormat();
  const format = bill === undefined ? marketFormat() : formatOf(bill);
  const lines: readonly LinePicked[] = Object.entries(picked)
    .filter(([, quantity]) => quantity > 0)
    .map(([lineId, quantity]) => ({ lineId, quantity }));
  const replay = bill === undefined || lines.length === 0 ? null : replayRefund(bill, lines);
  const pattern = madeAt === 'terminal' ? TERMINAL_INVOICE : SITE_REFERENCE;
  const referenceWrong = !pattern.test(reference);
  const nameOf = (row: Bill, lineId: string) => row.lines.find((line) => line.lineId === lineId)?.name ?? lineId;

  const pickBill = (id: string) => {
    setBillId(id);
    setPicked({});
    setSaved(false);
    setFailure(undefined);
  };

  const submit = async () => {
    setChecked(true);
    setSaved(false);
    if (bill === undefined) return;
    if (lines.length === 0) {
      setFailure(words.pickALine);
      return;
    }
    if (referenceWrong) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const where = madeAt === 'terminal' ? { at: madeAt, terminalInvoice: reference } : { at: madeAt, reference };
      const answer = await command(groupId, 'bill-and-receipt', 'record-refund', { outletId: bill.outletId, billId: bill.billId, lines, reason, madeAt: where }, newCommandId());
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (answer.outcome === 'refused') {
        const said: Partial<Record<string, string>> = words.refused;
        setFailure(said[answer.refusal] ?? words.failed);
        return;
      }
      if (answer.outcome !== 'accepted') {
        setFailure(words.failed);
        return;
      }
      setSaved(true);
      setPicked({});
      setReference('');
      setChecked(false);
      await load(bill.billId);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {data === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {data?.bills.length === 0 && <Text tone="muted">{words.none}</Text>}
      {data !== undefined && data !== null && data.bills.length > 0 && (
        <>
          <Table
            rows={data.bills}
            keyOf={(row) => row.billId}
            rowTestId="refund-bill"
            columns={[
              { label: words.columns.receipt, cell: (row) => ({ text: row.receiptNumber, tone: 'figures' }) },
              { label: words.columns.issued, cell: (row) => (row.issuedAt === null ? { text: '-', tone: 'muted' } : { text: formatOf(row).dateTime(row.issuedAt) }) },
              { label: words.columns.collected, cell: (row) => ({ text: formatOf(row).balance(row.collected), tone: 'figures' }) },
              { label: words.columns.refunded, cell: (row) => ({ text: formatOf(row).balance(row.refunded), tone: 'figures' }) },
            ]}
          />
          <Section title={words.record} lead={words.recordLead}>
            {saved && <Notice tone="info">{words.saved}</Notice>}
            <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
              <Row fill>
                <SelectField
                  label={words.bill}
                  value={billId}
                  onChange={(event) => {
                    pickBill(event.target.value);
                  }}
                >
                  {data.bills.map((row) => (
                    <option key={row.billId} value={row.billId}>
                      {words.billChoice(row.receiptNumber, formatOf(row).balance(row.collected))}
                    </option>
                  ))}
                </SelectField>
              </Row>
              {bill !== undefined && bill.lines.every((line) => line.refundedQuantity >= line.quantity) && <Text tone="muted">{words.allRefunded}</Text>}
              {bill?.lines.map((line) => {
                const choices = choicesFor(line, format);
                if (choices.length === 0) return <Text key={line.lineId} tone="muted">{words.alreadyRefunded(line.name)}</Text>;
                return (
                  <SelectField
                    key={line.lineId}
                    label={`${line.name}, ${format.balance(line.value - line.refundedAmount)}`}
                    value={String(picked[line.lineId] ?? 0)}
                    onChange={(event) => {
                      setPicked({ ...picked, [line.lineId]: Number(event.target.value) });
                      setFailure(undefined);
                      setSaved(false);
                    }}
                  >
                    {choices.map((choice) => (
                      <option key={choice.value} value={String(choice.value)}>
                        {choice.label}
                      </option>
                    ))}
                  </SelectField>
                );
              })}
              <SelectField
                label={words.reason}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              >
                {data.reasons.map((one) => (
                  <option key={one} value={one}>
                    {one}
                  </option>
                ))}
              </SelectField>
              <ChoiceField
                legend={words.madeAt}
                look="chips"
                options={(['terminal', 'acquirer site'] as const).map((value) => ({ value, label: words.madeAtChoices[value] }))}
                value={madeAt}
                onValue={(value: MadeAt) => {
                  setMadeAt(value);
                  setReference('');
                  setChecked(false);
                }}
              />
              <TextField
                label={madeAt === 'terminal' ? words.terminalInvoice : words.reference}
                hint={madeAt === 'terminal' ? words.terminalInvoiceHint : words.referenceHint}
                width="code"
                autoComplete="off"
                value={reference}
                error={checked && referenceWrong ? fieldProblem(madeAt === 'terminal' ? words.terminalInvoiceProblem : words.referenceProblem) : undefined}
                onChange={(event) => {
                  setReference(madeAt === 'terminal' ? event.target.value.trim().toUpperCase() : event.target.value.trim());
                }}
              />
              {replay !== null && <Text>{replay.fault === null ? words.goesBack(format.balance(replay.amount)) : words.refused[replay.fault]}</Text>}
            </Form>
          </Section>
          {bill !== undefined && bill.refunds.length > 0 && (
            <Section title={words.history}>
              <Table
                rows={bill.refunds}
                keyOf={(refund) => refund.refundId}
                rowTestId="refund"
                columns={[
                  { label: words.historyColumns.at, cell: (refund) => ({ text: format.dateTime(refund.at), note: refund.lines.map((line) => nameOf(bill, line.lineId)).join(', ') }) },
                  { label: words.historyColumns.amount, cell: (refund) => ({ text: format.balance(refund.amount), tone: 'figures' }) },
                  { label: words.historyColumns.reason, cell: (refund) => ({ text: refund.reason }) },
                  { label: words.historyColumns.madeAt, cell: (refund) => ({ text: refund.madeAt.at === 'terminal' ? refund.madeAt.terminalInvoice : refund.madeAt.reference, note: words.madeAtChoices[refund.madeAt.at], tone: 'figures' }) },
                  { label: words.historyColumns.by, cell: (refund) => ({ text: refund.manager !== null && refund.manager === staff?.staffId ? words.you : words.anotherManager }) },
                ]}
              />
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
