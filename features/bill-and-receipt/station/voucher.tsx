import { Buttons, KioskButton, Lead, Offer, Popup, Small, VoucherCard, VoucherCards, VoucherChip, VoucherHint, VoucherMeter, formatMoney, useBinding, useCopy } from '@makan/station/kit';
import type { HeldVoucherTerms } from '../domain/index.ts';
import type { MinimumProgress } from '../domain/values.ts';
import { copy } from './copy.ts';
import type { Dining } from './order-state.ts';

/**
 * The voucher's parts of the order page (Joel's voucher UX, 2026-11-18):
 * the vouchers to pick from, the pop-ups that confirm or ask, and the chip in
 * the top right corner. Every amount is passed in from the domain's values
 * (minimumProgress, afterDiscount); these only say it.
 */

type Say = (word: keyof typeof copy.en, values?: Readonly<Record<string, string | number>>) => string;
type Money = (minor: number) => string;

/** The terms a voucher shows: its benefit, its minimum, and the order types it works for. */
type Terms = Pick<HeldVoucherTerms, 'benefit' | 'minSpendSen' | 'minSpendGrams' | 'foodOnly' | 'orderTypes'>;

function useWords(): { readonly say: Say; readonly money: Money } {
  const say = useCopy(copy);
  const { market } = useBinding();
  return { say, money: (minor) => formatMoney(market, minor) };
}

/** What the voucher takes off, in the kiosk's words: "RM 10.00 off". */
export function benefitWords(say: Say, money: Money, benefit: Terms['benefit']): string {
  switch (benefit.kind) {
    case 'amount off':
      return say('voucherOff', { amount: money(benefit.sen) });
    case 'percent off':
      return say('voucherPercentOff', { percent: benefit.percent });
    case 'free item':
      return say('voucherFreeItem', { item: benefit.item });
    case 'free grams':
      return say('voucherFreeGrams', { grams: benefit.grams });
  }
}

/** The voucher's terms in one line: its minimum, and the one order type it is for. */
function termsWords(say: Say, money: Money, terms: Terms): string {
  const only = onlyFor(terms);
  return [minimumWords(say, money, terms), ...(only === undefined ? [] : [say(only === 'dine in' ? 'voucherDineInOnly' : 'voucherTakeawayOnly')])].join(' · ');
}

/** The voucher's minimum, as a card says it. */
function minimumWords(say: Say, money: Money, terms: Terms): string {
  if (terms.minSpendSen != null) return say(terms.foodOnly ? 'voucherMinFood' : 'voucherMin', { min: money(terms.minSpendSen) });
  if (terms.minSpendGrams != null) return say('voucherMinGrams', { grams: terms.minSpendGrams });
  return say('voucherNoMin');
}

/** The one order type a voucher is for, if it names just one. */
function onlyFor(terms: Terms): Dining | undefined {
  return terms.orderTypes?.length === 1 ? terms.orderTypes[0] : undefined;
}

/** Whether the voucher works for this order type (one with none named works for both). */
export function worksFor(terms: Terms, dining: Dining | undefined): boolean {
  return dining === undefined || terms.orderTypes === undefined || terms.orderTypes.includes(dining);
}

/** "You have N vouchers. Use one today?": each as a card (those for another order type greyed with why), and Not now. */
export function VoucherList({ vouchers, dining, onPick, onNotNow }: { readonly vouchers: readonly HeldVoucherTerms[]; readonly dining: Dining | undefined; readonly onPick: (voucher: HeldVoucherTerms) => void; readonly onNotNow: () => void }) {
  const { say, money } = useWords();
  return (
    <Offer testID="voucher-prompt" title={vouchers.length === 1 ? say('voucherAskOne') : say('voucherAsk', { n: vouchers.length })} noLabel={say('notNow')} onNo={onNotNow}>
      <VoucherCards>
        {vouchers.map((voucher) => {
          const only = onlyFor(voucher);
          return (
            <VoucherCard
              key={voucher.voucherId}
              testID={`voucher-${voucher.voucherId}`}
              title={benefitWords(say, money, voucher.benefit)}
              name={voucher.name}
              terms={termsWords(say, money, voucher)}
              {...(!worksFor(voucher, dining) && { off: say(only === 'takeaway' ? 'voucherForTakeaway' : 'voucherForDineIn') })}
              onPress={() => {
                onPick(voucher);
              }}
            />
          );
        })}
      </VoucherCards>
    </Offer>
  );
}

/** "RM 10.00 off selected. Minimum order RM 30.00, food only. Use it?" Yes or No, in the middle of the screen. */
export function VoucherConfirm({ voucher, onYes, onNo }: { readonly voucher: HeldVoucherTerms; readonly onYes: () => void; readonly onNo: () => void }) {
  const { say, money } = useWords();
  const ask =
    voucher.minSpendSen != null
      ? say(voucher.foodOnly ? 'confirmMinFood' : 'confirmMin', { min: money(voucher.minSpendSen) })
      : voucher.minSpendGrams != null
        ? say('confirmMinGrams', { grams: voucher.minSpendGrams })
        : say('confirmNoMin');
  return (
    <Popup testID="voucher-confirm" title={say('voucherSelected', { benefit: benefitWords(say, money, voucher.benefit) })} onClose={onNo}
      foot={
        <Buttons>
          <KioskButton testID="voucher-no" label={say('no')} onPress={onNo} />
          <KioskButton primary testID="voucher-yes" label={say('yes')} onPress={onYes} />
        </Buttons>
      }
    >
      <Lead>{ask}</Lead>
    </Popup>
  );
}

