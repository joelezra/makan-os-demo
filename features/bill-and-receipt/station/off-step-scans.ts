import { useRef, useState } from 'react';
import { useScans, useSession } from '@makan/station/kit';
import { readScan, type ScanRead } from '../domain/values.ts';
import type { copy } from './copy.ts';
import { useMemberQrCheck } from './member-check.ts';
import { useOrder } from './order-state.ts';

type Word = keyof typeof copy.en;

const TOAST = 'bill-and-receipt.member-toast';

/** What the toast says about the last member QR scanned while ordering, kept with the order; `shown` counts the scans, so each shows the toast anew. */
export interface MemberToast {
  readonly word: 'memberAdded' | 'memberAlready' | 'memberTooLate' | 'notMember' | 'memberCheckDown';
  readonly tone: 'tick' | 'alert';
  readonly shown: number;
}

/** The line a code scanned outside its step gets, by the step it is scanned on: it names the step it belongs to. An unknown code gets none. */
// TODO(cash voucher card): a KMV- card is only recognised here ('voucherHere': staff help). Once CRM's `hold card`
// is reached through station sync, a card scanned on the order page or the bill takes the hold and runs
// `apply card` (order-state), drawn with the same chip as a voucher (VoucherTracker, its face value); one card an
// order, and a card with a voucher shows both savings for the diner to pick one (cash-voucher-cards R6, R7).

const OFF_STEP = {
  order: { 'voucher card': 'voucherHere', buzzer: 'tagsAfterReview', clip: 'tagsAfterReview', unknown: undefined },
  pay: { 'voucher card': 'voucherHere', buzzer: 'tagsBeforePay', clip: 'tagsBeforePay', unknown: undefined },
} as const satisfies Record<string, Record<Exclude<ScanRead['kind'], 'member QR'>, Word | undefined>>;

/**
 * A member QR scanned while ordering (Joel 2026-11-15): until payment
 * starts it puts the member on the order, by the QR (which lets the order
 * spend), over a member found by phone, once the cloud's CRM says who they
 * are (member-check.ts); an order that has its QR member already keeps it;
 * while the pay screen shows it is too late for this order (Back from it,
 * nothing paid, and it counts again). The answer counts
 * for the order it was asked on, on whichever step the diner is by then,
 * until its payment starts; after Start over it counts for nobody. A pass
 * nobody holds, or no answer from the cloud, adds no member. Each says so in
 * a toast, kept with the order, so the next step shows it; a screen shows only
 * the toasts said since it opened. An order an offline checkout made a
 * guest's stays one: its scans ask nothing and say nothing. The pass itself
 * is never kept or shown.
 */
export function useLateMember(): { readonly scanned: (pass: string) => void; readonly toast: MemberToast | undefined } {
  const order = useOrder();
  const checkQr = useMemberQrCheck();
  const asked = useRef(0);
  const [toast, setToast, readToast] = useSession<MemberToast>(TOAST);
  const [seen] = useState(() => toast?.shown ?? 0);
  const say = (word: MemberToast['word'], tone: MemberToast['tone']) => {
    setToast({ word, tone, shown: (readToast()?.shown ?? 0) + 1 });
  };
  return {
    toast: toast !== undefined && toast.shown > seen ? toast : undefined,
    scanned: (pass) => {
      if (order.guestOnly) return;
      if (order.maySpend) say('memberAlready', 'tick');
      else if (order.paying) say('memberTooLate', 'alert');
      else {
        asked.current += 1;
        const mine = asked.current;
        const draftId = order.draftId;
        void checkQr(pass, draftId).then((checked) => {
          if (asked.current !== mine || !order.beforePayOn(draftId)) return;
          if (checked.kind === 'member') {
            order.markMember(checked.mark);
            say('memberAdded', 'tick');
            return;
          }
          say(checked.kind === 'unknown pass' ? 'notMember' : 'memberCheckDown', 'alert');
        });
      }
    },
  };
}

/**
 * The order page's and the pay screen's scans, which set no tag: the copy key
 * of the line for the last other code scanned that has one, and the member
 * toast (useLateMember). Neither changes anything else.
 */
export function useOffStepScan(step: keyof typeof OFF_STEP): { readonly line: Word | undefined; readonly toast: MemberToast | undefined } {
  const lateMember = useLateMember();
  const [line, setLine] = useState<Word>();
  useScans((code) => {
    const kind = readScan(code).kind;
    if (kind === 'member QR') {
      lateMember.scanned(code);
      return;
    }
    const word = OFF_STEP[step][kind];
    if (word !== undefined) setLine(word);
  });
  return { line, toast: lateMember.toast };
}
