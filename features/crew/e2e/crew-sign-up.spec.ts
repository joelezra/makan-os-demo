import { expect, test, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts';
import { href } from '@makan/contracts/client';
import { E2E, fresh, freshId, freshPhone } from '@makan/command-center/e2e';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { AddCrewSignUpLink, AdmitCrewMember, EndCrewMember, RegisterCrewMember, SignInCrewMember, crewMembers, secretHashOf } from '../domain/index.ts';
import { CREW, SIGN_UP_TOKEN_PARAM, routes } from '../domain/values.ts';

async function ownerSignedIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

test('a new crew member signs up on their phone through the link and its PIN, and waits on the Crew page for a manager to approve them (A2)', async ({ page, browser }) => {
  await ownerSignedIn(page);
  const outlets = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.outlets}?limit=500`)).json()) as { result: { rows: { outletId: string; name: string }[] } };
  const outletId = outlets.result.rows.find((row) => row.name === E2E.outletManager.outlet)?.outletId ?? '';
  expect(outletId).not.toBe('');
  const linkId = freshId();
  const token = `e2e-crew-link-${freshId()}`;
  const signUpPin = '275019';
  const added = await page.request.post(`/api/g/${E2E.groupId}/${CREW.feature}/${cliName(AddCrewSignUpLink.kind)}`, { data: { linkId, outletId, tokenHash: secretHashOf('sign-up link', '', token), pin: signUpPin, days: 7 } });
  expect(((await added.json()) as { result: { outcome: string } }).result.outcome).toBe('accepted');

  const name = fresh('Nadia');
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(`${href(routes.crewJoin, { groupId: E2E.groupId })}?${SIGN_UP_TOKEN_PARAM}=${token}`);
  await expect(phone.getByRole('heading', { name: 'Join the crew' })).toBeVisible();
  await phone.getByLabel('PIN from your manager', { exact: true }).fill(signUpPin);
  await phone.getByLabel('Your phone number', { exact: true }).fill(freshPhone().typed);
  await phone.getByLabel('Your name', { exact: true }).fill(name);
  await phone.getByLabel('Choose your own PIN', { exact: true }).fill('630184');
  await phone.getByLabel('Type your PIN again', { exact: true }).fill('630184');
  await phone.getByRole('button', { name: 'Sign up' }).click();
  await expect(phone.getByRole('heading', { name: 'You are signed up' }).first()).toBeVisible();

  await page.goto(href(routes.crewMembers, {}));
  await expect(page.getByRole('heading', { name: 'Crew', level: 1 })).toBeVisible();
  const waiting = page.getByTestId('crew-waiting').filter({ hasText: name });
  await expect(waiting).toBeVisible();
  await expect(waiting.getByRole('button', { name: 'Approve' })).toBeVisible();
});

test('a crew member who was ended is signed out at once: the pass their phone holds reads nothing more, and their PIN signs in no longer (A3)', async ({ page, browser }) => {
  await ownerSignedIn(page);
  const outlets = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.outlets}?limit=500`)).json()) as { result: { rows: { outletId: string; name: string }[] } };
  const outletId = outlets.result.rows.find((row) => row.name === E2E.outletManager.outlet)?.outletId ?? '';
  expect(outletId).not.toBe('');
  const post = async (request: typeof page.request, kind: string, data: object, headers: Record<string, string> = {}) =>
    ((await (await request.post(`/api/g/${E2E.groupId}/${CREW.feature}/${cliName(kind)}`, { data, headers })).json()) as { result: { outcome: string; events?: { kind: string; payload: Record<string, unknown> }[] } }).result;
  const linkId = freshId();
  const token = `e2e-crew-end-${freshId()}`;
  expect((await post(page.request, AddCrewSignUpLink.kind, { linkId, outletId, tokenHash: secretHashOf('sign-up link', '', token), pin: '602184', days: 7 })).outcome).toBe('accepted');
  const phoneContext = await browser.newContext();
  const phone = freshPhone().e164;
  const registered = await post(phoneContext.request, RegisterCrewMember.kind, { token, signUpPin: '602184', phone, name: fresh('Farid'), pin: '731905' });
  const crewMemberId = String(registered.events?.[0]?.payload['crewMemberId']);
  expect((await post(page.request, AdmitCrewMember.kind, { crewMemberId, outletId })).outcome).toBe('accepted');
  const pass = `e2e-pass-${freshId().replace(/-/g, '')}`;
  const signedIn = await post(phoneContext.request, SignInCrewMember.kind, { phone, pin: '731905', pass });
  expect(signedIn.events?.map((event) => event.kind)).toEqual(['crew member signed in']);
  const ownRow = () => phoneContext.request.get(`/api/g/${E2E.groupId}/${CREW.feature}/show/${crewMembers.name}`, { headers: { authorization: `Crew ${pass}` } });
  expect((await ownRow()).ok()).toBe(true);

  expect((await post(page.request, EndCrewMember.kind, { crewMemberId, outletId })).outcome).toBe('accepted');
  expect((await ownRow()).ok()).toBe(false);
  const again = await post(phoneContext.request, SignInCrewMember.kind, { phone, pin: '731905', pass: `${pass}x` });
  expect(again).toMatchObject({ outcome: 'accepted', events: [] });
  await phoneContext.close();
});
