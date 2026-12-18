import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { FIRST_TEST_EPOCH, OutletId, Series, StationId, type StationContext } from '@makan/contracts';
import { given } from '@makan/contracts/testing';
import { ListingSet, feature as menuCatalogue } from '../../../menu-catalogue/domain/index.ts';
import { ItemCreated, feature as menuItemList } from '../../../menu-item-list/domain/index.ts';
import { feature as organisation } from '../../../organisation/domain/index.ts';
import { feature } from '../index.ts';
import { drafts } from '../projections.ts';

/**
 * Several bowls on one order (Joel 2026-11-08, S1-S7 answered 2026-11-13):
 * friends pay together, each bowl weighed on its own and its weight kept from
 * the moment it is added. Worked amounts, by hand: RM7.00 per 100 g, so 486 g
 * is RM34.02 and 380 g is RM26.60; Dry stir-fry adds RM3.00 a bowl; White rice
 * is RM1.50.
 */
const groupId = '0192a1b2-0000-7000-8000-00000000e001';
const outletId = '0192a1b2-0000-7000-8000-0000000de301';
const draftId = '0192a1b2-0000-7000-8000-00000000d0a1';
const bowl1 = '0192a1b2-0000-7000-8000-0000000b0001';
const bowl2 = '0192a1b2-0000-7000-8000-0000000b0002';
const mala = '0192a1b2-0000-7000-8000-0000000017a1';
const dry = '0192a1b2-0000-7000-8000-0000000017a2';
const collagen = '0192a1b2-0000-7000-8000-0000000017a3';
const medium = '0192a1b2-0000-7000-8000-0000000017b1';
const rice = '0192a1b2-0000-7000-8000-0000000017c1';

const day = { date: '2026-11-06', timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 };
const context: StationContext = { stationId: StationId.parse('u1'), kind: 'unattended', outletId: OutletId.parse(outletId), trading: { mode: 'test', epoch: FIRST_TEST_EPOCH }, place: { utcOffsetMinutes: 480, timezone: 'Asia/Kuala_Lumpur', reportingHour: 0 }, series: Series.parse(1), stationCode: 'A', businessDay: day, day: 'open', endsAt: null };
const kiosk = { actor: { kind: 'device', stationId: 'u1' }, at: '2026-11-06T12:00:00+08:00', stationContext: context };
const steady = (netGrams: number, emptiedSinceLastBowl = true) => ({ netGrams, stable: true, checksumOk: true, emptiedSinceLastBowl });

