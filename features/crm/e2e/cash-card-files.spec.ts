import { writeFile } from 'node:fs/promises';
import { expect, test, type Download, type Page, type Request } from '@playwright/test';
import { fillCashRun, openCashCards, scannedPng, unzipped } from './helpers.ts';

/**
 * A cash voucher run's QR files made again from its codes file, on the run's
 * section of the cards view: the manager picks the file, the page checks it
 * is this run's and hands back the ZIP, and no request carries the file. On
 * a phone the page says to use a computer. The codes are read from
 * downloaded files only: the page never shows one.
 */

const PICK = 'Make QR files from the codes file';
const PHONE_WORDS = 'Make QR files from a computer: the codes file is like cash, and a phone may lose or sync it.';
const onComputerOnly = () => {
  test.skip(test.info().project.name === 'phone-360', 'QR files are made from a computer');
};

/** Makes a run of three cards from `prefix`0001 on the cards view and saves its file: the lines of its codes.csv, the header first. */
async function makeRun(page: Page, prefix = 'KM-CV-'): Promise<readonly string[]> {
  await fillCashRun(page, '2099-12-31', ['Dine in'], { prefix });
  await page.getByRole('button', { name: 'Make 3 cards' }).click();
  const given = page.getByTestId('cash-run-export');
  const [download] = await Promise.all([page.waitForEvent('download'), given.getByRole('button', { name: /^Download / }).click()]);
  await given.getByLabel('I saved the file and checked it opens').check();
  await given.getByRole('button', { name: 'Done' }).click();
  return (await unzipped(download)).text('codes.csv').trimEnd().split('\n');
}

/** The run's section of the cards view, by its first serial. */
const runOf = (page: Page, prefix = 'KM-CV-') => page.getByTestId('print-run').filter({ hasText: `${prefix}0001 to ${prefix}0003` });

/** Picks a file of `lines` with the run's button, as a manager picks one from their disk. */
async function pick(page: Page, lines: readonly string[], prefix = 'KM-CV-'): Promise<void> {
  const path = test.info().outputPath(`codes-${String(Date.now())}.csv`);
  await writeFile(path, `${lines.join('\n')}\n`);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), runOf(page, prefix).getByRole('button', { name: PICK }).click()]);
  await chooser.setFiles(path);
}

/** Picks `lines` and expects `words` in the run's section and no file: a file that is not the run's makes nothing. */
async function refused(page: Page, lines: readonly string[], words: string): Promise<void> {
  const downloads: Download[] = [];
  const count = (download: Download) => downloads.push(download);
  page.on('download', count);
  await pick(page, lines);
  await expect(runOf(page).getByRole('alert')).toHaveText(words);
  expect(downloads).toHaveLength(0);
  page.off('download', count);
}

test('a manager makes a run\'s QR files again from its codes file: a picture per card named by its serial, read as its code, and no request carries the file', async ({ page }) => {
  onComputerOnly();
  await openCashCards(page);
  const lines = await makeRun(page);
  const codes = lines.slice(1).map((line) => line.split(',')[1] ?? '');
  const run = runOf(page);
  await expect(run.getByText('Have the codes file of these cards? Pick it to make their QR files again, one picture per card. They are made on this computer: the file is not sent to us or anywhere else.')).toBeVisible();

  // From the pick to the download, the page asks the network for nothing: the file is read and the ZIP made in the browser.
  const requests: Request[] = [];
  const watch = (request: Request) => requests.push(request);
  page.on('request', watch);
  const [download] = await Promise.all([page.waitForEvent('download'), pick(page, lines)]);
  await expect(run.getByRole('status').filter({ hasText: 'QR files made' })).toHaveText('3 QR files made, in KM-CV-cards.zip.');
  page.off('request', watch);
  expect(requests.filter((request) => !request.url().startsWith('blob:')).map((request) => `${request.method()} ${request.url()}`)).toEqual([]);
  for (const request of requests) for (const code of codes) expect(`${request.url()} ${request.postData() ?? ''}`).not.toContain(code.slice(4));

  expect(download.suggestedFilename()).toBe('KM-CV-cards.zip');
  const zip = await unzipped(download);
  expect(zip.names).toEqual(['KM-CV-0001.png', 'KM-CV-0002.png', 'KM-CV-0003.png', 'codes.csv']);
  expect(zip.text('codes.csv')).toBe(`${lines.join('\n')}\n`);
  for (const [at, code] of codes.entries()) expect((await scannedPng(page, zip.bytes(`KM-CV-000${String(at + 1)}.png`))).text).toBe(code);
  // No code is on the page, and nothing of the file is kept in the browser.
  for (const code of codes) await expect(page.getByText(code.slice(4))).toHaveCount(0);
  const kept = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  for (const code of codes) expect(kept).not.toContain(code.slice(4));
});

