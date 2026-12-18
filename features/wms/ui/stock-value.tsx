import { useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Loading, Notice, RecordTable, Row, Screen, Section, Text, rowsOf, type MarketFormat, type PageProps } from '@makan/command-center/kit';
import { STARTING_COSTING_METHOD, type routes } from '../domain/values.ts';
import { everyRow, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type LocationRow = WmsRow<'stock-locations'>;
type ItemRow = WmsRow<'stock-items'>;
type OnHandRow = WmsRow<'stock-on-hand'>;
type CostsRow = WmsRow<'stock-item-costs'>;

interface Held {
  readonly stockItemId: string;
  readonly baseUnits: number;
  readonly valueSen: number;
}

interface Place {
  readonly location: LocationRow;
  readonly held: readonly Held[];
  readonly valueSen: number;
  readonly belowZero: number;
}

interface Loaded {
  readonly places: readonly Place[];
  readonly items: ReadonlyMap<string, ItemRow>;
  readonly inTransitSen: number;
  readonly method: string;
}

async function readValue(groupId: string): Promise<Loaded> {
  const [locations, items, onHand, inTransit, method] = await Promise.all([
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    everyRow(groupId, 'stock-items', (row) => row.stockItemId),
    wms.show(groupId, 'stock-on-hand', { limit: 500 }).then(rowsOf),
    wms.show(groupId, 'stock-in-transit', { inTransit: 'true', limit: 500 }).then(rowsOf),
    wms.show(groupId, 'costing-method').then(rowsOf),
  ]);
  const byLocation = new Map<string, OnHandRow>(onHand.map((row) => [row.stockLocationId, row]));
  const places = locations
    .filter((location) => location.endedAt === null || (byLocation.get(location.stockLocationId)?.movements ?? 0) > 0)
    .map((location) => {
      const held = Object.entries(byLocation.get(location.stockLocationId)?.items ?? {})
        .map(([stockItemId, position]) => ({ stockItemId, baseUnits: position.baseUnits, valueSen: position.valueSen }))
        .filter((position) => position.baseUnits !== 0 || position.valueSen !== 0);
      return { location, held, valueSen: held.reduce((sum, position) => sum + position.valueSen, 0), belowZero: held.filter((position) => position.baseUnits < 0).length };
    })
    .sort((a, b) => a.location.name.localeCompare(b.location.name));
  return {
    places,
    items: new Map(items.map((item) => [item.stockItemId, item])),
    inTransitSen: inTransit.flatMap((transfer) => transfer.lines).reduce((sum, line) => sum + line.valueSen, 0),
    method: method[0]?.method ?? STARTING_COSTING_METHOD,
  };
}

const PER: Readonly<Record<string, { readonly units: number; readonly word: string }>> = { gram: { units: 1_000, word: 'kg' }, millilitre: { units: 1_000, word: 'litre' }, piece: { units: 1, word: 'piece' } };

function average(held: Held, item: ItemRow | undefined, format: MarketFormat): string {
  const per = PER[item?.baseUnit ?? 'piece'] ?? { units: 1, word: 'piece' };
  if (held.baseUnits <= 0) return t.common.none;
  return t.value.perUnit(format.balance(Math.round((held.valueSen * per.units) / held.baseUnits)), per.word);
}

/** `/stock/value` (routes.stockValue): the value of stock at each location, in transit and in total, by the costing method (wms.md 7.3, wms.stock-value); an item below zero is flagged, never hidden. */
export default function StockValuePage({ groupId }: PageProps<typeof routes.stockValue>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readValue);
  const [open, setOpen] = useState<Place | null>(null);
  const words = t.value;
  const atLocations = loaded?.places.reduce((sum, place) => sum + place.valueSen, 0) ?? 0;

  return (
    <Screen kind="office" wide title={words.title} lead={words.lead} staff={{ groupId, who: group?.staff ?? null }}>
      {loaded === undefined && <Loading label={t.common.loading} />}
      {loaded === null && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void reload()}>
              {t.common.retry}
            </Button>
          }
        >
          {failure ?? t.common.loadFailed}
        </Notice>
      )}
      {loaded !== undefined && loaded !== null && group !== null && (
        <>
          <Section>
            <Text tone="muted">{words.method(t.accounts.methods[loaded.method] ?? loaded.method)}</Text>
            <DetailFacts
              items={[
                { label: words.total, value: group.format.balance(atLocations + loaded.inTransitSen) },
                { label: words.atLocations, value: group.format.balance(atLocations) },
                { label: words.inTransit, value: group.format.balance(loaded.inTransitSen) },
              ]}
            />
          </Section>
          {loaded.places.some((place) => place.belowZero > 0) && <Notice tone="warning">{words.belowZeroLead}</Notice>}
          {loaded.places.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded.places}
              keyOf={(place) => place.location.stockLocationId}
              selected={open?.location.stockLocationId ?? null}
              open={{
                label: (place) => words.open(place.location.name),
                onOpen: (place) => {
                  setOpen(place);
                },
              }}
              columns={[
                {
                  label: words.columns.location,
                  cell: (place) => (
                    <Row gap="tight">
                      <Text inline tone="strong">
                        {place.location.name}
                      </Text>
                      {place.belowZero > 0 && <Chip tone="warn">{words.belowZeroCount(place.belowZero)}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: words.columns.items, cell: (place) => group.format.count(place.held.length) },
                { label: words.columns.value, cell: (place) => group.format.balance(place.valueSen) },
              ]}
              foot={[words.total, '', group.format.balance(atLocations)]}
            />
          )}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open?.location.name ?? ''}
          >
            {open !== null && <PlaceSheet key={open.location.stockLocationId} groupId={groupId} place={open} items={loaded.items} format={group.format} />}
          </DetailSheet>
        </>
      )}
    </Screen>
  );
}