/** What the order still needs for the minimum, in its unit: "Add RM 9.00 more food to use your voucher.", "Add 150 g more to use your voucher."; none with no minimum or once reached. */
function moreWords(say: Say, money: Money, progress: MinimumProgress): string | undefined {
  const { minimum } = progress;
  if (minimum === null || progress.reached) return undefined;
  if ('grams' in minimum) return say('addMoreGrams', { grams: progress.shortBy });
  return say(progress.foodOnly ? 'addMoreFood' : 'addMoreSpend', { amount: money(progress.shortBy) });
}

/** How far toward the minimum, in its unit: "RM 21.00 of RM 30.00 food". */
function progressWords(say: Say, money: Money, progress: MinimumProgress): string | undefined {
  const { minimum } = progress;
  if (minimum === null) return undefined;
  if ('grams' in minimum) return say('chipProgressGrams', { counted: progress.counted, min: minimum.grams });
  return say(progress.foodOnly ? 'chipProgressFood' : 'chipProgress', { counted: money(progress.counted), min: money(minimum.sen) });
}

/** The meter's share of the minimum reached (0 to 1); null with no minimum. */
function shareOf(progress: MinimumProgress): number | null {
  const { minimum } = progress;
  if (minimum === null) return null;
  const need = 'grams' in minimum ? minimum.grams : minimum.sen;
  return progress.counted / need;
}

/** The chip in the top right corner: what the order still needs for the voucher's minimum, or its saving once reached (and straight away with none). */
export function VoucherTracker({ voucher, progress, arrive, onPress, disabled = false }: { readonly voucher: HeldVoucherTerms; readonly progress: MinimumProgress; readonly arrive: 'fly' | 'still'; readonly onPress: () => void; readonly disabled?: boolean }) {
  const { say, money } = useWords();
  const benefit = benefitWords(say, money, voucher.benefit);
  const unlocked = progress.reached;
  const detail = moreWords(say, money, progress);
  return (
    <VoucherChip
      title={unlocked && progress.minimum !== null ? say('chipUnlocked', { benefit }) : benefit}
      {...(detail !== undefined && { detail })}
      progress={shareOf(progress)}
      unlocked={unlocked}
      arrive={arrive}
      label={say('chipTap')}
      onPress={onPress}
      disabled={disabled}
    />
  );
}

/** Vouchers need the member QR: one quiet line where the chip would be (a member found by a typed phone earns only). */
export function VoucherScanHint() {
  const { say } = useWords();
  return <VoucherHint text={say('scanForVouchers')} />;
}

/** The chip tapped: the voucher's name, terms and progress, and Remove voucher (it goes back to the account). */
export function VoucherDetails({ voucher, progress, onClose, onRemove }: { readonly voucher: HeldVoucherTerms; readonly progress: MinimumProgress; readonly onClose: () => void; readonly onRemove: () => void }) {
  const { say, money } = useWords();
  const share = shareOf(progress);
  const words = progressWords(say, money, progress);
  return (
    <Popup testID="voucher-details" title={voucher.name} onClose={onClose}
      foot={
        <Buttons>
          <KioskButton testID="voucher-remove" label={say('removeVoucher')} onPress={onRemove} />
          <KioskButton primary testID="voucher-close" label={say('close')} onPress={onClose} />
        </Buttons>
      }
    >
      <Lead>{[benefitWords(say, money, voucher.benefit), termsWords(say, money, voucher)].join(' · ')}</Lead>
      {share !== null && <VoucherMeter progress={share} reached={progress.reached} />}
      <Small>{progress.reached ? say('chipOnBill') : (words ?? '')}</Small>
      {voucher.foodOnly && <Small>{say('drinksDontCount')}</Small>}
    </Popup>
  );
}

/** Review tapped before the minimum: how much more, then Add more (first choice) or Pay without voucher (it goes back to the account). */
export function MinimumNotReached({ progress, onKeep, onRemove }: { readonly progress: MinimumProgress; readonly onKeep: () => void; readonly onRemove: () => void }) {
  const { say, money } = useWords();
  return (
    <Popup testID="voucher-minimum" title={say('minNotReached')} onClose={onKeep}
      foot={
        <Buttons stacked>
          <KioskButton primary grow={false} testID="minimum-keep" label={say('addMoreItems')} onPress={onKeep} />
          <KioskButton testID="minimum-remove" label={say('payWithoutVoucher')} onPress={onRemove} />
        </Buttons>
      }
    >
      <Lead>{moreWords(say, money, progress) ?? ''}</Lead>
    </Popup>
  );
}

/** The diner switches dine in or takeaway and the voucher is only for the one they had: stay (first choice) or remove the voucher and switch. */
export function VoucherDining({ voucher, staying, onStay, onRemove }: { readonly voucher: HeldVoucherTerms; readonly staying: Dining; readonly onStay: () => void; readonly onRemove: () => void }) {
  const { say } = useWords();
  return (
    <Popup testID="voucher-dining" title={say(onlyFor(voucher) === 'takeaway' ? 'onlyTakeaway' : 'onlyDineIn')} onClose={onStay}
      foot={
        <Buttons>
          <KioskButton testID="dining-remove" label={say('removeVoucher')} onPress={onRemove} />
          <KioskButton primary testID="dining-stay" label={say(staying === 'dine in' ? 'stayDineIn' : 'stayTakeaway')} onPress={onStay} />
        </Buttons>
      }
    >
      {null}
    </Popup>
  );
}
