import { describe, expect, it } from 'vitest';
import { MARKETS } from '@makan/contracts/client';
import { marketFormat } from '@makan/command-center/kit';
import { addOnsGroup, blankGroup, withOption, withoutOption, bowlItemsOf, checkDraft, draftOf, emptyPriceDraft, groupBodyOf, groupDraftOf, groupsToSend, listingSendOf, listingTouched, nextPosition, optionDraft, orderSourcesOf, priceDraftOf, savedGroupOf, withSavedGroup, type Draft, type Group, type GroupDraft, type MenuItem, type Price } from '../item-draft.ts';
import { ti } from '../item-strings.ts';

const format = marketFormat(MARKETS.MY);

const item = (itemId: string, price: Price | null, more: Partial<Record<keyof MenuItem, unknown>> = {}): MenuItem =>
  ({
    itemId,
    name: `Item ${itemId}`,
    nameMs: null,
    nameZh: null,
    code: null,
    category: null,
    pieceGrams: null,
    position: price === null ? null : 0,
    price,
    listings: price === null ? [] : [{ listingId: itemId, price, position: 0, orderSources: ['unattended', 'cashier'], optionGroups: [], cabinetPlace: null }],
    image: null,
    look: null,
    active: true,
    ...more,
  }) as MenuItem;

const draft = (price: Draft['price'], groups: readonly GroupDraft[] = []): Draft => ({ price, site: false, groups, image: null });
const group = (more: Partial<GroupDraft>): GroupDraft => ({ ...blankGroup(), name: 'Extra sauce', options: [optionDraft('Sesame sauce')], ...more });
const messagesOf = (checked: ReturnType<typeof checkDraft>) => (checked.ok ? [] : checked.found.map((each) => each.message));

