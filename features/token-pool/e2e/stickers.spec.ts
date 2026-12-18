import { randomUUID } from 'node:crypto';
import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import jsqr from 'jsqr';
import { expect, test, type Page } from '@playwright/test';
import { E2E, journey } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';
import { bytesOf, scannedPng } from './scan.ts';

/**
 * The Kiosk menu entry's Buzzers and clips page (fnb-pos
 * docs/spec/token-pool-page.md sections 3 and 4): the owner makes buzzers
 * for a test outlet, prints their stickers, deletes one and makes its number
 * again. The files are read as a printer and a scanner read them, and each
 * QR is checked against the code the cloud's token-pool projection holds.
 */

type Payload = Record<string, string>;
async function post(page: Page, op: string, data: object): Promise<Payload> {
  const answer = await page.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data });
  const text = await answer.text();
  expect(answer.status(), `${op}: ${text}`).toBe(200);
  return (JSON.parse(text) as { result: { events: { payload: Payload }[] } }).result.events[0]?.payload ?? {};
}

/** The outlet's live buzzers as the cloud's `token-pool` projection holds them: number to code. */
async function poolCodes(page: Page, outletId: string): Promise<ReadonlyMap<number, string>> {
  const answer = await page.request.get(`/api/g/${E2E.groupId}/token-pool/show/token-pool`);
  expect(answer.status()).toBe(200);
  const { rows } = ((await answer.json()) as { result: { rows: { outletId: string; kind: string; tokens: { number: number; code: string }[] }[] } }).result;
  return new Map((rows.find((row) => row.outletId === outletId && row.kind === 'buzzer')?.tokens ?? []).map((token) => [token.number, token.code]));
}

/** Each page's drawing of a PDF the page made, inflated. */
function pdfPages(pdf: Uint8Array): readonly string[] {
  const text = strFromU8(pdf, true);
  const pages: string[] = [];
  const pattern = /\/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g;
  for (let found = pattern.exec(text); found !== null; found = pattern.exec(text)) {
    const start = found.index + found[0].length;
    pages.push(strFromU8(unzlibSync(pdf.subarray(start, start + Number(found[1])))));
  }
  return pages;
}

/**
 * What a scanner reads from each sticker of a PDF page, in the sheet's order:
 * each QR code is one fill of square modules, drawn here 8 px a module with
 * a 4-module white edge, as a printer inks it.
 */
function scannedPdf(sheet: string): readonly (string | null)[] {
  return [...sheet.matchAll(/^((?:\S+ \S+ \S+ \S+ re\n)*\S+ \S+ \S+ \S+ re) f$/gm)].map(([, block = '']) => {
    const squares = block.split('\n').map((line) => line.split(' ').slice(0, 3).map(Number) as [number, number, number]);
    const module = squares[0]?.[2] ?? 1;
    const [left, bottom] = [Math.min(...squares.map(([x]) => x)), Math.min(...squares.map(([, y]) => y))];
    const across = Math.round((Math.max(...squares.map(([x]) => x)) - left) / module) + 1;
    const down = Math.round((Math.max(...squares.map(([, y]) => y)) - bottom) / module) + 1;
    const [px, edge] = [8, 4];
    const [width, height] = [(across + 2 * edge) * px, (down + 2 * edge) * px];
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const [x, y] of squares) {
      // A PDF counts y up from the page's foot; a picture counts rows down.
      const [column, row] = [Math.round((x - left) / module) + edge, down - 1 - Math.round((y - bottom) / module) + edge];
      for (let dy = 0; dy < px; dy += 1)
        for (let dx = 0; dx < px; dx += 1) {
          const at = ((row * px + dy) * width + column * px + dx) * 4;
          rgba.fill(0, at, at + 3);
        }
    }
    return jsqr.default(rgba, width, height)?.data ?? null;
  });
}

