import { useCallback, useMemo, useRef } from 'react';
import { useCloudCommand, useCloudShow, useNewCommandId } from '@makan/station/kit';
import { giveBackAtKiosk, holdAtKiosk, keepAtKiosk, vouchersAtKiosk, type KioskVoucher, type VoucherReleaseReason } from '../../crm/domain/index.ts';
import type { HeldVoucherTerms } from '../domain/index.ts';
import type { Dining } from './order-state.ts';

/**
 * What the kiosk asks of a QR member's e-vouchers, and what each answer is:
 * `held` with the terms CRM's hold fixed, `refused` with why (used elsewhere,
 * expired, or revoked by the owner), or `offline` (no link to the cloud).
 */
export type VoucherHoldAnswer = { readonly kind: 'held'; readonly voucher: HeldVoucherTerms } | { readonly kind: 'refused'; readonly why: 'used' | 'expired' | 'revoked' } | { readonly kind: 'offline' };

/**
 * A QR member's vouchers (fnb-pos docs/spec/kiosk-vouchers.md sections 2 and
 * 4): `list` reads the member's vouchers by the scan, `hold` holds one for
 * the draft, `confirm` sends the hold again at checkout (kiosk-vouchers O4),
 * `keep` tells CRM the diner is still at the order, and `giveBack` lets go a
 * hold the kiosk took again only to find the order had moved on (ended, or
 * its voucher taken off) by the time CRM answered. Any other hold the kiosk
 * gives back by itself once the draft says so (domain/tell-crm.ts).
 */
export interface MemberVouchers {
  /** The member's vouchers no other order holds, usable or not on this order (the screen greys those for another order type). */
  list(): Promise<readonly HeldVoucherTerms[] | 'offline'>;
  hold(voucherId: string, draftId: string): Promise<VoucherHoldAnswer>;
  confirm(voucher: HeldVoucherTerms, draftId: string): Promise<VoucherHoldAnswer>;
  /** The diner is still at the order: keep its hold, at most once a minute; `gone` when CRM says the draft holds nothing now. */
  keep(draftId: string): Promise<'kept' | 'gone' | 'offline'>;
  giveBack(voucherId: string, draftId: string, reason: VoucherReleaseReason): Promise<void>;
}

/** How often at most the kiosk keeps a hold while the diner orders (crm `keep draft holds`: once every 60 seconds). */
const KEEP_EVERY_MS = 60_000;

/** A voucher as CRM lists or holds it, in the terms the kiosk prices with. */
const termsOf = ({ voucherId, offer, name, benefit, minSpendSen, minSpendGrams, foodOnly, orderTypes }: KioskVoucher['terms']): HeldVoucherTerms => ({ voucherId, offer, name, benefit, minSpendSen, minSpendGrams, foodOnly, orderTypes });

const refusedAs = (refusal: string): 'used' | 'expired' | 'revoked' => (refusal === 'expired' || refusal === 'revoked' ? refusal : 'used');

/**
 * The scanned member's vouchers through the cloud link (CRM's own, for the
 * order the member QR was scanned for), or undefined with no cloud link or no
 * scan the cloud identified: the order then offers the demo's on a test
 * outlet with no real cloud link (the demo shop), or none.
 */
export function useCloudVouchers(order: { readonly identificationId: string | undefined; readonly draftId: string | undefined; readonly dining: Dining | undefined; readonly held: string | undefined }): MemberVouchers | undefined {
  const command = useCloudCommand();
  const show = useCloudShow();
  const newCommandId = useNewCommandId();
  const kept = useRef(new Map<string, number>());
  const { identificationId, draftId, dining, held } = order;
  return useMemo(() => {
    if (command === undefined || show === undefined || identificationId === undefined || draftId === undefined) return undefined;
    const hold = async (voucherId: string, fallback?: HeldVoucherTerms): Promise<VoucherHoldAnswer> => {
      const replacing = held !== undefined && held !== voucherId ? { replacing: held } : {};
      const answer = await holdAtKiosk(command, { voucherId, draftId, identificationId, orderType: dining ?? 'dine in', ...replacing }, newCommandId());
      if (answer.outcome === 'no answer') return { kind: 'offline' };
      if (answer.outcome === 'refused') return { kind: 'refused', why: refusedAs(answer.refusal) };
      const voucher = answer.terms === null ? fallback : termsOf(answer.terms);
      return voucher === undefined ? { kind: 'refused', why: 'used' } : { kind: 'held', voucher };
    };
    return {
      list: async () => {
        const listed = await vouchersAtKiosk(show, identificationId, draftId);
        return listed === 'no answer' ? 'offline' : listed.filter((voucher) => !voucher.heldElsewhere).map((voucher) => termsOf(voucher.terms));
      },
      hold: (voucherId) => hold(voucherId),
      confirm: (voucher) => hold(voucher.voucherId, voucher),
      keep: async (keeping) => {
        const now = Date.now();
        if (now - (kept.current.get(keeping) ?? Number.NEGATIVE_INFINITY) < KEEP_EVERY_MS) return 'kept';
        kept.current.set(keeping, now);
        const answer = await keepAtKiosk(command, keeping, false, newCommandId());
        return answer === 'no answer' ? 'offline' : answer;
      },
      giveBack: async (voucherId, holding, reason) => {
        await giveBackAtKiosk(command, holding, { kind: 'voucher', voucherId, reason }, newCommandId());
      },
    };
  }, [command, show, newCommandId, identificationId, draftId, dining, held]);
}