const onSale = (itemId: string, name: string, price: object) => [
  { kind: ItemCreated.kind, payload: { itemId, name, code: null, category: null, pieceGrams: null } },
  { kind: ListingSet.kind, payload: { itemId, listingId: itemId, price, position: 1, orderSources: ['unattended', 'cashier'], optionGroups: [] } },
];
const menu = [
  ...onSale(mala, 'Signature mala', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true }),
  ...onSale(dry, 'Dry stir-fry', { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true }),
  ...onSale(collagen, 'Collagen soup', { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false }),
  ...onSale(medium, 'Medium', { section: 'spice', chillies: 2 }),
  ...onSale(rice, 'White rice', { section: 'add-on', unitPrice: 150 }),
];
const where = { outlet: { outletId, businessDay: day }, station: 'u1' };
const started = { kind: 'draft started', payload: { draftId, subtotal: 0 }, ...where };
const picked = (itemId: string, name: string, fixedAmount: number, offersSpice: boolean, subtotal: number) => ({ kind: 'base picked', payload: { draftId, itemId, name, senPer100g: 700, fixedAmount, offersSpice, subtotal }, ...where });
const spiced = (subtotal: number) => ({ kind: 'spice picked', payload: { draftId, itemId: medium, name: 'Medium', subtotal }, ...where });
const malaBase = { itemId: mala, name: 'Signature mala', senPer100g: 700, fixedAmount: 0 };
const collagenBase = { itemId: collagen, name: 'Collagen soup', senPer100g: 700, fixedAmount: 0 };
const dryBase = { itemId: dry, name: 'Dry stir-fry', senPer100g: 700, fixedAmount: 300 };
const mediumSpice = { itemId: medium, name: 'Medium' };
/** The first bowl in the order: 486 g of Signature mala, Medium, RM34.02. */
const malaAdded = { kind: 'bowl added', payload: { draftId, bowlId: bowl1, base: malaBase, spice: mediumSpice, choices: [], netGrams: 486, minimumGrams: 200, menuAmount: 3402, subtotal: 3402 }, ...where };
/** The second: 380 g of Collagen soup, no spice, RM26.60, the order at RM60.62. */
const collagenAdded = { kind: 'bowl added', payload: { draftId, bowlId: bowl2, base: collagenBase, spice: null, choices: [], netGrams: 380, minimumGrams: 200, menuAmount: 2660, subtotal: 6062 }, ...where };
const shown = ({ kind, payload }: { kind: string; payload: unknown }) => ({ kind, payload });
const oneBowl = [...menu, started, picked(mala, 'Signature mala', 0, true, 0), spiced(0), malaAdded];
const twoBowls = [...oneBowl, picked(collagen, 'Collagen soup', 0, false, 3402), collagenAdded];
const decide = (events: readonly object[], command: { kind: string; body: unknown; commandId?: string }) => given(feature, groupId, menuItemList, menuCatalogue, organisation).events(events as never).when(command, kiosk);
const weigh = (events: readonly object[], grams: number, commandId = bowl1, emptied = true) => decide(events, { kind: 'weigh bowl', body: { draftId, reading: steady(grams, emptied) }, commandId });
/** The draft's row as its events fold. */
type DraftRow = ReturnType<typeof drafts.apply>;
const rowOf = (events: readonly { kind: string; payload: unknown }[]) =>
  events.filter((event) => drafts.consumes.some((kind) => kind.kind === event.kind)).reduce<DraftRow | undefined>((row, event) => drafts.apply(row, event as never), undefined);

