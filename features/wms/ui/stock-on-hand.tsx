import { useMemo, useState } from 'react';
import { Button, Chip, DetailSection, DetailSheet, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, Text, Toast, canIssue, rowsOf, type MarketFormat, type PageProps } from '@makan/command-center/kit';
import { CORRECTABLE_KINDS, type routes } from '../domain/values.ts';
import { CorrectMovement } from './correction.tsx';
import { FEATURE, everyRow, inUseFirst, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type LocationRow = WmsRow<'stock-locations'>;
type ItemRow = WmsRow<'stock-items'>;
type OnHandRow = WmsRow<'stock-on-hand'>;
type MovementRow = WmsRow<'stock-movements'>;

interface Loaded {
  readonly locations: readonly LocationRow[];
  readonly items: readonly ItemRow[];
  readonly onHand: ReadonlyMap<string, OnHandRow>;
}

async function readOnHand(groupId: string): Promise<Loaded> {
  const [locations, items, onHand] = await Promise.all([everyRow(groupId, 'stock-locations', (row) => row.stockLocationId), everyRow(groupId, 'stock-items', (row) => row.stockItemId), wms.show(groupId, 'stock-on-hand', { limit: 500 }).then(rowsOf)]);
  return { locations: inUseFirst(locations), items, onHand: new Map(onHand.map((row) => [row.stockLocationId, row])) };
}

interface Held {
  readonly stockItemId: string;
  readonly name: string;
  readonly baseUnit: ItemRow['baseUnit'];
  readonly baseUnits: number;
  readonly valueSen: number;
  readonly countedOn: string | null;
}

const isCorrectable = (kind: MovementRow['kind']): boolean => (CORRECTABLE_KINDS as readonly string[]).includes(kind);

/** `/stock/on-hand` (routes.stockOnHand): each stock location's stock on hand now (wms.md 7.1), an item's movements behind its figure, and an opening balance, delivery or waste keyed wrong corrected from there (4.7). */
export default function StockOnHandPage({ groupId }: PageProps<typeof routes.stockOnHand>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readOnHand);
  const [picked, setPicked] = useState<string>();
  const [open, setOpen] = useState<Held | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const words = t.onHand;

  const where = picked ?? loaded?.locations[0]?.stockLocationId ?? '';
  const row = loaded?.onHand.get(where);
  const itemOf = (stockItemId: string) => loaded?.items.find((item) => item.stockItemId === stockItemId);
  const counted = new Map<string, string>(Object.entries(row?.countedOn ?? {}));
  const held: readonly Held[] =
    row === undefined
      ? []
      : Object.entries(row.items)
          .flatMap(([stockItemId, position]) => {
            const item = itemOf(stockItemId);
            return item === undefined ? [] : [{ stockItemId, name: item.name, baseUnit: item.baseUnit, baseUnits: position.baseUnits, valueSen: position.valueSen, countedOn: counted.get(stockItemId) ?? null }];
          })
          .sort((a, b) => a.name.localeCompare(b.name));

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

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
          {loaded.locations.length === 0 ? (
            <Section>
              <Text tone="muted">{words.noLocation}</Text>
            </Section>
          ) : (
            <SelectField
              label={words.location}
              width="choice"
              value={where}
              onChange={(event) => {
                setPicked(event.target.value);
              }}
            >
              {loaded.locations.map((location) => (
                <option key={location.stockLocationId} value={location.stockLocationId}>
                  {location.name}
                </option>
              ))}
            </SelectField>
          )}
          {row?.openCountId != null && <Notice tone="info">{words.openCount}</Notice>}
          {held.some((item) => item.baseUnits < 0) && <Notice tone="warning">{words.belowZeroLead}</Notice>}
          {loaded.locations.length > 0 &&
            (held.length === 0 ? (
              <Section>
                <Text tone="muted">{words.empty}</Text>
              </Section>
            ) : (
              <RecordTable
                rows={held}
                keyOf={(item) => item.stockItemId}
                selected={open?.stockItemId ?? null}
                open={{
                  label: (item) => words.open(item.name),
                  onOpen: (item) => {
                    setOpen(item);
                  },
                }}
                columns={[
                  {
                    label: words.columns.item,
                    cell: (item) => (
                      <Text inline tone="strong">
                        {item.name}
                      </Text>
                    ),
                    wrap: true,
                  },
                  {
                    label: words.columns.quantity,
                    cell: (item) => (
                      <Row gap="tight">
                        <Text inline>{t.common.amount(group.format.count(item.baseUnits), item.baseUnit, item.baseUnits === 1)}</Text>
                        {item.baseUnits < 0 && <Chip tone="warn">{words.belowZero}</Chip>}
                      </Row>
                    ),
                  },
                  { label: words.columns.value, cell: (item) => group.format.balance(item.valueSen) },
                  { label: words.columns.counted, cell: (item) => (item.countedOn === null ? words.never : group.format.day(item.countedOn)) },
                ]}
              />
            ))}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open?.name ?? ''}
          >
            {open !== null && <Movements key={`${where} ${open.stockItemId}`} groupId={groupId} stockLocationId={where} item={open} names={(stockItemId) => itemOf(stockItemId)?.name ?? stockItemId} format={group.format} mayCorrect={canIssue(group.staff, FEATURE, 'correct-stock-movement')} onSaved={done} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function Movements({ groupId, stockLocationId, item, names, format, mayCorrect, onSaved }: { readonly groupId: string; readonly stockLocationId: string; readonly item: Held; readonly names: (stockItemId: string) => string; readonly format: MarketFormat; readonly mayCorrect: boolean; readonly onSaved: (text: string) => void }) {
  const words = t.onHand;
  const read = useMemo(() => async (group: string) => rowsOf(await wms.show(group, 'stock-movements', { stockLocationId, limit: 500 })), [stockLocationId]);
  const { loaded, failure, reload } = useLoaded(groupId, read);
  const [correcting, setCorrecting] = useState<MovementRow | null>(null);

  if (correcting !== null)
    return (
      <DetailSection title={words.correctTitle(words.kinds[correcting.kind], format.day(correcting.day))}>
        <CorrectMovement groupId={groupId} movementId={correcting.movementId} names={names} format={format} onSaved={onSaved} />
        <Row>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setCorrecting(null);
            }}
          >
            {t.common.cancel}
          </Button>
        </Row>
      </DetailSection>
    );

  const ofItem = (loaded ?? []).filter((movement) => movement.lines.some((line) => line.stockItemId === item.stockItemId));
  return (
    <DetailSection title={words.movements}>
      <Text tone="muted" pretty>
        {words.movementsLead}
      </Text>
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
      {loaded != null && ofItem.length === 0 && <Text tone="muted">{words.noMovements}</Text>}
      {ofItem.map((movement) => {
        const lines = movement.lines.filter((line) => line.stockItemId === item.stockItemId);
        const units = lines.reduce((sum, line) => sum + line.baseUnits, 0);
        const cost = lines.reduce((sum, line) => sum + line.costSen, 0);
        return (
          <Section key={movement.movementId} look="inset">
            <Row justify="between">
              <Text inline>{words.line(words.kinds[movement.kind], format.day(movement.day), t.common.amount(format.count(units), item.baseUnit, units === 1), format.balance(cost))}</Text>
              {mayCorrect && isCorrectable(movement.kind) && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setCorrecting(movement);
                  }}
                >
                  {words.correct}
                </Button>
              )}
            </Row>
            {movement.correctionReason !== null && <Text tone="muted">{words.correctionOf(movement.correctionReason)}</Text>}
          </Section>
        );
      })}
    </DetailSection>
  );
}