/** The pay screen opened for an order holding a voucher or card: CRM pins its hold until the bill uses it (crm `keep draft holds`, paying). No cloud link, nothing to pin. */
export function usePayingKeep(): (draftId: string) => void {
  const command = useCloudCommand();
  const newCommandId = useNewCommandId();
  return useCallback(
    (draftId: string) => {
      if (command !== undefined) void keepAtKiosk(command, draftId, true, newCommandId());
    },
    [command, newCommandId],
  );
}

/**
 * The demo member's vouchers: the live RM10 Cash Voucher (no minimum), RM10
 * off a RM 30.00 food order (dine in only), 200 g free (it spreads across the
 * bowls when the first is lighter), and RM10 off once the bowls weigh 600 g
 * together. Test data.
 */
export const DEMO_VOUCHERS: readonly HeldVoucherTerms[] = [
  {
    voucherId: '0192a1b2-0000-7000-8000-0000000a0c10',
    offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f10', revision: 1 },
    name: 'RM10 Cash Voucher',
    benefit: { kind: 'amount off', sen: 1000 },
    minSpendSen: null,
    minSpendGrams: null,
    foodOnly: false,
  },
  {
    voucherId: '0192a1b2-0000-7000-8000-0000000a0c11',
    offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f11', revision: 1 },
    name: 'RM10 off dine in',
    benefit: { kind: 'amount off', sen: 1000 },
    minSpendSen: 3000,
    minSpendGrams: null,
    foodOnly: true,
    orderTypes: ['dine in'],
  },
  {
    voucherId: '0192a1b2-0000-7000-8000-0000000a0c12',
    offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f12', revision: 1 },
    name: 'Free soup',
    benefit: { kind: 'free grams', grams: 200 },
    minSpendSen: null,
    minSpendGrams: null,
    foodOnly: true,
  },
  {
    voucherId: '0192a1b2-0000-7000-8000-0000000a0c13',
    offer: { offerId: '0192a1b2-0000-7000-8000-0000000a0f13', revision: 1 },
    name: 'RM10 off 600 g',
    benefit: { kind: 'amount off', sen: 1000 },
    minSpendSen: null,
    minSpendGrams: 600,
    foodOnly: true,
  },
];

/**
 * What the demo answers the next hold or checkout with, as the demo panel
 * picks it (used once). `revoked` also makes the order's next keep find its
 * hold gone, as an owner's revoke ends the hold in CRM.
 */
export type DemoVoucherAnswer = 'held' | 'used' | 'expired' | 'revoked' | 'offline';

/**
 * Demo only, deterministic: every QR member holds DEMO_VOUCHERS, and a hold
 * is taken unless the demo panel picked another answer for the next one. It
 * keeps no hold, so the vouchers are there again for the next order.
 */
function makeDemoMemberVouchers() {
  let next: DemoVoucherAnswer = 'held';
  const answer = (voucherId: string): Promise<VoucherHoldAnswer> => {
    const picked = next;
    next = 'held';
    const voucher = DEMO_VOUCHERS.find((each) => each.voucherId === voucherId);
    if (picked === 'offline') return Promise.resolve({ kind: 'offline' });
    if (picked !== 'held' || voucher === undefined) return Promise.resolve({ kind: 'refused', why: picked === 'held' ? 'used' : picked });
    return Promise.resolve({ kind: 'held', voucher });
  };
  return {
    list: () => Promise.resolve(DEMO_VOUCHERS),
    hold: answer,
    confirm: (voucher) => answer(voucher.voucherId),
    keep: () => Promise.resolve(next === 'revoked' ? ('gone' as const) : ('kept' as const)),
    giveBack: () => Promise.resolve(),
    /** Demo panel: what the next hold or checkout answers. */
    answerNext: (picked: DemoVoucherAnswer) => {
      next = picked;
    },
    picked: () => next,
    /** Tests: back to the happy answer. */
    forget: () => {
      next = 'held';
    },
  } satisfies MemberVouchers & Record<string, unknown>;
}

export const demoMemberVouchers = makeDemoMemberVouchers();
