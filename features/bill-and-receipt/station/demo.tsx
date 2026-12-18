import { useEffect, useState } from 'react';
import { marketOf } from '@makan/contracts';
import { DemoButtons, DemoGroup, DemoLine, formatMoney, useBinding, useDemoAtTerminal, useDemoReprint, useDemoScanner, useEffectStatus, useHold, useReadRows, useRows, type TerminalHappening } from '@makan/station/kit';
import { MinimumWeightSet, OrdersWithoutABowlSet, cardCharge, issuedReceipts, minimumWeights, ordersWithoutABowl, printReceipt, tenderAttempts } from '../domain/index.ts';
import { DEFAULT_MINIMUM_GRAMS, DEFAULT_ORDERS_WITHOUT_A_BOWL, managerAlerts, type PaymentAlertWhat } from '../domain/values.ts';
import { DEMO_TERMINAL_ANSWERS, useDemoTerminal } from './demo-terminal.ts';
import { demoMemberVouchers, type DemoVoucherAnswer } from './member-vouchers.ts';

const CHOICES = [150, 200, 250] as const;

/** The demo panel's controls for the kiosk: the buzzer and clip scans, the payment's answers, and the outlet's settings. */
export function KioskDemo() {
  return (
    <>
      <TagScans />
      <PaymentControls />
      <AtTheTerminal />
      <ReceiptReprint />
      <ManagerAlerts />
      <VoucherControls />
      <OutletSettingControls />
    </>
  );
}

/** A buzzer and a clip as the emulated scanner reads them (codes as the printed QRs carry them, the test outlet's sample pool), and a sticker printed before codes, which the kiosk refuses. */
const TAG_CODES = [
  { value: 'KM-BZ-DMBZ00000007', label: 'Scan buzzer 7' },
  { value: 'KM-BZ-7', label: 'Scan old buzzer sticker' },
  { value: 'KM-CL-DMCC00000012', label: 'Scan clip 12' },
  { value: 'KM-CL-DMCC00000013', label: 'Scan clip 13' },
] as const;

function TagScans() {
  const scan = useDemoScanner();
  if (scan === undefined) return null;
  return (
    <DemoGroup title="Buzzer and clip">
      <DemoButtons choices={TAG_CODES} onChoose={scan} />
    </DemoGroup>
  );
}

type Issued = NonNullable<ReturnType<(typeof issuedReceipts)['apply']>>;

const byIssue = (a: Issued, b: Issued): number => a.bill.receipt.businessDate.localeCompare(b.bill.receipt.businessDate) || a.bill.receipt.counter - b.bill.receipt.counter;

/** The receipt issued last on this kiosk. */
export function lastIssued(issued: Iterable<Issued>): Issued | undefined {
  return [...issued].sort(byIssue).at(-1);
}

type Reprint = { readonly press: number; readonly billId: string; readonly receiptNumber: string; readonly copies: number } & (
  | { readonly stage: 'asked' }
  | { readonly stage: 'refused'; readonly refusal: string }
  | { readonly stage: 'failed'; readonly error: string }
  | { readonly stage: 'sent'; readonly held: string | null }
  | { readonly stage: 'not printed' }
);

function wordsOf(reprint: Reprint): string {
  switch (reprint.stage) {
    case 'asked':
      return 'asked';
    case 'refused':
      return `refused (${reprint.refusal})`;
    case 'failed':
      return `failed (${reprint.error})`;
    case 'sent':
      return reprint.held ?? 'sent to the printer';
    case 'not printed':
      return 'not printed, reprint again';
  }
}

