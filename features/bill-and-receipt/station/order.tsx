import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BillLine,
  BillStatus,
  BillLines,
  BillTotal,
  AdBanner,
  BowlBar,
  BowlSheet,
  Buttons,
  Grid,
  Heading,
  KioskButton,
  KioskScreen,
  MenuCount,
  MenuHeading,
  MenuPick,
  Notice,
  Offer,
  OfferCard,
  RailHead,
  RailPage,
  Scroll,
  Section,
  Sheet,
  Small,
  SpiceTile,
  Toast,
  TotalBar,
  BillDiscount,
  formatMoney,
  useBinding,
  useCopy,
  useScale,
  useSession,
  type ScreenProps,
} from '@makan/station/kit';
import type { HeldVoucherTerms } from '../domain/index.ts';
import { MOST_BOWLS, MOST_GRAMS, MOST_OF_ONE_ITEM, afterDiscount, bowlAmount, bowlGrams, minimumProgress, offersSpice, STATED_PER_GRAMS, statedTariff, whyNotLocked, type LockRefusal } from '../domain/values.ts';
import { DEFAULT_ADS } from './ads.ts';
import beverages from './categories/beverages.webp';
import snacks from './categories/snacks.webp';
import soup from './categories/soup.webp';
import { DINING_WORD, WHY_NOT, copy } from './copy.ts';
import { useOffStepScan } from './off-step-scans.ts';
import { useDemoShop } from './demo-shop.ts';
import { demoMemberVouchers, useCloudVouchers, type MemberVouchers, type VoucherHoldAnswer } from './member-vouchers.ts';
import { shortOfPicks, useBowlGroups, useOrder, type BillWho, type BowlOptionGroup, type Dining, type DraftRow, type SheetPick } from './order-state.ts';
import { MinimumNotReached, VoucherConfirm, VoucherDetails, VoucherDining, VoucherList, VoucherScanHint, VoucherTracker, benefitWords } from './voucher.tsx';

/** The order page's categories, in the rail's order: the soup with its spice, the snacks (the menu's add-ons), the beverages (its drinks). */
type Category = 'soup' | 'snacks' | 'drinks';

/** Whether this order was already offered a drink: once an order, kept with its session so Back from the next step does not ask again. */
const DRINK_OFFERED = 'bill-and-receipt.drink-offered';
/** The bowl just added is still on the scale: the next bowl waits for the scale to read 0 g (S5), kept with the order's session. */
const LIFT_FIRST = 'bill-and-receipt.lift-first';

const OTHER: Readonly<Record<Dining, Dining>> = { 'dine in': 'takeaway', takeaway: 'dine in' };

/** Whether this order's QR member was already asked to use a voucher: once an order, kept with its session. */
const VOUCHERS_ASKED = 'bill-and-receipt.vouchers-asked';

/** What the voucher asks the diner on the order page, one pop-up at a time. */
type VoucherAsk =
  | { readonly at: 'list'; readonly vouchers: readonly HeldVoucherTerms[] }
  | { readonly at: 'confirm'; readonly voucher: HeldVoucherTerms; readonly vouchers: readonly HeldVoucherTerms[] }
  | { readonly at: 'minimum' }
  | { readonly at: 'dining'; readonly to: Dining }
  | { readonly at: 'details' };

type Word = keyof typeof copy.en;

const REFUSED_LINE = { used: 'voucherUsed', expired: 'voucherExpired', revoked: 'voucherRevoked' } as const satisfies Record<Extract<VoucherHoldAnswer, { kind: 'refused' }>['why'], Word>;
const lineWhenNotHeld = (answer: Exclude<VoucherHoldAnswer, { kind: 'held' }>): Word => (answer.kind === 'offline' ? 'vouchersOffline' : REFUSED_LINE[answer.why]);

/** A toast of the voucher's: `shown` counts them, so each shows anew. */
interface VoucherToast {
  readonly word: Word;
  readonly tone: 'tick' | 'alert';
  readonly shown: number;
}

/**
 * The order page (after the client's reference kiosk, Joel 2026-11-15, and
 * its board of 2026-11-17): an ad banner across the top; down the left side
 * the logo, Start over, dine in or takeaway as a button that flips it, then
 * the categories with a picture each; beside them the chosen category's
 * items as rows, words left and picture right; the subtotal and Review
 * pinned at the bottom. A tap on a soup picks it and opens the bowl's sheet:
 * its spice levels, the bowl live from the scale, and Add to order, which
 * adds that bowl at the weight the scale gives then (the station reads its
 * scale). Several bowls go on one order (Joel 2026-11-08, S1-S7): the next
 * one waits for the scale to read 0 g. The first bowl of an order with no
 * drink offers one. Review opens the bill on the bowls as they were weighed.
 *
 * Every amount is the money engine's: the draft's events carry each bowl and
 * line as the decider priced them, and the live bowl in the sheet is priced
 * by the same `bowlAmount` the decider prices with (bill.values.ts).
 */
