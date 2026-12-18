import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { fixtureStream, given, type FixtureEvent } from '@makan/contracts/testing';
import { rebuild, GROUP_ROW } from '@makan/contracts';
import { feature as crm } from '../index.ts';
import { OfferArchived } from '../events.ts';
import { OfferDecision } from '../index.ts';
import { automaticOffers, automaticOffersPublic, combiningRule, crmSettings, offerUse, offerUseByBill, offerUseByMember, offers } from '../projections.ts';
import { OutletSet, feature as organisation } from '../../../organisation/domain/index.ts';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, ItemDeactivated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { groupId, outlet1, t } from './fixtures.ts';

/** Automatic offers in the catalogue (design 3.13; CONTEXT "Automatic offer", "Offer use", "Combining rule"). */
const a1 = '0192a1b2-0000-7000-8000-00000000ea01';
const o1 = '0192a1b2-0000-7000-8000-00000000e001';
const m1 = '0192a1b2-0000-7000-8000-00000000d001';
const staff = (hhmm: string) => ({ actor: { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000000aa', role: 'owner' }, at: t(hhmm) });
const system = (hhmm: string) => ({ actor: { kind: 'system', process: 'capture paid orders' }, at: t(hhmm) });

const automatic = {
  conditions: [{ kind: 'dining modes', modes: ['pickup'] }, { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } }],
  reward: { kind: 'flat', benefit: { kind: 'percent off', percent: 12, capSen: null } },
  limits: { usesPerMember: null, usesInAll: null, budgetSen: null },
  priority: 10,
  stackable: false,
  validity: { from: '2026-10-01', until: null },
  control: null,
};
const voucherTerms = { benefit: { kind: 'amount off', sen: 1000 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in'] };
const published: FixtureEvent = { kind: 'automatic offer published', payload: { offerId: a1, revision: 1, name: 'Lunch pickup 12%', terms: automatic }, at: t('08:00') };
const voucherOffer: FixtureEvent = { kind: 'offer published', payload: { offerId: o1, revision: 1, name: 'RM10 off', terms: voucherTerms }, at: t('08:00') };

const accepted = (d: { decision: { outcome: string; events?: readonly { kind: string; payload: unknown }[]; refusal?: unknown } }) => {
  if (d.decision.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(d.decision)}`);
  return d.decision.events ?? [];
};

describe('publish offer, given automatically', () => {
  it('publishes an automatic offer, and its next revision, with no voucher', () => {
    const first = accepted(given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'Lunch pickup 12%', given: { kind: 'automatically', terms: automatic } }, commandId: a1 }, staff('09:00')));
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ kind: 'automatic offer published', payload: { offerId: a1, revision: 1, name: 'Lunch pickup 12%' } });
    const next = accepted(given(crm, groupId).events([published]).when({ kind: 'publish offer', body: { offerId: a1, name: 'Lunch pickup 15%', given: { kind: 'automatically', terms: { ...automatic, priority: 20 } } } }, staff('09:00')));
    expect(next[0]).toMatchObject({ kind: 'automatic offer published', payload: { revision: 2, terms: { priority: 20 } } });
  });

  it('is refused for an unknown offer, an offer given by voucher, or archived; a voucher offer is refused as an automatic one', () => {
    expect(given(crm, groupId).events([]).when({ kind: 'publish offer', body: { offerId: a1, name: 'X', given: { kind: 'automatically', terms: automatic } } }, staff('09:00'))).toRefuse('unknown offer');
    expect(given(crm, groupId).events([voucherOffer]).when({ kind: 'publish offer', body: { offerId: o1, name: 'X', given: { kind: 'automatically', terms: automatic } } }, staff('09:00'))).toRefuse('offer given by voucher');
    expect(given(crm, groupId).events([published]).when({ kind: 'publish offer', body: { offerId: a1, name: 'X', terms: voucherTerms } }, staff('09:00'))).toRefuse('offer given automatically');
    const archived: FixtureEvent = { kind: 'offer archived', payload: { offerId: a1, automatic: true }, at: t('08:30') };
    expect(given(crm, groupId).events([published, archived]).when({ kind: 'publish offer', body: { offerId: a1, name: 'X', given: { kind: 'automatically', terms: automatic } } }, staff('09:00'))).toRefuse('offer archived');
  });

  it('takes terms or given, never both nor neither, and no vouchersGiven with given', () => {
    const sending = (body: object) => () => given(crm, groupId).events([]).when({ kind: 'publish offer', body: { name: 'X', ...body } }, staff('09:00'));
    expect(sending({})).toThrow(/one of the two/);
    expect(sending({ terms: voucherTerms, given: { kind: 'automatically', terms: automatic } })).toThrow(/one of the two/);
    expect(sending({ given: { kind: 'automatically', terms: automatic }, vouchersGiven: 'keep' })).toThrow(/gives no vouchers/);
  });

  it('refuses a campaign giving an automatic offer', () => {
    const campaign = { name: 'Hoarding', distribution: { kind: 'by link', source: 'km-rm10' }, rule: 'all', limitPerMember: 1, onePerMember: false, entry: { from: '2026-10-01', until: null, window: null }, cap: null, budgetSen: null };
    expect(given(crm, groupId).events([published]).when({ kind: 'set campaign', body: { offerIds: [a1], campaign } }, staff('09:00'))).toRefuse('offer given automatically');
  });
});

describe('archive offer, of an automatic offer', () => {
  it('archives it in the automatic offers and leaves the voucher catalogue alone', () => {
    const events = accepted(given(crm, groupId).events([published]).when({ kind: 'archive offer', body: { offerId: a1 } }, staff('09:00')));
    expect(events).toEqual([expect.objectContaining({ kind: 'offer archived', payload: { offerId: a1, automatic: true } })]);
    const stream = fixtureStream(crm, groupId, [published, voucherOffer, { kind: 'offer archived', payload: { offerId: a1, automatic: true }, at: t('09:00') }]);
    expect(rebuild(automaticOffers, stream).get(a1)?.archivedAt).toBeTypeOf('string');
    expect(rebuild(offers, stream).get(a1)).toBeUndefined();
    expect(rebuild(offers, stream).get(o1)?.archivedAt).toBeNull();
  });

  it('reads an archive written before automatic offers as a voucher offer', () => {
    expect(OfferArchived.payload.parse({ offerId: o1 })).toEqual({ offerId: o1 });
  });
});

describe('set combining rule', () => {
  it('sets the rule and keeps the other settings; change crm settings keeps the rule', () => {
    const events = accepted(given(crm, groupId).events([]).when({ kind: 'set combining rule', body: { rule: 'compounded' } }, staff('09:00')));
    expect(events[0]).toMatchObject({ kind: 'crm settings changed', payload: { settings: { combiningRule: 'compounded', codeTtlMinutes: 10 } } });
    const stream = fixtureStream(crm, groupId, [{ kind: 'crm settings changed', payload: events[0]?.payload, at: t('09:00') }]);
    expect(rebuild(combiningRule, stream).get(GROUP_ROW)).toEqual({ rule: 'compounded' });
    const settings = rebuild(crmSettings, stream).get(GROUP_ROW)?.settings;
    if (settings === undefined) throw new Error('no settings');
    const rest = Object.fromEntries(Object.entries(settings).filter(([field]) => !['countFrom', 'cashbackTerms', 'combiningRule'].includes(field)));
    const changed = accepted(given(crm, groupId).events([{ kind: 'crm settings changed', payload: events[0]?.payload, at: t('09:00') }]).when({ kind: 'change crm settings', body: { settings: { ...rest, maxAttempts: 3 } } }, staff('10:00')));
    expect(changed[0]).toMatchObject({ payload: { settings: { combiningRule: 'compounded', maxAttempts: 3 } } });
  });

  it('reads settings stored before the rule as best single', () => {
    const settings = accepted(given(crm, groupId).events([]).when({ kind: 'set count start', body: {} }, staff('09:00')))[0]?.payload;
    const stream = fixtureStream(crm, groupId, [{ kind: 'crm settings changed', payload: settings, at: t('09:00') }]);
    expect(rebuild(combiningRule, stream).get(GROUP_ROW)).toEqual({ rule: 'best single' });
  });
});

describe('record offer use', () => {
  const m2 = '0192a1b2-0000-7000-8000-00000000d002';
  const b1 = '0192a1b2-0000-7000-8000-00000000bb01';
  const b2 = '0192a1b2-0000-7000-8000-00000000bb02';
  const use = (over: object = {}) => ({ kind: 'record offer use', body: { offerId: a1, revision: 1, billId: b1, outletId: outlet1, sen: 900, members: [{ memberId: m1, sen: 400 }, { memberId: m2, sen: 300 }], ...over } });
  const recordedOf = (body: { readonly billId: string; readonly sen: number; readonly members: readonly { readonly memberId: string; readonly sen: number }[] }): FixtureEvent[] =>
    (body.members.length === 0 ? [null] : body.members).map((member, i) => ({ kind: 'offer use recorded', payload: { offerId: a1, revision: 1, billId: body.billId, outletId: outlet1, sen: body.sen, member, first: i === 0 }, at: t('12:30') }));

  it('records one use of a group bill with each member diner and their part (fix 1)', () => {
    const events = accepted(given(crm, groupId).events([published]).when(use(), system('12:30')));
    expect(events).toEqual([
      expect.objectContaining({ kind: 'offer use recorded', payload: { offerId: a1, revision: 1, billId: b1, outletId: outlet1, sen: 900, member: { memberId: m1, sen: 400 }, first: true } }),
      expect.objectContaining({ kind: 'offer use recorded', payload: { offerId: a1, revision: 1, billId: b1, outletId: outlet1, sen: 900, member: { memberId: m2, sen: 300 }, first: false } }),
    ]);
  });

  it('counts a use once per offer, and once per offer and member, each member in a row of their own (fixes 1 and 5)', () => {
    const stream = fixtureStream(crm, groupId, [published, ...recordedOf({ billId: b1, sen: 900, members: [{ memberId: m1, sen: 400 }, { memberId: m2, sen: 300 }] }), ...recordedOf({ billId: b2, sen: 200, members: [{ memberId: m1, sen: 200 }] })]);
    expect(rebuild(offerUse, stream).get(a1)).toEqual({ offerId: a1, uses: 2, sen: 1100 });
    expect(rebuild(offerUseByMember, stream).get(`${a1} ${m1}`)).toEqual({ offerId: a1, memberId: m1, uses: 2, sen: 600 });
    expect(rebuild(offerUseByMember, stream).get(`${a1} ${m2}`)).toEqual({ offerId: a1, memberId: m2, uses: 1, sen: 300 });
    expect(rebuild(offerUseByBill, stream).get(`${a1} ${b1}`)).toEqual({ offerId: a1, billId: b1, sen: 900 });
  });

  it("records a bill with no member diner as one use with no member", () => {
    const events = accepted(given(crm, groupId).events([published]).when(use({ members: [] }), system('12:30')));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ payload: { member: null, first: true } });
  });

  it('records the same use told twice once: the second is accepted with nothing new (fix 3)', () => {
    const first = recordedOf({ billId: b1, sen: 900, members: [{ memberId: m1, sen: 400 }, { memberId: m2, sen: 300 }] });
    expect(accepted(given(crm, groupId).events([published, ...first]).when(use(), system('12:31')))).toEqual([]);
    expect(accepted(given(crm, groupId).events([published, ...first]).when(use({ billId: b2 }), system('12:31')))).toHaveLength(2);
  });

  it("takes each member once, and members' parts that add up to no more than the use", () => {
    const sending = (body: object) => () => given(crm, groupId).events([published]).when(use(body), system('12:30'));
    expect(sending({ members: [{ memberId: m1, sen: 400 }, { memberId: m1, sen: 300 }] })).toThrow(/once/);
    expect(sending({ members: [{ memberId: m1, sen: 600 }, { memberId: m2, sen: 400 }] })).toThrow(/more than/);
  });

  it("is the offer decision's applied entry: the capture process sends it as it is, with the bill and the outlet (fix 8)", () => {
    const { offer, ...rest } = OfferDecision.shape.applied.element.parse({ offer: { offerId: a1, revision: 1 }, sen: 900, members: [{ memberId: m1, sen: 400 }] });
    expect(accepted(given(crm, groupId).events([published]).when({ kind: 'record offer use', body: { ...offer, ...rest, billId: b1, outletId: outlet1 } }, system('12:30')))).toHaveLength(1);
  });

  it('still records a use of an offer archived after the order was decided', () => {
    expect(accepted(given(crm, groupId).events([published, { kind: 'offer archived', payload: { offerId: a1, automatic: true }, at: t('10:00') }]).when(use(), system('12:30')))).toHaveLength(2);
  });

  it('is refused for an offer that is not an automatic one, or a revision never published', () => {
    expect(given(crm, groupId).events([voucherOffer]).when(use({ offerId: o1 }), system('12:30'))).toRefuse('unknown offer');
    expect(given(crm, groupId).events([published]).when(use({ revision: 2 }), system('12:30'))).toRefuse('unknown offer');
  });

  it('is refused to staff: only the process that captured the payment records a use', () => {
    expect(() => given(crm, groupId).events([published]).when(use(), staff('12:30'))).toThrow();
  });
});

describe('publish offer, given automatically, checks what its terms name (fix 6)', () => {
  const outlet2 = '0192a1b2-0000-7000-8000-00000000a002';
  const segment = '0192a1b2-0000-7000-8000-00000000e201';
  const tea = '0192a1b2-0000-7000-8000-0000000007ea';
  const trxOutlet: FixtureEvent = { kind: OutletSet.kind, payload: { outletId: outlet1, brandId: '0192a1b2-0000-7000-8000-00000000b001', name: 'TRX', reportingHour: 4 }, at: t('07:00') };
  const sleepers: FixtureEvent = { kind: 'segment defined', payload: { segmentId: segment, revision: 1, name: 'Sleepers', rule: { kind: 'sleeping', days: 30 } }, at: t('07:00') };
  const teaListed: FixtureEvent = { kind: ItemCreated.kind, payload: { itemId: tea, name: 'Iced lemon tea', code: null, category: null, pieceGrams: null }, at: t('07:00') };
  const teaOnSale: FixtureEvent = { kind: ListingSet.kind, payload: { itemId: tea, listingId: tea, price: { section: 'drink', unitPrice: 350 }, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] }, at: t('07:00') };
  const known = [trxOutlet, sleepers, teaListed, teaOnSale];
  const publishing = (terms: object, history: FixtureEvent[] = known) =>
    given(crm, groupId, organisation, menuItemList, menuCatalogue).events(history).when({ kind: 'publish offer', body: { name: 'Named', given: { kind: 'automatically', terms: { ...automatic, ...terms } } } }, staff('09:00'));
  const atOutlets = (...outletIds: string[]) => ({ kind: 'at outlets', outletIds });
  const forSegment = { kind: 'audience', audience: { kind: 'segment', segmentId: segment } };
  const freeTea = { kind: 'flat', benefit: { kind: 'free item', itemId: tea } };

  it('accepts outlets, a segment and a free item the group has', () => {
    expect(publishing({ conditions: [atOutlets(outlet1), forSegment], reward: freeTea }).decision.outcome).toBe('accepted');
    expect(publishing({ reward: { kind: 'group steps', steps: [{ atLeast: 3, reward: { kind: 'free item', itemId: tea } }] } }).decision.outcome).toBe('accepted');
  });

  it('refuses an outlet the group does not have', () => {
    expect(publishing({ conditions: [atOutlets(outlet1, outlet2)] })).toRefuse('unknown outlet');
  });

  it('refuses a segment the group has not defined', () => {
    expect(publishing({ conditions: [forSegment] }, [trxOutlet, teaListed, teaOnSale])).toRefuse('unknown segment');
  });

  it('refuses a free item not on the menu, not on sale, or no longer offered, in a flat reward or a group step', () => {
    expect(publishing({ reward: freeTea }, [trxOutlet, sleepers])).toRefuse('unknown item');
    expect(publishing({ reward: freeTea }, [trxOutlet, sleepers, teaListed])).toRefuse('unknown item');
    expect(publishing({ reward: freeTea }, [...known, { kind: ItemDeactivated.kind, payload: { itemId: tea }, at: t('08:00') }])).toRefuse('unknown item');
    expect(publishing({ reward: { kind: 'group steps', steps: [{ atLeast: 3, reward: { kind: 'percent off', percent: 10, capSen: null } }, { atLeast: 5, reward: { kind: 'free item', itemId: tea } }] } }, [trxOutlet, sleepers])).toRefuse('unknown item');
  });
});

describe('what the public may read of an automatic offer (fix 7)', () => {
  const limited: FixtureEvent = { kind: 'automatic offer published', payload: { offerId: a1, revision: 1, name: 'Lunch pickup 12%', terms: { ...automatic, limits: { usesPerMember: null, usesInAll: 500, budgetSen: 100_000 }, control: { kind: 'days', percent: 10 } } }, at: t('08:00') };

  it('keeps the whole terms, limits and control group included', () => {
    expect(rebuild(automaticOffers, fixtureStream(crm, groupId, [limited])).get(a1)?.terms).toMatchObject({ limits: { budgetSen: 100_000 }, control: { kind: 'days' } });
  });

  it('shows the public what a customer may see: no limits, no budget and no control group', () => {
    const shown = rebuild(automaticOffersPublic, fixtureStream(crm, groupId, [limited])).get(a1);
    expect(shown).toEqual({ offerId: a1, name: 'Lunch pickup 12%', revision: 1, terms: { conditions: automatic.conditions, reward: automatic.reward, priority: 10, stackable: false, validity: automatic.validity }, archivedAt: null });
  });
});
