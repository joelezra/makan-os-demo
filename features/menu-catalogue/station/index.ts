import { bindScreens, heldEvents, type BundledImage } from '@makan/station/kit';
import { ItemCreated } from '../../menu-item-list/domain/index.ts';
import { ItemImageSet, ListingSet, OptionGroupSet, feature } from '../domain/index.ts';
import { STATION_SOURCES } from '../domain/values.ts';
import { MenuDemo } from './demo.tsx';
import cameronHighlandsCollagenSoup from './sample-photos/cameron-highlands-collagen-soup.webp';
import kampongCollagenSoup from './sample-photos/kampong-collagen-soup.webp';
import kampongMalaSoup from './sample-photos/kampong-mala-soup.webp';
import kampongMalaStirFry from './sample-photos/kampong-mala-stir-fry.webp';
import lotusRoot from './sample-photos/lotus-root.webp';
import potatoChips from './sample-photos/potato-chips.webp';
import thaiGreenMilkTea from './sample-photos/thai-green-milk-tea.webp';
import thaiGreenMilkTeaWithCheese from './sample-photos/thai-green-milk-tea-with-cheese.webp';
import thaiMilkTea from './sample-photos/thai-milk-tea.webp';
import thaiMilkTeaWithCheese from './sample-photos/thai-milk-tea-with-cheese.webp';

/** A sample item id: the n-th of the sample menu. */
const sampleId = (n: number) => `0192a1b2-0000-7000-8000-0000000017${n.toString(16).padStart(2, '0')}`;

/**
 * Kampong Mala's sample menu as the cloud would hold it after `set menu item`:
 * Joel's item names and pictures of 2026-11-15, four soups at RM7.00 per
 * 100 g (RM3.50 per 50 g, Joel 2026-11-08; the stir-fry with RM3.00 on top),
 * three spice levels (Mild, Medium, Hot) that only the two Mala soups offer
 * (Joel 2026-11-15, 2026-11-17), two snacks and four beverages. The names and pictures
 * are Kampong Mala's; every price is a sample until the manager sets the
 * menu (`set menu item`, `set item image`).
 */
const SAMPLE_MENU = [
  { name: 'Kampong Mala Soup', position: 1, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: true } },
  { name: 'Kampong Collagen Soup', position: 2, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false } },
  { name: 'Cameron Highlands Collagen Soup', position: 3, price: { section: 'base', senPer100g: 700, fixedAmount: 0, spice: false } },
  { name: 'Kampong Mala Stir-Fry', position: 4, price: { section: 'base', senPer100g: 700, fixedAmount: 300, spice: true } },
  { name: 'Mild', position: 1, price: { section: 'spice', chillies: 1 } },
  { name: 'Medium', position: 2, price: { section: 'spice', chillies: 2 } },
  { name: 'Hot', position: 3, price: { section: 'spice', chillies: 3 } },
  { name: 'Lotus Root', position: 1, price: { section: 'add-on', unitPrice: 600 } },
  { name: 'Potato Chips', position: 2, price: { section: 'add-on', unitPrice: 600 } },
  { name: 'Thai Milk Tea', position: 1, price: { section: 'drink', unitPrice: 700 } },
  { name: 'Thai Milk Tea with Cheese', position: 2, price: { section: 'drink', unitPrice: 900 } },
  { name: 'Thai Green Milk Tea', position: 3, price: { section: 'drink', unitPrice: 700 } },
  { name: 'Thai Green Milk Tea with Cheese', position: 4, price: { section: 'drink', unitPrice: 900 } },
] as const;

const sampleGroupId = (m: number) => `0192a1b2-0000-7000-8000-0000000019${m.toString(16).padStart(2, '0')}`;
const sampleOptionId = (m: number, n: number) => `0192a1b2-0000-7000-8000-00000000${(0x1a00 + m * 16 + n).toString(16)}`;

