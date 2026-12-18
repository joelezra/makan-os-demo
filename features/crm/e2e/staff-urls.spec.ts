import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { href } from '@makan/contracts/client';
import { E2E, freshPhone } from '@makan/command-center/e2e';
import { routes } from '../domain/values.ts';
import { CODE, awaitCodeSent, fillProfile, openMembers, signIn } from './helpers.ts';

/**
 * Staff pages carry no group in their URL: the signed-in staff member's
 * session names it. The same path shows each group's staff their own group,
 * and an old link with a group id in it opens the new path for that group's
 * staff and is refused for anyone else's.
 */

const staffRoutes = Object.values(routes).filter((route) => route.access === 'staff');
const other = E2E.otherGroup;

/** The group ids the page's API calls name (`/api/g/<id>/...`), as the browser sent them. */
function groupsCalled(page: Page): Set<string> {
  const called = new Set<string>();
  page.on('request', (request) => {
    const found = /\/api\/g\/([^/]+)\//.exec(new URL(request.url()).pathname);
    if (found?.[1] !== undefined) called.add(decodeURIComponent(found[1]));
  });
  return called;
}

const at = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};

test('every crm staff page opens at its path, which names no group', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  for (const route of staffRoutes) {
    expect(route.path).not.toContain(E2E.groupId);
    await page.goto(href(route, {}));
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByText('This page does not exist.')).toHaveCount(0);
    expect(at(page)).toBe(route.path);
  }
});

test('the members page shows each group its own members: staff of another group on the same URL never see them', async ({ page, browser }) => {
  const phone = freshPhone();
  const name = `Aina ${randomUUID().slice(0, 6)}`;
  await page.goto(href(routes.join, { groupId: E2E.groupId }, { s: 'poster-a' }));
  await page.getByLabel('Phone number').fill(phone.typed);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(CODE).fill((await awaitCodeSent(page.request, phone.e164)).code);
  await fillProfile(page, name);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByTestId('member-qr')).toBeVisible();

  const ours = await (await browser.newContext()).newPage();
  const oursCalled = groupsCalled(ours);
  await signIn(ours);
  await openMembers(ours);
  await expect(ours.getByRole('row').filter({ hasText: name })).toBeVisible();
  expect([...oursCalled]).toEqual([E2E.groupId]);

  const theirs = await (await browser.newContext()).newPage();
  const theirsCalled = groupsCalled(theirs);
  await signIn(theirs, other.staff.password, other.staff.email);
  await openMembers(theirs);
  await expect(theirs).toHaveURL(new RegExp(`${href(routes.members, {})}$`));
  await expect(theirs.getByTestId('member-count')).toHaveText('0');
  await expect(theirs.getByText(name)).toHaveCount(0);
  expect([...theirsCalled]).toEqual([other.groupId]);
});

test("an old link to the staff member's own group opens the page at its new path, query and all", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const moved = href(routes.campaigns, {}, { lang: 'en' });
  await page.goto(`/g/${E2E.groupId}${moved}`);
  await expect.poll(() => at(page)).toBe(moved);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
});

test('an old link opened signed out goes through sign-in, then to the new path', async ({ page }) => {
  await page.goto(`/g/${E2E.groupId}${href(routes.campaigns, {})}`);
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect.poll(() => at(page)).toBe(href(routes.campaigns, {}));
});

test("an old link to another group's id is refused: the page reads nothing of that group", async ({ page }) => {
  const called = groupsCalled(page);
  await signIn(page, other.staff.password, other.staff.email);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const old = `/g/${E2E.groupId}${href(routes.members, {})}`;
  await page.goto(old);
  await expect(page.getByRole('heading', { name: 'This link is for another group' })).toBeVisible();
  expect(at(page)).toBe(old);
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toHaveCount(0);
  expect([...called]).not.toContain(E2E.groupId);
});
