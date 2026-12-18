import { useEffect, useState } from 'react';
import { ActionDialog, Form, Notice, Screen, SelectField, Table, Text, TextField, Unanswered, canIssue, command, currentStaff, fieldProblem, marketFormat, newCommandId, sayNoAnswer, toSignIn, type PageProps, type SignedIn } from '@makan/command-center/kit';
import { PAID_BY, SEEN_ON, checkFindingsFor, type PaymentAlert, type routes } from '../domain/values.ts';
import { alertsOf, allAttempts, kioskName, kiosksOf, type Kiosk } from './alerts.ts';
import { t } from './strings.ts';

const format = marketFormat();
/** How often the open page reads the alerts again. */
const REREAD_MS = 30_000;
/** As the terminal prints them (the domain's TerminalRef and ApprovalCode): the command refuses anything else. */
const INVOICE = /^[0-9A-Z]{1,20}$/;
const APPROVAL_CODE = /^[\x21-\x7e](?:[\x20-\x7e]{0,6}[\x21-\x7e])?$/;

/** `/payments/alerts` (routes.paymentAlerts): the kiosks' card payments that need a manager, read from the uploaded `tender-attempts` as the kiosk's own alert list reads it; a manager resolves one with a terminal check, what the card terminal shows. */
export default function PaymentAlertsPage({ groupId }: PageProps<typeof routes.paymentAlerts>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [alerts, setAlerts] = useState<readonly PaymentAlert[]>();
  const [kiosks, setKiosks] = useState<ReadonlyMap<string, Kiosk>>(new Map());
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState<string>();

  useEffect(() => {
    const load = () =>
      Promise.all([currentStaff(), allAttempts(groupId), kiosksOf(groupId)])
        .then(([who, attempts, stations]) => {
          setStaff(who);
          setFailed(attempts === null);
          if (stations !== null) setKiosks(stations);
          if (attempts !== null) setAlerts(alertsOf(attempts));
        })
        .catch(() => {
          setFailed(true);
        });
    void load();
    // Read again while the page is open: new alerts arrive as the kiosks upload, and an ended order's alert clears by itself.
    const every = setInterval(() => void load(), REREAD_MS);
    return () => {
      clearInterval(every);
    };
  }, [groupId]);

  const words = t.alerts;
  const kioskOf = (alert: PaymentAlert) => kioskName(kiosks, alert.stationId);
  // An order its failed payments ended reads as one line: where to go, which diner, how much, and what happened.
  const whatOf = (alert: PaymentAlert) =>
    alert.what === 'order ended'
      ? (alert.tries === 1 ? words.orderEndedOne : words.what['order ended']).replace('{kiosk}', kioskOf(alert)).replace('{buzzer}', String(alert.buzzer)).replace('{amount}', format.balance(alert.amount)).replace('{tries}', String(alert.tries ?? ''))
      : words.what[alert.what];
  const mayCheck = canIssue(staff, 'bill-and-receipt', 'record-terminal-check');
  const checkCell = (alert: PaymentAlert) => {
    const findings = checkFindingsFor(alert.what);
    if (!mayCheck || findings.length === 0) return { text: '-', tone: 'muted' as const };
    return {
      text: (
        <ActionDialog label={words.terminalCheck.open} variant="secondary" title={words.terminalCheck.title} description={words.terminalCheck.lead}>
          <TerminalCheckForm groupId={groupId} alert={alert} findings={findings} sentWords={words.terminalCheck.sent.replace('{kiosk}', kioskOf(alert))} onSent={setSent} />
        </ActionDialog>
      ),
    };
  };
  return (
    <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {failed && <Notice tone="error">{words.loadFailed}</Notice>}
      {sent !== undefined && <Notice tone="info">{sent}</Notice>}
      {alerts?.length === 0 && <Text tone="muted">{words.none}</Text>}
      {alerts !== undefined && alerts.length > 0 && (
        <Table
          rows={alerts}
          keyOf={(alert) => alert.attemptId}
          rowTestId="payment-alert"
          columns={[
            // When it started reads under the alert, not in a column of its own: seven columns leave the alert's words one per line at 1280 px.
            { label: words.columns.what, cell: (alert) => ({ text: whatOf(alert), note: format.dateTime(alert.startedAt) }) },
            { label: words.columns.kiosk, cell: (alert) => ({ text: kioskOf(alert), nowrap: true }) },
            { label: words.columns.buzzer, cell: (alert) => ({ text: String(alert.buzzer), tone: 'figures' }) },
            { label: words.columns.amount, cell: (alert) => ({ text: format.balance(alert.amount), tone: 'figures' }) },
            { label: words.columns.invoice, cell: (alert) => (alert.terminalInvoice === null ? { text: '-', tone: 'muted' } : { text: alert.terminalInvoice, tone: 'figures' }) },
            { label: words.columns.check, cell: checkCell },
          ]}
        />
      )}
    </Screen>
  );
}

