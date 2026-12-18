import { onClock, recipe } from '@makan/cli/kit';
import { bowlOptionsMenuFiles, bowlOptionsMenuSteps, noSpiceBaseFiles, noSpiceBaseStep, sampleItemFiles, sampleMenuSteps } from '../../menu-catalogue/checks/index.ts';
import { demoShopSteps } from '../../organisation/checks/index.ts';
import { at, payByCard, tenderFiles } from './tender-recipes.ts';

const picks = (choices: readonly (readonly [string, string, number])[]) => JSON.stringify({ choices: choices.map(([optionGroupId, optionId, count]) => ({ optionGroupId, optionId, count })) });

const bowlOptionsFiles = {
  ...bowlOptionsMenuFiles,
  'egg.json': picks([['{addOnsId}', '{eggId}', 1]]),
  'three-eggs.json': picks([['{addOnsId}', '{eggId}', 3]]),
  'eggs-cheese-and-fried.json': picks([
    ['{addOnsId}', '{eggId}', 2],
    ['{addOnsId}', '{cheeseId}', 1],
    ['{lotusId}', '{friedId}', 1],
  ]),
  'two-eggs-and-fried.json': picks([
    ['{addOnsId}', '{eggId}', 2],
    ['{lotusId}', '{friedId}', 1],
  ]),
};

export const bowlOptions = recipe('a diner picks the options of the soup on the kiosk; each paid one is its own line under the bowl, a free one has no amount, and a new soup clears them', {
  journey: 'bill-and-receipt.bowl-options',
  intent:
    'At KM Test, kiosk u1, Signature mala offers Add-ons (scrambled egg, cheese, RM3.00 each, two of each at most, both allowed) and Lotus root (boiled or fried, free). Options before a soup are refused. Three eggs are refused (two of each at most). Two eggs, a cheese and fried lotus root are taken, and the 486 g bowl is added at RM34.02 with the eggs (RM6.00) and the cheese (RM3.00) each its own line and Fried listed with no amount: RM43.02. On the next bowl the diner picks egg, then changes to collagen soup, which offers no options: the egg goes, egg is refused for it, and the 380 g bowl is added at RM26.60 with none.',
  files: { ...sampleItemFiles, ...noSpiceBaseFiles, ...bowlOptionsFiles },
  steps: [
    ...sampleMenuSteps,
    ...noSpiceBaseStep,
    ...bowlOptionsMenuSteps,
    { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', events: ['draft started'], capture: { draftId: 'events.0.payload.draftId' } },
    { line: 'bill-and-receipt pick-options --draft-id {draftId} --from egg.json --station u1', expect: { refused: 'no base picked' } },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted', events: ['spice picked'] },
    { line: 'bill-and-receipt pick-options --draft-id {draftId} --from three-eggs.json --station u1', expect: { refused: 'choice not allowed' } },
    { line: 'bill-and-receipt pick-options --draft-id {draftId} --from eggs-cheese-and-fried.json --station u1', expect: 'accepted', events: ['options picked'] },
    { line: 'seam scale feed 486' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    {
      line: 'bill-and-receipt show drafts --station u1',
      expect: 'rows',
      row: {
        status: 'open',
        bowls: [
          {
            netGrams: 486,
            menuAmount: 3402,
            choices: [
              { name: 'Scrambled egg', price: 300, count: 2 },
              { name: 'Cheese', price: 300, count: 1 },
              { name: 'Fried', price: 0, count: 1 },
            ],
          },
        ],
        subtotal: 4302,
      },
    },
    { line: 'seam scale feed 0' },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-options --draft-id {draftId} --from egg.json --station u1', expect: 'accepted', events: ['options picked'] },
    { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {collagenId} --station u1', expect: 'accepted', events: ['base picked'] },
    { line: 'bill-and-receipt pick-options --draft-id {draftId} --from egg.json --station u1', expect: { refused: 'choice not allowed' } },
    { line: 'seam scale feed 380' },
    { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
    { line: 'bill-and-receipt show drafts --station u1', expect: 'rows', row: { status: 'open', bowls: [{ netGrams: 486, menuAmount: 3402 }, { spice: null, netGrams: 380, menuAmount: 2660, choices: [] }], subtotal: 6962 } },
  ],
});

/** Buzzer 12, clip 31, dine in, as bill A: the order the kitchen and receipt recipes pay. */
export const paidOptionsOrderFiles = { ...tenderFiles, ...bowlOptionsFiles };

/** Kiosk u1 at 12:05: 486 g of Signature mala with Medium, two scrambled eggs and fried lotus root, and an iced lemon tea, RM43.52, paid by card. */
export const paidOptionsOrderSteps = onClock(at('12:05:00'), [
  ...demoShopSteps(at('09:00:00')),
  ...sampleMenuSteps,
  ...bowlOptionsMenuSteps,
  { line: 'bill-and-receipt start-draft --station u1', expect: 'accepted', capture: { draftId: 'events.0.payload.draftId' } },
  { line: 'bill-and-receipt pick-base --draft-id {draftId} --item-id {baseId} --station u1', expect: 'accepted' },
  { line: 'bill-and-receipt pick-spice --draft-id {draftId} --item-id {spiceId} --station u1', expect: 'accepted' },
  { line: 'bill-and-receipt pick-options --draft-id {draftId} --from two-eggs-and-fried.json --station u1', expect: 'accepted', events: ['options picked'] },
  { line: 'bill-and-receipt set-item-count --draft-id {draftId} --item-id {teaId} --count 1 --station u1', expect: 'accepted' },
  { line: 'seam scale feed 486' },
  { line: 'bill-and-receipt weigh-bowl --draft-id {draftId} --station u1', expect: 'accepted', events: ['bowl added'] },
  { line: 'bill-and-receipt review-order --draft-id {draftId} --station u1', expect: 'accepted', events: ['order reviewed'] },
  { line: 'seam card-terminal arm approve' },
  payByCard,
]);

export const bowlOptionsReceipt = recipe('the receipt lists a bowl’s paid option as its own line with its count and price under the bowl', {
  journey: 'bill-and-receipt.bowl-options',
  intent: 'At KM Test, kiosk u1: Signature mala 486 g (RM34.02, RM3.50/50g) with two scrambled eggs (RM3.00 each) and fried lotus root (free), and an iced lemon tea (RM3.50), paid by card: RM43.52, rounded to RM43.50. The first receipt prints the eggs as their own line under the bowl, Scrambled egg x2 at RM6.00; the free lotus root costs nothing, so the bill and the receipt hold no line for it (the kitchen ticket shows it).',
  files: paidOptionsOrderFiles,
  steps: onClock(at('12:05:00'), [
    ...paidOptionsOrderSteps,
    { line: 'bill-and-receipt show issued-receipts --station u1', expect: 'rows', row: { receiptNumber: 'A-20261118-0001', printed: true }, capture: { issuedId: 'rows.0.billIssuedEventId' } },
    {
      line: 'seam printer inbox --key {issuedId}',
      printed: {
        kind: 'receipt',
        lines: [
          { kind: 'pair', left: 'Signature mala', right: 'RM34.02' },
          { kind: 'text', text: '486 g at RM3.50/50g' },
          { kind: 'pair', left: 'Scrambled egg x2', right: 'RM6.00' },
          { kind: 'pair', left: 'Subtotal', right: 'RM43.52' },
          { kind: 'pair', left: 'Total', right: 'RM43.50' },
        ],
      },
    },
  ]),
});