const SAMPLE_GROUPS_JOEL_2026_12_15 = [
  { name: 'Add-ons', max: 4, mostOfOne: 2, onlyWith: null, options: [{ name: 'Scrambled egg', price: 300 }, { name: 'Cheese', price: 300 }] },
  { name: 'Lotus root', max: 1, mostOfOne: 1, onlyWith: 'Lotus Root', options: [{ name: 'Boiled', price: 0 }, { name: 'Fried', price: 0 }] },
] as const;

const SOUPS_WITH_GROUPS: readonly string[] = ['Kampong Mala Soup', 'Kampong Collagen Soup', 'Cameron Highlands Collagen Soup'];

/** A sample medium's id in the item-image slot: the n-th sample photo, a WebP. */
const sampleMediaId = (n: number) => `0192a1b2-0000-7000-8000-0000000018${n.toString(16).padStart(2, '0')}.webp`;

/** The sample photos, by the sample item they show: Kampong Mala's own (sample-photos/manifest.json). The spice levels have no picture. */
const SAMPLE_PHOTOS: readonly { readonly name: (typeof SAMPLE_MENU)[number]['name']; readonly image: BundledImage }[] = [
  { name: 'Kampong Mala Soup', image: kampongMalaSoup },
  { name: 'Kampong Collagen Soup', image: kampongCollagenSoup },
  { name: 'Cameron Highlands Collagen Soup', image: cameronHighlandsCollagenSoup },
  { name: 'Kampong Mala Stir-Fry', image: kampongMalaStirFry },
  { name: 'Lotus Root', image: lotusRoot },
  { name: 'Potato Chips', image: potatoChips },
  { name: 'Thai Milk Tea', image: thaiMilkTea },
  { name: 'Thai Milk Tea with Cheese', image: thaiMilkTeaWithCheese },
  { name: 'Thai Green Milk Tea', image: thaiGreenMilkTea },
  { name: 'Thai Green Milk Tea with Cheese', image: thaiGreenMilkTeaWithCheese },
];

const itemIdOf = (name: string) => sampleId(SAMPLE_MENU.findIndex((item) => item.name === name) + 1);

/**
 * The menu has no kiosk screen of its own: it gives a test outlet's station
 * the sample menu, and a picture for some of its items as `set item image`
 * would record them, until station sync brings the client's; and on the
 * laptop's demo panel, an item marked sold out or available.
 */
export const station = bindScreens(feature.name, {}, {}, {
  sample: (groupId, { from }) =>
    heldEvents(groupId, '2026-11-06T09:00:00+08:00', 1, [
      ...SAMPLE_MENU.map((item, index) => ({ event: ItemCreated, payload: { itemId: sampleId(index + 1), name: item.name, code: null, category: null, pieceGrams: null } })),
      ...SAMPLE_GROUPS_JOEL_2026_12_15.map((group, m) => ({
        event: OptionGroupSet,
        payload: {
          optionGroupId: sampleGroupId(m + 1),
          name: group.name,
          nameMs: null,
          nameZh: null,
          min: 0,
          max: group.max,
          mostOfOne: group.mostOfOne,
          defaultOption: null,
          shownAs: 'chips',
          onlyWith: group.onlyWith === null ? null : itemIdOf(group.onlyWith),
          options: group.options.map((option, n) => ({ optionId: sampleOptionId(m + 1, n + 1), name: option.name, nameMs: null, nameZh: null, price: option.price, usesItem: null })),
        },
      })),
      ...SAMPLE_MENU.map((item, index) => ({ event: ListingSet, payload: { itemId: sampleId(index + 1), listingId: sampleId(index + 1), price: item.price, position: item.position, orderSources: [...STATION_SOURCES], optionGroups: SOUPS_WITH_GROUPS.includes(item.name) ? SAMPLE_GROUPS_JOEL_2026_12_15.map((_, m) => sampleGroupId(m + 1)) : [] } })),
      ...SAMPLE_PHOTOS.map((photo, index) => ({ event: ItemImageSet, payload: { itemId: itemIdOf(photo.name), image: sampleMediaId(index + 1) } })),
    ], from),
  sampleMedia: Object.fromEntries(SAMPLE_PHOTOS.map((photo, index) => [sampleMediaId(index + 1), photo.image])),
  demo: MenuDemo,
});
