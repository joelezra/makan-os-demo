import { expect, fitProblems, hideDemoPanel, test } from '@makan/command-center/e2e/station';
import { KDS_SCREENS } from '../domain/values.ts';

/**
 * The kitchen display fits every screen a shop may hang it on (KDS_SCREENS:
 * a 7" tablet to a 1440p TV, and a tablet on its side), on the whole order
 * board (kds-1) and a team's screen (kds-2, the soup team): no sideways
 * scroll, no text cut at an order column's edge, every control at least 48
 * px, each order column's first item whole, and a team's cards running to
 * the foot of their area with More below over it while more wait, an order
 * column's More below at its foot, and the screen's name never cut. Seven paid orders from the
 * demo kiosk fill it, more than the widest board shows.
 */
const ORDERS = ['Dine in: two soups and a tea', 'Takeaway: Mala Stir-Fry', 'Dine in: Cameron soup, two green teas', 'Takeaway: Mala Soup and a cheese tea', 'Dine in: family of three, with snacks', 'Dine in: two soups and a tea', 'Dine in: Cameron soup, two green teas'];

for (const station of ['kds-1', 'kds-2'] as const) {
  test(`the ${station === 'kds-1' ? 'whole order board' : "soup team's screen"} fits every kitchen screen`, async ({ page, stationWeb }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await stationWeb.open(page, station, 'kds-screen');
    for (const order of ORDERS) {
      await page.getByText(order, { exact: true }).click();
    }
    await expect(page.getByTestId('kds-waiting')).toHaveText(/7/);
    await hideDemoPanel(page);
    for (const screen of KDS_SCREENS) {
      await test.step(`${screen.name}, ${String(screen.width)}x${String(screen.height)}`, async () => {
        await page.setViewportSize({ width: screen.width, height: screen.height });
        // The board measures itself after a resize; the item fold settles a frame later.
        await expect(page.getByTestId('kds-screen')).toHaveJSProperty('offsetWidth', screen.width);
        await page.waitForTimeout(500);
        await info.attach(`${station} ${String(screen.width)}x${String(screen.height)}`, { body: await page.screenshot(), contentType: 'image/png' });
        expect.soft(await fitProblems(page, { root: 'kds-screen', clip: '^ticket-\\d+$', whole: { item: '[data-testid^="item-"]', foot: ['-more', '-cant'] }, oneLine: ['kds-title', 'kds-waiting', 'kds-clock'], uncut: ['kds-title'], footed: '^ticket-\\d+-more$', ...(station === 'kds-2' && { filled: { item: '^card-\\d+-(bowl|drink)-\\d+$', box: 'kds-team-area', scroller: 'kds-team', more: 'kds-team-more' } }) }), screen.name).toEqual([]);
      });
    }
  });
}
