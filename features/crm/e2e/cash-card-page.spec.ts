import { expect, test, type Dialog } from '@playwright/test';
import { journey, openFromMenu, untilGivenUp } from '@makan/command-center/e2e';
import { fillCashRun as fillRun, openCashCards as openCards, scannedPng, unzipped } from './helpers.ts';

/**
 * A print run of cash voucher cards made on the campaign's cards view: the
 * form, the file given once (a ZIP of a QR picture per card and codes.csv),
 * and what the page says when the codes never reached it. The codes are
 * read from the downloaded file only: the page never shows one.
 */

const CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** A calendar date as the page writes one: "8 Dec 2026". */
const dayOf = (date: string) => new Intl.DateTimeFormat('en-MY', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** Cash voucher cards are made from a computer: the journeys that make them run on the desktop only. */
const PHONE_WORDS = 'Make cash voucher cards from a computer: the codes file is given once, and a phone may lose or sync it.';
const onComputerOnly = () => {
  test.skip(test.info().project.name === 'phone-360', 'cash voucher cards are made from a computer');
};

test('the owner makes cash voucher cards on the cards view, from today to their last day for dine in, downloads their file once, and afterwards the page offers no codes', journey('crm.print-run-kind'), async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  // The page's clock is pinned, as the suite pins it, two seconds before the market's midnight: the test never works out today
  // itself, so a run near midnight cannot see a different day from the page's. The cloud keeps its own clock.
  await page.clock.setFixedTime(new Date('2026-11-30T23:59:58+08:00'));
  await fillRun(page, '2020-01-31');

  // A last day already gone is said in plain words, on its field, and nothing is made.
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByText('That day has passed. Choose today or a later day.')).toBeVisible();

  // Left empty, the first day is today in the market's zone, and it turns at the market's midnight (16:00 UTC).
  const check = page.getByTestId('cash-run-check');
  await expect(check).toContainText('First day30 Nov 2026');
  await page.clock.setFixedTime(new Date('2026-12-01T00:00:00+08:00'));
  await page.getByLabel('Last day the cards work').fill('2099-12-31');
  await expect(check).toContainText('First day1 Dec 2026');
  await expect(check).toContainText('KM-CV-0001 to KM-CV-0003');
  await expect(check).toContainText('RM50');
  await expect(check).toContainText('RM150');
  await expect(check).toContainText('Dine in only');
  await expect(check).toContainText('Last day31 Dec 2099');
  await expect(page.getByText('The cards stay cash voucher cards: the kind cannot be changed after they are made.')).toBeVisible();
  await expect(page.getByText('The card codes are given once.')).toBeVisible();
  await page.getByRole('button', { name: 'Make 3 cards' }).click();

  // The file is given here and nowhere else: leaving waits for the tick.
  const given = page.getByTestId('cash-run-export');
  await expect(given.getByRole('heading', { name: 'Download the file for the printer now' })).toBeVisible();
  await expect(given.getByRole('button', { name: 'Done' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Back to campaigns' })).toHaveCount(0);
  const [download] = await Promise.all([page.waitForEvent('download'), given.getByRole('button', { name: 'Download KM-CV-cards.zip' }).click()]);
  expect(download.suggestedFilename()).toBe('KM-CV-cards.zip');
  // The ZIP for the printer: a picture per card, named by its serial, then the codes file.
  const zip = await unzipped(download);
  expect(zip.names).toEqual(['KM-CV-0001.png', 'KM-CV-0002.png', 'KM-CV-0003.png', 'codes.csv']);
  const lines = zip.text('codes.csv').trimEnd().split('\n');
  expect(lines[0]).toBe('serial,qr_text,last_day');
  expect(lines).toHaveLength(4);
  const codes = lines.slice(1).map((line, at) => {
    const [serial, qr, lastDay] = line.split(',');
    expect(serial).toBe(`KM-CV-000${String(at + 1)}`);
    expect(qr?.slice(0, 4)).toBe('KMV-');
    expect(qr?.slice(4)).toMatch(CODE);
    expect(lastDay).toBe('2099-12-31');
    return qr?.slice(4) ?? '';
  });
  expect(new Set(codes).size).toBe(3);
  // Each picture reads, to a scanner, as its own card's line says: the prefix and the code, no link. 600 px wide, taller for the serial printed under the code.
  for (const [at, code] of codes.entries()) {
    const picture = await scannedPng(page, zip.bytes(`KM-CV-000${String(at + 1)}.png`));
    expect(picture.text).toBe(`KMV-${code}`);
    expect(picture.width).toBe(600);
    expect(picture.height).toBeGreaterThan(600);
  }
  // No code is on the page, before or after.
  for (const code of codes) await expect(page.getByText(code)).toHaveCount(0);

  await given.getByLabel('I saved the file and checked it opens').check();
  const reread = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith('/crm/show/print-runs'));
  await given.getByRole('button', { name: 'Done' }).click();
  const run = page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' });
  await expect(run.getByText('Cash voucher cards. Their codes were given once, when the run was made, and cannot be downloaded again. If the file is lost, void these cards and make a new run.')).toBeVisible();
  // The run as made. The page shows no first day on it, so it is read as the page reads it: made as a cash voucher run, its first
  // day is the day it was made in the market's zone, which its heading shows. The cloud takes both from one instant: no midnight between.
  const { result } = (await (await reread).json()) as { result: { rows: readonly { kind: string; firstDay: string | null }[] } };
  expect(result.rows).toHaveLength(1);
  const made = result.rows[0];
  expect(made?.kind).toBe('cash voucher card');
  expect(made?.firstDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await expect(run).toContainText(`Made ${dayOf(made?.firstDay ?? '')}`);
  // The kind cannot change once the cards exist, nor their days or order types. No command changes a made run, so the page offers no
  // way to try: the run's only controls make its QR files again from the codes file and void its cards (a new run carries new terms).
  // No download and no sheet to print either: its codes are not kept.
  await expect(run.getByRole('button')).toHaveText(['Make QR files from the codes file', 'Void lost cards']);
  for (const role of ['textbox', 'combobox', 'listbox', 'checkbox', 'radio', 'spinbutton', 'switch', 'link'] as const) await expect(run.getByRole(role)).toHaveCount(0);
  await expect(page.getByTestId('cash-run-export')).toHaveCount(0);
  for (const code of codes) await expect(page.getByText(code)).toHaveCount(0);

  // A second run with numbers the first one holds is stopped on its field.
  await fillRun(page, '2099-12-31');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByText('Cards KM-CV-0001 to KM-CV-0003 are made already. Start from another number.')).toBeVisible();
});

test('when the answer with the codes never reaches the page, it says so in plain words and voids the cards on one press', async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  // The cloud makes the run, and its first answer is lost on the way back: the page asks again and is answered without codes.
  let dropped = false;
  await page.route('**/crm/print-cards', async (route) => {
    if (dropped) return route.continue();
    dropped = true;
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Make 3 cards' }).click();

  const lost = page.getByTestId('cash-run-lost');
  await expect(lost.getByRole('heading', { name: 'The cards were made, but their codes did not reach this page' })).toBeVisible({ timeout: 15_000 });
  await expect(lost.getByText('The codes are given once and cannot be sent again. Void these cards and make new ones. Do the same whenever the file of codes was not saved whole, for example when the disk was full.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Download/ })).toHaveCount(0);
  await lost.getByRole('button', { name: 'Void these 3 cards' }).click();
  const run = page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' });
  await expect(run.getByTestId('range-voided')).toHaveText('3');
});

test('a menu link and the back button ask before leaving the file, and staying keeps it to download', async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  const given = page.getByTestId('cash-run-export');
  await expect(given.getByRole('heading', { name: 'Download the file for the printer now' })).toBeVisible();
  const asked: string[] = [];
  const stay = (dialog: Dialog) => {
    asked.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.dismiss();
  };
  const question = 'confirm: Leave without the file? Its codes are given once: once you leave, they are gone, and the cards must be voided.';

  const at = page.url();
  page.on('dialog', stay);
  // Campaigns is the page shown, so its link goes back to the list; Members moves to another page.
  await openFromMenu(page, 'Campaigns');
  await expect.poll(() => asked).toEqual([question]);
  await expect(given.getByRole('button', { name: 'Download KM-CV-cards.zip' })).toBeVisible();

  await openFromMenu(page, 'Members');
  await expect.poll(() => asked).toEqual([question, question]);
  await expect(given.getByRole('button', { name: 'Download KM-CV-cards.zip' })).toBeVisible();
  expect(page.url()).toBe(at);

  await page.goBack();
  await expect.poll(() => asked).toEqual([question, question, question]);
  await expect(given.getByRole('button', { name: 'Download KM-CV-cards.zip' })).toBeVisible();
  expect(page.url()).toBe(at);
  page.off('dialog', stay);

  // Once the file is saved, the page lets go: the menu moves with no question.
  const [download] = await Promise.all([page.waitForEvent('download'), given.getByRole('button', { name: 'Download KM-CV-cards.zip' }).click()]);
  expect((await unzipped(download)).text('codes.csv').trimEnd().split('\n')).toHaveLength(4);
  await given.getByLabel('I saved the file and checked it opens').check();
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    void dialog.dismiss();
  });
  await openFromMenu(page, 'Members');
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  expect(asked).toHaveLength(3);
});

test('pressed again after an answer that never came, the page names and voids the run the cloud made, not the form as changed since', async ({ page }) => {
  onComputerOnly();
  await page.clock.install();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  // The cloud makes the run on the first press, and every answer is lost until the page gives up.
  let dropping = true;
  await page.route('**/crm/print-cards', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await untilGivenUp(page, page.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  dropping = false;
  await page.getByLabel('How many cards').fill('5');
  await page.getByLabel('First number').fill('10');
  await page.getByRole('button', { name: 'Make 5 cards' }).click();

  const lost = page.getByTestId('cash-run-lost');
  await expect(lost.getByText('KM-CV-0001 to KM-CV-0003')).toBeVisible({ timeout: 15_000 });
  await lost.getByRole('button', { name: 'Void these 3 cards' }).click();
  const run = page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' });
  await expect(run.getByTestId('range-voided')).toHaveText('3');
});

test('a window narrowed to a phone width after an answer that never came keeps the form, and pressing again names the run the cloud made', async ({ page }) => {
  onComputerOnly();
  await page.clock.install();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  let dropping = true;
  await page.route('**/crm/print-cards', async (route) => {
    if (!dropping) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await untilGivenUp(page, page.getByText('Could not connect. Check your connection and try again.', { exact: true }));

  // A run already sent has started: narrowed to a phone and widened again, the form and what was typed stay.
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.getByLabel('How many cards')).toHaveValue('3');
  await expect(page.getByText(PHONE_WORDS)).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });

  dropping = false;
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  const lost = page.getByTestId('cash-run-lost');
  await expect(lost.getByText('KM-CV-0001 to KM-CV-0003')).toBeVisible({ timeout: 15_000 });
  await lost.getByRole('button', { name: 'Void these 3 cards' }).click();
  await expect(page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' }).getByTestId('range-voided')).toHaveText('3');
  await expect(page.getByTestId('print-run')).toHaveCount(1);
});

test('a serial a run already prints is refused however its digits are split, and one it does not print is made', async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  const given = page.getByTestId('cash-run-export');
  const [download] = await Promise.all([page.waitForEvent('download'), given.getByRole('button', { name: 'Download KM-CV-cards.zip' }).click()]);
  expect((await unzipped(download)).text('codes.csv').split('\n')[1]?.split(',')[0]).toBe('KM-CV-0001');
  await given.getByLabel('I saved the file and checked it opens').check();
  await given.getByRole('button', { name: 'Done' }).click();

  // KM-CV-0 with 3 digits prints KM-CV-0001 again.
  await fillRun(page, '2099-12-31');
  await page.getByLabel('Starts with').fill('KM-CV-0');
  await page.getByLabel('Digits').fill('3');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByText('Cards KM-CV-0001 to KM-CV-0003 are made already. Start from another number.')).toBeVisible();
  await expect(page.getByTestId('cash-run-export')).toHaveCount(0);

  // KM-CV- with 5 digits prints KM-CV-00001, a serial no run holds.
  await page.getByLabel('Starts with').fill('KM-CV-');
  await page.getByLabel('Digits').fill('5');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByTestId('cash-run-export')).toContainText('KM-CV-00001 to KM-CV-00003');
});

