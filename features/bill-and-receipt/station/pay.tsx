import { useEffect, useState, type ReactNode } from 'react';
import { Buttons, Heading, KioskBody, KioskButton, KioskHeader, KioskScreen, MethodCard, MethodCards, Notice, PayAmount, PayProblem, PayWait, TerminalBelow, Toast, WaitRing, formatMoney, useBinding, useCardTerminalOut, useCardWait, useCopy, useSeamBusy, useSeamCalling, useSeamHeld, useSeamReached, useSecondsSince, useShownAt, type ScreenProps } from '@makan/station/kit';
import { cardCharge, cardVoid } from '../domain/index.ts';
import type { Rail } from '../domain/values.ts';
import { DINING_WORD, copy } from './copy.ts';
import { useOffStepScan } from './off-step-scans.ts';
import { usePayingKeep } from './member-vouchers.ts';
import { useOrder, type DraftRow } from './order-state.ts';
import { usePayment } from './payment-state.ts';
import type { NotPaid, PayView } from './pay-view.ts';

/** How long the parked screen, or the screen of an order its failed payments ended, stays before the kiosk starts over for the next diner (payments Q4, T4). */
const PARKED_SECONDS = 30;
/** How long past its own card wait the terminal takes to send CT (2 s on 18 Nov), with a margin: silent past it, the terminal has a card or a wallet. */
const CT_GRACE_SECONDS = 5;