export function Order({ go, startOver }: ScreenProps) {
  const say = useCopy(copy);
  const { market } = useBinding();
  const money = (minor: number) => formatMoney(market, minor);
  const order = useOrder();
  const scale = useScale();
  const [refused, setRefused] = useState<LockRefusal>();
  const [choicesChanged, setChoicesChanged] = useState(false);
  const offStep = useOffStepScan('order');
  const [category, setCategory] = useState<Category>('soup');
  /** The soup whose sheet is open, and the spice level picked in it: the draft takes both only on Add to order, so Cancel leaves it as it was. */
  const [bowlOf, setBowlOf] = useState<string>();
  const [sheetSpice, setSheetSpice] = useState<string>();
  const [sheetPicks, setSheetPicks] = useState<SheetPick>({});
  const [offering, setOffering] = useState(false);
  const [offered, setOffered] = useSession<boolean>(DRINK_OFFERED);
  const [liftFirst, setLiftFirst] = useSession<string>(LIFT_FIRST);
  const [adding, setAdding] = useState(false);
  const demoShop = useDemoShop();
  const heldId = order.draft?.discount?.kind === 'voucher' ? order.draft.discount.voucher.voucherId : undefined;
  // The member's vouchers: CRM's, through the cloud link, for the scan the cloud identified; else the demo's in the demo shop (a test outlet with no real cloud link, member-lookup.ts).
  const cloudVouchers = useCloudVouchers({ identificationId: order.identificationId, draftId: order.draftId, dining: order.dining, held: heldId });
  const vouchers: MemberVouchers | undefined = cloudVouchers ?? (demoShop && order.identificationId === undefined ? demoMemberVouchers : undefined);
  const [asked, setAsked] = useSession<boolean>(VOUCHERS_ASKED);
  const [ask, setAsk] = useState<VoucherAsk>();
  /** Just said Yes: the chip flies in from the pop-up (fades in place with reduced motion). */
  const [flyIn, setFlyIn] = useState(false);
  const [voucherToast, setVoucherToast] = useState<VoucherToast>();
  /** What checkout said about the voucher, on the bill (offline, refused); cleared when the bill closes. */
  const [checkoutNote, setCheckoutNote] = useState<Word>();
  const draft = order.draft;
  // Unplugged or under range (dashes on the scale) weighs nothing: never a weight, never a price, not even a zero.
  const noScale = scale === undefined ? 'scaleOff' : 'underRange' in scale ? 'scaleRezero' : null;
  // The page's own view of whether the last bowl left the plate (LIFT_FIRST clears on the first empty reading); the decider checks the scale seam's.
  const emptiedSinceLastBowl = liftFirst === undefined;
  const reading = scale === undefined || 'underRange' in scale ? { netGrams: 0, stable: false, checksumOk: false, emptiedSinceLastBowl } : { ...scale, emptiedSinceLastBowl };
  // A refusal says its words until the reading, the bowls and lines, or the sheet's own soup and spice change (the draft's soup and spice change only as Add to order runs).
  const at = JSON.stringify([reading, order.minimumGrams, draft?.bowls, draft?.lines, bowlOf, sheetSpice]);
  useEffect(() => {
    setRefused(undefined);
  }, [at]);
  useEffect(() => {
    setChoicesChanged(false);
  }, [at, sheetPicks]);
  // The scale back at 0 g: the next bowl may go on (an unplugged or under-range scale reads nothing, so it never clears this).
  const emptied = scale !== undefined && !('underRange' in scale) && scale.netGrams <= 0;
  useEffect(() => {
    if (emptied && liftFirst !== undefined) setLiftFirst(undefined);
  }, [emptied, liftFirst, setLiftFirst]);
  const locked = draft?.status === 'locked';
  // The bill takes the page: the bowl's sheet and the offer are over, and Change comes back to the menu itself.
  useEffect(() => {
    if (!locked) return;
    setBowlOf(undefined);
    setOffering(false);
    setFlyIn(false);
  }, [locked]);
  useEffect(() => {
    if (!locked) setCheckoutNote(undefined);
  }, [locked]);
  // A member toast (a late QR) shows over a voucher toast that came before it.
  useEffect(() => {
    if (offStep.toast !== undefined) setVoucherToast(undefined);
  }, [offStep.toast]);
  const held = draft?.discount?.kind === 'voucher' ? draft.discount.voucher : undefined;
  useEffect(() => {
    if (held === undefined) setFlyIn(false);
  }, [held]);
  // A QR member is asked once an order, as the order page opens or as a late QR puts them on it.
  const offerVouchers = vouchers !== undefined && order.maySpend && asked !== true && draft !== undefined && !locked;
  const shown = useRef(true);
  useEffect(
    () => () => {
      shown.current = false;
    },
    [],
  );
  const acted = JSON.stringify([draft?.bowls, draft?.lines]);
  const latest = useRef(order);
  latest.current = order;
  const giveBackIfMovedOn = async (memberVouchers: MemberVouchers, draftId: string, voucherId: string): Promise<boolean> => {
    const fate = latest.current.voucherOn(draftId, voucherId);
    if (fate === 'carried') return false;
    await memberVouchers.giveBack(voucherId, draftId, fate);
    return true;
  };
  useEffect(() => {
    const { draftId, draft: keeping } = latest.current;
    const terms = keeping?.discount?.kind === 'voucher' ? keeping.discount.voucher : undefined;
    if (terms === undefined || vouchers === undefined || draftId === undefined || locked) return;
    const stillOrdering = () => shown.current && latest.current.beforePayOn(draftId);
    void vouchers.keep(draftId).then(async (kept) => {
      if (kept !== 'gone' || !stillOrdering()) return;
      const again = await vouchers.confirm(terms, draftId);
      if (again.kind === 'held') {
        await giveBackIfMovedOn(vouchers, draftId, terms.voucherId);
        return;
      }
      if (!stillOrdering() || latest.current.voucherOn(draftId, terms.voucherId) !== 'carried') return;
      await latest.current.removeVoucher('hold refused');
      setVoucherToast((last) => ({ word: lineWhenNotHeld(again), tone: 'alert', shown: (last?.shown ?? 0) + 1 }));
    });
  }, [acted, heldId, vouchers, locked]);
  useEffect(() => {
    if (!offerVouchers) return;
    setAsked(true);
    void vouchers.list().then((list) => {
      if (shown.current && list !== 'offline' && list.length > 0) setAsk({ at: 'list', vouchers: list });
    });
  }, [offerVouchers, vouchers, setAsked]);
  if (draft === undefined) return null;

  const grams = bowlGrams(reading);
  // The bowl's rate: the picked base's, else the first base's (the board shows a rate before a base is picked).
  const firstBase = order.bases[0]?.price;
  // The Soup header states a rate only when every soup on the menu has the same one: never one soup's rate over the others.
  const rates = new Set(order.bases.map((base) => base.price.senPer100g));
  const oneRate = rates.size === 1 ? [...rates][0] : undefined;
  const rate = draft.base?.senPer100g ?? firstBase?.senPer100g ?? 0;
  const rateOf = (senPer100g: number) => say('rate', { rate: money(statedTariff(senPer100g)), per: STATED_PER_GRAMS });
  const bowls = draft.bowls;
  // Review takes an order with a bowl, or one of only drinks and add-ons where the outlet allows it (`set orders without a bowl`).
  const reviewable = bowls.length > 0 || (order.withoutABowl && draft.lines.length > 0);
  const full = bowls.length >= MOST_BOWLS;
  const why = whyNotLocked(reading, order.minimumGrams, draft);
  // The voucher's progress toward its minimum, by the domain's minimumProgress: every bowl added to the order, drinks marked so a food-only minimum leaves them out.
  const drinkIds = new Set(order.drinks.map((item) => item.itemId));
  const toDiscount = { bowls: bowls.map((each) => ({ senPer100g: each.base.senPer100g, fixedAmount: each.base.fixedAmount, netGrams: each.netGrams })), lines: draft.lines.map((line) => ({ ...line, drink: drinkIds.has(line.itemId) })) };
  const progress = held === undefined ? undefined : minimumProgress(toDiscount, held);
  const toastOf = (word: Word, tone: VoucherToast['tone']) => {
    setVoucherToast((last) => ({ word, tone, shown: (last?.shown ?? 0) + 1 }));
  };
  const takeVoucher = async (voucher: HeldVoucherTerms) => {
    setAsk(undefined);
    if (vouchers === undefined || order.draftId === undefined) return;
    const answer = await vouchers.hold(voucher.voucherId, order.draftId);
    if (answer.kind === 'held') {
      const applied = await order.applyVoucher(answer.voucher);
      if (applied.outcome === 'accepted') setFlyIn(true);
      return;
    }
    toastOf(lineWhenNotHeld(answer), 'alert');
  };
  /** Take the voucher off the draft: the kiosk gives its hold back by itself, and it stays in the member's account. */
  const dropVoucher = async (reason: Parameters<typeof order.removeVoucher>[0]) => {
    await order.removeVoucher(reason);
  };
  /** Continue on the bill: the hold is sent again (kiosk-vouchers O4); offline or refused, the voucher comes off and the bill says so in one line. */
  const checkout = async () => {
    if (held === undefined || vouchers === undefined || order.draftId === undefined) {
      go('tags');
      return;
    }
    const answer = await vouchers.confirm(held, order.draftId);
    if (answer.kind === 'held') {
      if (await giveBackIfMovedOn(vouchers, order.draftId, held.voucherId)) return;
      go('tags');
      return;
    }
    await order.removeVoucher(answer.kind === 'offline' ? 'no link at checkout' : 'hold refused');
    if (answer.kind === 'offline') order.toGuest();
    setCheckoutNote(lineWhenNotHeld(answer));
  };
  const countOf = (itemId: string) => draft.lines.find((line) => line.itemId === itemId)?.count ?? 0;
  const inOrder = (items: readonly { readonly itemId: string }[]) => items.reduce((sum, item) => sum + countOf(item.itemId), 0);
  const whyText = (refusal: LockRefusal) => say(WHY_NOT[refusal], { min: order.minimumGrams });
  // Each item's picture, by its id: the bowl's sheet and the bill show the picked soup's and each line's.
  const images = new Map([...order.bases, ...order.addOns, ...order.drinks].map((item) => [item.itemId, item.image]));
  const imageOf = (itemId: string | undefined) => (itemId === undefined ? null : (images.get(itemId) ?? null));
  const bowl = bowlOf === undefined ? undefined : order.bases.find((base) => base.itemId === bowlOf);
  // The sheet asks for a spice level only on a soup that offers one (the menu's setting per soup), and only when the menu has levels.
  const asksSpice = bowl !== undefined && offersSpice(bowl.price) && order.spices.length > 0;
  // Add to order waits for a spice level where the soup offers one, the last bowl off the scale, and a good reading of this bowl as the sheet holds it.
  const waitsLift = liftFirst !== undefined && bowls.length > 0;
  const onScale = bowls.findIndex((each) => each.bowlId === liftFirst) + 1;
  const sheetWhy = bowl === undefined ? why : whyNotLocked(reading, order.minimumGrams, { base: { offersSpice: offersSpice(bowl.price) }, spice: asksSpice && sheetSpice !== undefined ? {} : null, bowls: draft.bowls });
  const bowlReady = bowl !== undefined && !bowl.soldOut && (!asksSpice || sheetSpice !== undefined) && !waitsLift && !full && sheetWhy === null && !adding;
  const bowlsOf = (itemId: string) => bowls.filter((each) => each.base.itemId === itemId).length;
  // The sheet's live bowl is priced at the soup it shows.
  const sheetRate = bowl?.price.senPer100g ?? rate;
  const sheetLive = sheetRate > 0 && grams > 0 ? bowlAmount(grams, sheetRate) : 0;

  /** Open the bill on the order as it stands (its bowls are already weighed and added). */
  const openBill = () => {
    void order.review();
  };
  // Review before the voucher's minimum asks first (Joel: "minimum spend not reached: remove voucher or continue order").
  const review = () => {
    if (progress !== undefined && !progress.reached) {
      setAsk({ at: 'minimum' });
      return;
    }
    openBill();
  };
  const switchDining = () => {
    if (order.dining === undefined) return;
    const to = OTHER[order.dining];
    if (held?.orderTypes !== undefined && !held.orderTypes.includes(to)) {
      setAsk({ at: 'dining', to });
      return;
    }
    order.chooseDining(to);
  };
  const openBowl = (itemId: string) => {
    setSheetSpice(draft.base?.itemId === itemId ? draft.spice?.itemId : undefined);
    setSheetPicks(draft.base?.itemId === itemId ? picksOf(draft.choices) : {});
    setBowlOf(itemId);
  };
  const closeBowl = () => {
    setBowlOf(undefined);
    setSheetSpice(undefined);
    setSheetPicks({});
  };
  /** Add to order: the sheet's soup and spice level go on the draft, then the bowl is weighed and added; a refusal keeps the sheet open and says why. */
  const addBowl = async () => {
    if (bowl === undefined) return;
    setAdding(true);
    const soupPickedAgain = draft.base?.itemId !== bowl.itemId || draft.base.offersSpice !== offersSpice(bowl.price);
    if (soupPickedAgain) {
      // Refused (the soup sold out as the diner pressed Add): the sheet shows it sold out, and a soup picked on an earlier sheet stays out of this bowl.
      const picked = await order.pickBase(bowl.itemId);
      if (picked.outcome === 'refused') {
        setAdding(false);
        return;
      }
    }
    if (asksSpice && sheetSpice !== undefined && draft.spice?.itemId !== sheetSpice) await order.pickSpice(sheetSpice);
    if (picksToSend(soupPickedAgain, sheetPicks, picksOf(draft.base?.itemId === bowl.itemId ? draft.choices : []))) {
      const picked = await order.pickOptions(sheetPicks);
      if (picked.outcome === 'refused') {
        setAdding(false);
        setChoicesChanged(true);
        return;
      }
    }
    const answer = await order.addBowl();
    setAdding(false);
    if (answer.outcome === 'refused') {
      setRefused(answer.refusal in WHY_NOT ? (answer.refusal as LockRefusal) : undefined);
      return;
    }
    setRefused(undefined);
    const added = answer.events[0]?.payload as { readonly bowlId: string } | undefined;
    setLiftFirst(added?.bowlId);
    closeBowl();
    if (offered === true || !order.drinks.some((item) => !item.soldOut) || inOrder(order.drinks) > 0) return;
    setOffered(true);
    setOffering(true);
  };
  const removeBowl = (bowlId: string) => {
    // A bowl comes off an open order: the bill goes back to the menu, the bowl leaves, and with bowls left the bill opens again,
    // through the same minimum check as Review my order: an order now short of the voucher's minimum asks first.
    const left = held === undefined ? undefined : minimumProgress({ ...toDiscount, bowls: toDiscount.bowls.filter((_, at) => bowls[at]?.bowlId !== bowlId) }, held);
    void order.change().then(() => order.removeBowl(bowlId)).then((answer) => {
      if (answer.outcome !== 'accepted' || bowls.length <= 1) return;
      if (left !== undefined && !left.reached) setAsk({ at: 'minimum' });
      else openBill();
    });
  };
  const voucherSheet =
    ask === undefined ? undefined : ask.at === 'list' ? (
      <VoucherList vouchers={ask.vouchers} dining={order.dining}
        onPick={(voucher) => {
          setAsk({ at: 'confirm', voucher, vouchers: ask.vouchers });
        }}
        onNotNow={() => {
          setAsk(undefined);
        }}
      />
    ) : ask.at === 'confirm' ? (
      <VoucherConfirm voucher={ask.voucher} onYes={() => void takeVoucher(ask.voucher)}
        onNo={() => {
          setAsk({ at: 'list', vouchers: ask.vouchers });
        }}
      />
    ) : held === undefined || progress === undefined ? undefined : ask.at === 'minimum' ? (
      <MinimumNotReached progress={progress}
        onKeep={() => {
          setAsk(undefined);
        }}
        onRemove={() => {
          setAsk(undefined);
          void dropVoucher('diner removed').then(openBill);
        }}
      />
    ) : ask.at === 'dining' ? (
      <VoucherDining voucher={held} staying={OTHER[ask.to]}
        onStay={() => {
          setAsk(undefined);
        }}
        onRemove={() => {
          setAsk(undefined);
          order.chooseDining(ask.to);
          void dropVoucher('order type changed').then(() => {
            toastOf('voucherSaved', 'tick');
          });
        }}
      />
    ) : (
      <VoucherDetails voucher={held} progress={progress}
        onClose={() => {
          setAsk(undefined);
        }}
        onRemove={() => {
          setAsk(undefined);
          void dropVoucher('diner removed').then(() => {
            toastOf('voucherSaved', 'tick');
          });
        }}
      />
    );
  const sheet = locked ? (
    <Bill dining={order.dining} who={order.who} draft={draft} imageOf={imageOf} menuOrder={[...order.addOns, ...order.drinks].map((item) => item.itemId)} {...(checkoutNote !== undefined && { note: say(checkoutNote) })} onAddAnother={() => void order.change()} onRemove={removeBowl} onContinue={() => void checkout()} />
  ) : voucherSheet !== undefined ? (
    voucherSheet
  ) : bowl !== undefined ? (
    <WithGroups ids={bowl.optionGroups}>{(groups) => (
    <BowlSheet
      testID="bowl-sheet"
      name={bowl.name}
      image={bowl.image}
      {...(bowl.soldOut && { soldOut: say('soldOut') })}
      closeLabel={say('close')}
      onClose={closeBowl}
      {...(asksSpice && { note: order.spices.find((spice) => spice.itemId === sheetSpice)?.name ?? say('pickSpice') })}
      bar={<BowlBar plain grams={noScale === null ? String(grams) : null} unit={say('unit')} caption={say('bowlLive')} rate={rateOf(sheetRate)} price={noScale === null ? money(sheetLive) : null} />}
      notice={bowl.soldOut ? <Notice icon="alert">{say('soupSoldOut')}</Notice> : choicesChanged ? <Notice icon="alert">{say('choicesChanged')}</Notice> : refused !== undefined ? <Notice icon="alert">{whyText(refused)}</Notice> : full ? <Notice icon="alert">{say('mostBowls', { n: MOST_BOWLS })}</Notice> : waitsLift && !emptied ? <Notice icon="alert">{say('liftFirst')}</Notice> : <ScaleNotice scale={scale} minimumGrams={order.minimumGrams} />}
      footer={
        <Buttons>
          <KioskButton testID="bowl-cancel" label={say('cancel')} onPress={closeBowl} />
          <KioskButton primary testID="bowl-add" label={say('addToOrder')} disabled={!bowlReady || shortOfPicks(groups, sheetPicks)} onPress={() => void addBowl()} />
        </Buttons>
      }
    >
      {asksSpice && (
        <Section first testID="section-spice" title={say('spice')} note={say('pickOne')}>
          <Grid columns={Math.min(5, order.spices.length)} gap="spice">
            {order.spices.map((spice) => (
              <SpiceTile key={spice.itemId} testID={`spice-${spice.itemId}`} name={spice.name} chillies={spice.price.chillies} picked={sheetSpice === spice.itemId} onPress={() => {
                  setSheetSpice(spice.itemId);
                }}
              />
            ))}
          </Grid>
        </Section>
      )}
      {groups.length > 0 && <BowlOptions groups={groups} first={!asksSpice} picks={sheetPicks} nameOf={order.itemName} money={money} onChange={setSheetPicks} />}
    </BowlSheet>
    )}</WithGroups>
  ) : offering ? (
    <Offer
      testID="drink-offer"
      title={say('offerDrink')}
      noLabel={say('noThanks')}
      onNo={() => {
        setOffering(false);
      }}
    >
      <Grid columns={2}>
        {order.drinks.filter((item) => !item.soldOut).map((item) => (
          <OfferCard key={item.itemId} testID={`offer-${item.itemId}`} name={item.name} price={money(item.price.unitPrice)} image={item.image}
            onPress={() => {
              void order.setCount(item.itemId, countOf(item.itemId) + 1);
              setOffering(false);
            }}
          />
        ))}
      </Grid>
    </Offer>
  ) : undefined;
  const tracker =
    held === undefined || progress === undefined ? undefined : (
      <VoucherTracker key={held.voucherId} voucher={held} progress={progress} arrive={flyIn && !locked ? 'fly' : 'still'} disabled={sheet !== undefined}
        onPress={() => {
          setAsk({ at: 'details' });
        }}
      />
    );

  return (
    <KioskScreen
      header={null}
      footer={
        <TotalBar
          label={bowls.length === 0 ? say('subtotal') : bowls.length === 1 ? say('subtotalOne') : say('subtotalMany', { n: bowls.length })}
          amount={money(draft.subtotal)}
          action={<KioskButton primary testID="review" label={say('review')} disabled={!reviewable} onPress={review} />}
          {...(!reviewable && { why: say(order.withoutABowl ? 'addItemFirst' : 'addBowlFirst') })}
        />
      }
      toast={voucherToast !== undefined ? <Toast key={`voucher-${String(voucherToast.shown)}`} text={say(voucherToast.word)} tone={voucherToast.tone} /> : offStep.toast && <Toast key={offStep.toast.shown} text={say(offStep.toast.word)} tone={offStep.toast.tone} />}
      {...(sheet !== undefined && { sheet })}
      {...(tracker !== undefined && !locked && { corner: tracker })}
    >
      <AdBanner ad={DEFAULT_ADS.banner.image} label={say('adLabel')} />
      {offStep.line !== undefined && <Notice icon="alert">{say(offStep.line)}</Notice>}
      {onScale > 0 && !emptied && <Notice icon="alert">{say('bowlAdded', { n: onScale })}</Notice>}
      <RailPage
        chosen={category}
        onChoose={(key) => {
          setCategory(key as Category);
        }}
        head={
          <RailHead
            onStartOver={startOver}
            {...(order.member !== undefined && { member: order.member })}
            {...(order.dining !== undefined && {
              dining: say(DINING_WORD[order.dining]),
              diningLabel: say('switchDining', { dining: say(DINING_WORD[OTHER[order.dining]]) }),
              onDining: switchDining,
            })}
          />
        }
        categories={[
          { key: 'soup', label: say('soup'), picture: soup },
          { key: 'snacks', label: say('snacks'), picture: snacks, count: inOrder(order.addOns) },
          { key: 'drinks', label: say('drinks'), picture: beverages, count: inOrder(order.drinks) },
        ]}
      >
        {/* A key per category: each starts at its top, and the bill sheet opening brings the page back to its top. */}
        <Scroll tight key={category} toTop={locked}>
          <MenuHeading>{say('welcome')}</MenuHeading>
          {category === 'soup' && (
            <Section first pill testID="section-soup" title={oneRate === undefined ? say('soup') : [say('soup'), rateOf(oneRate)].join(' · ')} note={say('pickOne')}>
              <Grid columns={2}>
                {order.bases.map((base) => (
                  <MenuPick
                    key={base.itemId}
                    testID={`base-${base.itemId}`}
                    name={base.name}
                    image={base.image}
                    note={[rateOf(base.price.senPer100g), ...(base.price.fixedAmount > 0 ? [say('plus', { amount: money(base.price.fixedAmount) })] : [])].join(' ')}
                    picked={bowlsOf(base.itemId) > 0}
                    {...(base.soldOut && { soldOut: say('soldOut') })}
                    {...(bowlsOf(base.itemId) > 0 && { pickedNote: say('bowlsInOrder', { n: bowlsOf(base.itemId) }) })}
                    onPress={() => {
                      openBowl(base.itemId);
                    }}
                  />
                ))}
              </Grid>
            </Section>
          )}
          {category === 'snacks' && (
            <Section first pill testID="section-snacks" title={say('snacks')} note={say('optional')}>
              <Grid columns={2}>
                {order.addOns.map((item) => (
                  <MenuCount key={item.itemId} testID={`count-${item.itemId}`} name={item.name} image={item.image} note={money(item.price.unitPrice)} count={countOf(item.itemId)} max={MOST_OF_ONE_ITEM} {...(item.soldOut && { soldOut: say('soldOut') })}
                    addLabel={say('inc', { name: item.name })} removeLabel={say('dec', { name: item.name })}
                    onAdd={() => void order.setCount(item.itemId, countOf(item.itemId) + 1)}
                    onRemove={() => void order.setCount(item.itemId, Math.max(0, countOf(item.itemId) - 1))}
                  />
                ))}
              </Grid>
            </Section>
          )}
          {category === 'drinks' && (
            <Section first pill testID="section-drinks" title={say('drinks')} note={say('optional')}>
              <Grid columns={2}>
                {order.drinks.map((item) => (
                  <MenuCount key={item.itemId} testID={`count-${item.itemId}`} name={item.name} image={item.image} note={money(item.price.unitPrice)} count={countOf(item.itemId)} max={MOST_OF_ONE_ITEM} {...(item.soldOut && { soldOut: say('soldOut') })}
                    addLabel={say('inc', { name: item.name })} removeLabel={say('dec', { name: item.name })}
                    onAdd={() => void order.setCount(item.itemId, countOf(item.itemId) + 1)}
                    onRemove={() => void order.setCount(item.itemId, Math.max(0, countOf(item.itemId) - 1))}
                  />
                ))}
              </Grid>
            </Section>
          )}
        </Scroll>
      </RailPage>
      {tracker !== undefined ? locked && tracker : vouchers !== undefined && order.member !== undefined && !order.maySpend && <VoucherScanHint />}
    </KioskScreen>
  );
}

