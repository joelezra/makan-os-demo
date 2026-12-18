import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { devTest as test } from './dev-process.ts';

interface Catalog { readonly journeys: readonly { readonly id: string; readonly recipes: readonly { readonly steps: readonly { readonly screen?: string; readonly one?: string }[] }[] }[] }

/** A journey whose first recipe shows a command-center page (a station screen has no page to photograph), read from the generated catalogs. */
function journeyWithScreen(): string {
  const features = new URL('../../../features/', import.meta.url);
  const journeys = readdirSync(features)
    .map((name) => new URL(`${name}/SHOWROOM.gen.json`, features))
    .filter((file) => existsSync(file))
    .flatMap((file) => (JSON.parse(readFileSync(file, 'utf8')) as Catalog).journeys);
  const found = journeys.find((journey) => journey.recipes[0]?.steps.some((step) => step.screen !== undefined && step.one !== undefined));
  if (found === undefined) throw new Error('no journey shows a page');
  return found.id;
}

test("pnpm dev: the showroom its banner prints opens for the manager, signed in on the page, and lists every feature's journeys", async ({ page, dev }) => {
  expect(dev.showroom).toBeDefined();
  await page.goto(dev.showroom ?? '');
  await page.getByLabel('Email').fill(dev.signIn.email);
  await page.getByLabel('Password').fill(dev.signIn.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/^\d+ of \d+ journeys proven$/)).toBeVisible();
  await expect(page.locator('.showroom-feature-name').first()).toBeVisible();
  await expect(page.locator('.showroom-journey').first()).toBeVisible();
});

test("pnpm dev: the manager runs a journey in the showroom, sees each step and the real screen, and the same settings give the same result", async ({ page, dev }) => {
  test.setTimeout(330_000);
  await page.goto(dev.showroom ?? '');
  await page.getByLabel('Email').fill(dev.signIn.email);
  await page.getByLabel('Password').fill(dev.signIn.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator(`[id="${journeyWithScreen()}"]`).getByRole('link', { name: 'See it run' }).click();
  await page.getByRole('button', { name: 'Run it' }).click();
  await expect(page.getByText('The promise held.')).toBeVisible({ timeout: 150_000 });
  await expect(page.locator('.showroom-step.is-held').first()).toBeVisible();
  await expect(page.locator('.showroom-step.is-failed')).toHaveCount(0);
  const shown = page.locator('.showroom-step', { hasText: /\d+ [a-z ]+ shown/ });
  expect(await shown.count()).toBeGreaterThan(0);
  for (const step of await shown.all()) {
    await expect(step.locator('.showroom-shot img')).toHaveCount(1);
    await expect.poll(() => step.locator('.showroom-shot img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  }
  await page.getByRole('button', { name: 'Run again' }).click();
  await expect(page.getByText(/^The promise held\. Same result as the run .* with these settings\.$/)).toBeVisible({ timeout: 150_000 });
});

test('pnpm dev: the showroom shows an outlet manager nothing but who may open it', async ({ page, dev }) => {
  await page.goto(dev.showroom ?? '');
  await page.getByLabel('Email').fill(dev.outletManager.email);
  await page.getByLabel('Password').fill(dev.outletManager.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Only an owner can open the showroom. Sign in as the owner.')).toBeVisible();
  await expect(page.locator('.showroom-journey')).toHaveCount(0);
});
