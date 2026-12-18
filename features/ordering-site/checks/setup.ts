import type { z } from 'zod';
import type { AnyFeature } from '@makan/contracts';
import { payloadOf, type CheckContext, type CommandName } from '@makan/cli/kit';
import { ORDER_SOURCES } from '../../menu-catalogue/domain/values.ts';
import { ListingSet, feature as menu } from '../../menu-catalogue/domain/index.ts';
import { ItemCreated, SetMenuItem, feature as itemList } from '../../menu-item-list/domain/index.ts';
import { anOutlet } from '../../organisation/checks/index.ts';
import { LegalEntitySet, OutletLegalEntitySet, feature as organisation } from '../../organisation/domain/index.ts';
import { AutomaticOfferTermsEntry, OnlineReceiptCounterRow, OpenOnlineDraftsRow, automaticOfferTerms, type OpenOnlineDraft, type feature } from '../domain/index.ts';

type Site = CheckContext<typeof feature>;

/** The customer a diner's page acts as: anonymous, named only by the diner key it holds. */
export const customer = { kind: 'customer' } as const;

/** The payment rail's own answers, as the webhook route and the payment processes send them. */
export const railSystem = { kind: 'system', process: 'online-payment' } as const;

/** Open, pickup only, asap or a slot: slots every 5 minutes all day, none sooner than now, at most `ordersPerSlot` paid orders each. */
export const openSettings = (ordersPerSlot: number | null = null) =>
  ({ open: true, pickup: true, delivery: false, groupOrders: false, payWindowMinutes: 10, lateShareMinutes: 5, cutOffMinutes: null, pickupSlots: { from: '00:00', until: '23:55', slotMinutes: 5, leadMinutes: 0, ordersPerSlot } }) as const;

/** The check's own outlet's menu on the ordering site: a soup base, a spice level, an ingredient sold by the 50 g portion and a drink, each a listing id, and the items behind them. */
export interface SiteMenu {
  readonly base: string;
  readonly spice: string;
  readonly ingredient: string;
  readonly ingredientItem: string;
  readonly drink: string;
  readonly drinkItem: string;
}

export interface SiteOutlet {
  readonly outletId: string;
  readonly menu: SiteMenu;
}

const MALAYSIA_OFFSET_MINUTES = 8 * 60;

/** The one command of another feature that emits `event`, read from its manifest, so no other feature's name is spelled here (F04). */
export function emitting<F extends AnyFeature>(other: F, event: { readonly kind: string }): CommandName<F> {
  const found = Object.entries(other.commands).filter(([, entry]) => entry.emits.includes(event.kind));
  const [only, ...more] = found;
  if (only === undefined || more.length > 0) throw new Error(`${other.name}: ${String(found.length)} commands emit '${event.kind}', not one`);
  return only[0];
}

async function onSale(t: Site, name: string, price: object, orderSources: readonly string[]): Promise<{ readonly itemId: string; readonly listingId: string }> {
  const itemId = String(payloadOf(await t.alongside(itemList).run(SetMenuItem.kind, { name }), ItemCreated.kind)['itemId']);
  const listed = await t.alongside(menu).run(emitting(menu, ListingSet), { itemId, price, position: 1, orderSources, optionGroups: [] } as never);
  return { itemId, listingId: String(payloadOf(listed, ListingSet.kind)['listingId']) };
}

/**
 * A new Malaysian outlet trading under a legal entity of its own (an online
 * bill names its company), its ordering site open with `settings`, and a
 * small menu on sale there. Each name and SSM number is the run's own, so the
 * check runs again on a kept emulator.
 */
export async function anOrderingOutlet(t: Site, settings: ReturnType<typeof openSettings> = openSettings()): Promise<SiteOutlet> {
  const org = t.alongside(organisation);
  const outletId = await anOutlet(org, 4, 'MY');
  const tag = t.freshPhone().slice(-6);
  const legal = {
    registeredName: `Check Online ${tag} Sdn. Bhd.`,
    ssmNumber: `202602${tag}`,
    oldSsmNumber: null,
    tin: 'C1000000000',
    sst: null,
    msicCode: '56101',
    businessActivity: 'Restaurant',
    address: { lines: ['Lot 1, Jalan Contoh 1'], postcode: '50000', city: 'Kuala Lumpur', state: '14', country: 'MY' },
    contactNumber: '+60123450100',
  };
  const legalEntityId = String(payloadOf(await org.run(emitting(organisation, LegalEntitySet), legal as never), LegalEntitySet.kind)['legalEntityId']);
  payloadOf(await org.run(emitting(organisation, OutletLegalEntitySet), { outletId, legalEntityId }), OutletLegalEntitySet.kind);

  const sources = [...ORDER_SOURCES];
  const base = await onSale(t, `Check soup ${tag}`, { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }, sources);
  const spice = await onSale(t, `Check spice ${tag}`, { section: 'spice', chillies: 2 }, sources);
  const drink = await onSale(t, `Check tea ${tag}`, { section: 'drink', unitPrice: 350 }, sources);
  const ingredient = await onSale(t, `Check rice ${tag}`, { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 150, label: null } }, ['ordering site']);
  payloadOf(await t.run('set ordering site settings', { outletId, settings }), 'ordering site settings set');
  return { outletId, menu: { base: base.listingId, spice: spice.listingId, ingredient: ingredient.listingId, ingredientItem: ingredient.itemId, drink: drink.listingId, drinkItem: drink.itemId } };
}