/** The amber strip under the bowl bar in the bowl's sheet, only when the scale needs something from the diner. */
function ScaleNotice({ scale, minimumGrams }: { readonly scale: ReturnType<typeof useScale>; readonly minimumGrams: number }) {
  const say = useCopy(copy);
  if (scale === undefined) return <Notice icon="alert">{say('scaleOff')}</Notice>;
  if ('underRange' in scale) return <Notice icon="alert">{say('scaleRezero')}</Notice>;
  if (scale.netGrams <= 0) return <Notice icon="down">{say('warnEmpty')}</Notice>;
  if (!scale.checksumOk || scale.netGrams > MOST_GRAMS) return <Notice icon="alert">{say('needReading')}</Notice>;
  if (scale.netGrams < minimumGrams) return <Notice icon="alert" strong={say('addMore', { n: minimumGrams - scale.netGrams })}>{say('minIs', { min: minimumGrams })}</Notice>;
  return null;
}

/** The bill sheet: one line with the order type and who is ordering, a line per bowl as it was weighed (with Remove) and its soup's fixed amount, then the add-ons and drinks, the voucher's or card's line once it takes something off, the subtotal or total, and the two ways on. */
function Bill({ dining, who, draft, imageOf, menuOrder, note, onAddAnother, onRemove, onContinue }: { readonly dining: Dining | undefined; readonly who: BillWho; readonly draft: DraftRow; readonly imageOf: (itemId: string | undefined) => string | null; readonly menuOrder: readonly string[]; readonly note?: string; readonly onAddAnother: () => void; readonly onRemove: (bowlId: string) => void; readonly onContinue: () => void }) {
  const say = useCopy(copy);
  const { market } = useBinding();
  const money = (minor: number) => formatMoney(market, minor);
  const said = who.kind === 'unsaid' ? undefined : who.kind === 'guest' ? { member: false, label: say('billGuest') } : { member: true, label: who.number === null ? say('billAsMember') : `${say('billAsMember')} ${String(who.number)}` };
  // The voucher's or card's line, once it takes something off (its minimum reached).
  const discount = draft.discount !== null && draft.discount.reached && draft.discount.amount > 0 ? draft.discount : null;
  const total = afterDiscount(draft.subtotal, discount);
  return (
    <Sheet>
      <Heading size="sheet">{say('yourOrder')}</Heading>
      <BillStatus {...(dining !== undefined && { dining: say(DINING_WORD[dining]) })} {...(said !== undefined && { who: said })} />
      <BillLines removable={draft.bowls.length > 0}>
        {draft.bowls.map((bowl, index) => {
          const n = index + 1;
          return (
            <Fragment key={bowl.bowlId}>
              <BillLine
                image={imageOf(bowl.base.itemId)}
                name={[say('bowlNo', { n }), bowl.base.name].join(' · ')}
                detail={[say('gAt', { g: bowl.netGrams, rate: money(statedTariff(bowl.base.senPer100g)), per: STATED_PER_GRAMS }), ...(bowl.spice === null ? [] : [bowl.spice.name]), ...bowl.choices.filter((choice) => choice.price === 0).map((choice) => (choice.count > 1 ? say('times', { name: choice.name, n: choice.count }) : choice.name))].join(say('sep'))}
                amount={money(bowl.menuAmount)}
                action={{ label: say('removeBowl'), testID: `remove-bowl-${String(n)}`, onPress: () => { onRemove(bowl.bowlId); } }}
              />
              {bowl.base.fixedAmount > 0 && <BillLine image={null} name={bowl.base.name} detail={say('baseCharge')} amount={money(bowl.base.fixedAmount)} />}
              {bowl.choices.filter((choice) => choice.price > 0).map((choice) => (
                <BillLine key={choice.optionId} image={null} name={say('times', { name: choice.name, n: choice.count })} detail={say('countAt', { count: choice.count, price: money(choice.price) })} amount={money(choice.price * choice.count)} />
              ))}
            </Fragment>
          );
        })}
        {/* Add-ons, then drinks, in the menu's order, whatever order the diner tapped them in. */}
        {[...draft.lines].sort((a, b) => menuOrder.indexOf(a.itemId) - menuOrder.indexOf(b.itemId)).map((line) => (
          <BillLine key={line.itemId} image={imageOf(line.itemId)} name={line.name} detail={say('countAt', { count: line.count, price: money(line.unitPrice) })} amount={money(line.menuAmount)} />
        ))}
        {discount !== null && (
          <BillDiscount name={discount.kind === 'voucher' ? discount.voucher.name : discount.card.serialText} detail={discount.kind === 'voucher' ? benefitWords(say, money, discount.voucher.benefit) : say('billVoucher')} amount={`- ${money(discount.amount)}`} />
        )}
      </BillLines>
      {note !== undefined && <Notice icon="alert">{note}</Notice>}
      <BillTotal label={say(discount === null ? 'subtotal' : 'billTotal')} amount={money(total)} removable={draft.bowls.length > 0} />
      {discount !== null && total === 0 && <Small align="left">{say('voucherCovers')}</Small>}
      <Small align="left">{say(draft.bowls.length === 0 ? 'taxNoteNoBowl' : 'taxNote')}</Small>
      <Buttons>
        <KioskButton testID="change" label={say(draft.bowls.length === 0 ? 'addABowl' : 'addAnother')} onPress={onAddAnother} />
        <KioskButton primary testID="continue" label={say('continuePay')} onPress={onContinue} />
      </Buttons>
    </Sheet>
  );
}