type Finding = ReturnType<typeof checkFindingsFor>[number];

/**
 * The manager's terminal check, what they read off the card terminal for one
 * stuck payment (payments T7a, T9a): paid, with its invoice and approval
 * code; not charged; or voided at the terminal, with the invoice of the sale
 * voided. Never an amount. It goes to the kiosk that holds the payment, which
 * applies it.
 */
function TerminalCheckForm({ groupId, alert, findings, sentWords, onSent }: { readonly groupId: string; readonly alert: PaymentAlert; readonly findings: readonly Finding[]; readonly sentWords: string; readonly onSent: (words: string) => void }) {
  const words = t.alerts.terminalCheck;
  const [outcome, setOutcome] = useState<Finding>(findings[0] ?? 'not charged');
  const [paidBy, setPaidBy] = useState<(typeof PAID_BY)[number]>('card');
  // Typed from the terminal's receipt, never filled in from the alert: the kiosk checks a void's invoice against the sale it owes.
  const [invoice, setInvoice] = useState('');
  const [approvalCode, setApprovalCode] = useState('');
  const [seenOn, setSeenOn] = useState<(typeof SEEN_ON)[number]>('receipt');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [done, setDone] = useState(false);

  const needsInvoice = outcome !== 'not charged';
  const needsCode = outcome === 'approved' && paidBy === 'card';
  const invoiceWrong = needsInvoice && !INVOICE.test(invoice);
  const codeWrong = needsCode && !APPROVAL_CODE.test(approvalCode);

  const finding = () => {
    switch (outcome) {
      case 'approved':
        return { outcome, paidBy, terminalInvoice: invoice, approvalCode: paidBy === 'card' ? approvalCode : null, seenOn };
      case 'not charged':
        return { outcome, seenOn };
      case 'voided by hand':
        return { outcome, terminalInvoice: invoice, seenOn };
    }
  };

  const submit = async () => {
    setChecked(true);
    if (invoiceWrong || codeWrong) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = await command(groupId, 'bill-and-receipt', 'record-terminal-check', { outletId: alert.outletId, stationId: alert.stationId, attemptId: alert.attemptId, finding: finding() }, newCommandId());
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (answer.outcome === 'refused') {
        const said: Partial<Record<string, string>> = { 'approval code required': words.approvalCodeRequired, 'unknown station': words.unknownStation, 'outside your outlets': words.outsideYourOutlets };
        setFailure(said[answer.refusal] ?? words.failed);
        return;
      }
      if (answer.outcome !== 'accepted') {
        setFailure(words.failed);
        return;
      }
      setDone(true);
      onSent(sentWords);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  if (done) return <Notice tone="info">{sentWords}</Notice>;
  return (
    <Form onSubmit={() => void submit()} submit={words.submit} busy={busy} busyLabel={words.sending} failure={failure}>
      <SelectField
        label={words.finding}
        value={outcome}
        onChange={(event) => {
          setOutcome(findings.find((one) => one === event.target.value) ?? outcome);
        }}
      >
        {findings.map((one) => (
          <option key={one} value={one}>
            {words.findings[one]}
          </option>
        ))}
      </SelectField>
      {outcome === 'approved' && (
        <SelectField
          label={words.paidBy}
          value={paidBy}
          onChange={(event) => {
            setPaidBy(PAID_BY.find((one) => one === event.target.value) ?? paidBy);
          }}
        >
          {PAID_BY.map((one) => (
            <option key={one} value={one}>
              {words.paidByChoices[one]}
            </option>
          ))}
        </SelectField>
      )}
      {needsInvoice && (
        <TextField
          label={words.invoice}
          hint={outcome === 'voided by hand' ? words.voidInvoiceHint : words.invoiceHint}
          width="code"
          value={invoice}
          autoComplete="off"
          error={checked && invoiceWrong ? fieldProblem(words.badInvoice) : undefined}
          onChange={(event) => {
            setInvoice(event.target.value.trim().toUpperCase());
          }}
        />
      )}
      {needsCode && (
        <TextField
          label={words.approvalCode}
          hint={words.approvalCodeHint}
          width="code"
          value={approvalCode}
          autoComplete="off"
          error={checked && codeWrong ? fieldProblem(words.badCode) : undefined}
          onChange={(event) => {
            setApprovalCode(event.target.value.trim());
          }}
        />
      )}
      <SelectField
        label={words.seenOn}
        value={seenOn}
        onChange={(event) => {
          setSeenOn(SEEN_ON.find((one) => one === event.target.value) ?? seenOn);
        }}
      >
        {SEEN_ON.map((one) => (
          <option key={one} value={one}>
            {words.seenOnChoices[one]}
          </option>
        ))}
      </SelectField>
    </Form>
  );
}
