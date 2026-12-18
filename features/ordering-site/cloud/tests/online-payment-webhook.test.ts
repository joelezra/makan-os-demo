import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId, type Actor, type AnyFeature, type WebhookRequest } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { numberedId } from '@makan/cloud/testing';
import { ListingSet, feature as menu } from '../../../menu-catalogue/domain/index.ts';
import { ORDER_SOURCES } from '../../../menu-catalogue/domain/values.ts';
import { SetMenuItem } from '../../../menu-item-list/domain/index.ts';
import { BrandSet, LegalEntitySet, OutletLegalEntitySet, OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { onlinePayment } from '../../../../seams/online-payment/port/index.ts';
import { onlineDraftPayments, onlinePaymentWebhook } from '../../domain/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c9101');
const owner: Actor = { kind: 'staff', staffId: StaffId.parse(numberedId(201)), role: 'owner' };
const customer: Actor = { kind: 'customer' };
const AT = '2026-12-08T04:10:00.000Z';
const route = `/webhooks/online-payment/emulator`;

let cloud: Cloud;

const emulator = () => {
  const found = cloud.emulators?.[onlinePayment.name];
  if (found === undefined) throw new Error('the cloud runs no online payment emulator');
  return found;
};

function emitting(other: AnyFeature, event: { readonly kind: string }): string {
  const [only, ...more] = Object.entries(other.commands).filter(([, entry]) => entry.emits.includes(event.kind));
  if (only === undefined || more.length > 0) throw new Error(`${other.name}: not one command emits '${event.kind}'`);
  return only[0];
}

async function accepted(actor: Actor, kind: string, body: object): Promise<Readonly<Record<string, unknown>>> {
  const answer = await cloud.runtime.execute(groupId, actor, { kind, body });
  if (answer.outcome !== 'accepted') throw new Error(`'${kind}' was answered ${JSON.stringify(answer)}`);
  return { ...(answer.events[0]?.payload as object), minted: answer.minted?.[0] };
}

async function onSale(name: string, price: object, orderSources: readonly string[]): Promise<{ readonly itemId: string; readonly listingId: string }> {
  const itemId = String((await accepted(owner, SetMenuItem.kind, { name }))['itemId']);
  const listed = await accepted(owner, emitting(menu, ListingSet), { itemId, price, position: 1, orderSources, optionGroups: [] });
  return { itemId, listingId: String(listed['listingId']) };
}

async function aCardPaymentWithItsCheckoutOpen(): Promise<{ readonly draftId: string; readonly railRef: string }> {
  const brandId = String((await accepted(owner, emitting(organisation, BrandSet), { name: 'Kampong Mala' }))['brandId']);
  const outletId = String((await accepted(owner, emitting(organisation, OutletSet), { brandId, name: 'TRX', reportingHour: 4, market: 'MY' }))['outletId']);
  const legal = {
    registeredName: 'Webhook Online Sdn. Bhd.',
    ssmNumber: '202601000101',
    oldSsmNumber: null,
    tin: 'C1000000000',
    sst: null,
    msicCode: '56101',
    businessActivity: 'Restaurant',
    address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
    contactNumber: '+60123450100',
  };
  const legalEntityId = String((await accepted(owner, emitting(organisation, LegalEntitySet), legal))['legalEntityId']);
  await accepted(owner, emitting(organisation, OutletLegalEntitySet), { outletId, legalEntityId });
  const everywhere = [...ORDER_SOURCES];
  const base = await onSale('Webhook soup', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, everywhere);
  const spice = await onSale('Webhook spice', { section: 'spice', chillies: 2 }, everywhere);
  const tea = await onSale('Webhook tea', { section: 'drink', unitPrice: 350 }, everywhere);
  const rice = await onSale('Webhook rice', { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } }, ['ordering site']);
  const settings = { open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: { from: '00:00', until: '23:55', slotMinutes: 5, leadMinutes: 0, ordersPerSlot: null } };
  await accepted(owner, 'set ordering site settings', { outletId, settings });
  const started = await accepted(customer, 'start online draft', { outletId, fulfilment: 'pickup', when: { kind: 'asap' }, displayName: 'Aisha', entry: { kind: 'direct', campaignId: null } });
  const draftId = String(started['draftId']);
  const dinerKey = String(started['minted']);
  const lines = {
    bowls: [{ bowlId: numberedId(211), base: base.listingId, spice: spice.listingId, fill: [{ ingredient: rice.listingId, portions: 6 }], choices: [] }],
    drinks: [{ lineId: numberedId(212), listing: tea.listingId, choices: [], count: 1 }],
    snacks: [],
  };
  await accepted(customer, 'set diner lines', { dinerKey, revision: 1, lines });
  const priced = await cloud.runtime.execute(groupId, customer, { kind: 'start share payment', body: { dinerKey, family: 'card', seenTotal: 0 } });
  const seenTotal = priced.outcome === 'refused' ? priced.detail?.['total'] : undefined;
  if (typeof seenTotal !== 'number') throw new Error(`the total was answered ${JSON.stringify(priced)}`);
  await accepted(customer, 'start share payment', { dinerKey, family: 'card', seenTotal });
  await cloud.dispatcher.runOnce(groupId);
  const [payment] = await paymentsOf(draftId);
  if (payment?.railRef === undefined || payment.railRef === null) throw new Error('the checkout did not open');
  return { draftId, railRef: payment.railRef };
}