function PlaceSheet({ groupId, place, items, format }: { readonly groupId: string; readonly place: Place; readonly items: ReadonlyMap<string, ItemRow>; readonly format: MarketFormat }) {
  const words = t.value;
  const name = (stockItemId: string) => items.get(stockItemId)?.name ?? words.unknownItem;
  const amount = (stockItemId: string, baseUnits: number) => {
    const unit = items.get(stockItemId)?.baseUnit ?? 'piece';
    return t.common.amount(format.count(baseUnits), unit, Math.abs(baseUnits) === 1);
  };
  const month = format.today().slice(0, 7);
  const { loaded: costs } = useLoaded(groupId, async (id: string): Promise<CostsRow | null> => (await wms.show(id, 'stock-item-costs', { stockLocationId: place.location.stockLocationId, month }).then(rowsOf))[0] ?? null);
  const held = [...place.held].sort((a, b) => Number(b.baseUnits < 0) - Number(a.baseUnits < 0) || name(a.stockItemId).localeCompare(name(b.stockItemId)));
  return (
    <>
      <DetailSection title={words.columns.value}>
        {held.length === 0 ? (
          <Text tone="muted">{words.nothingHeld}</Text>
        ) : (
          <DetailFacts
            items={held.map((position) => ({
              label: name(position.stockItemId),
              value: (
                <Row gap="tight">
                  <Text inline>{`${amount(position.stockItemId, position.baseUnits)}, ${format.balance(position.valueSen)}, ${average(position, items.get(position.stockItemId), format)}`}</Text>
                  {position.baseUnits < 0 && <Chip tone="warn">{words.belowZero}</Chip>}
                </Row>
              ),
            }))}
          />
        )}
      </DetailSection>
      <DetailSection title={words.thisMonth}>
        {costs === undefined ? (
          <Loading label={t.common.loading} />
        ) : costs === null || costs.movements.length === 0 ? (
          <Text tone="muted">{words.noMovements}</Text>
        ) : (
          <>
            <Text tone="muted" pretty>
              {words.thisMonthLead}
            </Text>
            <DetailFacts
              items={costs.movements.map((movement) => ({
                label: `${format.day(movement.day)}, ${words.kinds[movement.kind]}`,
                value: movement.lines.map((line) => `${name(line.stockItemId)} ${amount(line.stockItemId, line.baseUnits)}, ${format.balance(line.costSen)}`).join('; '),
              }))}
            />
          </>
        )}
      </DetailSection>
    </>
  );
}