const clock = (seconds: number) => `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;

/** What the decline screen says, by why the attempt took no money and on which rail: what happened, and the next step or what it cost. */
const NOT_PAID_WORDS = {
  declined: { card: { head: 'cardDeclined', note: 'cardDeclinedNote' }, qr: { head: 'qrDeclined', note: 'qrDeclinedNote' } },
  'nothing presented': { card: { head: 'noCardRead', note: 'nothingCharged' }, qr: { head: 'nothingPresented', note: 'nothingCharged' } },
  'card refused': { card: { head: 'cardRefused', note: 'nothingCharged' }, qr: { head: 'cardRefused', note: 'nothingCharged' } },
  'not sent': { card: { head: 'notSent', note: 'nothingCharged' }, qr: { head: 'notSent', note: 'nothingCharged' } },
} as const satisfies Record<NotPaid, Record<Rail, { readonly head: keyof typeof copy.en; readonly note: keyof typeof copy.en }>>;

/** What the parked screen says, by what the terminal told the kiosk. */
const PARKED_WORDS = { wallet: 'parked', bank: 'parkedBank', unknown: 'parkedUnknown' } as const satisfies Record<Extract<PayView, { readonly at: 'parked' }>['about'], keyof typeof copy.en>;

/**
 * Pay (fnb-pos payments.md section 1): the bill's due, then QR or card. A tap
 * starts a tender attempt: the bill is priced once and frozen, and the
 * terminal is asked for it. The screen then shows what the payment rows say
 * (payView): waiting on the terminal with no cancel (a cancel is how double
 * charges happen), paid, not paid with why and the tries left, the order
 * its last failed payment ended (T4), or parked. Both rails are paid on the
 * terminal: QR through its Show QR, so a terminal out of order (two failed
 * probes) offers neither until it answers again. An RM 0.00 bill (a voucher
 * covers it all) offers neither: Confirm order issues it (fnb-pos #70 Q9). A
 * bill issued for the draft (which ends it) goes to the paid screen; with no
 * locked draft and no bill there is nothing to pay: back to the order page.
 */
export function Pay({ go, startOver, holdIdle }: ScreenProps) {
  const order = useOrder();
  // Paid as the draft's own row says it (billed: ended with no reason). The payments row is read apart and can show the bill a render after the draft reads ended.
  const paid = order.draft?.status === 'ended' && order.draft.ended === null;
  // Ended by its payment (its failed payments, T4, or a parked answer, T8): the pay screen stays to say so, and never sends the diner to an order that is gone.
  const endedUnpaid = order.draft?.status === 'ended' && order.draft.ended === 'payment not completed';
  const draft = order.draft?.status === 'locked' || endedUnpaid ? order.draft : undefined;
  const leave = !order.ready ? undefined : paid ? 'done' : draft === undefined ? 'order' : undefined;
  useEffect(() => {
    if (leave !== undefined) go(leave);
  }, [leave, go]);
  if (draft === undefined || order.draftId === undefined) return null;
  return <PayDraft go={go} startOver={startOver} holdIdle={holdIdle} draftId={order.draftId} draft={draft} />;
}

function PayDraft({ go, startOver, holdIdle, draftId, draft }: ScreenProps & { readonly draftId: string; readonly draft: DraftRow }) {
  const say = useCopy(copy);
  const order = useOrder();
  // Every bowl's clip, in the order the bowls were added; Pay waits until each bowl has one. An order with no bowl takes none.
  const clips = draft.bowls.flatMap((bowl) => order.clips[bowl.bowlId] ?? []);
  const service = order.buzzer === undefined || order.dining === undefined || clips.length < draft.bowls.length ? undefined : { buzzer: order.buzzer, clips, dining: order.dining };
  const payment = usePayment(draftId, draft, service);
  const { view, holding } = payment;
  const chargeHeld = useSeamHeld(cardCharge);
  const voidHeld = useSeamHeld(cardVoid);
  const heldFor = chargeHeld ?? voidHeld;
  // A void the terminal shows staff (its host menu, then OK) or a sale still on it: no new sale until it is done (G56).
  const busy = useSeamBusy([cardCharge, cardVoid]);
  const calledAt = useSeamCalling(cardCharge);
  // When the sale frame reached the terminal: its card wait starts then.
  const reachedAt = useSeamReached(cardCharge);
  const terminalOut = useCardTerminalOut();
  // The terminal is on this diner's sale (its call running or queued), or may still be (held, parked): the kiosk follows it and never starts over on idle meanwhile.
  // An attempt the rows still show in flight with no call behind it (an answer the kiosk refused to record) holds nothing: the manager is alerted, and the kiosk still times out.
  const following = calledAt !== undefined || busy || heldFor !== undefined || view.at === 'parked';
  useEffect(() => {
    holdIdle(following);
  }, [following, holdIdle]);
  useEffect(() => () => {
    holdIdle(false);
  }, [holdIdle]);
  // Payment opens on a bill the voucher or card takes something off: CRM pins its hold until the bill uses it.
  // One that takes nothing off (a minimum not reached) is not pinned: the bill does not use it, and CRM gets it back once the bill is issued.
  const payingKeep = usePayingKeep();
  const pinning = draft.discount != null && (payment.bill?.totals.discounts ?? 0) > 0;
  useEffect(() => {
    if (pinning) payingKeep(draftId);
  }, [pinning, draftId, payingKeep]);
  // The decline the diner moved on from with Choose another way: the screen offers the choice again until the next attempt ends.
  const [movedOn, setMovedOn] = useState<string>();
  // The order its last failed payment ended (T4), read from that attempt: it says how many it took.
  if (view.at === 'order ended') return <OrderEnded startOver={startOver} tries={view.tries} />;
  if (draft.status === 'ended') {
    // Ended by its payment otherwise (Pay keeps only that end), or before the attempt that ended it reads so: nothing more to pay, and never the order page.
    if (!payment.ready) return null;
    // An approval the terminal has not taken back still stands: the diner waits for the manager, as on an open order.
    if (view.at === 'void not done') return <VoidNotDone />;
    return <OrderEnded startOver={startOver} tries={undefined} />;
  }
  // Paid: Pay above leaves for the paid screen.
  if (!payment.ready || view.at === 'paid') return null;
  // Back to the buzzer step with nothing paid: payment has not started after all, so a late member QR counts again.
  const back = () => {
    order.stopPaying();
    go('tags');
  };
  // A live outlet with no tax setting takes no payment: the bill cannot be priced.
  if (payment.bill === undefined) {
    return (
      <PayScreen startOver={startOver} clips={clips} footer={<Buttons><KioskButton testID="back" label={say('back')} onPress={back} /></Buttons>}>
        <PayWait tone="problem" head={say('payOff')} />
      </PayScreen>
    );
  }
  const start = (rail: Rail) => () => {
    void payment.start(rail);
  };
  const choosing = view.at === 'choosing' || view.at === 'not paid';
  const zero = choosing && payment.bill.tenders.due === 0;
  const confirm = () => {
    void payment.confirm();
  };
  // The terminal is not free for a new sale: no way to pay is offered until it is (G56).
  const terminalFree = heldFor === undefined && !busy && !terminalOut;
  const declined = view.at === 'not paid' && view.attemptId !== movedOn && terminalFree ? view : undefined;
  const footer = declined !== undefined ? (
    <>
      <Buttons>
        <KioskButton testID="pay-other" label={say('otherWay')} grow onPress={() => { setMovedOn(declined.attemptId); }} />
        <KioskButton primary testID="pay-again" label={say('tryAgain', { left: String(declined.left), max: String(declined.max) })} onPress={start(declined.rail)} />
      </Buttons>
      <Buttons>
        <KioskButton testID="back" label={say('back')} onPress={back} />
      </Buttons>
    </>
  ) : (
    <Buttons>
      <KioskButton testID="back" label={say('back')} onPress={back} />
      {zero && <KioskButton primary testID="confirm-order" label={say('confirmOrder')} onPress={confirm} />}
    </Buttons>
  );
  return (
    // No Start over while the terminal is asked or its answer is checked: a cancel then is how double charges happen (mvp payment rule 4).
    // The amount an attempt holding the draft froze is what the terminal charges, whatever the bill prices at since.
    <PayScreen {...(choosing && { startOver, footer })} clips={clips} amount={holding?.due ?? payment.bill.tenders.due}>
      {payment.problem !== undefined && <Notice icon="alert">{say(payment.problem === 'terminal not live' ? 'payNotReady' : 'payTryAgain')}</Notice>}
      {zero ? (
        <Heading>{say('voucherCovers')}</Heading>
      ) : declined !== undefined ? (
        <PayProblem testID="pay-declined" head={say(NOT_PAID_WORDS[declined.why][declined.rail].head)} note={say(NOT_PAID_WORDS[declined.why][declined.rail].note)} warning={declined.max === 1 ? say('failedLimitOne') : say('failedLimit', { max: String(declined.max) })} />
      ) : (
        <PayBody view={view} onStart={start} railTimeoutMs={holding?.railTimeoutMs} since={holding?.since} onParkedEnd={startOver} heldFor={heldFor} busy={busy} reachedAt={reachedAt} terminalOut={terminalOut} />
      )}
    </PayScreen>
  );
}

/**
 * An order its payment ended, with no bill, so nothing more to pay here. Its
 * last failed payment (T4, `tries`): nothing was charged, and the manager is
 * alerted. Any other end (a parked attempt's late decline, T8) names no count
 * and no charge. The diner starts again, or the kiosk does after the parked
 * screen's wait.
 */
function OrderEnded({ startOver, tries }: { readonly startOver: () => void; readonly tries: number | undefined }) {
  const say = useCopy(copy);
  const order = useOrder();
  const over = useSecondsSince(useShownAt()) >= PARKED_SECONDS;
  useEffect(() => {
    if (over) startOver();
  }, [over, startOver]);
  return (
    <KioskScreen header={<KioskHeader {...(order.member !== undefined && { member: order.member })} {...(order.dining !== undefined && { dining: say(DINING_WORD[order.dining]) })} />} footer={<Buttons><KioskButton primary testID="start-again" label={say('startAgain')} onPress={startOver} /></Buttons>}>
      <KioskBody fit="kiosk">
        {tries === undefined ? (
          <PayProblem testID="pay-order-closed" head={say('orderClosed')} note={say('orderClosedNote')} />
        ) : (
          <PayProblem testID="pay-order-ended" head={say('orderEnded')} note={tries === 1 ? say('orderEndedNoteOne') : say('orderEndedNote', { max: String(tries) })} />
        )}
      </KioskBody>
    </KioskScreen>
  );
}

/** An ended order whose approval for the wrong amount the terminal has not taken back (T10): the manager settles it, as on an open order; no Start again until then. Its buzzer is free and the order will not go on, so the words name no buzzer. */
function VoidNotDone() {
  const say = useCopy(copy);
  const order = useOrder();
  return (
    <KioskScreen header={<KioskHeader {...(order.member !== undefined && { member: order.member })} {...(order.dining !== undefined && { dining: say(DINING_WORD[order.dining]) })} />}>
      <KioskBody fit="kiosk">
        <PayWait tone="waiting" head={say('endedVoidWait')} />
      </KioskBody>
    </KioskScreen>
  );
}

function PayScreen({ startOver, amount, clips, footer, children }: { readonly startOver?: () => void; readonly amount?: number; readonly clips: readonly number[]; readonly footer?: ReactNode; readonly children: ReactNode }) {
  const say = useCopy(copy);
  const { market } = useBinding();
  const order = useOrder();
  const { startPaying } = order;
  useEffect(() => {
    startPaying();
  }, [startPaying]);
  const offStep = useOffStepScan('pay');
  return (
    <KioskScreen header={<KioskHeader {...(startOver !== undefined && { onStartOver: startOver })} {...(order.member !== undefined && { member: order.member })} {...(order.dining !== undefined && { dining: say(DINING_WORD[order.dining]) })} />} {...(footer !== undefined && { footer })} toast={offStep.toast && <Toast key={offStep.toast.shown} text={say(offStep.toast.word)} tone={offStep.toast.tone} />}>
      <KioskBody fit="kiosk">
        <PayAmount label={say('toPay')} {...(amount !== undefined && { amount: formatMoney(market, amount) })}
          tags={[
            ...(order.buzzer === undefined ? [] : [{ label: say('yourBuzzer'), value: String(order.buzzer), testID: 'pay-buzzer' }]),
            ...(clips.length === 0 ? [] : [{ label: say('yourClip'), value: clips.map(String).join(', '), testID: 'pay-clip' }]),
          ]}
        />
        {offStep.line !== undefined && <Notice icon="alert">{say(offStep.line)}</Notice>}
        {children}
      </KioskBody>
    </KioskScreen>
  );
}

function PayBody({ view, onStart, railTimeoutMs, since, onParkedEnd, heldFor, busy, reachedAt, terminalOut }: { readonly view: Exclude<PayView, { readonly at: 'paid' | 'order ended' }>; readonly onStart: (rail: Rail) => () => void; readonly railTimeoutMs: number | undefined; readonly since: string | undefined; readonly onParkedEnd: () => void; readonly heldFor: { readonly left: number; readonly total: number } | undefined; readonly busy: boolean; readonly reachedAt: string | undefined; readonly terminalOut: boolean }) {
  const say = useCopy(copy);
  const cardWait = useCardWait();
  const waited = useSecondsSince(view.at === 'parked' ? since : undefined);
  // The ring counts the terminal's own wait, from when the sale frame went out, not from the tap: a sale queued behind a void waits first (G56).
  const rung = useSecondsSince(view.at === 'waiting' ? reachedAt : undefined);
  // The parked screen stays while the terminal may still be on the sale (held after no answer), and at least its 30 s.
  const parkedOver = view.at === 'parked' && waited >= PARKED_SECONDS && heldFor === undefined;
  useEffect(() => {
    if (parkedOver) onParkedEnd();
  }, [parkedOver, onParkedEnd]);
  if (view.at === 'choosing' || view.at === 'not paid' || view.at === 'void not done') {
    // The terminal may still be on a sale it never answered (the last diner's): no way to pay until it is free, so nobody taps a card on another amount.
    if (heldFor !== undefined)
      return (
        <PayWait tone="waiting" head={say('terminalBusy')}>
          <WaitRing left={Math.min(1, heldFor.left / heldFor.total)} time={clock(heldFor.left)} label={say('qrLeft', { time: clock(heldFor.left) })} />
        </PayWait>
      );
    // A void or a sale still on the terminal: it ends by itself or when staff finish it there.
    if (busy) return <PayWait tone="waiting" head={say('terminalBusy')} />;
  }
  switch (view.at) {
    case 'choosing':
    case 'not paid':
      if (terminalOut) return <PayWait tone="problem" head={say('terminalOut')} />;
      return (
        <>
          <MethodCards title={say('payTitle')}>
            <MethodCard testID="pay-qr" kind="qr" name={say('payQr')} note={say('payQrNote')} onPress={onStart('qr')} />
            <MethodCard testID="pay-card" kind="card" name={say('payCard')} note={say('payCardNote')} onPress={onStart('card')} />
          </MethodCards>
        </>
      );
    case 'waiting': {
      // This diner's sale has not reached the terminal yet: queued behind another call, its line still opening, or being recovered.
      if (reachedAt === undefined) return <PayWait tone="waiting" head={say('terminalReady')} />;
      // The terminal's own card wait, counted from when the sale frame went out: it ends with the terminal's countdown, never after it. A terminal with no declared wait counts its rail timeout.
      const total = cardWait > 0 ? cardWait : Math.round((railTimeoutMs ?? 0) / 1000);
      const left = Math.max(0, total - rung);
      // Silent past its card wait, the terminal has a card or a wallet: it asks for a PIN or waits on the bank, and settles by itself; never a cancel (a cancel is how double charges happen).
      if (rung >= total + CT_GRACE_SECONDS)
        return (
          <PayWait tone="waiting" head={say('terminalWorking')} note={say(view.rail === 'card' ? 'terminalWorkingNote' : 'terminalWorkingNoteQr')}>
            <TerminalBelow />
          </PayWait>
        );
      return (
        <PayWait tone="waiting" head={say(view.rail === 'card' ? 'cardWait' : 'qrTerminalWait')} note={say('cardWaitNote')}>
          <TerminalBelow />
          <WaitRing left={total === 0 ? 0 : left / total} time={clock(left)} label={say('qrLeft', { time: clock(left) })} />
        </PayWait>
      );
    }
    case 'parked':
      // What the terminal told the kiosk: a QR shown that the wallet may still pay, a BT (the bank did not answer), or nothing at all.
      return <PayWait tone="waiting" head={say(PARKED_WORDS[view.about])} />;
    // An approval for the wrong amount the terminal did not take back: no other payment until the manager settles it in the command centre (its payment alert), so two charges never stand.
    case 'void not done':
      return <PayWait tone="waiting" head={say('voidNotDone')} />;
  }
}