test('the cash run page says the file is given once, never breaks a serial across lines, and keeps a line of the file whole on a phone', async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await fillRun(page, '2099-12-31');
  // A cash run has no sheet to print: the page says how its codes are handed over instead.
  await expect(page.getByText('Each card has its own QR code that works once. The file for the printer is given once, when the cards are made.')).toBeVisible();
  await expect(page.getByText('or print the sheet here')).toHaveCount(0);
  /** How many lines the words take: a serial is one word, whatever the width. */
  const linesOf = (text: string) => page.getByText(text, { exact: true }).first().evaluate((words) => words.getClientRects().length);
  expect(await linesOf('KM-CV-0001')).toBe(1);
  expect(await linesOf('KM-CV-0003')).toBe(1);

  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  const given = page.getByTestId('cash-run-export');
  await expect(given).toBeVisible();
  expect(await linesOf('KM-CV-0001')).toBe(1);
  expect(await linesOf('KM-CV-0003')).toBe(1);
  // The window narrows to a phone's width with the file not yet saved: the step stays, so codes already made are never hidden.
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(given.getByRole('button', { name: 'Download KM-CV-cards.zip' })).toBeVisible();
  await expect(page.getByText(PHONE_WORDS)).toHaveCount(0);
  expect(await linesOf('KM-CV-0001')).toBe(1);
  expect(await linesOf('KM-CV-0003')).toBe(1);
  // The sample reads as the file does, one row a line: on a narrow screen it scrolls inside its own box and the page stays put.
  const sample = given.getByTestId('cash-run-sample');
  await expect(sample).toHaveText(/serial,qr_text,last_day\s*KM-CV-0001,KMV-XXXXXXXXXX,2099-12-31/);
  const shape = await sample.evaluate((box) => ({ rows: Math.round(box.clientHeight / parseFloat(getComputedStyle(box).lineHeight)), wraps: getComputedStyle(box).whiteSpace }));
  expect(shape.wraps).toBe('pre');
  expect(shape.rows).toBeLessThanOrEqual(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  page.once('dialog', (dialog) => void dialog.accept());
  await openFromMenu(page, 'Members');
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
});

