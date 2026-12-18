import { expect } from '@playwright/test';
import { freshPhone } from '@makan/command-center/e2e';
import { devTest as test } from '@makan/command-center/e2e/dev';
import type { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile } from './helpers.ts';

/**
 * `pnpm dev`'s banner, as a person reads it: open the join page it prints,
 * ask for a code, and type the one-time code the banner prints (the
 * emulator's own line), not a copy. A banner whose code the emulator does
 * not send fails here.
 */
const JOIN: keyof typeof routes = 'join';

test('pnpm dev: join on the printed page with the printed one-time code, and hold a member QR', async ({ page, dev, playwright }) => {
  const join = dev.publicPages.find((p) => p.id === JOIN);
  const code = dev.lines.map((line) => /^One-time code:\s+(\S+)/.exec(line)?.[1]).find((found) => found !== undefined);
  expect(join, 'the banner prints the join page').toBeDefined();
  expect(code, 'the banner prints the one-time code').toBeDefined();
  const phone = freshPhone();

  await page.goto(join?.url ?? '');
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  // Wait for the "SMS" as a person would; the code typed is the banner's.
  const server = await playwright.request.newContext({ baseURL: new URL(join?.url ?? '').origin });
  await awaitCodeSent(server, phone.e164);
  await server.dispose();
  await page.getByLabel(CODE).fill(code ?? '');
  await fillProfile(page);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await expect(page.getByTestId('member-qr')).toBeVisible();
});
