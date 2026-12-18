import { expect, test } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';

/**
 * A manager goes from Kitchen tab to Kitchen tab and only the page changes:
 * the tabs stay where they are, and the page is as wide on every tab, so the
 * "no outlet yet" box of a group with no outlet is the page's whole width on
 * each of them. The other group has no outlet.
 */
test('every kitchen tab draws the same frame, with the no-outlet box at its full width', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.otherGroup.staff.email);
  await page.getByLabel('Password').fill(E2E.otherGroup.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  await page.goto(href(routes.orders, {}));
  const tabs = page.getByRole('navigation', { name: 'Kitchen pages' });
  const box = page.getByRole('status').filter({ hasText: 'This group has no outlet yet.' });
  const seen: { tab: string; tabs: { x: number; y: number; width: number }; box: { x: number; width: number }; content: { x: number; width: number } }[] = [];
  for (const [tab, title] of [
    ['Orders', 'Kitchen orders'],
    ['Pressure', 'Kitchen pressure'],
    ['Settings', 'Kitchen settings'],
    ['Departments', 'Kitchen departments'],
    ['Items', 'Item cooking'],
    ['Screens', 'Kitchen screens'],
  ] as const) {
    await tabs.getByRole('button', { name: tab, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(tabs.getByRole('button', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(box).toBeVisible();
    const strip = await tabs.boundingBox();
    const shown = await box.boundingBox();
    const content = await page.locator('main').evaluate((main) => {
      const style = getComputedStyle(main);
      const left = main.getBoundingClientRect().left + parseFloat(style.paddingLeft);
      return { x: left, width: main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
    });
    if (strip === null || shown === null) throw new Error(`the ${tab} tab draws no tabs or no box`);
    seen.push({ tab, tabs: { x: strip.x, y: strip.y, width: strip.width }, box: { x: shown.x, width: shown.width }, content });
  }

  for (const { tab, box: shown, content } of seen) expect({ tab, x: Math.round(shown.x), width: Math.round(shown.width) }).toEqual({ tab, x: Math.round(content.x), width: Math.round(content.width) });
  const first = seen[0];
  if (first === undefined) throw new Error('no tab seen');
  for (const { tab, tabs: strip, box: shown } of seen) {
    expect({ tab, tabs: strip, width: shown.width }).toEqual({ tab, tabs: first.tabs, width: first.box.width });
  }
});
