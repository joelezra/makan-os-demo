import { randomInt, randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { MARKETS, href } from '@makan/contracts/client';
import { E2E, journey, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION, routes } from '../domain/values.ts';

interface Answer {
  readonly result: { readonly outcome: string; readonly events?: readonly { readonly payload: Record<string, unknown> }[] };
}

const send = async (as: Page, op: string, data: object) => ((await (await as.request.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data })).json()) as Answer).result;
const created = (answer: Answer['result'], field: string) => String(answer.events?.[0]?.payload[field]);

function businessDay(reportingHour: number, days = 0): string {
  const at = new Date(Date.now() - reportingHour * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat(MARKETS.MY.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: MARKETS.MY.timezone }).format(at);
}

async function signIn(page: Page, login: { readonly email: string; readonly password: string } = E2E.staff): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

async function secondTab(page: Page): Promise<Page> {
  const tab = await page.context().newPage();
  await tab.goto(href(routes.legalEntities, {}));
  await expect(tab.getByRole('heading', { name: 'Legal entities', level: 1 })).toBeVisible();
  return tab;
}

const TRX_HOUR = 4;

test("the owner records a legal entity of the group, sets the one an outlet trades under from that outlet's open business day, and a change waits for its next", journey('organisation.legal-entity'), async ({ page }) => {
  await signIn(page);

  const brand = await send(page, ORGANISATION.setBrand, { name: 'KampongMala' });
  const outletName = `TRX ${randomUUID().slice(0, 6)}`;
  expect(await send(page, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: outletName, reportingHour: TRX_HOUR })).toMatchObject({ outcome: 'accepted' });
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const oldSsmNumber = `${String(randomInt(1_000_000, 9_999_999))}-K`;
  const name = `KM Demo ${ssmNumber.slice(-4)} Sdn. Bhd.`;

  await openFromMenu(page, 'Legal entities');
  await expect(page).toHaveURL(new RegExp(`${href(routes.legalEntities, {})}$`));
  await expect(page.getByRole('heading', { name: 'Legal entities', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Add a legal entity' }).click();
  const form = page.getByRole('region', { name: 'New legal entity' });
  await form.getByLabel('Registered name').fill(name);
  await form.getByLabel('SSM number', { exact: true }).fill(ssmNumber);
  await form.getByLabel('Old SSM number').fill(oldSsmNumber.replace('-', ' '));
  await form.getByLabel('TIN').fill('C0123456789');
  await form.getByLabel('MSIC code').fill('56101');
  await form.getByLabel('Business activity').fill('Restaurant');
  await form.getByLabel('Contact number').fill('012-345 0100');
  await form.getByRole('textbox', { name: 'Address line 1' }).fill('Lot 1, Jalan Contoh 1');
  await form.getByLabel('Postcode').fill('50000');
  await form.getByLabel('City').fill('Kuala Lumpur');
  await form.getByLabel('State').selectOption({ label: 'Wilayah Persekutuan Kuala Lumpur' });
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('MyInvois takes this TIN without the 0 after the letters: C1234567890.')).toBeVisible();
  await form.getByLabel('TIN').fill('C123456789');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('MyInvois takes this TIN with a 0 added at the end: C1234567890.')).toBeVisible();
  await form.getByLabel('TIN').fill('C1234567890');
  await form.getByRole('button', { name: 'Save' }).click();

  const card = page.getByTestId(`legal-entity-${ssmNumber}`);
  await expect(card.getByRole('heading', { name })).toBeVisible();
  for (const shown of [`${ssmNumber} (${oldSsmNumber})`, 'C1234567890', 'Not registered', '56101 Restaurant', 'Lot 1, Jalan Contoh 1', '50000 Kuala Lumpur', 'Wilayah Persekutuan Kuala Lumpur']) await expect(card).toContainText(shown);
  await expect(card).toContainText(`Last set${businessDay(0)}`);
  await expect(card).toContainText(/Last set.*, by you/);
  await expect(card).toContainText('+6012****100');
  await expect(card).not.toContainText('+60123450100');
  await card.getByRole('button', { name: 'Show the contact number' }).click();
  await expect(card).toContainText('+60123450100');

  await page.getByRole('button', { name: 'Add a legal entity' }).click();
  const second = page.getByRole('region', { name: 'New legal entity' });
  await second.getByLabel('Registered name').fill(`${name} Two`);
  await second.getByLabel('SSM number', { exact: true }).fill(`2027${ssmNumber.slice(4)}`);
  await second.getByLabel('Old SSM number').fill(oldSsmNumber);
  await second.getByLabel('TIN').fill('C2000000000');
  await second.getByLabel('MSIC code').fill('56101');
  await second.getByLabel('Business activity').fill('Restaurant');
  await second.getByLabel('Contact number').fill('012-345 0101');
  await second.getByRole('textbox', { name: 'Address line 1' }).fill('Lot 2, Jalan Contoh 2');
  await second.getByLabel('Postcode').fill('50000');
  await second.getByLabel('City').fill('Kuala Lumpur');
  await second.getByLabel('State').selectOption({ label: 'Selangor' });
  await second.getByRole('button', { name: 'Save' }).click();
  await expect(second.getByText('A legal entity with this SSM number, in either form, is already recorded.').first()).toBeVisible();
  await second.getByRole('button', { name: 'Cancel' }).click();

  const outlets = page.getByRole('region', { name: 'Outlets' });
  const outletForm = outlets.getByRole('form', { name: outletName });
  await outletForm.getByRole('combobox', { name: outletName }).selectOption({ label: name });
  await outletForm.getByRole('button', { name: 'Set' }).click();
  await expect(outletForm).toContainText(`${name}, from ${businessDay(TRX_HOUR)}`);
  await expect(card).toContainText(outletName);
  await outletForm.getByRole('button', { name: 'Set' }).click();
  await expect(outletForm).toContainText(`Already trades under ${name}.`);

  await card.getByRole('button', { name: 'Change' }).click();
  const change = page.getByRole('region', { name: `Change ${name}` });
  await expect(change.getByLabel('Contact number')).toHaveValue('+60123450100');
  await change.getByRole('checkbox', { name: /Registered for SST/ }).check();
  await change.getByRole('textbox', { name: 'SST registration number' }).fill('W10-2701-32000001');
  await change.getByLabel('Registered from', { exact: true }).fill('2027-01-01');
  await change.getByRole('button', { name: 'Save' }).click();
  await expect(card).toContainText('SSTNot registered');
  await expect(card.getByText(`For business days from ${businessDay(TRX_HOUR, 1)}; days before it keep the values above:`)).toBeVisible();
  await expect(card).toContainText('W10-2701-32000001, from 1 Jan 2027');

});

