import { expect, test } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { CODE, awaitCodeSent, signIn } from './helpers.ts';

/**
 * The PDPA privacy notice: the join page sums it up in general terms beside the
 * questions it covers (where the data is kept is left to the full notice) and
 * links to the full notice, which opens in a new tab so the form
 * keeps what was typed. The full notice is a public page of its own, in
 * English, Chinese and Malay, that a member can open again at any time.
 */

const SECTIONS = {
  en: ['What we collect', 'Why we use it', 'Who we share it with', 'How long we keep it', 'Your choices and rights', 'How to reach us'],
  zh: ['我们收集什么', '我们为什么使用', '我们与谁分享', '我们保存多久', '你的选择和权利', '如何联系我们'],
  ms: ['Apa yang kami kumpul', 'Mengapa kami menggunakannya', 'Dengan siapa kami berkongsi', 'Berapa lama kami menyimpannya', 'Pilihan dan hak anda', 'Cara menghubungi kami'],
} as const;

/** The words of a draft line ("Draft from ..., not final. Version ngj-draft-..."), in each language: no customer sees one. The notice's own "the version you agreed to" stays. */
const DRAFT = {
  en: /draft|not final/i,
  zh: /草稿|非最终|draft/i,
  ms: /draf|belum muktamad/i,
} as const;

/** A bracketed placeholder ("[postal address]"): a draft's gap no member may read. */
const PLACEHOLDER = /\[[^\]]*\]/;

/** The registration of the group the notice names (organisation `name group`): Kampong Mala's own. */
const REGISTRATION = { legalName: 'Kampong Mala Sdn. Bhd.', number: '202601029261', address: 'Unit #C.89.0, The Exchange TRX, Persiaran TRX, Tun Razak Exchange, 55188 Kuala Lumpur, Wilayah Persekutuan Kuala Lumpur' };

test('the join page sums up the privacy notice in general terms, the details left to the full notice, and opens the full notice in a new tab, the form untouched', async ({ page, request }) => {
  const phone = freshPhone();
  await page.goto(href(routes.join, { groupId: E2E.groupId }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(CODE).fill((await awaitCodeSent(request, phone.e164)).code);
  await page.getByLabel('Name', { exact: true }).fill('Aina');

  const notice = page.getByRole('region', { name: 'Privacy notice' });
  await expect(notice.getByText(/collects the details you give us, such as your mobile number, name and birthday\./)).toBeVisible();
  await expect(notice.getByText('We keep your data secure and only share it with our service providers.')).toBeVisible();
  await expect(notice.getByText(/see, correct or delete/)).toBeVisible();
  await expect(notice, 'the short notice leaves where the data sits to the full notice').not.toContainText('Singapore');
  await expect(notice, 'a customer is shown no draft line or notice version').not.toContainText(DRAFT.en);
  const link = notice.getByRole('link', { name: 'Read the full privacy notice' });
  await expect(link).toHaveAttribute('target', '_blank');
  await page.screenshot({ path: test.info().outputPath('join-notice.png'), fullPage: true });

  const [full] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(full.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
  for (const name of SECTIONS.en) await expect(full.getByRole('heading', { name })).toBeVisible();
  await expect(full.getByText(/3 years/)).toBeVisible();
  await expect(full.getByText(/Google Cloud, which hosts it in Singapore/)).toBeVisible();
  await expect(full.locator('body'), 'a customer is shown no draft line or notice version').not.toContainText(DRAFT.en);
  await expect(full.locator('body'), 'a group with no registration reads whole, no placeholder').not.toContainText(PLACEHOLDER);
  const overflow = await full.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'the notice scrolls sideways').toBeLessThanOrEqual(0);
  await full.screenshot({ path: test.info().outputPath('privacy-en.png'), fullPage: true });

  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Aina');
});

for (const [lang, title] of [
  ['zh', '隐私声明'],
  ['ms', 'Notis privasi'],
] as const) {
  test(`the full privacy notice opens in ${lang} with ?lang=${lang}, every section in it`, async ({ page }) => {
    await page.goto(href(routes.privacy, { groupId: E2E.groupId }, { lang }));
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    for (const name of SECTIONS[lang]) await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.locator('body'), 'a customer is shown no draft line or notice version').not.toContainText(DRAFT[lang]);
    await expect(page.locator('body'), 'a group with no registration reads whole, no placeholder').not.toContainText(PLACEHOLDER);
    await page.screenshot({ path: test.info().outputPath(`privacy-${lang}.png`), fullPage: true });
  });
}

test("the full notice names the group's registered company, its number and its postal address in every language, and no placeholder", async ({ page }) => {
  const { groupId, email } = E2E.registeredGroup;
  await signIn(page, E2E.staff.password, email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const named = await page.request.post(`/api/g/${groupId}/${ORGANISATION.feature}/${ORGANISATION.nameGroup}`, { data: { name: 'Kampong Mala', registration: REGISTRATION } });
  expect(named.ok()).toBe(true);

  for (const lang of ['en', 'zh', 'ms'] as const) {
    await page.goto(href(routes.privacy, { groupId }, { lang }));
    await expect(page.getByRole('heading', { name: SECTIONS[lang][5] })).toBeVisible();
    const body = page.locator('body');
    await expect(body).toContainText(REGISTRATION.legalName);
    await expect(body).toContainText(REGISTRATION.number);
    await expect(page.getByText(REGISTRATION.address, { exact: true })).toBeVisible();
    await expect(body, 'no bracketed placeholder').not.toContainText(PLACEHOLDER);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'the notice scrolls sideways').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`privacy-registered-${lang}.png`), fullPage: true });
  }
});

test("the join page's link carries the page's language to the full notice", async ({ page, request }) => {
  const phone = freshPhone();
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { lang: 'zh' }));
  await page.getByLabel('手机号码').fill(phone.typed);
  await page.getByRole('button', { name: '发送验证码' }).click();
  await page.getByLabel('6 位数验证码', { exact: true }).fill((await awaitCodeSent(request, phone.e164)).code);
  const link = page.getByRole('region', { name: '隐私声明' }).getByRole('link', { name: '阅读完整的隐私声明' });
  await expect(link).toHaveAttribute('href', href(routes.privacy, { groupId: E2E.groupId }, { lang: 'zh' }));
});
