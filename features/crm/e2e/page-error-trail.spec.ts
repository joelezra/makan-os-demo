import { expect, test, type Request } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { awaitCodeSent } from './helpers.ts';

/**
 * A page error report's trail (command-center kit/client-errors.ts) never
 * carries what a person chose: the join page's gender chips are
 * radios inside their labels, so a tap on one is recorded as the kind of
 * control only, in every language, never its label, test id or value.
 */
const LANGUAGES = [
  { lang: 'en', phone: 'Phone number', send: 'Send code', code: '6-digit code', chosen: ['Female'] },
  { lang: 'ms', phone: 'Nombor telefon', send: 'Hantar kod', code: 'Kod 6 digit', chosen: ['Perempuan'] },
  { lang: 'zh', phone: '手机号码', send: '发送验证码', code: '6 位数验证码', chosen: ['女'] },
] as const;

for (const { lang, phone: phoneLabel, send, code, chosen } of LANGUAGES) {
  test(`tapping a gender chip on /join puts no chosen value in the trail: ${lang}`, async ({ page, request }) => {
    const sent: Request[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === '/api/client-errors') sent.push(r);
    });
    const phone = freshPhone();
    await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a', ...(lang === 'en' ? {} : { lang }) }));
    await page.getByLabel(phoneLabel, { exact: true }).fill(phone.typed);
    await page.getByRole('button', { name: send }).click();
    await page.getByLabel(code, { exact: true }).fill((await awaitCodeSent(request, phone.e164)).code);
    for (const label of chosen) {
      // A finger lands on the chip's words, inside the label; the browser then taps the radio.
      await page.getByText(label, { exact: true }).dispatchEvent('click');
      await expect(page.getByLabel(label, { exact: true })).toBeChecked();
    }

    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/client-errors');
    await page.evaluate(() => {
      void Promise.reject(new Error('a page error after choosing'));
    });
    expect((await answered).status()).toBe(204);
    const [report] = sent;
    if (report === undefined) throw new Error('no report sent');
    const taps = (report.postDataJSON() as { trail: { kind: string; target?: string }[] }).trail.filter((step) => step.kind === 'tap');
    expect(taps.filter((step) => step.target === 'radio')).toHaveLength(chosen.length);
    const body = report.postData() ?? '';
    for (const label of chosen) expect(body, label).not.toContain(label);
    for (const value of ['female', 'gender']) expect(body.toLowerCase(), value).not.toContain(value);
  });
}