function ReceiptReprint() {
  const reprint = useDemoReprint();
  const { adapters } = useBinding();
  const issued = useRows(issuedReceipts);
  const readRows = useReadRows();
  const status = useEffectStatus(printReceipt);
  const [shown, setShown] = useState<Reprint>();
  const held = status?.held ?? null;
  const idle = held === null && (status?.waiting ?? 0) === 0;
  useEffect(() => {
    if (shown?.stage !== 'sent') return;
    if (held !== null && held !== shown.held) setShown({ ...shown, held });
    if (idle && shown.held !== null) {
      void readRows(issuedReceipts).then((rows) => {
        if ((rows.get(shown.billId)?.copies ?? 0) <= shown.copies) setShown((now) => (now?.press === shown.press ? { ...shown, stage: 'not printed' } : now));
      });
    }
  }, [shown, held, idle, readRows]);
  if (reprint === undefined) return null;
  const last = lastIssued(issued?.values() ?? []);
  const printed = shown !== undefined && (shown.stage === 'sent' || shown.stage === 'not printed') && (issued?.get(shown.billId)?.copies ?? 0) > shown.copies;
  const underWay = shown?.stage === 'asked' || (shown?.stage === 'sent' && !printed);
  const outcome = shown === undefined ? undefined : `Reprint of ${shown.receiptNumber}: ${printed ? 'printed' : wordsOf(shown)}.`;
  const printer = adapters.printer === 'emulator' ? 'Printer: emulator (no paper comes out).' : `Printer: ${String(adapters.printer)}.`;
  const bill = last === undefined ? 'No paid bill yet.' : `Last: ${last.receiptNumber}, buzzer ${String(last.bill.service.buzzer)}. Reprints a COPY, as staff.`;
  return (
    <DemoGroup title="Receipt" note={[printer, bill, ...(outcome === undefined ? [] : [outcome])].join(' ')}>
      {last !== undefined && !underWay && (
        <DemoButtons choices={[{ value: 'reprint-last', label: 'Reprint last receipt' }]}
          onChoose={() => {
            const asked = { press: (shown?.press ?? 0) + 1, billId: last.billId, receiptNumber: last.receiptNumber, copies: last.copies };
            setShown({ ...asked, stage: 'asked' });
            const settle = (next: Reprint) => {
              setShown((now) => (now?.press === asked.press ? next : now));
            };
            reprint(last.billId).then(
              (done) => {
                settle(done.outcome === 'refused' ? { ...asked, stage: 'refused', refusal: done.refusal } : { ...asked, stage: 'sent', held: null });
              },
              (error: unknown) => {
                settle({ ...asked, stage: 'failed', error: error instanceof Error ? error.message : String(error) });
              },
            );
          }}
        />
      )}
    </DemoGroup>
  );
}

const VOUCHER_WORDS = { held: 'Hold it', used: 'Used elsewhere', expired: 'Expired', revoked: 'Revoked', offline: 'Offline' } as const satisfies Record<DemoVoucherAnswer, string>;

/** The demo member's vouchers: what the next hold (Yes) or checkout (Continue on the bill) answers, used once. */
function VoucherControls() {
  const [picked, setPicked] = useState<DemoVoucherAnswer>(demoMemberVouchers.picked());
  return (
    <DemoGroup title="Member vouchers: next answer" note="A member QR holds the demo vouchers. The answer is used once, by the next Yes or the next Continue on the bill; then it is Hold it again. Revoked also ends the hold of a voucher on the order: the next change to the order drops it.">
      <DemoButtons columns={2} choices={(Object.keys(VOUCHER_WORDS) as DemoVoucherAnswer[]).map((answer) => ({ value: answer, label: VOUCHER_WORDS[answer] }))} chosen={picked}
        onChoose={(answer) => {
          demoMemberVouchers.answerNext(answer);
          setPicked(answer);
        }}
      />
    </DemoGroup>
  );
}

/**
 * How the emulated card terminal answers every sale from now on, card and QR
 * alike; with none picked it approves. The station's real card charge runs
 * against it.
 */
function PaymentControls() {
  const terminal = useDemoTerminal();
  if (terminal === undefined) return null;
  return (
    <DemoGroup title="Card terminal: answers every sale" note="No payment is taken: the terminal is emulated. It answers after a few seconds, card and QR alike.">
      <DemoButtons columns={3} choices={DEMO_TERMINAL_ANSWERS.map(({ scenario, label }) => ({ value: scenario, label }))} {...(terminal.chosen !== undefined && { chosen: terminal.chosen })} onChoose={terminal.choose} />
    </DemoGroup>
  );
}

const AT_THE_TERMINAL: readonly { readonly value: TerminalHappening; readonly label: string }[] = [
  { value: 'staff finish void', label: 'Staff: host, then OK' },
  { value: 'answers late', label: 'Late answer arrives' },
];

/**
 * What happens at the card terminal itself: staff finish a void there (the
 * X990 stops on its host menu, then a Confirm screen), or a sale it never
 * answered is answered at last.
 */