const picksOf = (choices: readonly { readonly optionGroupId: string; readonly optionId: string; readonly count: number }[]): SheetPick =>
  Object.fromEntries(choices.map((choice) => [choice.optionId, { optionGroupId: choice.optionGroupId, count: choice.count }]));

/** Whether Add to order sends the sheet's picks: always, when it held any and the soup was just picked again (which clears the draft's picks); else only when they differ from the draft's. */
export function picksToSend(soupPickedAgain: boolean, sheet: SheetPick, held: SheetPick): boolean {
  return soupPickedAgain ? Object.values(sheet).some((pick) => pick.count > 0) : !samePicks(sheet, held);
}

function samePicks(a: SheetPick, b: SheetPick): boolean {
  const kept = (picks: SheetPick) => Object.entries(picks).filter(([, pick]) => pick.count > 0);
  const left = kept(a);
  return left.length === kept(b).length && left.every(([optionId, pick]) => b[optionId]?.count === pick.count);
}

function WithGroups({ ids, children }: { readonly ids: readonly string[]; readonly children: (groups: readonly BowlOptionGroup[]) => ReactNode }) {
  return ids.length === 0 ? children([]) : <GroupsOf ids={ids}>{children}</GroupsOf>;
}

function GroupsOf({ ids, children }: { readonly ids: readonly string[]; readonly children: (groups: readonly BowlOptionGroup[]) => ReactNode }) {
  return children(useBowlGroups(ids));
}

