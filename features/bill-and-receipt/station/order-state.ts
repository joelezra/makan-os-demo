import { useBinding, useRows, useRun, useSession, type MemberChip, type OrderEnd, type ResetHost } from '@makan/station/kit';
import { menuItems, optionGroups, soldOutItems } from '../../menu-catalogue/domain/index.ts';
import { isOwnListing } from '../../menu-catalogue/domain/values.ts';
import { drafts, minimumWeights, ordersWithoutABowl, type DiscountRemovalReason, type HeldVoucherTerms } from '../domain/index.ts';
import { DEFAULT_MINIMUM_GRAMS, DEFAULT_ORDERS_WITHOUT_A_BOWL, type TagNumber } from '../domain/values.ts';

type MenuRow = NonNullable<ReturnType<typeof menuItems.apply>>;
type Price = NonNullable<MenuRow['price']>;
export type DraftRow = NonNullable<ReturnType<typeof drafts.apply>>;

/** A menu item the kiosk offers, with its id and its section's price, and whether the outlet marked it sold out (shown greyed, refused). */
export type Offered<S extends Price['section']> = { readonly itemId: string; readonly name: string; readonly position: number; readonly image: string | null; readonly price: Extract<Price, { section: S }>; readonly soldOut: boolean; readonly optionGroups: readonly string[] };

const DRAFT = 'bill-and-receipt.draft';
const MEMBER = 'bill-and-receipt.member';
const GUEST_ONLY = 'bill-and-receipt.guest-only';
const BUZZER = 'bill-and-receipt.buzzer';
const CLIPS = 'bill-and-receipt.clips';
const DINING = 'bill-and-receipt.dining';
const PAYING = 'bill-and-receipt.paying';

/** Where the diner eats, as they answered on the dining screen. */
export type Dining = 'dine in' | 'takeaway';

/** The clips but the one on this bowl. */
const without = (clips: Readonly<Record<string, TagNumber>> | undefined, bowlId: string) => Object.fromEntries(Object.entries(clips ?? {}).filter(([id]) => id !== bowlId));

/**
 * A member on the order, found by their member QR, and what the chip says:
 * their member number when the cloud answered one. Never a character of the
 * pass.
 */
export interface MemberMark extends MemberChip {
  /** The cloud's identification of this scan for the order's draft: what the member's vouchers are listed and held by. None for a demo lookup. */
  readonly identificationId?: string;
}

/**
 * Who the bill says is ordering: a member by their QR (with their member
 * number when the cloud answered one) or a guest. `unsaid` was a typed phone
 * (ruling A: never said back); none is made since the member step went, and
 * order.tsx still reads it until its order start is reworked.
 */
export type BillWho = ({ readonly kind: 'member' } & MemberChip) | { readonly kind: 'guest' } | { readonly kind: 'unsaid' };

function billWho(member: MemberMark | undefined): BillWho {
  if (member === undefined) return { kind: 'guest' };
  return { kind: 'member', number: member.number };
}

/** The active items of one section, in their places, each marked if it is sold out here. */
function offered<S extends Price['section']>(menu: ReadonlyMap<string, MenuRow> | undefined, section: S, soldOut: ReadonlySet<string>): readonly Offered<S>[] {
  return [...(menu ?? new Map<string, MenuRow>()).entries()]
    .flatMap(([itemId, item]) =>
      item.active && item.price?.section === section && item.position !== null
        ? [{ itemId, name: item.name, position: item.position, image: item.image, price: item.price as Extract<Price, { section: S }>, soldOut: soldOut.has(itemId), optionGroups: item.listings.find((listing) => isOwnListing(listing, itemId))?.optionGroups ?? [] }]
        : [],
    )
    .sort((a, b) => a.position - b.position);
}

type GroupRow = NonNullable<ReturnType<typeof optionGroups.apply>>;

interface BowlOption {
  readonly optionId: string;
  readonly name: string;
  readonly price: number;
}

/** One option group on a soup, as the bowl's sheet asks it: how few and how many in all, how many of one, and the ingredient it applies with, if any. */
export interface BowlOptionGroup {
  readonly optionGroupId: string;
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly mostOfOne: number;
  readonly onlyWith: string | null;
  readonly options: readonly BowlOption[];
}

