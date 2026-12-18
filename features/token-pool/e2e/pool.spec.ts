import { randomUUID } from 'node:crypto';
import { unzipSync } from 'fflate';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { E2E, openFromMenu } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { bytesOf, scannedPng } from './scan.ts';

/**
 * Buzzers and clips as an outlet's manager meets the page (fnb-pos
 * docs/spec/token-pool-page.md T1 and T2): they sign in, open Kiosk from the
 * menu, make tokens by how many and delete one by its number, reading the
 * numbers off the page and each code off the stickers it downloads, as a
 * scanner reads them.
 *
 * What no page sets up yet is the owner's, by their own commands: the outlet
 * (no outlet page) and its manager's account (features/staff has no ui).
 *
 * Neither test is tagged with its journey, since part of each promise has no
 * screen: token-pool.make-tokens says a cashier is refused, and a cashier never
 * signs in to the command center (staff-roles R3); token-pool.delete says the
 * delete is recorded with who and when, which no page shows, and that the kiosk
 * refuses the old sticker, which is the station's half.
 */

/** Signs `api` in as the demo group's owner, to set up what no page sets up yet. */
async function ownerApi(api: APIRequestContext): Promise<APIRequestContext> {
  const answer = await api.post('/api/auth/sign-in', { data: { email: E2E.staff.email, password: E2E.staff.password } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return api;
}

/** A test outlet of this test's own, and an outlet manager of it with a sign-in of their own, both added by the owner. */
async function outletWithManager(api: APIRequestContext): Promise<{ readonly email: string; readonly password: string }> {
  const issue = async (op: string, data: object): Promise<Record<string, string>> => {
    const answer = await api.post(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/${op}`, { data });
    const body = (await answer.json()) as { result: { outcome: string; events?: { payload: Record<string, string> }[] } };
    expect(body.result.outcome, op).toBe('accepted');
    return body.result.events?.[0]?.payload ?? {};
  };
  const tag = randomUUID().slice(0, 6);
  const { brandId } = await issue(ORGANISATION.setBrand, { name: `Brand ${tag}` });
  const { outletId = '' } = await issue(ORGANISATION.setOutlet, { brandId, name: `Outlet ${tag}`, reportingHour: 4, trading: 'test' });
  const login = { email: `manager-${tag}@example.com`, password: 'a manager password, test data only' };
  const added = await api.post(`/api/g/${E2E.groupId}/staff-accounts`, { data: { ...login, role: 'outlet-manager', outletIds: [outletId] } });
  expect(((await added.json()) as { outcome: string }).outcome).toBe('added');
  return login;
}

/** Signs in on the sign-in page as a person types it, then opens Buzzers and clips from the menu's Kiosk entry. */
async function openPool(page: Page, login: { readonly email: string; readonly password: string }): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(login.email);
  await page.getByLabel('Password').fill(login.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openFromMenu(page, 'Kiosk');
  await expect(page.getByRole('heading', { name: 'Buzzers and clips', level: 1 })).toBeVisible();
}

/** Makes `count` of a kind from its section as a person does: types how many, reads the numbers the page offers, says yes, and waits until the section's Facts read `shown`. */
async function make(section: Locator, count: number, offered: string, shown: readonly [string, string]): Promise<void> {
  await section.getByRole('textbox', { name: 'How many to make' }).fill(String(count));
  await section.getByRole('button', { name: /^Make (buzzers|clips|more)$/ }).click();
  await expect(section.getByText(offered, { exact: true })).toBeVisible();
  await section.getByRole('button', { name: 'Make them' }).click();
  await expect(section.getByRole('button', { name: 'Make them' })).toHaveCount(0);
  await expect(section.getByRole('definition')).toHaveText([...shown]);
}

/** Deletes one by its number from its section, as a person does: types it, then says yes to the page's question. */
async function remove(section: Locator, number: number): Promise<void> {
  await section.getByRole('textbox', { name: 'Delete a number' }).fill(String(number));
  await section.getByRole('button', { name: 'Delete', exact: true }).click();
  await section.getByRole('button', { name: 'Delete it' }).click();
  await expect(section.getByRole('button', { name: 'Delete it' })).toHaveCount(0);
}

/** The stickers the section's print panel downloads as pictures, for the numbers picked: each file's name and what a scanner reads from it. */
async function stickers(page: Page, section: Locator, which: 'The ones just made' | 'All of them'): Promise<ReadonlyMap<string, string | null>> {
  const picker = section.getByLabel('Which numbers');
  if (which === 'All of them') await picker.selectOption({ label: which });
  else await expect(picker.locator('option:checked')).toHaveText(new RegExp(`^${which} `));
  const [zip] = await Promise.all([page.waitForEvent('download'), section.getByRole('button', { name: 'Download pictures (ZIP)' }).click()]);
  const files = unzipSync(await bytesOf(zip));
  const scanned = new Map<string, string | null>();
  for (const [name, png] of Object.entries(files)) scanned.set(name, await scannedPng(page, png));
  return scanned;
}

/** A field the page marks wrong, with words for the person under it; which words is task 417's, so none are pinned here. */
async function refusedAt(field: Locator): Promise<void> {
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/\S/);
}

test("an outlet's manager makes clips and buzzers by how many: the lowest free numbers of each kind, a delete's gap first, nothing past 999, and every sticker a code no token had before", async ({ page, request }) => {
  const manager = await outletWithManager(await ownerApi(request));
  await openPool(page, manager);
  const clips = page.getByRole('region', { name: 'Clips' });
  const buzzers = page.getByRole('region', { name: 'Buzzers' });

  // Three clips: numbers 1 to 3, each sticker with its own code.
  await make(clips, 3, 'This makes clips 1 to 3.', ['3', '1 to 3']);
  const first = await stickers(page, clips, 'The ones just made');
  expect([...first.keys()]).toEqual(['clip-1.png', 'clip-2.png', 'clip-3.png']);
  for (const code of first.values()) expect(code).toMatch(/^KM-CL-[0-9A-HJKMNP-TV-Z]{12}$/);
  expect(new Set(first.values()).size).toBe(3);

  // Clip 2 is deleted; two more take its gap first, then the next free number.
  await remove(clips, 2);
  await expect(clips.getByRole('definition')).toHaveText(['2', '1, 3']);
  await make(clips, 2, 'This makes clips 2 and 4.', ['4', '1 to 4']);
  const again = await stickers(page, clips, 'The ones just made');
  expect([...again.keys()]).toEqual(['clip-2.png', 'clip-4.png']);
  // Fresh codes: not the deleted clip 2's, nor any other a clip had before.
  for (const code of again.values()) expect([...first.values()]).not.toContain(code);
  expect(new Set(again.values()).size).toBe(2);
  const all = await stickers(page, clips, 'All of them');
  expect(all).toEqual(new Map([['clip-1.png', first.get('clip-1.png')], ['clip-2.png', again.get('clip-2.png')], ['clip-3.png', first.get('clip-3.png')], ['clip-4.png', again.get('clip-4.png')]]));

  // Buzzers number on their own: the first is buzzer 1, though clips 1 to 4 are taken.
  await make(buzzers, 200, 'This makes buzzers 1 to 200.', ['200', '1 to 200']);
  await make(buzzers, 200, 'This makes buzzers 201 to 400.', ['400', '1 to 400']);
  await make(buzzers, 200, 'This makes buzzers 401 to 600.', ['600', '1 to 600']);
  await make(buzzers, 200, 'This makes buzzers 601 to 800.', ['800', '1 to 800']);
  await make(buzzers, 149, 'This makes buzzers 801 to 949.', ['949', '1 to 949']);

  // A second tab of the same manager, still showing 949, so its make reaches the cloud after the first tab fills the last 50.
  const stale = await page.context().newPage();
  await stale.goto(page.url());
  const staleBuzzers = stale.getByRole('region', { name: 'Buzzers' });
  await expect(staleBuzzers.getByRole('definition')).toHaveText(['949', '1 to 949']);
  await make(buzzers, 50, 'This makes buzzers 950 to 999.', ['999', '1 to 999']);

  // The stale tab asks for 10 more: the cloud refuses, the page says so on the field, and nothing passes 999.
  await make(staleBuzzers, 10, 'This makes buzzers 950 to 959.', ['949', '1 to 949']);
  await refusedAt(staleBuzzers.getByRole('textbox', { name: 'How many to make' }));
  await stale.reload();
  await expect(staleBuzzers.getByRole('definition')).toHaveText(['999', '1 to 999']);

  // With all 999 taken, the page offers none: it says so on the field and asks nothing.
  await buzzers.getByRole('textbox', { name: 'How many to make' }).fill('1');
  await buzzers.getByRole('button', { name: 'Make more' }).click();
  await refusedAt(buzzers.getByRole('textbox', { name: 'How many to make' }));
  await expect(buzzers.getByRole('button', { name: 'Make them' })).toHaveCount(0);
  await expect(buzzers.getByRole('definition')).toHaveText(['999', '1 to 999']);
});

test("an outlet's manager deletes a lost clip: it is gone from the page and its stickers, deleting it again is refused, and the clip made next under its number has a new code", async ({ page, request }) => {
  const manager = await outletWithManager(await ownerApi(request));
  await openPool(page, manager);
  const clips = page.getByRole('region', { name: 'Clips' });

  await make(clips, 5, 'This makes clips 1 to 5.', ['5', '1 to 5']);
  const before = await stickers(page, clips, 'All of them');
  const lost = before.get('clip-3.png');
  expect(lost).toMatch(/^KM-CL-/);

  // Clip 3 is lost: the manager deletes it by its number.
  await clips.getByRole('textbox', { name: 'Delete a number' }).fill('3');
  await clips.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(clips.getByText(/^Delete clip 3\?/)).toBeVisible();
  await clips.getByRole('button', { name: 'Delete it' }).click();
  await expect(page.getByText('Clip 3 is deleted.')).toBeVisible();
  await expect(clips.getByRole('definition')).toHaveText(['4', '1 to 2, 4 to 5']);
  const after = await stickers(page, clips, 'All of them');
  expect([...after.keys()]).toEqual(['clip-1.png', 'clip-2.png', 'clip-4.png', 'clip-5.png']);
  expect([...after.values()]).not.toContain(lost);

  // Deleting it again, or clip 6 that was never made, is refused: the field says so and the page asks nothing.
  for (const number of ['3', '6']) {
    const field = clips.getByRole('textbox', { name: 'Delete a number' });
    await field.fill(number);
    await clips.getByRole('button', { name: 'Delete', exact: true }).click();
    await refusedAt(field);
    await expect(clips.getByRole('button', { name: 'Delete it' })).toHaveCount(0);
  }
  await expect(clips.getByRole('definition')).toHaveText(['4', '1 to 2, 4 to 5']);

  // Its number is free: the next clip made is clip 3, with a new code, so the lost clip's sticker matches no clip of the outlet.
  await make(clips, 1, 'This makes clip 3.', ['5', '1 to 5']);
  const remade = await stickers(page, clips, 'All of them');
  expect([...remade.keys()]).toEqual(['clip-1.png', 'clip-2.png', 'clip-3.png', 'clip-4.png', 'clip-5.png']);
  expect(remade.get('clip-3.png')).toMatch(/^KM-CL-/);
  expect([...remade.values()]).not.toContain(lost);
});