describe('bill-and-receipt decider: several bowls on one order', () => {
  it('the bowl on the scale joins the order with its soup, its spice, its weight and its amount, named by its command', () => {
    expect(weigh([...menu, started, picked(mala, 'Signature mala', 0, true, 0), spiced(0)], 486)).toAccept([shown(malaAdded)]);
  });

  it('a second bowl is weighed on its own and the order is the sum: RM34.02 + RM26.60 = RM60.62', () => {
    expect(weigh([...oneBowl, picked(collagen, 'Collagen soup', 0, false, 3402)], 380, bowl2)).toAccept([shown(collagenAdded)]);
  });

  it('a picked soup costs nothing until its bowl is added; a stir-fry bowl then carries its RM3.00 a bowl', () => {
    expect(decide([...menu, started], { kind: 'pick base', body: { draftId, itemId: dry } })).toAccept([shown(picked(dry, 'Dry stir-fry', 300, true, 0))]);
    expect(weigh([...menu, started, picked(dry, 'Dry stir-fry', 300, true, 0), spiced(0)], 200)).toAccept([
      { kind: 'bowl added', payload: { draftId, bowlId: bowl1, base: dryBase, spice: mediumSpice, choices: [], netGrams: 200, minimumGrams: 200, menuAmount: 1400, subtotal: 1700 } },
    ]);
  });

  it('a next bowl waits until the plate has read empty since the last was added: one bowl is never added twice', () => {
    const next = [...oneBowl, picked(collagen, 'Collagen soup', 0, false, 3402)];
    expect(weigh(next, 486, bowl2, false)).toRefuse('last bowl still on the scale');
    expect(weigh(next, 380, bowl2, true)).toAccept([shown(collagenAdded)]);
  });

  it('the first bowl of an order is never held back by the plate: a restored station reads not emptied until it does', () => {
    expect(weigh([...menu, started, picked(mala, 'Signature mala', 0, true, 0), spiced(0)], 486, bowl1, false)).toAccept([shown(malaAdded)]);
  });

  it('after a bowl is added the next one starts from nothing: no soup is picked', () => {
    expect(weigh(oneBowl, 380, bowl2)).toRefuse('no base picked');
    expect(rowOf(oneBowl)).toMatchObject({ status: 'open', base: null, spice: null, subtotal: 3402, bowls: [{ bowlId: bowl1, netGrams: 486, menuAmount: 3402 }] });
  });

  it('an add-on counts once for the order, beside the bowls: two bowls and two rice are RM63.62', () => {
    expect(decide(twoBowls, { kind: 'set item count', body: { draftId, itemId: rice, count: 2 } })).toAccept([
      { kind: 'line added', payload: { draftId, itemId: rice, name: 'White rice', count: 2, unitPrice: 150, menuAmount: 300, subtotal: 6362 } },
    ]);
  });

  it('an order holds six bowls and no more', () => {
    const six = Array.from({ length: 6 }, (_, index) => ({ ...malaAdded, payload: { ...malaAdded.payload, bowlId: `0192a1b2-0000-7000-8000-0000000b00${String(index + 1).padStart(2, '0')}`, subtotal: 3402 * (index + 1) } }));
    const full = [...menu, started, ...six, picked(mala, 'Signature mala', 0, true, 20412), spiced(20412)];
    expect(weigh(full, 486, '0192a1b2-0000-7000-8000-0000000b0099')).toRefuse('order holds the most bowls');
  });

  it('a bowl is removed by its id and leaves the bill; a bowl the order does not hold is refused', () => {
    expect(decide(twoBowls, { kind: 'remove bowl', body: { draftId, bowlId: bowl2 } })).toAccept([{ kind: 'bowl removed', payload: { draftId, bowlId: bowl2, subtotal: 3402 } }]);
    expect(decide(twoBowls, { kind: 'remove bowl', body: { draftId, bowlId: bowl1 } })).toAccept([{ kind: 'bowl removed', payload: { draftId, bowlId: bowl1, subtotal: 2660 } }]);
    expect(decide(oneBowl, { kind: 'remove bowl', body: { draftId, bowlId: bowl2 } })).toRefuse('unknown bowl');
  });

  it('the order is reviewed without anything on the scale once it holds a bowl, and then holds until the diner goes back', () => {
    const reviewed = { kind: 'order reviewed', payload: { draftId, subtotal: 6062 }, ...where };
    expect(decide(twoBowls, { kind: 'review order', body: { draftId } })).toAccept([shown(reviewed)]);
    expect(decide([...menu, started], { kind: 'review order', body: { draftId } })).toRefuse('no bowl on the order');
    expect(decide([...twoBowls, reviewed], { kind: 'remove bowl', body: { draftId, bowlId: bowl1 } })).toRefuse('weight is locked');
    expect(decide([...twoBowls, reviewed], { kind: 'pick base', body: { draftId, itemId: mala } })).toRefuse('weight is locked');
    expect(decide([...twoBowls, reviewed], { kind: 'review order', body: { draftId } })).toRefuse('weight is locked');
    expect(decide([...twoBowls, reviewed], { kind: 'lift weight lock', body: { draftId } })).toAccept([{ kind: 'weight lock lifted', payload: { draftId, subtotal: 6062 } }]);
    expect(rowOf([...twoBowls, reviewed, { kind: 'weight lock lifted', payload: { draftId, subtotal: 6062 } }])).toMatchObject({ status: 'open', subtotal: 6062, bowls: [{ bowlId: bowl1 }, { bowlId: bowl2 }] });
  });

  it('an order weighed before several bowls still reads: its one locked bowl is the bill, and lifting the lock takes the bowl off again', () => {
    const before = [started, picked(mala, 'Signature mala', 0, true, 0), spiced(0), { kind: 'weight locked', payload: { draftId, netGrams: 486, minimumGrams: 200, senPer100g: 700, menuAmount: 3402, subtotal: 3402 } }];
    expect(rowOf(before)).toMatchObject({ status: 'locked', subtotal: 3402, bowls: [{ base: malaBase, spice: mediumSpice, netGrams: 486, menuAmount: 3402 }] });
    expect(rowOf([...before, { kind: 'weight lock lifted', payload: { draftId, subtotal: 0 } }])).toMatchObject({ status: 'open', subtotal: 0, bowls: [], base: { itemId: mala }, spice: mediumSpice });
  });
});