/** A pick the sheet holds: how many of one option, by the option's id. */
export type SheetPick = Readonly<Record<string, { readonly optionGroupId: string; readonly count: number }>>;

function groupsOn(groups: ReadonlyMap<string, GroupRow> | undefined, ids: readonly string[]): readonly BowlOptionGroup[] {
  return ids.flatMap((id) => {
    const group = groups?.get(id);
    if (group === undefined || group.options.length === 0) return [];
    const options = group.options.map((option) => ({ optionId: option.optionId, name: option.name, price: option.price }));
    return [{ optionGroupId: group.optionGroupId, name: group.name, min: group.min, max: group.max, mostOfOne: group.mostOfOne, onlyWith: group.onlyWith, options }];
  });
}

/** The option groups a soup's own listing offers, in its order, as this station holds them now. */
export function useBowlGroups(ids: readonly string[]): readonly BowlOptionGroup[] {
  return groupsOn(useRows(optionGroups), ids);
}

/** Whether the sheet's picks fall short of a group that needs some; a group that applies only with an ingredient never needs one, since the kiosk cannot see inside the bowl. */
export function shortOfPicks(groups: readonly BowlOptionGroup[], picks: SheetPick): boolean {
  return groups.some((group) => group.min > 0 && group.onlyWith === null && Object.values(picks).filter((pick) => pick.optionGroupId === group.optionGroupId).reduce((sum, pick) => sum + pick.count, 0) < group.min);
}

/**
 * One diner's order as the kiosk screens hold it: the draft this station
 * decided (its id kept in the order session), the menu and the outlet's
 * minimum bowl as this station sees them, and the commands that change the
 * draft. Every amount comes from the draft's events (the money engine).
 */