test('cash voucher cards work for dine in, takeaway or both as the owner ticks: none is ticked at the start, and none ticked makes no cards', journey('crm.print-run-kind'), async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await fillRun(page, '2099-12-31', []);
  const check = page.getByTestId('cash-run-check');
  await expect(page.getByLabel('Dine in', { exact: true })).not.toBeChecked();
  await expect(page.getByLabel('Takeaway', { exact: true })).not.toBeChecked();
  await expect(check).not.toContainText('Dine in');
  await expect(check).not.toContainText('Takeaway');

  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByText('Tick dine in, takeaway or both.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('cash-run-export')).toHaveCount(0);

  const finish = async () => {
    const given = page.getByTestId('cash-run-export');
    await Promise.all([page.waitForEvent('download'), given.getByRole('button', { name: /^Download / }).click()]);
    await given.getByLabel('I saved the file and checked it opens').check();
    await given.getByRole('button', { name: 'Done' }).click();
  };

  await page.getByLabel('Takeaway', { exact: true }).check();
  await expect(check).toContainText('Takeaway only');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByTestId('cash-run-export')).toContainText('Takeaway only');
  await finish();
  await expect(page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' })).toContainText('Takeaway only');

  await page.getByRole('button', { name: 'New cash voucher cards' }).click();
  await page.getByLabel('How many cards').fill('3');
  await page.getByLabel('Starts with').fill('KM-CV-');
  await page.getByLabel('First number').fill('11');
  await page.getByLabel('Last day the cards work').fill('2099-12-31');
  await page.getByLabel('Dine in', { exact: true }).check();
  await page.getByLabel('Takeaway', { exact: true }).check();
  await expect(check).toContainText('Dine in and takeaway');
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  await expect(page.getByTestId('cash-run-export')).toContainText('Dine in and takeaway');
  await finish();
  await expect(page.getByTestId('print-run').filter({ hasText: 'KM-CV-0011 to KM-CV-0013' })).toContainText('Dine in and takeaway');
  await expect(page.getByTestId('print-run').filter({ hasText: 'KM-CV-0001 to KM-CV-0003' })).toContainText('Takeaway only');
});