test("two tabs of the owner each change a different field: the tab opened first is stopped, never reverting the other tab's change (D-063 2)", async ({ page }) => {
  await signIn(page);
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const name = `KM Tabs ${ssmNumber.slice(-4)} Sdn. Bhd.`;
  const details = { registeredName: name, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' };
  expect(await send(page, ORGANISATION.setLegalEntity, details)).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.legalEntities, {}));
  const card = page.getByTestId(`legal-entity-${ssmNumber}`);
  await card.getByRole('button', { name: 'Change' }).click();
  const stale = page.getByRole('region', { name: `Change ${name}` });
  await expect(stale.getByLabel('Contact number')).toHaveValue('+60123450100');

  const tab = await secondTab(page);
  const tabCard = tab.getByTestId(`legal-entity-${ssmNumber}`);
  await tabCard.getByRole('button', { name: 'Change' }).click();
  const fresh = tab.getByRole('region', { name: `Change ${name}` });
  await fresh.getByLabel('Business activity').fill('Restaurant and cafe');
  await fresh.getByLabel('Contact number').fill('+60123450101');
  await fresh.getByRole('button', { name: 'Save' }).click();
  await expect(tabCard).toContainText('56101 Restaurant and cafe');

  await stale.getByLabel('TIN').fill('C3000000000');
  await stale.getByRole('button', { name: 'Save' }).click();
  await expect(stale.getByText('This legal entity was changed since you opened this form, in another tab or by another owner. Nothing was saved. Cancel and open it again to see the change.')).toBeVisible();
  await tab.reload();
  await expect(tabCard).toContainText('56101 Restaurant and cafe');
  await expect(tabCard).toContainText('C1234567890');
  await expect(tabCard).not.toContainText('C3000000000');
  await tab.close();

  await stale.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toContainText('56101 Restaurant and cafe');
  await expect(card).toContainText('+6012****101');
  await expect(card).not.toContainText('+60123450100');
  await card.getByRole('button', { name: 'Change' }).click();
  await expect(stale.getByLabel('Business activity')).toHaveValue('Restaurant and cafe');
  await expect(stale.getByLabel('Contact number')).toHaveValue('+60123450101');
  await stale.getByLabel('TIN').fill('C3000000000');
  await stale.getByRole('button', { name: 'Save' }).click();
  await expect(card).toContainText('56101 Restaurant and cafe');
  await expect(card).toContainText('C3000000000');
});