export function useOrder() {
  const run = useRun();
  const { outletId } = useBinding();
  const [draftId, setDraftId, readDraftId] = useSession<string>(DRAFT);
  const [member, setMember] = useSession<MemberMark>(MEMBER);
  const [guestOnly, setGuestOnly, readGuestOnly] = useSession<true>(GUEST_ONLY);
  const [buzzer, setBuzzer] = useSession<TagNumber>(BUZZER);
  const [clips, setClips] = useSession<Readonly<Record<string, TagNumber>>>(CLIPS);
  const [dining, setDining] = useSession<Dining>(DINING);
  const [paying, setPaying, readPaying] = useSession<true>(PAYING);
  const draftRows = useRows(drafts);
  const menu = useRows(menuItems);
  const minimums = useRows(minimumWeights);
  const withoutABowl = useRows(ordersWithoutABowl);
  const soldOutRows = useRows(soldOutItems);
  const soldOut = new Set((soldOutRows?.get(outletId)?.items ?? []).map((item) => item.itemId));
  const draft = draftId === undefined ? undefined : draftRows?.get(draftId);
  return {
    draftId,
    draft,
    /**
     * Dine in or takeaway, kept with the order's session until the draft
     * can record it (`dining option set`, fnb-pos mvp.md rule 13: its shape
     * is not declared yet), so it changes no amount today.
     */
    dining,
    chooseDining: (answer: Dining) => {
      setDining(answer);
    },
    /** The header's member chip once a member was identified, or undefined for a guest. */
    member: member === undefined ? undefined : ({ number: member.number } satisfies MemberChip),
    /** Who the bill names: never a name, a phone or a character of the pass. */
    who: billWho(member),
    /** The cloud's identification of the member QR for this order, when the cloud answered one. */
    identificationId: member?.identificationId,
    maySpend: member !== undefined,
    markMember: (found: MemberMark) => {
      if (readGuestOnly() !== true) setMember(found);
    },
    guestOnly: guestOnly === true,
    toGuest: () => {
      setMember(undefined);
      setGuestOnly(true);
    },
    /** Whether payment has started for this order (the pay screen shows, or it was paid): a member QR is too late for it. */
    paying: paying === true,
    /** The pay screen shows: payment has started for this order. */
    startPaying: () => {
      if (readPaying() !== true) setPaying(true);
    },
    /** Back from the pay screen with nothing paid: payment has not started after all. */
    stopPaying: () => {
      setPaying(undefined);
    },
    /** Whether the order session holds this draft now and its payment has not started (a cloud answer lands later, maybe after Start over or the pay screen). */
    beforePayOn: (id: string | undefined) => id !== undefined && readDraftId() === id && readPaying() !== true,
    voucherOn: (id: string, voucherId: string): 'carried' | 'started over' | 'removed' => {
      if (readDraftId() !== id) return 'started over';
      return draft?.discount?.kind === 'voucher' && draft.discount.voucher.voucherId === voucherId ? 'carried' : 'removed';
    },
    /** The buzzer the diner takes (one an order); undefined clears it. */
    buzzer,
    setBuzzer,
    /** The clip on each bowl of the order, by the bowl's id (one a bowl). */
    clips: clips ?? {},
    /** Put a clip on a bowl, or take it off (undefined): a bowl removed frees its clip. */
    setClip: (bowlId: string, clip: TagNumber | undefined) => {
      const rest = without(clips, bowlId);
      setClips(clip === undefined ? rest : { ...rest, [bowlId]: clip });
    },
    minimumGrams: minimums?.get(outletId)?.grams ?? DEFAULT_MINIMUM_GRAMS,
    /** Whether the outlet takes an order of only drinks and add-ons (`set orders without a bowl`). */
    withoutABowl: withoutABowl?.get(outletId)?.allowed ?? DEFAULT_ORDERS_WITHOUT_A_BOWL,
    bases: offered(menu, 'base', soldOut),
    spices: offered(menu, 'spice', soldOut),
    addOns: offered(menu, 'add-on', soldOut),
    drinks: offered(menu, 'drink', soldOut),
    ready: menu !== undefined && draftRows !== undefined && minimums !== undefined,
    /** Start a draft, or keep the open one (Back to Start, then Start again). */
    begin: async (): Promise<boolean> => {
      if (draft !== undefined && draft.status !== 'ended') return true;
      const answer = await run('start draft', {});
      if (answer.outcome !== 'accepted') return false;
      const started = answer.events[0]?.payload as { readonly draftId: string } | undefined;
      if (started === undefined) return false;
      setDraftId(started.draftId);
      return true;
    },
    pickBase: (itemId: string) => run('pick base', { draftId, itemId }),
    pickSpice: (itemId: string) => run('pick spice', { draftId, itemId }),
    itemName: (itemId: string) => menu?.get(itemId)?.name,
    pickOptions: (picks: SheetPick) =>
      run('pick options', { draftId, choices: Object.entries(picks).flatMap(([optionId, pick]) => (pick.count > 0 ? [{ optionGroupId: pick.optionGroupId, optionId, count: pick.count }] : [])) }),
    setCount: (itemId: string, count: number) => run('set item count', { draftId, itemId, count }),
    /** Add the bowl on the scale to the order, at the weight the scale gives now (the station fills the reading). */
    addBowl: () => run('weigh bowl', { draftId }),
    /** Take a bowl off the order; its clip is free again. */
    removeBowl: async (bowlId: string) => {
      const answer = await run('remove bowl', { draftId, bowlId });
      if (answer.outcome === 'accepted') {
        setClips(without(clips, bowlId));
      }
      return answer;
    },
    /** Open the bill on the order as it stands: nothing is weighed. */
    review: () => run('review order', { draftId }),
    /** Back from the bill to the menu, the bowls kept. */
    change: () => run('lift weight lock', { draftId }),
    /** Put a member's voucher on the draft with the terms its hold fixed (replacing one already on it). */
    applyVoucher: (voucher: HeldVoucherTerms) => run('apply voucher', { draftId, voucher }),
    removeVoucher: (reason: DiscountRemovalReason) => run('remove voucher', { draftId, reason }),
  };
}

/**
 * The shell starts over (Start over, idle): every draft still open on this station ends with why. A voucher or card
 * one of them held goes back to CRM by itself (domain/tell-crm.ts), after the end is appended.
 */
export async function endOpenDrafts(host: ResetHost, why: OrderEnd): Promise<void> {
  const rows = (await host.rows(drafts)) as ReadonlyMap<string, DraftRow>;
  for (const [draftId, row] of rows) {
    if (row.status !== 'ended') await host.run('end draft', { draftId, reason: why });
  }
}