/** A fresh record id of the check's own run, for a bowl or a line the page names: `n` tells them apart. */
export function lineIdOf(t: Site, n: number): string {
  return `01a20000-0000-7000-8000-${t.freshPhone().slice(-8)}${String(n).padStart(4, '0')}`;
}

/** One diner's lines: one bowl of `portions` 50 g portions of the ingredient on the soup base, and `teas` teas. */
export function bowlAndTea(menuOf: SiteMenu, ids: { readonly bowl: string; readonly tea: string }, portions: number, teas = 1) {
  return {
    bowls: [{ bowlId: ids.bowl, base: menuOf.base, spice: menuOf.spice, fill: [{ ingredient: menuOf.ingredient, portions }], choices: [] }],
    drinks: teas === 0 ? [] : [{ lineId: ids.tea, listing: menuOf.drink, choices: [], count: teas }],
    snacks: [],
  };
}

/** A diner's page: its draft and diner ids, and the commands it sends with its diner key in place of the diner. */
export interface Diner {
  readonly draftId: string;
  readonly dinerId: string;
  readonly code: string;
}

/** Starts a personal pickup order at the outlet as a customer, asap or in a slot: the draft, its host diner and the diner key the answer gave once. */
export async function aDraft(t: Site, outletId: string, when: { readonly kind: 'asap' } | { readonly kind: 'slot'; readonly slotStart: string } = { kind: 'asap' }): Promise<Diner> {
  const started = await t.run('start online draft', { outletId, fulfilment: 'pickup', when, displayName: 'Aisha', entry: { kind: 'direct', campaignId: null } } as never, customer);
  const payload = payloadOf(started, 'online draft started');
  const code = started.outcome === 'accepted' ? started.minted?.[0] : undefined;
  if (code === undefined) throw new Error('start online draft minted no diner key');
  return { draftId: String(payload['draftId']), dinerId: String(payload['hostDinerId']), code };
}

/** A body as the diner's page sends it: its diner key, which the cloud swaps for the diner it names. */
export const byKey = (diner: Pick<Diner, 'code'>, body: object) => ({ dinerKey: diner.code, ...body }) as never;

/** What the lock would charge now: `start share payment` at a total nobody saw is refused `total changed` with the total. */
export async function totalNow(t: Site, diner: Diner): Promise<number> {
  const answer = await t.run('start share payment', byKey(diner, { family: 'card', seenTotal: 0 }), customer);
  t.expect(answer).toBeRefused('total changed');
  const total = answer.outcome === 'refused' ? (answer.detail as { readonly total?: unknown } | undefined)?.total : undefined;
  if (typeof total !== 'number') throw new Error(`total changed came without a total: ${JSON.stringify(answer)}`);
  return total;
}

/** The next pickup slot of the outlet's day at least five minutes from now, or null in the day's last minutes, when none is left. */
export function nextSlotStart(now = Date.now()): string | null {
  const local = now + MALAYSIA_OFFSET_MINUTES * 60_000;
  const dayStart = local - (local % 86_400_000);
  const minutes = Math.floor((local - dayStart) / 60_000);
  const slot = (Math.floor(minutes / 5) + 2) * 5;
  if (slot >= 23 * 60 + 55) return null;
  return new Date(dayStart + slot * 60_000 - MALAYSIA_OFFSET_MINUTES * 60_000).toISOString().replace(/\.000Z$/, 'Z');
}

/** The group's online drafts not yet paid or ended, as the minute's clock reads them. */
export async function openDraftsOf(t: Site): Promise<readonly OpenOnlineDraft[]> {
  const [row] = await t.show('open-online-drafts');
  return row === undefined ? [] : OpenOnlineDraftsRow.parse(row).drafts;
}

/** An outlet's online bill numbers of its day and its paid orders not yet collected, or undefined before its first online bill. */
export async function receiptCounterOf(t: Site, outletId: string): Promise<OnlineReceiptCounterRow | undefined> {
  const row = (await t.show('online-receipt-counters')).find((each) => each['outletId'] === outletId);
  return row === undefined ? undefined : OnlineReceiptCounterRow.parse(row);
}

/** The group's live automatic offers, as the lock reads them. */
export async function automaticOfferTermsOf(t: Site): Promise<readonly z.infer<typeof AutomaticOfferTermsEntry>[]> {
  const [row] = await t.show('automatic-offer-terms');
  return row === undefined ? [] : automaticOfferTerms.row.parse(row).offers;
}
