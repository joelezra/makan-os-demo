import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { devices, expect, test, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { PAIRING_CODE_PREFIX } from '@makan/contracts/client';
import { STOCK_STATION_ROUTES } from '../../domain/values.ts';
import { fresh, openStockPage, rowOf, send, signInAsOwner, stockedWarehouse } from '../helpers.ts';

const AT_THE_DOOR = { latitude: 3.1419, longitude: 101.7189, accuracy: 10 };
const ACROSS_TOWN = { latitude: 3.0738, longitude: 101.5183, accuracy: 10 };

test.use({ geolocation: AT_THE_DOOR, permissions: ['geolocation'] });

test("a stock phone is authorised in Stations, records a supplier's delivery, sends and receives a transfer, and a record made away from its warehouse is flagged, then refused", async ({ page, browser }) => {
  const out = join(test.info().project.outputDir, 'shots', 'wms');
  let taken = 0;
  const shoot = async (on: Page, step: string) => {
    taken += 1;
    await on.screenshot({ path: join(out, `${String(taken).padStart(2, '0')}-${step}.png`), fullPage: false });
  };

  const run = fresh();
  await signInAsOwner(page);
  const here = await stockedWarehouse(page, run, 20_000);
  const there = await stockedWarehouse(page, fresh(), 5_000);
  const supplier = `Ah Seng Dry Goods ${run}`;
  await send(page, 'wms', 'add-supplier', { code: `S${run}`, name: supplier });

  await openStockPage(page, 'Stock locations');
  await rowOf(page, here.warehouse).getByRole('button').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Use where I am' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${here.warehouse}'s place on the map saved.` })).toBeVisible();
  await rowOf(page, here.warehouse).getByRole('button').click();
  await shoot(page, 'warehouse-placed-on-the-map');
  await page.keyboard.press('Escape');
  await shoot(page, 'location-check-flags-by-default');

  const stationName = `Stock phone ${run}`;
  await openFromMenu(page, 'Stations');
  const add = page.getByTestId('station-add');
  await add.getByLabel('Where it is').selectOption({ label: `Stock at ${here.warehouse}` });
  await add.getByLabel('Name', { exact: true }).fill(stationName);
  await add.getByLabel('Receipt letters').fill('SP');
  await add.getByRole('button', { name: 'Add station' }).click();
  await expect(page.getByText(`${stationName} is added. Scan its device to authorise it.`)).toBeVisible();
  await shoot(page, 'stock-phone-added-in-stations');

  const phoneContext = await browser.newContext({ ...devices['iPhone 13'], baseURL: `http://localhost:${String(E2E.port)}`, geolocation: AT_THE_DOOR, permissions: ['geolocation'] });
  try {
    const phone = await phoneContext.newPage();
    await phone.goto(STOCK_STATION_ROUTES.stockStation.path);
    await expect(phone.getByTestId('pairing-qr')).toBeVisible();
    await shoot(phone, 'phone-shows-its-pairing-qr');

    const held = JSON.parse((await phone.evaluate(() => localStorage.getItem('makan.stock-station'))) ?? '{}') as { readonly secret?: string };
    const pairingText = `${PAIRING_CODE_PREFIX}${createHash('sha256').update(Buffer.from(held.secret ?? '', 'base64url')).digest('base64url')}`;
    await page.getByTestId('station').filter({ hasText: stationName }).getByRole('button', { name: 'Manage' }).click();
    const scan = page.getByTestId('station-scan');
    await scan.getByLabel('Pairing text').fill(pairingText);
    await shoot(page, 'owner-authorises-the-phone');
    await scan.getByRole('button', { name: 'Authorise', exact: true }).click();
    await expect(page.getByText(`${stationName} is authorised. The device signs in within a few seconds.`)).toBeVisible();

    await expect(phone.getByRole('button', { name: "Record a supplier's delivery" })).toBeVisible({ timeout: 20_000 });
    await expect(phone.getByText(/^Location found/)).toBeVisible();
    await shoot(phone, 'phone-home-once-authorised');
    await page.reload();
    await expect(page.getByTestId('station').filter({ hasText: stationName })).toContainText('Authorised');
    await shoot(page, 'stations-shows-the-phone-authorised');

    const recordDelivery = async (documentNumber: string) => {
      await phone.goto(STOCK_STATION_ROUTES.stockStationSupplierDelivery.path);
      await phone.getByLabel('Find a supplier').fill(supplier);
      await phone.getByRole('radiogroup', { name: 'Supplier' }).getByRole('radio', { name: supplier }).click();
      await phone.getByRole('radiogroup', { name: 'Document' }).getByRole('radio', { name: 'Invoice' }).click();
      await phone.getByLabel('Document number').fill(documentNumber);
      await phone.getByLabel('Find a stock item').fill(here.item);
      await phone.getByRole('radiogroup', { name: 'Find a stock item' }).getByRole('radio', { name: here.item }).click();
      await phone.getByLabel(/^Quantity/).fill('2000');
      await phone.getByLabel(/^Cost before tax/).fill('6.00');
    };

    await recordDelivery(`INV-${run}-1`);
    await shoot(phone, 'delivery-counted-at-the-door');
    await phone.getByRole('button', { name: 'Record the delivery' }).click();
    await expect(phone.getByRole('heading', { name: 'Delivery recorded' })).toBeVisible();
    await shoot(phone, 'delivery-recorded');

    await phone.goto(STOCK_STATION_ROUTES.stockStationSendTransfer.path);
    await phone.getByRole('radiogroup', { name: 'Send to' }).getByRole('radio', { name: there.warehouse }).click();
    await phone.getByLabel('Find a stock item').fill(here.item);
    await phone.getByRole('radiogroup', { name: 'Find a stock item' }).getByRole('radio', { name: here.item }).click();
    await phone.getByLabel(/^Quantity/).fill('500');
    await shoot(phone, 'transfer-keyed-to-send');
    await phone.getByRole('button', { name: 'Send the transfer' }).click();
    await expect(phone.getByRole('heading', { name: 'Transfer sent' })).toBeVisible();
    await shoot(phone, 'transfer-sent');

    await send(page, 'wms', 'send-transfer', { stockLocationId: there.stockLocationId, toStockLocationId: here.stockLocationId, lines: [{ stockItemId: there.stockItemId, baseUnits: 300 }] });
    await phone.goto(STOCK_STATION_ROUTES.stockStationReceiveTransfer.path);
    await phone.getByRole('radiogroup', { name: 'On the way here' }).getByRole('radio', { name: new RegExp(`^From ${there.warehouse}`) }).click();
    await shoot(phone, 'transfer-arriving');
    await phone.getByRole('button', { name: 'Record what arrived' }).click();
    await expect(phone.getByRole('heading', { name: 'Transfer received' })).toBeVisible();
    await shoot(phone, 'transfer-received');

    await phoneContext.setGeolocation(ACROSS_TOWN);
    await recordDelivery(`INV-${run}-2`);
    await phone.getByRole('button', { name: 'Record the delivery' }).click();
    await expect(phone.getByRole('heading', { name: 'Delivery recorded' })).toBeVisible();
    await shoot(phone, 'delivery-away-still-recorded');
    await openStockPage(page, 'Stock locations');
    await rowOf(page, here.warehouse).getByRole('button').click();
    await expect(page.getByRole('dialog')).toContainText('Stock phone records made away from here');
    await shoot(page, 'warehouse-counts-the-record-made-away');
    await page.keyboard.press('Escape');

    try {
      await page.getByRole('radio', { name: 'Refuse records made away from the stock location' }).click();
      await page.getByRole('button', { name: 'Save location check' }).click();
      await expect(page.getByText('Location check saved.')).toBeVisible();
      await shoot(page, 'owner-turns-refusing-on');
      await recordDelivery(`INV-${run}-3`);
      await phone.getByRole('button', { name: 'Record the delivery' }).click();
      await expect(phone.getByText('This phone reads itself too far from its stock location, or cannot read its location closely or recently enough, to record here. Move closer, or step near a window, and try again.')).toBeVisible();
      await shoot(phone, 'delivery-away-refused');
    } finally {
      await send(page, 'wms', 'set-stock-station-location-check', { whenAway: 'flag', withinMetres: 300 });
    }
  } finally {
    await phoneContext.close();
  }
});