test('on a phone the cards view makes no cash voucher cards: it says to use a computer, and still shows the runs made', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone-360', 'the phone');
  await openCards(page);
  await expect(page.getByText(PHONE_WORDS)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New cash voucher cards' })).toHaveCount(0);
  await expect(page.getByLabel('How many cards')).toHaveCount(0);
  // With no cards made there is no file and no sheet to speak of: the page says only what a card is.
  await expect(page.getByText('Each card has its own QR code that works once.', { exact: true })).toBeVisible();
  await expect(page.getByText('or print the sheet here')).toHaveCount(0);
  await expect(page.getByText('No cards made yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to campaigns' })).toBeVisible();
});

test('a computer window narrowed to a phone width stops offering new cash voucher cards, and offers them again when widened', async ({ page }) => {
  onComputerOnly();
  await openCards(page);
  await expect(page.getByRole('button', { name: 'New cash voucher cards' })).toBeVisible();
  await expect(page.getByText('Each card has its own QR code that works once.', { exact: true })).toBeVisible();
  await expect(page.getByText('or print the sheet here')).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.getByText(PHONE_WORDS)).toBeVisible();
  await expect(page.getByRole('button', { name: 'New cash voucher cards' })).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'New cash voucher cards' }).click();
  await expect(page.getByLabel('How many cards')).toBeVisible();
  // Narrowed with the form open and no cards made yet: the form goes, the words say why.
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.getByLabel('How many cards')).toHaveCount(0);
  await expect(page.getByText(PHONE_WORDS)).toBeVisible();
});
