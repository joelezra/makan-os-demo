import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { GROUP_ROW, rebuild } from '@makan/contracts';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { AutomaticOfferPublished, OfferArchived, feature as crm } from '../../../crm/domain/index.ts';
import { ListingSet, feature as menu } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as itemList } from '../../../menu-item-list/domain/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { automaticOfferTerms, feature } from '../index.ts';
import { draftId, draftStarted, groupId, host, settings, tea, teaLine, trx } from './fixtures.ts';

const teaDeal = '0192a1b2-0000-7000-8000-0000000f0001';
const lunchDeal = '0192a1b2-0000-7000-8000-0000000f0002';
const voucherOffer = '0192a1b2-0000-7000-8000-0000000f0003';

const percentOff = (percent: number) => ({
  conditions: [],
  reward: { kind: 'flat', benefit: { kind: 'percent off', percent, capSen: null } },
  limits: { usesPerMember: null, usesInAll: null, budgetSen: null },
  priority: 0,
  stackable: false,
  validity: { from: '2026-12-01', until: null },
  control: null,
});

const published = (offerId: string, revision: number, name: string, percent: number): FixtureEvent => ({ kind: AutomaticOfferPublished.kind, payload: { offerId, revision, name, terms: percentOff(percent) } });
const archived = (offerId: string, automatic?: boolean): FixtureEvent => ({ kind: OfferArchived.kind, payload: automatic === undefined ? { offerId } : { offerId, automatic } });

const liveOffers = (events: readonly FixtureEvent[]) => rebuild(automaticOfferTerms, fixtureStream(feature, groupId, events, crm)).get(GROUP_ROW)?.offers;

describe("automatic offer terms: the one row the lock prices an online order with, kept from the published and archived automatic offers of the member programme", () => {
  it('holds a published automatic offer at its revision, with its name and whole terms', () => {
    expect(liveOffers([published(teaDeal, 1, 'Tea 10%', 10)])).toEqual([{ offer: { offerId: teaDeal, revision: 1 }, name: 'Tea 10%', terms: percentOff(10) }]);
  });

  it("replaces an offer's earlier revision with the later one, keeping one entry for it", () => {
    expect(liveOffers([published(teaDeal, 1, 'Tea 10%', 10), published(lunchDeal, 1, 'Lunch 5%', 5), published(teaDeal, 2, 'Tea 20%', 20)])).toEqual([
      { offer: { offerId: lunchDeal, revision: 1 }, name: 'Lunch 5%', terms: percentOff(5) },
      { offer: { offerId: teaDeal, revision: 2 }, name: 'Tea 20%', terms: percentOff(20) },
    ]);
  });

  it('drops an archived automatic offer and keeps the others', () => {
    expect(liveOffers([published(teaDeal, 1, 'Tea 10%', 10), published(lunchDeal, 1, 'Lunch 5%', 5), archived(teaDeal, true)])).toEqual([{ offer: { offerId: lunchDeal, revision: 1 }, name: 'Lunch 5%', terms: percentOff(5) }]);
  });

  it("leaves the automatic offers as they are on a voucher offer's archive", () => {
    expect(liveOffers([published(teaDeal, 1, 'Tea 10%', 10), archived(voucherOffer)])).toEqual([{ offer: { offerId: teaDeal, revision: 1 }, name: 'Tea 10%', terms: percentOff(10) }]);
  });
});

describe("set diner lines: the diner's quote applies the automatic offers published and not archived", () => {
  const teaOnTheSite: FixtureEvent[] = [
    { kind: ItemCreated.kind, payload: { itemId: tea, name: 'Iced lemon tea' } },
    { kind: ListingSet.kind, payload: { itemId: tea, listingId: tea, position: 1, price: { section: 'drink', unitPrice: 350 }, orderSources: ['ordering site'], optionGroups: [] } },
  ];
  const oneTea = { bowls: [], drinks: [{ lineId: teaLine, listing: tea, choices: [], count: 1 }], snacks: [] };

  const quoteAfter = (offerEvents: readonly FixtureEvent[]) => {
    const { decision } = given(feature, groupId, organisation, crm, menu, itemList)
      .events([...trx, settings(), ...teaOnTheSite, ...offerEvents, draftStarted()] as Parameters<ReturnType<typeof given>['events']>[0])
      .when({ kind: 'set diner lines', body: { diner: { draftId, dinerId: host }, revision: 1, lines: oneTea } }, { actor: { kind: 'customer' }, at: '2026-12-08T12:05:00+08:00' });
    if (decision.outcome !== 'accepted') throw new Error(`set diner lines refused: ${decision.refusal}`);
    const [linesSet] = decision.events;
    const { quote } = linesSet?.payload as { readonly quote: { readonly totals: { readonly discounts: number; readonly collected: number }; readonly discounts: readonly { readonly source: unknown; readonly amount: number }[] } };
    return { discounts: quote.discounts.map(({ source, amount }) => ({ source, amount })), off: quote.totals.discounts, collected: quote.totals.collected };
  };

  it("takes a published automatic offer off the diner's quote: 10% of a RM3.50 tea is 35 sen", () => {
    expect(quoteAfter([published(teaDeal, 1, 'Tea 10%', 10)])).toEqual({ discounts: [{ source: { kind: 'offer', offer: { offerId: teaDeal, revision: 1 } }, amount: 35 }], off: 35, collected: 315 });
  });

  it('prices with the later revision once the offer is revised: 20% at revision 2 takes 70 sen', () => {
    expect(quoteAfter([published(teaDeal, 1, 'Tea 10%', 10), published(teaDeal, 2, 'Tea 20%', 20)])).toEqual({ discounts: [{ source: { kind: 'offer', offer: { offerId: teaDeal, revision: 2 } }, amount: 70 }], off: 70, collected: 280 });
  });

  it('applies an archived automatic offer to no order: the quote is the full RM3.50', () => {
    expect(quoteAfter([published(teaDeal, 1, 'Tea 10%', 10), archived(teaDeal, true)])).toEqual({ discounts: [], off: 0, collected: 350 });
  });
});
