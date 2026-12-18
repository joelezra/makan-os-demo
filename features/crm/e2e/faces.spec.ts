import { expect, test } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile } from './helpers.ts';

/** What a sign-up asks the cloud for: the group's face (name, brands, market) is read once, not again by the member page the join lands on. */
test("the join page and the member page it lands on read the group's name, brands and market once between them", async ({ page, request }) => {
  const faceReads: string[] = [];
  const projections = [ORGANISATION.groupName, ORGANISATION.brands, ORGANISATION.market];
  page.on('request', (sent) => {
    const path = new URL(sent.url()).pathname;
    const read = projections.find((projection) => path.endsWith(`/${ORGANISATION.feature}/show/${projection}`));
    if (read !== undefined) faceReads.push(read);
  });
  const phone = freshPhone();
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your phone' })).toBeVisible();
  const sent = await awaitCodeSent(request, phone.e164);
  await page.getByLabel(CODE).fill(sent.code);
  await fillProfile(page, 'Faridah', { whatsapp: 'No' });
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(faceReads.toSorted()).toEqual(projections.toSorted());
});
