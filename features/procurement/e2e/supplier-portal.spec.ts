import { expect, test, type APIRequestContext } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { addedSupplier, fresh, send, signInAsOwner, stockedWarehouse } from './helpers.ts';

async function lastLinkTo(request: APIRequestContext, email: string): Promise<string> {
  let link = '';
  await expect
    .poll(async () => {
      const answer = await request.get(`/__emulator/outbound-message/${encodeURIComponent(email)}`, { maxRetries: 1 });
      if (!answer.ok()) return null;
      const sent = (await answer.json()) as { readonly message: string; readonly link: string };
      link = sent.message === 'sign-in link' ? sent.link : '';
      return link === '' ? null : link;
    })
    .not.toBeNull();
  const url = new URL(link);
  return `${url.pathname}${url.search}`;
}

async function lastSentTo(request: APIRequestContext, key: string): Promise<{ readonly message: string; readonly channel: string; readonly orderNumber: string | null } | null> {
  const answer = await request.get(`/__emulator/outbound-message/${encodeURIComponent(key)}`, { maxRetries: 1 });
  return answer.ok() ? ((await answer.json()) as { readonly message: string; readonly channel: string; readonly orderNumber: string | null }) : null;
}

test('a supplier contact signs in with an emailed link, is emailed each order sent to them, sees only the order sent to its supplier with the warehouse address and its items, confirms one order and proposes a change to another', async ({ browser, page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { stockLocationId, stockItemId, item, warehouse } = await stockedWarehouse(page, run, 10_000);
  const supplierId = await addedSupplier(page, run);
  const email = `orders-${run.toLowerCase()}@example.com`;
  await send(page, 'procurement', 'add-supplier-contact', { supplierId, name: 'Ah Seng', email });
  const raise = async (grams: number) => {
    const purchaseOrderId = await send(page, 'procurement', 'raise-purchase-order', { stockLocationId, supplierId, wantedBy: '2099-01-15', lines: [{ stockItemId, baseUnits: grams, costSen: grams * 3 }] }, 'purchaseOrderId');
    await send(page, 'procurement', 'send-purchase-order', { purchaseOrderId, way: 'portal' });
  };

  const supplier = await (await browser.newContext()).newPage();
  await supplier.goto(`/supplier/${E2E.groupId}`);
  await expect(supplier.getByRole('heading', { name: 'Sign in to the supplier portal' })).toBeVisible();
  await supplier.getByLabel('Email').fill(email);
  await supplier.getByRole('button', { name: 'Email me a link' }).click();
  await expect(supplier.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await supplier.goto(await lastLinkTo(supplier.request, email));
  await expect(supplier.getByRole('heading', { name: 'Your purchase orders' })).toBeVisible();
  expect(supplier.url()).not.toContain('token=');
  await raise(40_000);
  await raise(5_000);
  await expect.poll(async () => (await lastSentTo(supplier.request, email))?.message ?? null).toBe('new order');
  await supplier.reload();
  const rows = supplier.getByRole('row').filter({ hasText: warehouse });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Waiting on you');
  await expect(rows.first()).toContainText('RM');

  await rows.filter({ hasText: 'RM1,200' }).getByRole('button', { name: /^Open PO-/ }).click();
  const sheet = supplier.getByRole('dialog');
  await expect(sheet).toContainText('Lot 12, Jalan Utas 15/7, Shah Alam');
  await expect(sheet).toContainText(item);
  await expect(sheet).toContainText('40 kg');
  await supplier.screenshot({ path: test.info().outputPath('supplier-order.png') });
  await sheet.getByRole('button', { name: 'Confirm order' }).click();
  await expect(supplier.getByRole('status').filter({ hasText: 'confirmed' })).toBeVisible();
  await expect(rows.filter({ hasText: 'RM1,200' })).toContainText('Confirmed');

  await rows.filter({ hasText: 'RM150' }).getByRole('button', { name: /^Open PO-/ }).click();
  await sheet.getByRole('button', { name: 'Propose a change' }).click();
  await sheet.getByLabel(`${item} (kg)`).fill('3');
  await supplier.screenshot({ path: test.info().outputPath('supplier-propose.png') });
  await sheet.getByRole('button', { name: 'Send proposal' }).click();
  await expect(supplier.getByRole('status').filter({ hasText: 'sent' })).toBeVisible();
  await expect(rows.filter({ hasText: 'RM150' })).toContainText('Change proposed');
  await supplier.screenshot({ path: test.info().outputPath('supplier-orders.png') });

  await openFromMenu(page, 'Purchase orders');
  const staffRow = page.getByRole('row').filter({ hasText: `Ah Seng ${run}` }).filter({ hasText: 'Change proposed' });
  await staffRow.getByRole('button', { name: /^Open PO-/ }).click();
  const staffSheet = page.getByRole('dialog');
  await expect(staffSheet).toContainText("Supplier's proposed change");
  await expect(staffSheet).toContainText('3 kg');
  await staffSheet.getByRole('button', { name: 'Agree to the change' }).click();
  await expect(page.getByRole('status').filter({ hasText: "confirmed with the supplier's change" })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: `Ah Seng ${run}` }).filter({ hasText: 'RM90' })).toContainText('Confirmed');
});