test("a form left open is still stopped at Save after the page reloads its rows under it (D-063 2)", async ({ page }) => {
  await signIn(page);
  const brand = await send(page, ORGANISATION.setBrand, { name: 'KampongMala' });
  const outletName = `TRX ${randomUUID().slice(0, 6)}`;
  expect(await send(page, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: outletName, reportingHour: TRX_HOUR })).toMatchObject({ outcome: 'accepted' });
  const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
  const name = `KM Reload ${ssmNumber.slice(-4)} Sdn. Bhd.`;
  const details = { registeredName: name, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' };
  const set = await send(page, ORGANISATION.setLegalEntity, details);
  expect(set).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.legalEntities, {}));
  const card = page.getByTestId(`legal-entity-${ssmNumber}`);
  await card.getByRole('button', { name: 'Change' }).click();
  const stale = page.getByRole('region', { name: `Change ${name}` });
  await expect(stale.getByLabel('Business activity')).toHaveValue('Restaurant');

  expect(await send(page, ORGANISATION.setLegalEntity, { ...details, legalEntityId: created(set, 'legalEntityId'), businessActivity: 'Restaurant and cafe' })).toMatchObject({ outcome: 'accepted' });

  const outletForm = page.getByRole('region', { name: 'Outlets' }).getByRole('form', { name: outletName });
  await outletForm.getByRole('combobox', { name: outletName }).selectOption({ label: name });
  await outletForm.getByRole('button', { name: 'Set' }).click();
  await expect(outletForm).toContainText(`${name}, from ${businessDay(TRX_HOUR)}`);
  await expect(stale.getByLabel('Business activity')).toHaveValue('Restaurant');

  await stale.getByLabel('TIN').fill('C3000000000');
  await stale.getByRole('button', { name: 'Save' }).click();
  await expect(stale.getByText('This legal entity was changed since you opened this form, in another tab or by another owner. Nothing was saved. Cancel and open it again to see the change.')).toBeVisible();
  await stale.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toContainText('56101 Restaurant and cafe');
  await expect(card).toContainText('C1234567890');
});

test("an outlet row the page reloads shows the legal entity the outlet trades under now, never the one it showed before (D-063 2)", async ({ page }) => {
  await signIn(page);
  const brand = await send(page, ORGANISATION.setBrand, { name: 'KampongMala' });
  const outletName = `TRX ${randomUUID().slice(0, 6)}`;
  const outlet = await send(page, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: outletName, reportingHour: TRX_HOUR });
  const entity = async (tag: string) => {
    const ssmNumber = `202601${String(randomInt(100_000, 999_999))}`;
    const set = await send(page, ORGANISATION.setLegalEntity, { registeredName: `KM ${tag} ${ssmNumber.slice(-4)} Sdn. Bhd.`, ssmNumber, oldSsmNumber: null, tin: 'C1234567890', sst: null, msicCode: '56101', businessActivity: 'Restaurant', address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' }, contactNumber: '+60123450100' });
    return { id: created(set, 'legalEntityId'), ssmNumber };
  };
  const first = await entity('First');
  const second = await entity('Second');
  expect(await send(page, ORGANISATION.setOutletLegalEntity, { outletId: created(outlet, 'outletId'), legalEntityId: first.id })).toMatchObject({ outcome: 'accepted' });

  await page.goto(href(routes.legalEntities, {}));
  const pick = page.getByRole('region', { name: 'Outlets' }).getByRole('form', { name: outletName }).getByRole('combobox', { name: outletName });
  await expect(pick).toHaveValue(first.id);

  expect(await send(page, ORGANISATION.setOutletLegalEntity, { outletId: created(outlet, 'outletId'), legalEntityId: second.id })).toMatchObject({ outcome: 'accepted' });
  const card = page.getByTestId(`legal-entity-${first.ssmNumber}`);
  await card.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(pick).toHaveValue(second.id);
});

test("an outlet manager who types the legal entities address is told it is the owner's, and is not sent to sign in again", async ({ browser, page }) => {
  await signIn(page);
  const brand = await send(page, ORGANISATION.setBrand, { name: 'KampongMala' });
  const outlet = await send(page, ORGANISATION.setOutlet, { brandId: created(brand, 'brandId'), name: `TRX ${randomUUID().slice(0, 6)}`, reportingHour: TRX_HOUR });
  const login = { email: `entities-${randomUUID().slice(0, 8)}@ngj.example`, password: 'demo password for e2e only' };
  const added = await page.request.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds: [created(outlet, 'outletId')] } });
  expect(added.status()).toBe(201);
  const manager = await managerPage(browser, login);
  await manager.goto(href(routes.legalEntities, {}));
  await expect(manager.getByText("Legal entities are for the group's owner to see and set. Ask an owner if something here needs changing.")).toBeVisible();
  await expect(manager).toHaveURL(new RegExp(`${href(routes.legalEntities, {})}$`));
  await expect(manager.getByRole('heading', { name: 'Legal entities', level: 1 })).toBeVisible();
  await manager.context().close();
});

async function managerPage(browser: Browser, login: { readonly email: string; readonly password: string }): Promise<Page> {
  const manager = await (await browser.newContext()).newPage();
  await signIn(manager, login);
  return manager;
}
