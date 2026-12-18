import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../../organisation/domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const send = async (as: Page, feature: string, op: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${feature}/${op}`, { data })).json()) as Answer).result;

test("the owner sees each outlet's kiosk idle times on Order settings, 45 s then 20 s until set, and sets 30 s then 10 s", async ({ page }) => {
  const out = join(test.info().project.outputDir, 'shots', 'bill-and-receipt');
  let taken = 0;
  const shoot = async (step: string) => {
    taken += 1;
    await page.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage: true });
  };

  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  const brand = await send(page, ORGANISATION.feature, ORGANISATION.setBrand, { name: 'KampongMala' });
  const name = `Outlet ${randomUUID().slice(0, 6)}`;
  await send(page, ORGANISATION.feature, ORGANISATION.setOutlet, { brandId: String(brand.events?.[0]?.payload['brandId']), name, reportingHour: 4 });

  await openFromMenu(page, 'Order settings');
  const row = page.getByTestId('order-setting').filter({ hasText: name });
  await expect(row.getByRole('cell')).toHaveText([name, '200 g', 'Not allowed', '45 s, then 20 s']);
  await shoot('order-settings-idle-times-default');

  await page.getByLabel('Outlet', { exact: true }).selectOption({ label: name });
  await page.getByLabel('Ask to continue after (seconds)').fill('30');
  await page.getByLabel('Countdown before the order ends (seconds)').fill('10');
  await shoot('idle-times-typed');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByRole('cell')).toHaveText([name, '200 g', 'Not allowed', '30 s, then 10 s']);
  await shoot('idle-times-saved');
});
