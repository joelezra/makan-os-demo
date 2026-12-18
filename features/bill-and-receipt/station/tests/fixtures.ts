import type { RenderedKiosk } from '@makan/station/testing';

/** Review as a diner does now: the bowl on the scale is added first (Add to order in its sheet, the drink offer turned down), then the bill opens. */
export async function reviewOrder(shown: RenderedKiosk): Promise<void> {
  if (shown.has('bowl-sheet')) await shown.press('bowl-add');
  if (shown.has('drink-offer')) await shown.press('offer-no');
  await shown.press('review');
}
