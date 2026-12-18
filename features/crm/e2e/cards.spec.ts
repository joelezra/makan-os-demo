import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { freshPhone, journey, openFromMenu } from '@makan/command-center/e2e';
import { joinThrough, passOf, redeemAtCounter, scanned, signIn } from './helpers.ts';

/**
 * The hoarding cards, as the owner makes them on the campaigns page: four
 * rewards, five cards each in four labelled ranges, the file for the printer
 * and the QR sheet. A new person and a member each scan a card on their own
 * phone; a used card is refused; a lost card is voided; the print run counts
 * per range.
 */

test('the owner makes a print run of 20 cards in four ranges, exports it for the printer, a new person and a member each claim a card, a used card is refused, a lost one is voided, and the print run counts claimed, used and voided per range and reward', journey('crm.print-run', 'crm.claim-card', 'crm.card-results'), async ({ page, browser, request }) => {
  const name = `Hoarding ${randomUUID().slice(0, 6)}`;
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Campaigns');
  await page.getByRole('button', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('radio', { name: 'Printed cards' }).check();
  const rewards = [
    ['Free grams', 'Grams given free', '100', 'Mala'],
    ['Free grams', 'Grams given free', '150', 'Tomato'],
    ['Free item', 'Item given free', 'Water', 'Herbal'],
    ['Free item', 'Item given free', 'Fried item', 'Spicy'],
  ] as const;
  for (const [at, [kind, field, value, label]] of rewards.entries()) {
    if (at > 0) await page.getByRole('button', { name: 'Add another voucher' }).click();
    const reward = page.getByTestId('reward').nth(at);
    await reward.getByRole('radio', { name: kind }).check();
    await reward.getByRole('textbox', { name: field }).fill(value);
    await reward.getByRole('textbox', { name: 'Cards' }).fill('5');
    await reward.getByRole('textbox', { name: /^Label/ }).fill(label);
  }
  await expect(page.getByRole('radio', { name: 'One at random, by weight' })).toHaveCount(0);
  await page.getByRole('textbox', { name: /^Starts with/ }).fill('km-trx-');
  await expect(page.getByRole('textbox', { name: /^Starts with/ })).toHaveValue('KM-TRX-');
  await expect(page.getByText('20 cards, KM-TRX-0001 to KM-TRX-0020')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Dine in', exact: true }).check();
  await page.getByRole('button', { name: 'Make the cards' }).click();

  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  const run = page.getByTestId('print-run');
  await expect(run.getByRole('heading', { name: 'KM-TRX-0001 to KM-TRX-0020' })).toBeVisible();
  await expect(run.getByTestId('card-range')).toHaveText([/Mala.*KM-TRX-0001 to KM-TRX-0005.*100.*0.*0.*0/, /Tomato.*KM-TRX-0006 to KM-TRX-0010/, /Herbal.*Water/, /Spicy.*KM-TRX-0016 to KM-TRX-0020.*Fried item/]);

  // Exported from this test's localhost, the printed codes would open a page no phone reaches: the view says so.
  await expect(run.getByRole('status').filter({ hasText: /^The cards' QR codes would open localhost:\d+, which customers' phones cannot reach\./ })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), run.getByRole('button', { name: 'Download for the printer' }).click()]);
  expect(file.suggestedFilename()).toBe('KM-TRX-cards.csv');
  const lines = (await readFile(await file.path(), 'utf8')).trim().split('\n');
  expect(lines[0]).toBe('serial,code,link,voucher,label');
  expect(lines).toHaveLength(21);
  const linkOf = (serial: string) => lines.find((line) => line.startsWith(`${serial},`))?.split(',')[2] ?? '';
  expect(lines[1]).toMatch(/^KM-TRX-0001,[0-9A-HJKMNP-TV-Z]{10},http.*\/join\/.*\?s=km-trx&b=.*&c=.*&utm_source=km-trx&utm_medium=print&utm_campaign=km-trx,100 g free,Mala$/);

  await run.getByRole('button', { name: 'Print QR sheet' }).click();
  await page.emulateMedia({ media: 'print' });
  const sheet = page.getByTestId('card-sheet');
  await expect(sheet.getByTestId('card-qr')).toHaveCount(20);
  expect(await scanned(sheet.getByTestId('card-qr').first())).toBe(linkOf('KM-TRX-0001'));
  await page.emulateMedia({ media: 'screen' });

  // A new person scans Mala card 1 with their phone camera.
  const stranger = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const phone = freshPhone();
  await joinThrough(stranger, request, Object.fromEntries(new URL(linkOf('KM-TRX-0001')).searchParams), phone.typed, phone.e164);
  await expect(stranger.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await expect(stranger.getByTestId('voucher').filter({ hasText: name })).toContainText('100');

  // A member, signed in on their phone, scans Tomato card 6, then the used Mala card 1.
  const member = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const theirs = freshPhone();
  await joinThrough(member, request, { s: `poster-${randomUUID().slice(0, 6)}` }, theirs.typed, theirs.e164);
  await expect(member.getByRole('status').filter({ hasText: /^Welcome(, you're a member| to .+ members)$/ })).toBeVisible();
  await member.goto(linkOf('KM-TRX-0006'));
  await expect(member.getByText('The voucher from the QR you scanned is now yours.')).toBeVisible();
  await expect(member.getByTestId('voucher').filter({ hasText: name })).toContainText('150');
  await member.goto(linkOf('KM-TRX-0001'));
  await expect(member.getByText('This card was already used.')).toBeVisible();
  await expect(member.getByTestId('voucher').filter({ hasText: name })).toHaveCount(1);
  // The member uses the Tomato card's voucher at the counter.
  await redeemAtCounter(browser, (await passOf(member)) ?? '', name);

  // Spicy card 20 was lost: the owner voids it, and a scan of it is refused.
  await page.reload();
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Cards and results' }).click();
  await run.getByRole('button', { name: 'Void lost cards' }).click();
  await run.getByRole('textbox', { name: 'From card' }).fill('KM-TRX-0020');
  await run.getByRole('button', { name: 'Void 1 card' }).click();
  await expect(run.getByTestId('range-voided').nth(3)).toHaveText('1');
  await expect(run.getByTestId('range-claimed')).toHaveText(['1', '1', '0', '0']);
  await expect(run.getByTestId('range-used')).toHaveText(['0', '1', '0', '0']);
  await expect(run.getByTestId('card-range').nth(1)).toContainText('150 g free');
  // Opening the join page counted each card scanned once, however often it was opened: Mala card 1 and Tomato card 6.
  await expect(run.getByTestId('range-scanned')).toHaveText(['1', '1', '0', '0']);
  await member.goto(linkOf('KM-TRX-0020'));
  await expect(member.getByText('This card is no longer valid.')).toBeVisible();
  // An unused Herbal card: one card per member, said as such.
  await member.goto(linkOf('KM-TRX-0011'));
  await expect(member.getByText('You already claimed as many cards of this campaign as one member can. This card stays unused.')).toBeVisible();

  // The Campaigns tab, from the print run's own view, goes back to the list.
  await openFromMenu(page, 'Campaigns');
  await expect(page.getByTestId('campaign').filter({ hasText: name })).toContainText('Printed cards · one per card: 100 g free, 150 g free');

  await stranger.context().close();
  await member.context().close();
});