const paymentsOf = async (draftId: string) => (await cloud.store.projections.get(onlineDraftPayments, groupId, draftId))?.payments ?? [];

const post = (delivery: WebhookRequest, rawBody = delivery.rawBody) => {
  const signature = delivery.headers.get('x-emulator-signature');
  return cloud.app.request(route, { method: 'POST', body: rawBody, headers: { 'content-type': 'application/json', ...(signature !== null && { 'x-emulator-signature': signature }) } });
};

const kindsSince = async (count: number) => (await cloud.store.readStream(groupId, 0, 500)).slice(count).map((event) => event.kind);
const eventCount = async () => (await cloud.store.readStream(groupId, 0, 500)).length;

beforeEach(async () => {
  cloud = await buildCloud({
    identityKeySecret: new TextEncoder().encode('online-payment-webhook-test-secret'),
    cardCodeKeys: { mintWith: 1, keys: new Map([[1, new TextEncoder().encode('online-payment-webhook-test-code-key-0001')]]) },
    staffDevToken: { token: 'online-payment-webhook-dev-token', staffId: StaffId.parse(numberedId(201)), groupId },
    passwordCost: { N: 2 ** 10, r: 8, p: 1 },
    wakeDispatcher: false,
    clock: () => Instant.parse(AT),
  });
});
afterEach(async () => {
  await cloud.close();
});

describe(`the payment rail's webhook, heard at POST ${route} as system:${onlinePaymentWebhook.name}`, () => {
  it("a signed delivery that a payment is held records it, issues the online bill and sends the order to the kitchen; the same delivery again records nothing new", async () => {
    emulator().arm('held');
    const { railRef } = await aCardPaymentWithItsCheckoutOpen();
    const deliveries = emulator().deliveries();
    expect(deliveries.map((delivery) => emulator().hear(delivery))).toEqual([{ railRef, answer: expect.objectContaining({ status: 'held' }) as unknown }]);
    const [held] = deliveries;
    if (held === undefined) throw new Error('the emulator sent no webhook');

    const before = await eventCount();
    expect((await post(held)).status).toBe(200);
    expect(await kindsSince(before)).toEqual(['share payment held', 'online bill issued', 'online order sent to kitchen']);
    const events = (await cloud.store.readStream(groupId, 0, 500)).slice(before);
    expect(events.map((event) => event.actor)).toEqual(events.map(() => ({ kind: 'system', process: 'online-payment' })));

    const after = await eventCount();
    expect((await post(held)).status).toBe(200);
    expect(await eventCount()).toBe(after);
  });

  it('a tampered delivery is answered 401 and records nothing', async () => {
    emulator().arm('held');
    const { railRef } = await aCardPaymentWithItsCheckoutOpen();
    const [held] = emulator().deliveries();
    if (held === undefined) throw new Error('the emulator sent no webhook');
    const before = await eventCount();
    expect((await post(held, held.rawBody.replace(railRef, `${railRef}x`))).status).toBe(401);
    expect((await post({ rawBody: held.rawBody, headers: { get: () => null } })).status).toBe(401);
    expect(await eventCount()).toBe(before);
  });

  it('webhook only: the diner never comes back from the checkout and the rail cannot be asked, and the webhook alone gets the order to the kitchen', async () => {
    emulator().arm('webhook-only');
    const { draftId } = await aCardPaymentWithItsCheckoutOpen();
    const before = await eventCount();
    for (const delivery of emulator().deliveries()) expect((await post(delivery)).status).toBe(200);
    expect(await kindsSince(before)).toContain('online order sent to kitchen');
    expect((await cloud.store.readStream(groupId, 0, 500)).some((event) => event.kind === 'returned from checkout')).toBe(false);
    await cloud.dispatcher.runOnce(groupId);
    expect(await paymentsOf(draftId)).toMatchObject([{ state: 'captured' }]);
  });

  it('duplicate webhook: the rail sends every delivery twice, and the second records nothing', async () => {
    emulator().arm('duplicate-webhook');
    await aCardPaymentWithItsCheckoutOpen();
    const [first, second, ...rest] = emulator().deliveries();
    if (first === undefined || second === undefined) throw new Error('the emulator did not send the webhook twice');
    expect(rest).toEqual([]);
    expect((await post(first)).status).toBe(200);
    const after = await eventCount();
    expect((await post(second)).status).toBe(200);
    expect(await eventCount()).toBe(after);
    expect((await cloud.store.readStream(groupId, 0, 500)).filter((event) => event.kind === 'online bill issued')).toHaveLength(1);
  });

  it('a delivery about a checkout no share payment holds is nothing to do, answered 200, and asks the rail nothing', async () => {
    emulator().arm('declined');
    const railRef = await anotherCheckout();
    const resolve = vi.spyOn(emulator(), 'resolve');
    const before = await eventCount();
    expect((await post(emulator().webhookFor(railRef))).status).toBe(200);
    expect(await eventCount()).toBe(before);
    expect(resolve).not.toHaveBeenCalled();
  });
});

async function anotherCheckout(): Promise<string> {
  const opened = await emulator().open({ paymentId: numberedId(250), amount: 100 as never, idempotencyKey: 'a checkout no group holds' });
  if (opened.status !== 'opened') throw new Error('the emulator did not open a checkout');
  return opened.railRef;
}
