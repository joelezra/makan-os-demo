import { useCallback, useEffect, useState } from 'react';
import { ActionList, ActionRow, Button, ButtonLink, Chip, FieldGrid, Form, Kpi, KpiRow, Loading, Notice, Preview, Row, Screen, Section, SignedOut, Table, Text, TextField, Unanswered, canIssue, command, currentStaff, fieldProblem, marketFormat, navigate, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, useFreshSend, type MarketFormat, type PageProps, type Problem, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { href, marketOf } from '@makan/contracts/client';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { MENU, isOwnListing, routes } from '../domain/values.ts';
import { OtherPrices } from './other-prices.tsx';
import { SiteLooks } from './site-looks.tsx';
import { ti } from './item-strings.ts';
import { t } from './strings.ts';

const menu = reader<typeof feature>(MENU.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

const SHOWN_GRAMS = 50;
const PER_100G = 100 / SHOWN_GRAMS;

type MenuItem = ShownRow<typeof feature, typeof MENU.menuItems>;
type Base = MenuItem & { readonly price: Extract<NonNullable<MenuItem['price']>, { readonly section: 'base' }>; readonly position: number };

/** Whether a base asks for a spice level: a base stored before the setting has none said (`spice` absent), which the kiosk reads as none and this page flags. */
type Spice = 'asks' | 'never' | 'not set';
const spiceOf = (base: Base): Spice => (base.price.spice === undefined ? 'not set' : base.price.spice ? 'asks' : 'never');

const isBase = (item: MenuItem): item is Base => item.price?.section === 'base' && item.position !== null;

interface Menu {
  readonly staff: SignedIn;
  readonly bases: readonly Base[];
  readonly items: readonly MenuItem[];
  readonly format: MarketFormat;
}

const typedOf = (format: MarketFormat, minor: number) => (minor / 10 ** format.facts.currency.minorUnits).toFixed(format.facts.currency.minorUnits);

interface Pricing {
  readonly base: Base;
  readonly typed: string;
  readonly typedPerBowl: string;
}

const MOST_NAME_CHARS = 40;

/** Adds an item to the menu item list by its name alone, then opens its menu item page, where the owner puts it on sale. */
export function AddMenuItem({ groupId }: { readonly groupId: string }) {
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const add = async () => {
    const typed = name.trim();
    if (typed === '' || typed.length > MOST_NAME_CHARS) {
      setProblem(ti.add.needsName);
      return;
    }
    setProblem(undefined);
    setFailure(undefined);
    setBusy(true);
    try {
      const outcome = await command(groupId, MENU_ITEM_LIST.feature, MENU_ITEM_LIST.setMenuItem, { name: typed }, newCommandId());
      if (outcome.outcome === 'unauthenticated') throw new SignedOut();
      const made = outcome.outcome === 'accepted' ? (outcome.events[0]?.payload as { readonly itemId?: unknown } | undefined)?.itemId : undefined;
      if (typeof made !== 'string') {
        setFailure(outcome.outcome === 'not allowed' ? t.menu.ownerOnly : ti.add.failed);
        return;
      }
      navigate(href(routes.item, { itemId: made }));
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : ti.add.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={ti.add.title} lead={ti.add.lead} testId="add-menu-item">
      <Form label={ti.add.title} submit={ti.add.submit} busy={busy} busyLabel={ti.add.adding} failure={failure} submitVariant="secondary" onSubmit={() => void add()}>
        <TextField
          label={ti.add.name}
          hint={ti.add.hint}
          value={name}
          maxLength={MOST_NAME_CHARS}
          error={problem === undefined ? undefined : fieldProblem(problem)}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Form>
    </Section>
  );
}

const NO_CHARGE = /^(0+(\.0+)?)?$/;
const chargeOf = (format: MarketFormat, typed: string): number | null => (NO_CHARGE.test(typed.trim()) ? 0 : format.parseMoney(typed));

const previewOf = (format: MarketFormat, pricing: Pricing): string | null => {
  const per50g = format.parseMoney(pricing.typed);
  const perBowl = chargeOf(format, pricing.typedPerBowl);
  return per50g === null || perBowl === null ? null : t.menu.price.shown(format.money(per50g), perBowl === 0 ? null : format.money(perBowl));
};

/** `/menu` (routes.menu): the group's menu. Its first section, the spice level per base, says for each base still on sale whether the kiosk asks for one, flags a base that does not say yet, and lets the owner set it on the base's own listing. Its second, soup prices, shows each base's price per 50 g, as every customer sees it, with any charge per bowl on top, and lets the owner change both. Its third does the same for add-ons, drinks and ingredients, a weighed ingredient per 50 g. Its last two set how the ordering site draws each item and where each ingredient tray sits in its cabinets. */
export default function MenuPage({ groupId }: PageProps<typeof routes.menu>) {
  const [shown, setShown] = useState<Menu | null>(null);
  const [failed, setFailed] = useState<string>();
  const [basesSaving, setBasesSaving] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<string>();
  const setListing = useFreshSend(groupId, MENU.feature, 'set-listing');

  const load = useCallback(async () => {
    try {
      const [staff, rows, market] = await Promise.all([currentStaff(), menu.show(groupId, MENU.menuItems).then(rowsOf), organisation.show(groupId, ORGANISATION.market).catch(() => null)]);
      if (staff === null) throw new SignedOut();
      // A base with no answer first, so the one the count line names is in view on a phone; then by place on the menu.
      const bases = rows.filter((item): item is Base => item.active && isBase(item)).sort((a, b) => Number(spiceOf(b) === 'not set') - Number(spiceOf(a) === 'not set') || a.position - b.position);
      const marketRow = market?.outcome === 'rows' ? market.rows[0] : undefined;
      setShown({ staff, bases, items: rows, format: marketFormat(marketOf(marketRow?.market)) });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.menu.loadFailed);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const say = async (base: Base, spice: boolean) => {
    setBasesSaving((now) => new Set(now).add(base.itemId));
    setFailure(undefined);
    try {
      const outcome = await setListing(
        () => menu.show(groupId, MENU.menuItems),
        (rows) => {
          const now = rows.find((item) => item.itemId === base.itemId);
          const own = now?.listings.find((listing) => isOwnListing(listing, base.itemId));
          if (now === undefined || own === undefined || !now.active || !isBase(now)) return { stop: 'taken off' as const };
          return { send: { itemId: now.itemId, listingId: own.listingId, price: { ...now.price, spice }, position: now.position, orderSources: own.orderSources, optionGroups: own.optionGroups } };
        },
      );
      if (outcome.outcome === 'unauthenticated') toSignIn();
      else if (outcome.outcome === 'not allowed') setFailure(t.menu.ownerOnly);
      else if (outcome.outcome === 'stopped' || outcome.outcome === 'refused') setFailure(t.menu.spice.refused.takenOff);
      else if (outcome.outcome !== 'accepted') setFailure(t.menu.saveFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.menu.saveFailed);
    }
    setBasesSaving((now) => {
      const left = new Set(now);
      left.delete(base.itemId);
      return left;
    });
    await load();
  };

  const [pricing, setPricing] = useState<Pricing>();
  const [priceSaving, setPriceSaving] = useState<{ readonly busy: boolean; readonly failure?: string; readonly price?: Problem; readonly perBowl?: Problem }>({ busy: false });

  const reprice = async (format: MarketFormat, pricingNow: Pricing) => {
    const sen = format.parseMoney(pricingNow.typed);
    const perBowl = chargeOf(format, pricingNow.typedPerBowl);
    if (sen === null || perBowl === null) {
      setPriceSaving({ busy: false, ...(sen === null && { price: fieldProblem(t.menu.price.notAPrice) }), ...(perBowl === null && { perBowl: fieldProblem(t.menu.price.notACharge) }) });
      return;
    }
    setPriceSaving({ busy: true });
    try {
      const outcome = await setListing(
        () => menu.show(groupId, MENU.menuItems),
        (rows) => {
          const now = rows.find((item) => item.itemId === pricingNow.base.itemId);
          const own = now?.listings.find((listing) => isOwnListing(listing, pricingNow.base.itemId));
          if (now === undefined || own === undefined || !now.active || !isBase(now)) return { stop: 'taken off' as const };
          return { send: { itemId: now.itemId, listingId: own.listingId, price: { ...now.price, senPer100g: sen * PER_100G, fixedAmount: perBowl }, position: now.position, orderSources: own.orderSources, optionGroups: own.optionGroups } };
        },
      );
      if (outcome.outcome === 'unauthenticated') toSignIn();
      else if (outcome.outcome === 'accepted') {
        setPriceSaving({ busy: false });
        setPricing(undefined);
        await load();
      } else if (outcome.outcome === 'not allowed') setPriceSaving({ busy: false, failure: t.menu.ownerOnly });
      else if (outcome.outcome === 'stopped') setPriceSaving({ busy: false, failure: t.menu.price.takenOff });
      else if (outcome.outcome === 'refused' && outcome.refusal === 'tariff not whole per 50 g') setPriceSaving({ busy: false, price: fieldProblem(t.menu.price.notWhole) });
      else if (outcome.outcome === 'refused') setPriceSaving({ busy: false, failure: outcome.refusal === 'spice not set' ? t.menu.price.spiceFirst : t.menu.price.takenOff });
      else setPriceSaving({ busy: false, failure: t.menu.saveFailed });
    } catch (error) {
      setPriceSaving({ busy: false, failure: error instanceof Unanswered ? sayNoAnswer(error) : t.menu.saveFailed });
    }
  };

  const changes = canIssue(shown?.staff ?? null, MENU.feature, 'set-listing');
  const notSaid = shown?.bases.filter((base) => spiceOf(base) === 'not set').length ?? 0;

  const action = (base: Base) => {
    const offer = (
      <Button key="offer" type="button" variant="secondary" aria-label={t.menu.spice.offerOf(base.name)} busy={basesSaving.has(base.itemId)} onClick={() => void say(base, true)}>
        {t.menu.spice.offer}
      </Button>
    );
    const none = (
      <Button key="none" type="button" variant="secondary" aria-label={t.menu.spice.noSpiceOf(base.name)} busy={basesSaving.has(base.itemId)} onClick={() => void say(base, false)}>
        {t.menu.spice.noSpice}
      </Button>
    );
    const spice = spiceOf(base);
    return { text: <Row gap="tight">{spice === 'not set' ? [offer, none] : spice === 'asks' ? none : offer}</Row> };
  };

  return (
    <Screen kind="office" configures title={t.menu.title} lead={t.menu.lead} staff={{ groupId, who: shown?.staff ?? null }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {failed === undefined && shown === null && <Loading label={t.menu.loading} />}
      {shown !== null && shown.bases.length > 0 && (
        <KpiRow>
          <Kpi label={t.menu.overview.soups} value={String(shown.bases.length)} testId="soup-count" />
          <Kpi label={t.menu.overview.spice} value={notSaid === 0 ? t.menu.overview.allSet : t.menu.spice.toSet(notSaid)} testId="spice-left" />
          <Kpi label={t.menu.overview.from} value={t.menu.price.shown(shown.format.money(Math.min(...shown.bases.map((base) => base.price.senPer100g)) / PER_100G), null)} note={t.menu.overview.perWeight} testId="price-from" />
        </KpiRow>
      )}
      {shown !== null && canIssue(shown.staff, MENU_ITEM_LIST.feature, MENU_ITEM_LIST.setMenuItem) && <AddMenuItem groupId={groupId} />}
      {shown !== null && (
        <Section icon="items" title={ti.list.title} lead={ti.list.lead} testId="items-section">
          <ActionList label={ti.list.title}>
            {shown.items
              .filter((item) => item.active)
              .map((item) => (
                <ActionRow
                  key={item.itemId}
                  title={item.name}
                  line={item.price === null ? ti.list.notOnSale : ti.sections[item.price.section]}
                  testId="menu-item-row"
                  action={
                    <ButtonLink variant="secondary" href={href(routes.item, { itemId: item.itemId })} aria-label={ti.list.editOne(item.name)}>
                      {ti.list.edit}
                    </ButtonLink>
                  }
                />
              ))}
          </ActionList>
        </Section>
      )}
      {shown !== null && (
        <Section icon="spice" title={t.menu.spice.title} lead={t.menu.spice.lead} {...(notSaid > 0 && { attention: t.menu.spice.toSet(notSaid) })} testId="spice-section">
          {shown.bases.length === 0 ? (
            <Notice tone="info">{t.menu.spice.empty}</Notice>
          ) : (
            <>
              {failure !== undefined && <Notice tone="error">{failure}</Notice>}
              <Text tone="muted">{t.menu.spice.count(notSaid)}</Text>
              {!changes && <Text tone="muted">{t.menu.ownerOnly}</Text>}
              <Table
                rows={shown.bases}
                keyOf={(base) => base.itemId}
                rowTestId="spice-row"
                columns={[
                  { label: t.menu.spice.columns.item, cell: (base) => ({ text: base.name }) },
                  {
                    label: t.menu.spice.columns.state,
                    phone: 'under',
                    cell: (base) => {
                      const spice = spiceOf(base);
                      return { text: spice === 'not set' ? <Chip tone="attention">{t.menu.spice.notSet}</Chip> : <Chip>{spice === 'asks' ? t.menu.spice.offers : t.menu.spice.none}</Chip> };
                    },
                  },
                  ...(changes ? [{ label: t.menu.spice.columns.action, phone: 'end' as const, cell: action }] : []),
                ]}
              />
            </>
          )}
        </Section>
      )}
      {shown !== null && shown.bases.length > 0 && (
        <Section icon="price" title={t.menu.price.title} lead={t.menu.price.lead} testId="price-section">
          <Table
            rows={[...shown.bases].sort((a, b) => a.position - b.position)}
            keyOf={(base) => base.itemId}
            rowTestId="price-row"
            columns={[
              { label: t.menu.price.columns.item, cell: (base) => ({ text: base.name }) },
              {
                label: t.menu.price.columns.price,
                phone: 'under',
                cell: (base) => ({ text: <strong>{t.menu.price.shown(shown.format.money(base.price.senPer100g / PER_100G), base.price.fixedAmount === 0 ? null : shown.format.money(base.price.fixedAmount))}</strong> }),
              },
              ...(changes
                ? [
                    {
                      label: t.menu.price.columns.action,
                      phone: 'end' as const,
                      cell: (base: Base) => ({
                        text: (
                          <Button
                            type="button"
                            variant="secondary"
                            aria-label={t.menu.price.changeOf(base.name)}
                            onClick={() => {
                              setPricing({ base, typed: typedOf(shown.format, base.price.senPer100g / PER_100G), typedPerBowl: typedOf(shown.format, base.price.fixedAmount) });
                              setPriceSaving({ busy: false });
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
          {pricing !== undefined && (
            <Section look="edit" title={t.menu.price.changeOf(pricing.base.name)} lead={t.menu.price.editLead}>
              <Form
                label={t.menu.price.changeOf(pricing.base.name)}
                submit={t.menu.price.save}
                busy={priceSaving.busy}
                busyLabel={t.menu.price.saving}
                failure={priceSaving.failure}
                onSubmit={() => void reprice(shown.format, pricing)}
                also={
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setPricing(undefined);
                    }}
                  >
                    {t.menu.price.cancel}
                  </Button>
                }
              >
                <FieldGrid>
                  <TextField
                    label={t.menu.price.per50g}
                    hint={t.menu.price.hint}
                    prefix={shown.format.facts.currency.symbol}
                    width="short"
                    inputMode="decimal"
                    autoComplete="off"
                    error={priceSaving.price}
                    value={pricing.typed}
                    onChange={(event) => {
                      setPricing({ ...pricing, typed: event.target.value });
                    }}
                  />
                  <TextField
                    label={t.menu.price.perBowl}
                    hint={t.menu.price.perBowlHint}
                    prefix={shown.format.facts.currency.symbol}
                    width="short"
                    inputMode="decimal"
                    autoComplete="off"
                    error={priceSaving.perBowl}
                    value={pricing.typedPerBowl}
                    onChange={(event) => {
                      setPricing({ ...pricing, typedPerBowl: event.target.value });
                    }}
                  />
                </FieldGrid>
                <Preview label={t.menu.price.preview} empty={t.menu.price.previewEmpty} value={previewOf(shown.format, pricing)} testId="price-preview" />
              </Form>
            </Section>
          )}
        </Section>
      )}
      {shown !== null && <OtherPrices groupId={groupId} items={shown.items} format={shown.format} changes={changes} reload={load} />}
      {shown !== null && <SiteLooks groupId={groupId} items={shown.items} staff={shown.staff} reload={load} />}
    </Screen>
  );
}