test('a manager raises a purchase order on the page, is told a supplier with no portal contact cannot get it on the portal, marks it sent outside the portal, changes its quantity (a part gram refused, the cost following the quantity) and confirms it for the supplier', async ({ page }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { item, warehouse } = await stockedWarehouse(page, run, 10_000);
  await addedSupplier(page, run);
  await openFromMenu(page, 'Purchase orders');
  await page.getByRole('button', { name: 'Raise order' }).click();
  const sheet = page.getByRole('dialog', { name: 'Raise a purchase order' });
  await sheet.getByLabel('Warehouse').selectOption({ label: warehouse });
  await sheet.getByLabel('Supplier').selectOption({ label: `Ah Seng ${run}` });
  await sheet.getByLabel('Wanted by').fill('2099-02-01');
  await sheet.getByLabel('Item', { exact: true }).selectOption({ label: `C${run} ${item}` });
  await sheet.getByLabel('Quantity (kg)').fill('12.5');
  await sheet.getByLabel(/Expected cost/).fill('375');
  await page.screenshot({ path: test.info().outputPath('raise-order.png') });
  await sheet.getByRole('button', { name: 'Raise order' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Purchase order raised.' })).toBeVisible();

  const row = page.getByRole('row').filter({ hasText: `Ah Seng ${run}` });
  await expect(row).toContainText('Raised');
  await expect(row).toContainText('RM375');
  await row.getByRole('button', { name: /^Open PO-/ }).click();
  const order = page.getByRole('dialog');
  await expect(order).toContainText('12.5 kg');
  await order.getByRole('button', { name: 'Send on the portal' }).click();
  await expect(order.getByText('This supplier has no contact on the portal yet. Add one, or mark the order sent outside the portal.')).toBeVisible();
  await order.getByRole('button', { name: 'Mark sent outside the portal' }).click();
  await expect(row).toContainText('Waiting on supplier');
  await row.getByRole('button', { name: /^Open PO-/ }).click();
  await order.getByRole('button', { name: 'Change order' }).click();
  await expect(order.getByLabel('Quantity (kg)')).toHaveValue('12.5');
  await order.getByLabel('Quantity (kg)').fill('10.0005');
  await order.getByRole('button', { name: 'Save changes' }).click();
  await expect(order.getByText('Type the weight to the gram, at most 3 decimal places.')).toBeVisible();
  await order.getByLabel('Quantity (kg)').fill('10');
  await expect(order.getByLabel(/Expected cost/)).toHaveValue('300.00');
  await order.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: /PO-\d+ changed\./ })).toBeVisible();
  await expect(row).toContainText('RM300');
  await expect(row).toContainText('Waiting on supplier');
  await row.getByRole('button', { name: /^Open PO-/ }).click();
  await order.getByRole('button', { name: 'Confirm for the supplier' }).click();
  await expect(row).toContainText('Confirmed');
});