describe('the menu item page draft', () => {
  it('saves every price as it loaded it, a weighed one shown per 50 g', () => {
    const prices: readonly Price[] = [
      { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true },
      { section: 'add-on', unitPrice: 300 },
      { section: 'drink', unitPrice: 450 },
      { section: 'spice', chillies: 3 },
      { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: 'about 3 pcs' as never } },
      { section: 'ingredient', sold: { per: 'piece', price: 120 } },
    ];
    for (const price of prices) expect(checkDraft(format, draft(priceDraftOf(format, price)))).toEqual({ ok: true, price });
    expect(priceDraftOf(format, prices[0] as Price)).toMatchObject({ per50: '3.50' });
  });

  it('refuses a group that needs a pick, since customers cannot pick options yet and online checkout would refuse the item', () => {
    const checked = checkDraft(format, draft(emptyPriceDraft('add-on'), [group({ min: '1', max: '1' })]));
    expect(messagesOf(checked)).toContain(ti.options.noPickNeededYet);
  });

  it('says what each box needs in its own words', () => {
    expect(messagesOf(checkDraft(format, draft({ section: 'spice', chillies: '7' })))).toEqual([ti.price.chilliesRange]);
    expect(messagesOf(checkDraft(format, draft({ section: 'ingredient', per: 'portion', per50: '3.50', grams: '0', label: null })))).toEqual([ti.price.gramsRange]);
    expect(messagesOf(checkDraft(format, draft({ section: 'add-on', unit: 'free' })))).toEqual([ti.price.notAnAmount]);
    expect(messagesOf(checkDraft(format, draft({ section: 'base', per50: '0', fixed: '0', spice: false })))).toEqual([ti.price.notAPrice]);
    const extra = group({ options: [optionDraft('Sesame sauce', 'one ringgit')] });
    expect(messagesOf(checkDraft(format, draft({ section: 'add-on', unit: '3.00' }, [extra])))).toEqual([ti.options.extraNotAnAmount]);
  });

  it('points an empty option at that option, not the first one', () => {
    const empty = optionDraft('');
    const checked = checkDraft(format, draft({ section: 'add-on', unit: '3.00' }, [group({ options: [optionDraft('Sesame sauce'), empty] })]));
    expect(checked.ok ? [] : checked.found.map((each) => each.at)).toEqual([`${empty.key}:name`]);
  });

  it('opens an item not on sale yet with no kind chosen, and puts it on sale once one is', () => {
    const fresh = draftOf(format, item('i-new', null), []);
    expect(fresh.price).toBeNull();
    expect(messagesOf(checkDraft(format, fresh))).toEqual([ti.basics.needsKind]);
    expect(emptyPriceDraft('base')).toEqual({ section: 'base', per50: '', fixed: '0.00', spice: true });
    expect(checkDraft(format, { ...fresh, price: { section: 'base', per50: '3.50', fixed: '0.00', spice: true } })).toEqual({ ok: true, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true } });
    const menu = [item('a', { section: 'add-on', unitPrice: 300 }, { listings: [{ listingId: 'a', price: { section: 'add-on', unitPrice: 300 }, position: 4, orderSources: ['unattended', 'cashier'], optionGroups: [], cabinetPlace: null }] }), item('i-new', null)];
    expect(nextPosition(menu, 'add-on')).toBe(5);
    expect(nextPosition(menu, 'drink')).toBe(0);
    expect(orderSourcesOf('add-on', true)).toEqual(['unattended', 'cashier', 'ordering site']);
    expect(orderSourcesOf('ingredient', false)).toEqual(['ordering site']);
  });

  it('starts Add-ons empty for the owner to fill: an add-on item on sale is a snack (Joel), never a soup option', () => {
    const made = addOnsGroup();
    expect(made).toMatchObject({ name: ti.options.templates.addOns, min: '0', max: '2', mostOfOne: '2', onlyWith: null });
    expect(made.options.map(({ name, price, usesItem }) => ({ name, price, usesItem }))).toEqual([{ name: '', price: '0.00', usesItem: null }]);
  });

  it('lets a customer take up to two of each add-on, and both (Joel): a new option raises Most picks with it, a pick-one group stays at one', () => {
    const eggAndCheese = withOption({ ...addOnsGroup(), options: [optionDraft('Scrambled egg', '3.00')] });
    expect(eggAndCheese).toMatchObject({ max: '4', mostOfOne: '2' });
    expect(withoutOption(eggAndCheese, eggAndCheese.options[1]?.key ?? '')).toMatchObject({ max: '2' });
    const lotus = withOption({ ...group({}), name: 'Lotus root (optional)', options: [optionDraft('Boiled')] });
    expect(lotus).toMatchObject({ max: '1', mostOfOne: '1' });
    expect(groupBodyOf(format, { ...eggAndCheese, options: [optionDraft('Scrambled egg', '3.00'), optionDraft('Cheese', '3.00')] })).toMatchObject({ max: 4, mostOfOne: 2 });
    expect(messagesOf(checkDraft(format, { price: { section: 'base', per50: '3.50', fixed: '0.00', spice: true }, site: false, image: null, groups: [{ ...eggAndCheese, options: [optionDraft('Egg', '3.00')], mostOfOne: '0' }] }))).toContain(ti.options.mostOfOneRange);
  });

  it('keeps the ingredient a group needs in the bowl through a load and a save, and offers only ingredients still on sale', () => {
    const lotus = item('lotus', null, { name: 'Lotus Root', listings: [{ listingId: 'l-1', price: { section: 'ingredient', sold: { per: 'portion', grams: 50, price: 350, label: null } }, position: 1, orderSources: ['ordering site'], optionGroups: [], cabinetPlace: null }] });
    const gone = item('gone', null, { name: 'Bamboo', active: false, listings: lotus.listings });
    const chips = item('chips', { section: 'add-on', unitPrice: 700 }, { name: 'Potato Chips' });
    expect(bowlItemsOf([chips, gone, lotus]).map((each) => each.itemId)).toEqual(['lotus']);
    expect(blankGroup().onlyWith).toBeNull();
    const fresh = { ...group({}), onlyWith: 'lotus' };
    expect(groupBodyOf(format, fresh)).toMatchObject({ onlyWith: 'lotus' });
    expect(groupBodyOf(format, group({}))).toMatchObject({ onlyWith: null });
  });

  it('changes a group a save already made when the save is tried again, never making a second one', () => {
    const fresh = group({});
    const before = draft({ section: 'add-on', unit: '3.00' });
    const typed = { ...before, groups: [fresh] };
    expect(groupBodyOf(format, fresh)).not.toHaveProperty('optionGroupId');
    const saved = savedGroupOf({ optionGroupId: 'g-1', options: [{ optionId: 'o-1', name: 'Sesame sauce' }] });
    expect(saved).toEqual({ optionGroupId: 'g-1', optionIds: ['o-1'] });
    const again = withSavedGroup(typed, fresh.key, saved ?? { optionGroupId: '', optionIds: [] });
    const [resent] = groupsToSend(format, [], again);
    expect(resent === undefined ? null : groupBodyOf(format, resent)).toMatchObject({ optionGroupId: 'g-1', options: [{ optionId: 'o-1' }] });
  });

  it('refuses a blank drink or add-on price, so an empty box never saves as RM0.00', () => {
    expect(messagesOf(checkDraft(format, draft({ section: 'drink', unit: '' })))).toEqual([ti.price.notAnAmount]);
    expect(messagesOf(checkDraft(format, draft({ section: 'add-on', unit: '  ' })))).toEqual([ti.price.notAnAmount]);
    expect(checkDraft(format, draft({ section: 'drink', unit: '0' }))).toEqual({ ok: true, price: { section: 'drink', unitPrice: 0 } });
  });

  it('adds a group the owner already made to another item without sending it again', () => {
    const stored: Group = { optionGroupId: 'g-1', name: 'Add-ons', nameMs: null, nameZh: null, min: 0, max: 2, mostOfOne: 1, defaultOption: null, shownAs: 'chips', onlyWith: null, options: [{ optionId: 'o-1', name: 'Scrambled egg', nameMs: null, nameZh: null, price: 300, usesItem: null }] } as Group;
    const reused = draft({ section: 'base', per50: '3.50', fixed: '0.00', spice: true }, [groupDraftOf(format, stored)]);
    expect(groupsToSend(format, [stored], reused)).toEqual([]);
    const renamed = { ...reused, groups: [{ ...groupDraftOf(format, stored), name: 'Extras' }] };
    expect(groupsToSend(format, [stored], renamed).map((each) => each.optionGroupId)).toEqual(['g-1']);
  });

  it('sends no listing on a photo-only save, and keeps a price another screen set since the page loaded when the owner left the price alone', () => {
    const soup: Price = { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true };
    const loaded = item('soup', soup);
    const saved = draftOf(format, loaded, []);
    expect(listingTouched(saved, { ...saved, image: 'photo-2' }, [])).toBe(false);
    expect(listingTouched(saved, { ...saved, site: true }, [])).toBe(true);
    expect(listingTouched(saved, saved, ['g-1'])).toBe(true);
    const repriced: Price = { ...soup, senPer100g: 800 };
    const now = item('soup', repriced);
    const ticked = { ...saved, site: true };
    const checked = checkDraft(format, ticked);
    if (!checked.ok) throw new Error('the draft should check');
    expect(listingSendOf({ loaded, rows: [now], saved, draft: ticked, price: checked.price, groupIds: [] })).toEqual({
      send: { itemId: 'soup', listingId: 'soup', price: repriced, position: 0, orderSources: ['unattended', 'cashier', 'ordering site'], optionGroups: [] },
    });
  });

  it('stops a typed price when another screen changed the price since the page loaded, and never undoes that change', () => {
    const soup: Price = { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true };
    const loaded = item('soup', soup);
    const saved = draftOf(format, loaded, []);
    const typed = { ...saved, price: { section: 'base' as const, per50: '4.00', fixed: '0.00', spice: true } };
    const checked = checkDraft(format, typed);
    if (!checked.ok) throw new Error('the draft should check');
    expect(listingSendOf({ loaded, rows: [item('soup', { ...soup, senPer100g: 760 })], saved, draft: typed, price: checked.price, groupIds: [] })).toEqual({ stop: 'changed elsewhere' });
    expect(listingSendOf({ loaded, rows: [loaded], saved, draft: typed, price: checked.price, groupIds: [] })).toMatchObject({ send: { price: { senPer100g: 800 } } });
    expect(listingSendOf({ loaded, rows: [{ ...loaded, active: false }], saved, draft: typed, price: checked.price, groupIds: [] })).toEqual({ stop: 'taken off' });
  });
});