function BowlOptions({ groups, first, picks, nameOf, money, onChange }: { readonly groups: readonly BowlOptionGroup[]; readonly first: boolean; readonly picks: SheetPick; readonly nameOf: (itemId: string) => string | undefined; readonly money: (minor: number) => string; readonly onChange: (picks: SheetPick) => void }) {
  return groups.map((group, at) => (
    <OptionSection key={group.optionGroupId} group={group} first={first && at === 0} picks={picks} onlyWith={group.onlyWith === null ? undefined : nameOf(group.onlyWith)} money={money} onChange={onChange} />
  ));
}

function OptionSection({ group, first, picks, onlyWith, money, onChange }: { readonly group: BowlOptionGroup; readonly first: boolean; readonly picks: SheetPick; readonly onlyWith: string | undefined; readonly money: (minor: number) => string; readonly onChange: (picks: SheetPick) => void }) {
  const say = useCopy(copy);
  const countOf = (optionId: string) => picks[optionId]?.count ?? 0;
  const inGroup = group.options.reduce((sum, option) => sum + countOf(option.optionId), 0);
  const set = (optionId: string, count: number) => {
    onChange({ ...picks, [optionId]: { optionGroupId: group.optionGroupId, count } });
  };
  const required = group.min > 0 && group.onlyWith === null;
  const needs = group.max === 1 ? say('requiredOne') : group.min === group.max ? say('requiredExactly', { n: group.min }) : say('requiredRange', { least: group.min, most: group.max });
  const limits = required ? needs : group.mostOfOne > 1 ? undefined : group.max === 1 ? say('optionalOne') : say('upTo', { n: group.max });
  const note = [limits, group.mostOfOne > 1 ? say('upToEach', { n: group.mostOfOne }) : undefined, onlyWith === undefined ? undefined : say('onlyWith', { name: onlyWith })].filter((part) => part !== undefined).join(say('sep'));
  const priceNote = (price: number) => (price > 0 ? say('plus', { amount: money(price) }) : say('noCharge'));
  return (
    <Section {...(first && { first })} testID={`section-group-${group.optionGroupId}`} title={group.name} note={note}>
      <Grid columns={2}>
        {group.options.map((option) =>
          group.mostOfOne > 1 ? (
            <MenuCount key={option.optionId} testID={`option-${option.optionId}`} name={option.name} note={priceNote(option.price)} count={countOf(option.optionId)}
              max={Math.min(group.mostOfOne, group.max - inGroup + countOf(option.optionId))}
              addLabel={say('inc', { name: option.name })} removeLabel={say('dec', { name: option.name })}
              onAdd={() => { set(option.optionId, countOf(option.optionId) + 1); }}
              onRemove={() => { set(option.optionId, Math.max(0, countOf(option.optionId) - 1)); }}
            />
          ) : (
            <MenuPick key={option.optionId} testID={`option-${option.optionId}`} name={option.name} note={priceNote(option.price)} picked={countOf(option.optionId) > 0}
              onPress={() => {
                if (countOf(option.optionId) > 0) set(option.optionId, 0);
                else if (group.max === 1) onChange({ ...Object.fromEntries(Object.entries(picks).filter(([, pick]) => pick.optionGroupId !== group.optionGroupId)), [option.optionId]: { optionGroupId: group.optionGroupId, count: 1 } });
                else if (inGroup < group.max) set(option.optionId, 1);
              }}
            />
          ),
        )}
      </Grid>
    </Section>
  );
}