test('the owner sets purchasing settings from the menu: a sign-off amount and no reminder, with suppliers seeing prices; a reminder past a week is refused in words; a sent order changed above the sign-off amount is refused in words that say to withdraw it and raise a new one', async ({ page }) => {
  await signInAsOwner(page);
  await openFromMenu(page, 'Purchasing settings');
  await expect(page.getByRole('heading', { name: 'Purchasing settings', level: 1 })).toBeVisible();
  const reminder = page.getByLabel(/Remind the supplier after/);
  await expect(reminder).toHaveValue('24');
  await reminder.fill('200');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Type a whole number of hours from 1 to 168, or leave it empty.')).toBeVisible();

  await page.getByLabel(/Sign-off needed above/).fill('5000');
  await reminder.fill('');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Sign-off needed above/)).toHaveValue('5000');
  await expect(page.getByLabel('Suppliers see expected prices on the portal')).toBeChecked();
  await expect(reminder).toHaveValue('');
  await page.screenshot({ path: test.info().outputPath('purchasing-settings.png') });

  try {
    const run = fresh();
    const { stockLocationId, stockItemId } = await stockedWarehouse(page, run, 10_000);
    const supplierId = await addedSupplier(page, run);
    const purchaseOrderId = await send(page, 'procurement', 'raise-purchase-order', { stockLocationId, supplierId, wantedBy: '2099-03-01', lines: [{ stockItemId, baseUnits: 20_000, costSen: 400_000 }] }, 'purchaseOrderId');
    await send(page, 'procurement', 'send-purchase-order', { purchaseOrderId, way: 'outside portal' });
    await openFromMenu(page, 'Purchase orders');
    const row = page.getByRole('row').filter({ hasText: `Ah Seng ${run}` });
    await expect(row).toContainText('Waiting on supplier');
    await row.getByRole('button', { name: /^Open PO-/ }).click();
    const order = page.getByRole('dialog');
    await order.getByRole('button', { name: 'Change order' }).click();
    await order.getByLabel(/Expected cost/).fill('6000');
    await order.getByRole('button', { name: 'Save changes' }).click();
    await expect(order.getByText('This change takes a sent order above the sign-off amount, so it is not made. Withdraw the order and raise a new one for sign-off.')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('change-past-sign-off.png') });
    await page.reload();
    await expect(row).toContainText('RM4,000');
  } finally {
    await openFromMenu(page, 'Purchasing settings');
    await page.getByLabel(/Sign-off needed above/).fill('');
    await reminder.fill('24');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Settings saved.')).toBeVisible();
  }
});

