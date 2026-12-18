import type { Page } from '@playwright/test';
import { expect, test } from '@makan/command-center/e2e/station';

const NO_LONGER_VALID = { en: 'This voucher is no longer valid.', zh: '此优惠券已失效。', ms: 'Baucar ini tidak lagi sah.' } as const;

async function holdingTheCashVoucher(page: Page, language: keyof typeof NO_LONGER_VALID): Promise<void> {
  await page.getByTestId(`language-${language}`).click();
  await page.getByTestId('start').click();
  await page.getByTestId('dining-dine-in').click();
  await page.getByText('Scan member QR', { exact: true }).click();
  await page.locator('[data-testid^="voucher-0"]').filter({ hasText: 'RM10 Cash Voucher' }).click();
  await page.getByTestId('voucher-yes').click();
  await expect(page.getByTestId('voucher-chip')).toBeVisible();
}

async function addABowlOf486Grams(page: Page): Promise<void> {
  await page.locator('[data-testid^="base-"]').first().click();
  await page.locator('[data-testid^="spice-"]').first().click();
  await page.getByText('Bowl 486 g', { exact: true }).click();
  await page.getByTestId('bowl-add').click();
  if (await page.getByTestId('drink-offer').isVisible()) await page.getByTestId('offer-no').click();
}

test.describe("the demo kiosk u1, a member's voucher the owner revokes while it is on the order: the demo panel's Revoked answers as CRM does, ending the hold and refusing the hold sent again (fnb-pos kiosk-vouchers.md :413, :654)", () => {
  test.beforeEach(async ({ page, stationWeb }) => {
    await stationWeb.open(page, 'u1', 'start');
  });

  for (const language of ['en', 'zh', 'ms'] as const) {
    test(`${language}: revoked while the diner orders, the next change to the order drops the voucher and says it is no longer valid`, async ({ page }, info) => {
      await holdingTheCashVoucher(page, language);
      await page.getByTestId('demo-revoked').click();
      await addABowlOf486Grams(page);
      await expect(page.getByTestId('toast')).toHaveText(NO_LONGER_VALID[language]);
      await expect(page.getByTestId('voucher-chip')).toHaveCount(0);
      await info.attach(`revoked while ordering, ${language}`, { body: await page.screenshot(), contentType: 'image/png' });
    });
  }

  test('revoked by checkout: Continue drops the voucher, the bill says it is no longer valid, and the order goes on at full price', async ({ page }, info) => {
    await holdingTheCashVoucher(page, 'en');
    await addABowlOf486Grams(page);
    await page.getByTestId('demo-revoked').click();
    await page.getByTestId('review').click();
    await page.getByTestId('continue').click();
    await expect(page.getByTestId('bill-sheet')).toContainText(NO_LONGER_VALID.en);
    await expect(page.getByTestId('bill-discount')).toHaveCount(0);
    await info.attach('revoked by checkout, en', { body: await page.screenshot(), contentType: 'image/png' });
  });
});
