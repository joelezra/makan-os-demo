import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { awaitCodeSent, signIn } from './helpers.ts';

/**
 * The pages in English, Simplified Chinese and Bahasa Melayu: `?lang=zh` or
 * `?lang=ms` opens a page in it, the language menu in its header shows the
 * language in force and lists each in its own words, and the choice stays on
 * the device. An English page downloads no Noto Sans SC.
 */

test('the join page opens in Chinese with ?lang=zh, and the language menu switches it back to English', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (request) => {
    if (/noto-sans-sc/i.test(request.url())) fonts.push(request.url());
  });
  const joinUrl = href(routes.join, { groupId: E2E.groupId });
  await page.goto(joinUrl);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  expect(fonts, 'an English page downloads no Noto Sans SC').toEqual([]);

  await page.goto(href(routes.join, { groupId: E2E.groupId }, { lang: 'zh' }));
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('加入 KM 麻辣圈');
  await expect(page).toHaveTitle(/^加入/);
  await expect(page.getByLabel('手机号码')).toBeVisible();
  const menu = page.getByRole('button', { name: '切换语言' });
  await expect(menu).toHaveText('中文');

  await menu.click();
  for (const name of ['English', '中文', 'Bahasa Melayu']) await expect(page.getByRole('menuitem', { name })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('language-menu.png') });
  await page.getByRole('menuitem', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Become a KM Member! 🔥');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).not.toHaveURL(/lang=/);
  await expect(page.getByRole('button', { name: 'Switch language' })).toHaveText('EN');
});

test('the join page opens in Bahasa Melayu with ?lang=ms: every step in Malay, and the member who joins on it is kept as Malay', async ({ page, request }) => {
  const phone = freshPhone();
  const name = `Aina ${randomUUID().slice(0, 6)}`;
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { lang: 'ms', s: 'poster-a' }));
  await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
  await expect(page.getByRole('button', { name: 'Tukar bahasa' })).toHaveText('BM');
  await page.getByLabel('Nombor telefon').fill(phone.typed);
  await page.getByRole('button', { name: 'Hantar kod' }).click();
  const sent = await awaitCodeSent(request, phone.e164);
  await page.getByLabel('Kod 6 digit', { exact: true }).fill(sent.code);
  await page.getByLabel('Nama', { exact: true }).fill(name);
  await page.getByLabel('Perempuan', { exact: true }).check();
  await page.getByLabel('Hari', { exact: true }).selectOption('3');
  await page.getByLabel('Bulan', { exact: true }).selectOption('9');
  await page.getByLabel('Tahun', { exact: true }).selectOption('1996');
  for (const channel of ['Tawaran melalui WhatsApp', 'Tawaran melalui SMS']) await page.getByRole('group', { name: channel }).getByLabel('Tidak', { exact: true }).check();
  await page.screenshot({ path: test.info().outputPath('join-ms.png'), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Sertai', exact: true }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();

  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const members = (await (await page.request.get(`/api/g/${E2E.groupId}/crm/show/members?limit=500`)).json()) as { result: { rows: { language: string | null; identity?: { name: string | null } }[] } };
  expect(members.result.rows.find((row) => row.identity?.name === name)?.language).toBe('ms');
});

test('a staff page opens in Chinese with ?lang=zh, and the top bar menu switches it back to English', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();

  await page.goto(href(routes.members, {}, { lang: 'zh' }));
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hans');
  await expect(page.getByRole('heading', { name: '会员', exact: true })).toBeVisible();
  const menu = page.getByRole('banner').getByRole('button', { name: '切换语言' });
  await expect(menu).toHaveText('中文');

  await menu.click();
  await page.getByRole('menuitem', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  // The choice is the device's: a link with ?lang=zh opens in English after it.
  await page.goto(href(routes.members, {}, { lang: 'zh' }));
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
});