test('a codes file with a bad line makes nothing: the page names the line and why, never what it holds', async ({ page }) => {
  onComputerOnly();
  await openCashCards(page);
  const lines = await makeRun(page);
  const [header = '', one = '', two = '', three = ''] = lines;

  await refused(page, [header, one, `${two.split(',').slice(0, 2).join(',')}X,2099-12-31`, three], 'Line 3 of the file does not hold the text of a card\'s QR code. Nothing was made.');
  await refused(page, [header, one, two, three.replace('2099-12-31', '2099-11-30')], 'Line 4 of the file has another last day than these cards. Nothing was made.');
  await refused(page, [header, one, two, `KM-CV-0002,${three.split(',').slice(1).join(',')}`], 'Line 4 of the file repeats a card number or a code from a line above. Nothing was made.');
  await refused(page, [header, one, two], 'This file has 2 cards and these cards are 3. Pick the codes file of these cards. Nothing was made.');
  await refused(page, [header, one, two, three, 'x'.repeat(1_000_000)], 'This file is far too large to be a codes file. Pick the file downloaded when these cards were made. Nothing was made.');
  await refused(page, ['serial,code,link,voucher,label', one, two, three], 'This is not the codes file of cash voucher cards: its first line should read serial,qr_text,last_day. Pick the file downloaded when these cards were made. Nothing was made.');
  for (const line of [one, two, three]) await expect(page.getByText(line.split(',')[1]?.slice(4) ?? '')).toHaveCount(0);

  // The run's own file, picked after, still makes its files, and the refusal goes.
  const [download] = await Promise.all([page.waitForEvent('download'), pick(page, lines)]);
  expect((await unzipped(download)).names).toHaveLength(4);
  await expect(runOf(page).getByRole('alert')).toHaveCount(0);
});

test('the codes file of another run makes nothing for this one', async ({ page }) => {
  onComputerOnly();
  await openCashCards(page);
  await makeRun(page);
  const other = await makeRun(page, 'KM-ZZ-');
  await refused(page, other, 'Line 2 of the file has a card number that is not one of these cards. Nothing was made.');
});

test('a voided card is left out of the QR files, and the page says how many were', async ({ page }) => {
  onComputerOnly();
  await openCashCards(page);
  const lines = await makeRun(page);
  const run = runOf(page);
  await run.getByRole('button', { name: 'Void lost cards' }).click();
  await run.getByRole('textbox', { name: 'From card' }).fill('KM-CV-0002');
  await run.getByRole('button', { name: 'Void 1 card' }).click();
  await expect(run.getByTestId('range-voided')).toHaveText('1');

  const [download] = await Promise.all([page.waitForEvent('download'), pick(page, lines)]);
  await expect(run.getByRole('status').filter({ hasText: 'QR files made' })).toHaveText('2 QR files made, in KM-CV-cards.zip. 1 voided card was left out.');
  const zip = await unzipped(download);
  expect(zip.names).toEqual(['KM-CV-0001.png', 'KM-CV-0003.png', 'codes.csv']);
  expect(zip.text('codes.csv')).toBe(`${[lines[0], lines[1], lines[3]].join('\n')}\n`);

  // The codes.csv of the files made again, without the voided card's line, is one this run takes back.
  const [again] = await Promise.all([page.waitForEvent('download'), pick(page, zip.text('codes.csv').trimEnd().split('\n'))]);
  await expect(run.getByRole('status').filter({ hasText: 'QR files made' })).toHaveText('2 QR files made, in KM-CV-cards.zip. 1 voided card was left out.');
  const zipAgain = await unzipped(again);
  expect(zipAgain.names).toEqual(zip.names);
  expect(zipAgain.text('codes.csv')).toBe(zip.text('codes.csv'));

  // With every card voided there is nothing to print: the run offers no QR files.
  await run.getByRole('button', { name: 'Void lost cards' }).click();
  await run.getByRole('textbox', { name: 'From card' }).fill('KM-CV-0001');
  await run.getByRole('textbox', { name: 'To card' }).fill('KM-CV-0003');
  await run.getByRole('button', { name: 'Void 3 cards' }).click();
  await expect(run.getByTestId('range-voided')).toHaveText('3');
  await expect(run.getByRole('button', { name: PICK })).toHaveCount(0);
});

test('on a phone a run makes no QR files: the page says to use a computer', async ({ page }) => {
  test.skip(test.info().project.name !== 'phone-360', 'the phone');
  const { name, campaignId, offerId, send } = await openCashCards(page);
  await send('print-cards', { campaignId, prefix: 'KM-CV-', digits: 4, first: 1, ranges: [{ count: 3, offerId }], kind: 'cash voucher card', lastDay: '2099-12-31', orderTypes: ['dine in'] });
  await page.getByRole('button', { name: 'Back to campaigns' }).click();
  await page.getByTestId('campaign').filter({ hasText: name }).getByRole('button', { name: 'Cards and results' }).click();
  const run = runOf(page);
  await expect(run.getByText(PHONE_WORDS)).toBeVisible();
  await expect(run.getByRole('button', { name: PICK })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('a computer window narrowed to a phone width stops offering QR files, and offers them again when widened', async ({ page }) => {
  onComputerOnly();
  await openCashCards(page);
  await makeRun(page);
  const run = runOf(page);
  await expect(run.getByRole('button', { name: PICK })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(run.getByText(PHONE_WORDS)).toBeVisible();
  await expect(run.getByRole('button', { name: PICK })).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(run.getByRole('button', { name: PICK })).toBeVisible();
  await expect(run.getByText(PHONE_WORDS)).toHaveCount(0);
});