test('the owner makes 3 buzzers for a test outlet, prints them, deletes buzzer 2, and number 2 made again gets a new code; a deleted buzzer is never printed', journey('token-pool.print-stickers'), async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  const outletName = `Kampong Mala Setapak ${randomUUID().slice(0, 6)}`;
  const { brandId } = await post(page, ORGANISATION.setBrand, { name: 'Kampong Mala' });
  const { outletId = '' } = await post(page, ORGANISATION.setOutlet, { brandId, name: outletName, reportingHour: 4, trading: 'test' });

  await page.goto(routes.pool.path);
  await expect(page.getByRole('heading', { level: 1, name: 'Buzzers and clips' })).toBeVisible();
  await page.getByLabel('Outlet').selectOption({ label: `${outletName} (test)` });
  const buzzers = page.getByTestId('pool-buzzer');
  await expect(buzzers).toContainText('No buzzers yet. The kiosk accepts no buzzer stickers until you make some.');

  await buzzers.getByRole('textbox', { name: 'How many' }).fill('3');
  await buzzers.getByRole('button', { name: 'Make buzzers' }).click();
  await expect(buzzers).toContainText('This makes buzzers 1 to 3.');
  await buzzers.getByRole('button', { name: 'Make them' }).click();
  await expect(buzzers.getByRole('definition')).toContainText(['3', '1 to 3']);
  const made = await poolCodes(page, outletId);
  expect([...made.keys()]).toEqual([1, 2, 3]);

  await expect(buzzers.getByLabel('Which numbers').locator('option:checked')).toHaveText('The ones just made (1 to 3)');
  await expect(buzzers).toContainText('3 stickers on 1 page.');
  const [pdf] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download A4 sheet (PDF)' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/-buzzers-1-3-40mm\.pdf$/);
  const [sheet = ''] = pdfPages(await bytesOf(pdf));
  // Each sticker's cut line, and its number printed beside BUZZER.
  expect(sheet.match(/ re S/g)).toHaveLength(3);
  expect(sheet).toContain(`(${outletName} - Buzzers 1 to 3 - 40 mm) Tj`);
  for (const number of ['1', '2', '3']) expect(sheet).toContain(`(${number}) Tj`);
  expect(scannedPdf(sheet)).toEqual([...made.values()].map((code) => `KM-BZ-${code}`));

  const [zip] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download pictures (ZIP)' }).click()]);
  const files = unzipSync(await bytesOf(zip));
  expect(Object.keys(files)).toEqual(['buzzer-1.png', 'buzzer-2.png', 'buzzer-3.png']);
  for (const [number, code] of made) expect(await scannedPng(page, files[`buzzer-${String(number)}.png`] ?? new Uint8Array()), `buzzer ${String(number)}`).toBe(`KM-BZ-${code}`);

  await buzzers.getByRole('textbox', { name: 'Delete a number' }).fill('2');
  await buzzers.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(buzzers).toContainText('Delete buzzer 2? Its sticker stops working at the kiosk.');
  await buzzers.getByRole('button', { name: 'Delete it' }).click();
  await expect(buzzers.getByRole('definition')).toContainText(['2', '1, 3']);
  expect([...(await poolCodes(page, outletId)).keys()]).toEqual([1, 3]);

  await buzzers.getByLabel('Which numbers').selectOption({ label: 'All of them' });
  await expect(buzzers).toContainText('2 stickers on 1 page.');
  const [after] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download pictures (ZIP)' }).click()]);
  expect(Object.keys(unzipSync(await bytesOf(after)))).toEqual(['buzzer-1.png', 'buzzer-3.png']);
  const [afterPdf] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download A4 sheet (PDF)' }).click()]);
  const [afterSheet = ''] = pdfPages(await bytesOf(afterPdf));
  expect(afterSheet.match(/ re S/g)).toHaveLength(2);
  expect(afterSheet).toContain(`(${outletName} - Buzzers 1, 3 - 40 mm) Tj`);
  expect(afterSheet).not.toContain('(2) Tj');
  expect(scannedPdf(afterSheet)).toEqual([made.get(1), made.get(3)].map((code) => `KM-BZ-${code ?? ''}`));

  await buzzers.getByRole('textbox', { name: 'How many' }).fill('1');
  await buzzers.getByRole('button', { name: 'Make more' }).click();
  await expect(buzzers).toContainText('This makes buzzer 2.');
  await buzzers.getByRole('button', { name: 'Make them' }).click();
  await expect(buzzers.getByRole('definition')).toContainText(['3', '1 to 3']);
  const again = await poolCodes(page, outletId);
  expect([...again.keys()]).toEqual([1, 2, 3]);
  expect(again.get(2)).not.toBe(made.get(2));
  expect(again.get(1)).toBe(made.get(1));

  // The remade buzzer 2 prints with its new code, alone and on the whole sheet.
  await expect(buzzers.getByLabel('Which numbers').locator('option:checked')).toHaveText('The ones just made (2)');
  const [remade] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download A4 sheet (PDF)' }).click()]);
  const [remadeSheet = ''] = pdfPages(await bytesOf(remade));
  expect(scannedPdf(remadeSheet)).toEqual([`KM-BZ-${again.get(2) ?? ''}`]);
  await buzzers.getByLabel('Which numbers').selectOption({ label: 'All of them' });
  const [whole] = await Promise.all([page.waitForEvent('download'), buzzers.getByRole('button', { name: 'Download A4 sheet (PDF)' }).click()]);
  const [wholeSheet = ''] = pdfPages(await bytesOf(whole));
  expect(scannedPdf(wholeSheet)).toEqual([...again.values()].map((code) => `KM-BZ-${code}`));
});

test("an outlet manager opens Buzzers and clips from the Kiosk menu entry, sees their own outlet's pool, and makes and deletes a clip there", async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.outletManager.email);
  await page.getByLabel('Password').fill(E2E.outletManager.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);

  await page.getByRole('link', { name: 'Kiosk' }).first().click();
  await expect(page).toHaveURL(new RegExp(`${routes.pool.path}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Buzzers and clips' })).toBeVisible();
  // Their own outlet only: the page has nothing to pick.
  await expect(page.getByLabel('Outlet')).toHaveCount(0);
  const clips = page.getByTestId('pool-clip');
  await expect(clips).toBeVisible();

  // The pool reads as this manager (staffReads). Other runs make clips at this outlet too, so the number is read off the page.
  const answer = await page.request.get(`/api/g/${E2E.groupId}/token-pool/show/token-pool`);
  expect(answer.status()).toBe(200);

  await clips.getByRole('textbox', { name: 'How many' }).fill('1');
  await clips.getByRole('button', { name: /^Make (clips|more)$/ }).click();
  await expect(clips).toContainText(/This makes clip \d+\./);
  await clips.getByRole('button', { name: 'Make them' }).click();
  const toast = page.getByText(/^Made clip \d+\.$/);
  await expect(toast).toBeVisible();
  const made = /\d+/.exec((await toast.textContent()) ?? '')?.[0] ?? '';

  await clips.getByRole('textbox', { name: 'Delete a number' }).fill(made);
  await clips.getByRole('button', { name: 'Delete', exact: true }).click();
  await clips.getByRole('button', { name: 'Delete it' }).click();
  await expect(page.getByText(`Clip ${made} is deleted.`)).toBeVisible();
});
