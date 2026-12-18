import { useState } from 'react';
import { Button, Form, Notice, Section, Table, TextField, Unanswered, reader, sayNoAnswer, toSignIn, useFreshSend, type MarketFormat, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { MENU } from '../domain/values.ts';
import { t } from './strings.ts';

const menu = reader<typeof feature>(MENU.feature);

type MenuItem = ShownRow<typeof feature, typeof MENU.menuItems>;
type Listing = MenuItem['listings'][number];
type Priced = Extract<Listing['price'], { readonly section: 'add-on' | 'drink' | 'ingredient' }>;

interface Line {
  readonly item: MenuItem;
  readonly listing: Listing & { readonly price: Priced };
}

const SHOWN_GRAMS = 50;
const ORDER = ['ingredient', 'add-on', 'drink'] as const;

const isPriced = (listing: Listing): listing is Line['listing'] => listing.price.section === 'add-on' || listing.price.section === 'drink' || listing.price.section === 'ingredient';

const linesOf = (items: readonly MenuItem[]): Line[] =>
  items
    .filter((item) => item.active)
    .flatMap((item) => item.listings.filter(isPriced).map((listing) => ({ item, listing })))
    .sort((a, b) => ORDER.indexOf(a.listing.price.section) - ORDER.indexOf(b.listing.price.section) || a.listing.position - b.listing.position);

const shownSen = (price: Priced): number => (price.section === 'ingredient' ? (price.sold.per === 'portion' ? (price.sold.price * SHOWN_GRAMS) / price.sold.grams : price.sold.price) : price.unitPrice);

const isWeighed = (price: Priced): boolean => price.section === 'ingredient' && price.sold.per === 'portion';

const typedOf = (format: MarketFormat, minor: number) => (minor / 10 ** format.facts.currency.minorUnits).toFixed(format.facts.currency.minorUnits);

const shownOf = (format: MarketFormat, price: Priced): string => {
  if (price.section !== 'ingredient' || price.sold.per === 'piece') return t.menu.others.each(format.money(shownSen(price)));
  const per50g = shownSen(price);
  return t.menu.others.per50g(Number.isInteger(per50g) ? format.money(per50g) : t.menu.others.notShown, price.sold.grams);
};

type Repriced = { readonly price: Priced } | { readonly failure: string };

const repriced = (price: Priced, sen: number): Repriced => {
  if (price.section !== 'ingredient') return { price: { ...price, unitPrice: sen } };
  if (sen < 1) return { failure: t.menu.price.notAPrice };
  if (price.sold.per === 'piece') return { price: { ...price, sold: { ...price.sold, price: sen } } };
  const portion = (sen * price.sold.grams) / SHOWN_GRAMS;
  if (!Number.isInteger(portion)) return { failure: t.menu.others.notWhole(price.sold.grams) };
  return { price: { ...price, sold: { ...price.sold, price: portion } } };
};

interface Pricing {
  readonly line: Line;
  readonly typed: string;
}

/** The menu page's add-on, drink and ingredient prices: every such listing still on sale with its price as a customer reads it, a weighed ingredient per 50 g; the owner changes one, and anyone else only reads. */
export function OtherPrices({ groupId, items, format, changes, reload }: { readonly groupId: string; readonly items: readonly MenuItem[]; readonly format: MarketFormat; readonly changes: boolean; readonly reload: () => Promise<void> }) {
  const setListing = useFreshSend(groupId, MENU.feature, 'set-listing');
  const [pricing, setPricing] = useState<Pricing>();
  const [saving, setSaving] = useState<{ readonly busy: boolean; readonly failure?: string }>({ busy: false });
  const lines = linesOf(items);

  const reprice = async (now: Pricing) => {
    const sen = format.parseMoney(now.typed);
    const next = sen === null ? { failure: t.menu.price.notAPrice } : repriced(now.line.listing.price, sen);
    if ('failure' in next) {
      setSaving({ busy: false, failure: next.failure });
      return;
    }
    setSaving({ busy: true });
    try {
      const outcome = await setListing(
        () => menu.show(groupId, MENU.menuItems),
        (rows) => {
          const item = rows.find((held) => held.itemId === now.line.item.itemId);
          const listing = item?.listings.find((held) => held.listingId === now.line.listing.listingId);
          if (item === undefined || listing === undefined || !item.active || listing.price.section !== now.line.listing.price.section) return { stop: 'taken off' as const };
          return { send: { itemId: item.itemId, listingId: listing.listingId, price: next.price, position: listing.position, orderSources: listing.orderSources, optionGroups: listing.optionGroups } };
        },
      );
      if (outcome.outcome === 'unauthenticated') toSignIn();
      else if (outcome.outcome === 'accepted') {
        setSaving({ busy: false });
        setPricing(undefined);
        await reload();
      } else if (outcome.outcome === 'not allowed') setSaving({ busy: false, failure: t.menu.ownerOnly });
      else if (outcome.outcome === 'stopped' || outcome.outcome === 'refused') setSaving({ busy: false, failure: t.menu.others.takenOff });
      else setSaving({ busy: false, failure: t.menu.saveFailed });
    } catch (error) {
      setSaving({ busy: false, failure: error instanceof Unanswered ? sayNoAnswer(error) : t.menu.saveFailed });
    }
  };

  return (
    <Section icon="extras" title={t.menu.others.title} lead={t.menu.others.lead} testId="other-price-section">
      {lines.length === 0 ? (
        <Notice tone="info">{t.menu.others.empty}</Notice>
      ) : (
        <Table
          rows={lines}
          keyOf={(line) => `${line.item.itemId}:${line.listing.listingId}`}
          rowTestId="other-price-row"
          columns={[
            { label: t.menu.others.columns.item, cell: (line) => ({ text: line.item.name }) },
            { label: t.menu.others.columns.kind, phone: 'under', cell: (line) => ({ text: t.menu.others.kinds[line.listing.price.section] }) },
            { label: t.menu.others.columns.price, phone: 'under', cell: (line) => ({ text: <strong>{shownOf(format, line.listing.price)}</strong> }) },
            ...(changes
              ? [
                  {
                    label: t.menu.others.columns.action,
                    phone: 'end' as const,
                    cell: (line: Line) => ({
                      text: (
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={t.menu.others.changeOf(line.item.name, t.menu.others.kinds[line.listing.price.section])}
                          onClick={() => {
                            const sen = shownSen(line.listing.price);
                            setPricing({ line, typed: Number.isInteger(sen) ? typedOf(format, sen) : '' });
                            setSaving({ busy: false });
                          }}
                        >
                          {t.menu.price.change}
                        </Button>
                      ),
                    }),
                  },
                ]
              : []),
          ]}
        />
      )}
      {pricing !== undefined && (
        <Section look="edit" title={t.menu.others.changeOf(pricing.line.item.name, t.menu.others.kinds[pricing.line.listing.price.section])}>
        <Form
          label={t.menu.others.changeOf(pricing.line.item.name, t.menu.others.kinds[pricing.line.listing.price.section])}
          submit={t.menu.price.save}
          busy={saving.busy}
          busyLabel={t.menu.price.saving}
          failure={saving.failure}
          onSubmit={() => void reprice(pricing)}
        >
          <TextField
            label={isWeighed(pricing.line.listing.price) ? t.menu.price.per50g : t.menu.others.priceEach}
            hint={t.menu.price.hint}
            width="short"
            inputMode="decimal"
            autoComplete="off"
            value={pricing.typed}
            onChange={(event) => {
              setPricing({ ...pricing, typed: event.target.value });
            }}
          />
        </Form>
        </Section>
      )}
    </Section>
  );
}