function AtTheTerminal() {
  const at = useDemoAtTerminal();
  if (at === undefined) return null;
  return (
    <DemoGroup title="At the card terminal" note="A void waits on the terminal until staff pick the host and press OK. Nobody at the terminal: it ends not done and stays owed.">
      <DemoButtons choices={AT_THE_TERMINAL} onChoose={at} />
    </DemoGroup>
  );
}

const ALERT_WORDS: Readonly<Record<PaymentAlertWhat, string>> = {
  'answer not recorded': 'Terminal answer not recorded: check the terminal slip, a bill or a void is owed',
  parked: 'Waiting for the terminal to answer: if the diner is waiting, check the terminal slip',
  'check the terminal': 'Payment stopped: check the terminal slip',
  'charged, no order': 'Charged with no order: void it at the terminal, then record the void',
  'void at the terminal': 'Void waiting at the terminal',
  'void not done': 'Void not done: still owed',
  'check the void': 'Voided sale differs: check the slip',
  'order ended': 'Order ended: the diner could not pay. Check on them.',
};

/** Demo panel only: what the manager is alerted to about this kiosk's card payments; the command centre's payment alerts page shows the same once the kiosk uploads. */
function ManagerAlerts() {
  const { market } = useBinding();
  const alerts = managerAlerts(useRows(tenderAttempts), { chargeUnrecorded: useEffectStatus(cardCharge)?.unrecorded === true, ago: (instant) => Date.now() - Date.parse(instant) });
  // The local time the payment started, in the market's own offset.
  const time = (instant: string) => new Date(Date.parse(instant) + marketOf(market).utcOffsetMinutes * 60_000).toISOString().slice(11, 16);
  return (
    <DemoGroup title="Manager alerts" {...(alerts.length === 0 && { note: 'None.' })}>
      {alerts.map((alert) => (
        <DemoLine key={alert.attemptId}>
          {`${ALERT_WORDS[alert.what]}. Buzzer ${String(alert.buzzer)}, ${formatMoney(market, alert.amount)}, started ${time(alert.startedAt)}${alert.terminalInvoice === null ? '' : `, invoice ${alert.terminalInvoice}`}.`}
        </DemoLine>
      ))}
    </DemoGroup>
  );
}

/**
 * Demo panel only: the outlet's minimum bowl, as if a manager set it in the
 * command centre and it came down to the station. Shows the kiosk asks for
 * more under the setting and never charges a lighter bowl as the minimum.
 */
function MinimumControls() {
  const hold = useHold();
  const { outletId } = useBinding();
  const rows = useRows(minimumWeights);
  if (hold === undefined) return null;
  const now = rows?.get(outletId)?.grams ?? DEFAULT_MINIMUM_GRAMS;
  return (
    <DemoGroup title="Outlet setting: minimum bowl" note="The kiosk asks for more below this weight. It never charges a lighter bowl as the minimum.">
      <DemoButtons columns={3} choices={CHOICES.map((grams) => ({ value: String(grams), label: `${String(grams)} g` }))} chosen={String(now)}
        onChoose={(grams) => {
          if (Number(grams) !== now) hold([{ event: MinimumWeightSet, payload: { grams: Number(grams), was: now }, atStationOutlet: true }]);
        }}
      />
    </DemoGroup>
  );
}

/**
 * Demo panel only: whether the outlet takes an order with no bowl, as if a
 * manager set it in the command centre and it came down to the station.
 */
function WithoutABowlControls() {
  const hold = useHold();
  const { outletId } = useBinding();
  const rows = useRows(ordersWithoutABowl);
  if (hold === undefined) return null;
  const now = rows?.get(outletId)?.allowed ?? DEFAULT_ORDERS_WITHOUT_A_BOWL;
  return (
    <DemoGroup title="Outlet setting: orders without a bowl" note="Allowed, a diner can review and pay an order of only drinks and snacks.">
      <DemoButtons columns={2} choices={[{ value: 'allowed', label: 'Allowed' }, { value: 'not allowed', label: 'Not allowed' }]} chosen={now ? 'allowed' : 'not allowed'}
        onChoose={(choice) => {
          const allowed = choice === 'allowed';
          if (allowed !== now) hold([{ event: OrdersWithoutABowlSet, payload: { allowed, was: now }, atStationOutlet: true }]);
        }}
      />
    </DemoGroup>
  );
}

/** The feature's demo controls: its outlet settings, one group each. */
export function OutletSettingControls() {
  return (
    <>
      <MinimumControls />
      <WithoutABowlControls />
    </>
  );
}