test('the owner adds a supplier contact on the page, who is emailed an invitation and listed by name; the same email again is refused in words; the email and number show on request; removing the contact erases the name', async ({ page, request }) => {
  const run = fresh();
  await signInAsOwner(page);
  await addedSupplier(page, run);
  const email = `sales-${run.toLowerCase()}@example.com`;
  await openFromMenu(page, 'Supplier contacts');
  const add = async () => {
    await page.getByRole('button', { name: 'Add contact' }).click();
    const sheet = page.getByRole('dialog', { name: 'Add a supplier contact' });
    await sheet.getByLabel('Supplier').selectOption({ label: `Ah Seng ${run}` });
    await sheet.getByLabel('Name').fill('Mei Ling');
    await sheet.getByLabel('Email').fill(email);
    await sheet.getByLabel(/WhatsApp number/).fill('012-345 6789');
    await sheet.getByRole('button', { name: 'Add contact' }).click();
    return sheet;
  };
  await add();
  await expect(page.getByRole('status').filter({ hasText: 'Contact added.' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: `Ah Seng ${run}` });
  await expect(row).toContainText('Mei Ling');
  await expect(row).toContainText('Can sign in');
  await expect(row).toContainText('Not yet');
  await expect
    .poll(async () => {
      const answer = await request.get(`/__emulator/outbound-message/${encodeURIComponent(email)}`, { maxRetries: 1 });
      return answer.ok() ? ((await answer.json()) as { readonly message: string }).message : null;
    })
    .toBe('invitation');
  await page.screenshot({ path: test.info().outputPath('supplier-contacts.png') });

  const again = await add();
  await expect(again.getByText('That email is a supplier contact already.')).toBeVisible();
  await again.getByRole('button', { name: 'Close' }).click();

  await row.getByRole('button', { name: 'Open Mei Ling' }).click();
  const contact = page.getByRole('dialog', { name: 'Mei Ling' });
  await expect(contact).not.toContainText(email);
  await contact.getByRole('button', { name: 'Show email and number' }).click();
  await expect(contact).toContainText(email);
  await expect(contact).toContainText('+60123456789');
  await page.screenshot({ path: test.info().outputPath('supplier-contact-shown.png') });
  await contact.getByRole('button', { name: 'Remove contact' }).click();
  await contact.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Contact removed.' })).toBeVisible();
  await expect(row).toContainText('Removed');
  await expect(row).toContainText('Erased');
});

test("the owner turns WhatsApp off for new orders on the messages page; WhatsApp is not offered for a change answered; a new order then reaches the contact by email alone and the log shows it by name", async ({ page, request }) => {
  const run = fresh();
  await signInAsOwner(page);
  const { stockLocationId, stockItemId } = await stockedWarehouse(page, run, 10_000);
  const supplierId = await addedSupplier(page, run);
  const email = `notices-${run.toLowerCase()}@example.com`;
  const number = '+60123450103';
  await send(page, 'procurement', 'add-supplier-contact', { supplierId, name: `Mei Ling ${run}`, email, whatsapp: number });

  await openFromMenu(page, 'Messages to suppliers');
  await expect(page.getByRole('heading', { name: 'Messages to suppliers', level: 1 })).toBeVisible();
  const whatsAppOnNew = page.getByLabel('New order on WhatsApp');
  await expect(page.getByLabel('New order by email')).toBeChecked();
  await expect(whatsAppOnNew).toBeChecked();
  await expect(page.getByLabel('Change answered by email')).toBeChecked();
  await expect(page.getByLabel('Change answered on WhatsApp')).toHaveCount(0);
  await whatsAppOnNew.uncheck();
  await page.getByRole('button', { name: 'Save message settings' }).click();
  await expect(page.getByText('Message settings saved.')).toBeVisible();
  await page.reload();
  await expect(whatsAppOnNew).not.toBeChecked();

  const purchaseOrderId = await send(page, 'procurement', 'raise-purchase-order', { stockLocationId, supplierId, wantedBy: '2099-01-15', lines: [{ stockItemId, baseUnits: 2_000, costSen: 6_000 }] }, 'purchaseOrderId');
  await send(page, 'procurement', 'send-purchase-order', { purchaseOrderId, way: 'portal' });
  await expect.poll(async () => (await lastSentTo(request, email))?.message ?? null).toBe('new order');
  expect((await lastSentTo(request, email))?.orderNumber).toMatch(/^PO-\d{6}$/);
  await page.reload();
  const logged = page.getByRole('row').filter({ hasText: `Mei Ling ${run}` });
  await expect(logged).toHaveCount(1);
  await expect(logged).toContainText('New order');
  await expect(logged).toContainText('Email');
  await expect(logged).toContainText('Sent');
  expect(await lastSentTo(request, number)).toBeNull();
  await page.screenshot({ path: test.info().outputPath('supplier-notices.png') });

  await whatsAppOnNew.check();
  await page.getByRole('button', { name: 'Save message settings' }).click();
  await expect(page.getByText('Message settings saved.')).toBeVisible();
});
