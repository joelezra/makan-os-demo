import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { cliName } from '@makan/contracts';
import { href } from '@makan/contracts/client';
import { E2E, fresh, freshId, freshPhone } from '@makan/command-center/e2e';
import { AddCrewSignUpLink, AdmitCrewMember, RegisterCrewMember, secretHashOf } from '../../crew/domain/index.ts';
import { CREW } from '../../crew/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { routes } from '../domain/values.ts';

type Result = { readonly outcome: string; readonly events?: readonly { readonly payload: Readonly<Record<string, unknown>> }[] };

async function send(request: APIRequestContext, feature: string, command: string, body: object): Promise<Result> {
  const answer = await request.post(`/api/g/${E2E.groupId}/${feature}/${command}`, { data: body });
  return ((await answer.json()) as { result: Result }).result;
}

async function ownerSignedIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(E2E.staff.email);
  await page.getByLabel('Password').fill(E2E.staff.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

const dayAhead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function approvedCrewMemberId(request: APIRequestContext, signedOut: APIRequestContext, outletId: string, name: string, phone: string, pin: string): Promise<string> {
  const linkId = freshId();
  const token = `e2e-swap-link-${freshId()}`;
  const signUpPin = '482913';
  expect((await send(request, CREW.feature, cliName(AddCrewSignUpLink.kind), { linkId, outletId, tokenHash: secretHashOf('sign-up link', '', token), pin: signUpPin, days: 7 })).outcome).toBe('accepted');
  const registered = await send(signedOut, CREW.feature, cliName(RegisterCrewMember.kind), { token, signUpPin, phone, name, pin });
  expect(registered.outcome).toBe('accepted');
  const crewMemberId = String(registered.events?.[0]?.payload['crewMemberId']);
  expect((await send(request, CREW.feature, cliName(AdmitCrewMember.kind), { crewMemberId, outletId })).outcome).toBe('accepted');
  return crewMemberId;
}

async function crewSignedIn(page: Page, phone: string, pin: string): Promise<void> {
  await page.goto(href(routes.staffApp, { groupId: E2E.groupId }));
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('PIN').fill(pin);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Swap a shift' })).toBeVisible();
}

test("a crew member offers a shift to a colleague by name on the phone, and the colleague takes it: it waits on the manager (A7)", async ({ page, browser, request }, info) => {
  await ownerSignedIn(page);
  const outlets = (await (await page.request.get(`/api/g/${E2E.groupId}/${ORGANISATION.feature}/show/${ORGANISATION.outlets}?limit=500`)).json()) as { result: { rows: { outletId: string; name: string }[] } };
  const outletId = outlets.result.rows.find((row) => row.name === E2E.outletManager.outlet)?.outletId ?? '';
  expect(outletId).not.toBe('');
  const aina = { name: fresh('Aina'), phone: freshPhone().e164, pin: '135790' };
  const ben = { name: fresh('Ben'), phone: freshPhone().e164, pin: '864211' };
  const ainaId = await approvedCrewMemberId(page.request, request, outletId, aina.name, aina.phone, aina.pin);
  await approvedCrewMemberId(page.request, request, outletId, ben.name, ben.phone, ben.pin);
  expect((await send(page.request, 'roster', 'set-roster-settings', { graceMinutes: 5, roleLabels: [{ label: 'kitchen', department: 'Kitchen' }], leaveKinds: ['annual', 'medical'], mostLeaveDays: 31, correctionReasons: ['other'] })).outcome).toBe('accepted');
  const day = dayAhead(20);
  expect((await send(page.request, 'roster', 'add-duty', { dutyId: freshId(), outletId, crewMemberId: ainaId, businessDate: day, startsAt: '10:00', endsAt: '18:00', roleLabel: 'kitchen' })).outcome).toBe('accepted');
  expect(['accepted', 'refused']).toContain((await send(page.request, 'roster', 'publish-roster', { outletId, firstDate: day, lastDate: day })).outcome);

  const ainaPhone = await (await browser.newContext()).newPage();
  await crewSignedIn(ainaPhone, aina.phone, aina.pin);
  const swap = ainaPhone.getByRole('region', { name: 'Swap a shift' });
  await swap.getByLabel('Colleague').selectOption({ label: ben.name });
  await swap.getByRole('button', { name: 'Offer shift' }).click();
  await expect(ainaPhone.getByText(`Offered to ${ben.name}. They can take it or decline it.`)).toBeVisible();
  await expect(ainaPhone.getByTestId('staff-app-offer-made')).toContainText(`Waiting on ${ben.name}`);
  await info.attach('offered, on the phone of the crew member who offered', { body: await ainaPhone.screenshot({ fullPage: false }), contentType: 'image/png' });

  const benPhone = await (await browser.newContext()).newPage();
  await crewSignedIn(benPhone, ben.phone, ben.pin);
  const offer = benPhone.getByTestId('staff-app-offer-to-you');
  await expect(offer).toContainText(`From ${aina.name}`);
  await expect(offer).toContainText('10:00 to 18:00');
  await info.attach('offered, on the phone of the colleague', { body: await benPhone.screenshot({ fullPage: false }), contentType: 'image/png' });
  await offer.getByRole('button', { name: 'Take it' }).click();
  await expect(offer).toContainText('You took it. Waiting on your manager.');

  await ainaPhone.reload();
  await expect(ainaPhone.getByTestId('staff-app-offer-made')).toContainText(`${ben.name} took it. Waiting on your manager.`);
  await info.attach('taken, waiting on the manager', { body: await ainaPhone.screenshot({ fullPage: false }), contentType: 'image/png' });
});
