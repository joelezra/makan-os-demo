import { useState } from 'react';
import { Chip, DetailFacts, DetailSection, DetailSheet, FilePick, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, Text, TextField, Toast, Button, canIssue, fieldProblem, reader, rowsOf, type MarketFormat, type PageProps, type Problem, type ShownRow } from '@makan/command-center/kit';
import type { feature as menuItemListFeature } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST, sourceKey } from '../../menu-item-list/domain/values.ts';
import { readSalesSheet, salesLinesOf, type SalesSheet, type routes } from '../domain/values.ts';
import { FEATURE, everyRow, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type MenuItem = ShownRow<typeof menuItemListFeature, typeof MENU_ITEM_LIST.items>;
type LocationRow = WmsRow<'stock-locations'>;
type DayRow = WmsRow<'sold-quantities'>;
type StockItem = WmsRow<'stock-items'>;
type Unlinked = WmsRow<'unlinked-source-ids'>['ids'][string];
type Source = 'feedme' | 'storehub';

const menu = reader<typeof menuItemListFeature>(MENU_ITEM_LIST.feature);

interface Loaded {
  readonly locations: readonly LocationRow[];
  readonly days: readonly DayRow[];
  readonly unlinked: readonly Unlinked[];
  readonly items: ReadonlyMap<string, string>;
  readonly stock: ReadonlyMap<string, StockItem>;
}

async function readSalesIn(groupId: string): Promise<Loaded> {
  const [locations, days, unlinked, items, stock] = await Promise.all([
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    wms.show(groupId, 'sold-quantities').then(rowsOf),
    wms.show(groupId, 'unlinked-source-ids').then(rowsOf),
    menu.show(groupId, MENU_ITEM_LIST.items).then(rowsOf),
    everyRow(groupId, 'stock-items', (row) => row.stockItemId),
  ]);
  const held = new Set(
    items.flatMap((item: MenuItem) =>
      (['feedme', 'storehub'] as const).flatMap((system) => {
        const id = item.sourceIds[system];
        return id == null ? [] : [sourceKey(system, id)];
      }),
    ),
  );
  const stillUnlinked = Object.values(unlinked[0]?.ids ?? {}).filter((each) => !held.has(sourceKey(each.sourceSystem, each.sourceId)));
  return {
    locations: locations.filter((location) => location.place.kind === 'outlet' && location.endedAt === null).sort((a, b) => a.name.localeCompare(b.name)),
    days,
    unlinked: [...stillUnlinked].sort((a, b) => b.lastDay.localeCompare(a.lastDay) || a.sourceId.localeCompare(b.sourceId)),
    items: new Map(items.map((item: MenuItem) => [item.itemId, item.name])),
    stock: new Map(stock.map((item) => [item.stockItemId, item])),
  };
}

const locationName = (loaded: Loaded, stockLocationId: string): string => loaded.locations.find((location) => location.stockLocationId === stockLocationId)?.name ?? stockLocationId;

const sourceName = (sourceSystem: string | null): string => (sourceSystem === 'feedme' || sourceSystem === 'storehub' ? t.salesIn.sources[sourceSystem] : t.salesIn.ourPos);

/** `/stock/sales-in` (routes.salesIn): each outlet's sales coming in from FeedMe or StoreHub, the days imported and the outside items not linked yet. */
export default function SalesInPage({ groupId }: PageProps<typeof routes.salesIn>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readSalesIn);
  const [open, setOpen] = useState<DayRow | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const words = t.salesIn;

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
          {canIssue(group.staff, FEATURE, 'import-outlet-sales') && (
            <Section title={words.importTitle}>
              {loaded.locations.length === 0 ? (
                <Text tone="muted">{words.noOutletLocations}</Text>
              ) : (
                <ImportForm
                  groupId={groupId}
                  locations={loaded.locations}
                  format={group.format}
                  onImported={(text) => {
                    setSaid({ at: Date.now(), text });
                    void reload();
                  }}
                />
              )}
            </Section>
          )}
          <Section title={words.daysTitle}>
            {loaded.days.length === 0 ? (
              <Text tone="muted">{words.noDays}</Text>
            ) : (
              <RecordTable
                rows={loaded.days}
                keyOf={(day) => day.movementId}
                selected={open?.movementId ?? null}
                open={{
                  label: (day) => words.open(locationName(loaded, day.stockLocationId), group.format.day(day.day)),
                  onOpen: (day) => {
                    setOpen(day);
                  },
                }}
                columns={[
                  { label: words.daysColumns.day, cell: (day) => group.format.day(day.day) },
                  { label: words.daysColumns.location, cell: (day) => locationName(loaded, day.stockLocationId), wrap: true },
                  { label: words.daysColumns.from, cell: (day) => sourceName(day.sourceSystem) },
                  { label: words.daysColumns.items, cell: (day) => group.format.count(day.sold.length) },
                  { label: words.daysColumns.unlinked, cell: (day) => (day.unlinked.length === 0 ? <Text inline tone="muted">{t.common.none}</Text> : <Chip tone="warn">{group.format.count(day.unlinked.length)}</Chip>) },
                  { label: words.daysColumns.recorded, cell: (day) => group.format.dateTime(day.recordedAt) },
                ]}
              />
            )}
          </Section>
          <Section title={words.unlinkedListTitle}>
            <Text tone="muted" pretty>
              {words.unlinkedLead}
            </Text>
            {loaded.unlinked.length === 0 ? (
              <Text tone="muted">{words.noUnlinked}</Text>
            ) : (
              <RecordTable
                rows={loaded.unlinked}
                keyOf={(each) => sourceKey(each.sourceSystem, each.sourceId)}
                columns={[
                  { label: words.unlinkedColumns.id, cell: (each) => each.sourceId },
                  { label: words.unlinkedColumns.name, cell: (each) => each.name ?? <Text inline tone="muted">{t.common.none}</Text>, wrap: true },
                  { label: words.unlinkedColumns.from, cell: (each) => sourceName(each.sourceSystem) },
                  { label: words.unlinkedColumns.lastDay, cell: (each) => group.format.day(each.lastDay) },
                  { label: words.unlinkedColumns.days, cell: (each) => group.format.count(each.days) },
                ]}
              />
            )}
          </Section>
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open === null ? '' : `${locationName(loaded, open.stockLocationId)}, ${group.format.day(open.day)}`}
          >
            {open !== null && <DaySheet day={open} loaded={loaded} format={group.format} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

const soldText = (sold: DayRow['sold'][number]['sold'], format: MarketFormat): string => (sold.kind === 'count' ? t.salesIn.sold(format.count(sold.count), false) : t.salesIn.sold(format.count(sold.grams), true));

function DaySheet({ day, loaded, format }: { readonly day: DayRow; readonly loaded: Loaded; readonly format: MarketFormat }) {
  const words = t.salesIn;
  return (
    <>
      <DetailSection title={words.soldTitle}>
        <DetailFacts items={day.sold.map((line) => ({ label: loaded.items.get(line.menuItemId) ?? line.menuItemId, value: soldText(line.sold, format) }))} />
      </DetailSection>
      {day.unlinked.length > 0 && (
        <DetailSection title={words.unlinkedTitle}>
          <DetailFacts items={day.unlinked.map((line) => ({ label: line.name === null ? line.sourceId : `${line.name} (${line.sourceId})`, value: soldText(line.sold, format) }))} />
        </DetailSection>
      )}
      <DetailSection title={words.usedTitle}>
        {day.lines.length === 0 ? (
          <Text tone="muted">{words.noneUsed}</Text>
        ) : (
          <DetailFacts
            items={day.lines.map((line) => {
              const item = loaded.stock.get(line.stockItemId);
              const amount = t.common.amount(format.count(line.baseUnits), line.baseUnit, line.baseUnits === 1);
              const short = line.shortBaseUnits > 0 ? `, ${words.short(t.common.amount(format.count(line.shortBaseUnits), line.baseUnit, line.shortBaseUnits === 1))}` : '';
              return { label: item?.name ?? line.stockItemId, value: `${amount}, ${format.money(line.costSen)}${short}` };
            })}
          />
        )}
      </DetailSection>
    </>
  );
}

type ImportField = 'location' | 'day' | 'sheet' | 'columns';

const IMPORT_FIELD_OF: Readonly<Partial<Record<string, ImportField>>> = { 'unknown stock location': 'location', 'stock location ended': 'location', "not an outlet's stock location": 'location', 'day in the future': 'day', 'stock month closed': 'day', 'nothing to import': 'sheet' };

const PROBLEMS_SHOWN = 5;

const guess = (header: readonly string[], words: readonly RegExp[], fallback: number): number => {
  const at = header.findIndex((cell) => words.some((word) => word.test(cell)));
  return at === -1 ? fallback : at;
};

function ImportForm({ groupId, locations, format, onImported }: { readonly groupId: string; readonly locations: readonly LocationRow[]; readonly format: MarketFormat; readonly onImported: (text: string) => void }) {
  const words = t.salesIn;
  const today = format.today();
  const [stockLocationId, setStockLocationId] = useState(locations.length === 1 ? (locations[0]?.stockLocationId ?? '') : '');
  const [day, setDay] = useState(today);
  const [source, setSource] = useState<Source>('feedme');
  const [file, setFile] = useState<{ readonly name: string; readonly sheet: SalesSheet } | null>(null);
  const [columns, setColumns] = useState({ id: 0, name: 1 as number | null, quantity: 2 });
  const [soldBy, setSoldBy] = useState<'count' | 'grams'>('count');
  const [reading, setReading] = useState(false);
  const [problems, setProblems] = useState<Partial<Record<ImportField, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const read = file === null || columns.id === columns.quantity ? null : salesLinesOf(file.sheet, columns, soldBy);

  const pick = async (picked: File) => {
    setReading(true);
    setProblems({});
    try {
      const sheet = readSalesSheet(await picked.text());
      if (!sheet.ok) {
        setFile(null);
        setProblems({ sheet: fieldProblem(words.sheetProblems[sheet.problem]) });
        return;
      }
      const { header } = sheet.sheet;
      const id = guess(header, [/\b(sku|code|plu|id)\b/i], 0);
      const quantity = guess(header, [/\b(qty|quantity|sold|count)\b/i], Math.min(2, header.length - 1));
      const name = guess(header, [/\b(item|product|name)\b/i], -1);
      setColumns({ id, name: name === -1 || name === id || name === quantity ? null : name, quantity });
      setFile({ name: picked.name, sheet: sheet.sheet });
    } catch {
      setFile(null);
      setProblems({ sheet: fieldProblem(words.sheetProblems.unreadable) });
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    const found: Partial<Record<ImportField, Problem>> = {};
    if (stockLocationId === '') found.location = fieldProblem(words.problems.location);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) found.day = fieldProblem(words.problems.day);
    if (file === null) found.sheet = fieldProblem(words.problems.sheet);
    else if (columns.id === columns.quantity) found.columns = fieldProblem(words.problems.columns);
    else if (read !== null && read.problems.length > 0) found.sheet = fieldProblem(words.problems.lines);
    else if (read !== null && read.lines.length === 0) found.sheet = fieldProblem(words.problems.nothing);
    setProblems(found);
    if (Object.keys(found).length > 0 || read === null) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'import-outlet-sales', { stockLocationId, day, sourceSystem: source, lines: read.lines });
    setBusy(false);
    if (issued.kind === 'done') {
      setFile(null);
      onImported(words.imported(locations.find((location) => location.stockLocationId === stockLocationId)?.name ?? '', format.day(day)));
      return;
    }
    const at = issued.kind === 'refused' ? IMPORT_FIELD_OF[issued.refusal] : undefined;
    if (at === undefined) setFailure(issued.words);
    else setProblems({ [at]: fieldProblem(issued.words) });
  };

  const columnChoice = (label: string, value: number | null, onPick: (at: number | null) => void, none?: string) => (
    <SelectField
      label={label}
      value={value === null ? '' : String(value)}
      onChange={(event) => {
        onPick(event.target.value === '' ? null : Number(event.target.value));
      }}
    >
      {none !== undefined && <option value="">{none}</option>}
      {file?.sheet.header.map((cell, at) => (
        <option key={at} value={String(at)}>
          {cell === '' ? String(at + 1) : cell}
        </option>
      ))}
    </SelectField>
  );

  return (
    <Form label={words.importTitle} onSubmit={() => void save()} submit={words.import} busy={busy} busyLabel={words.importing} failure={failure}>
      <Row fill>
        <SelectField
          label={words.location}
          value={stockLocationId}
          error={problems.location}
          onChange={(event) => {
            setStockLocationId(event.target.value);
          }}
        >
          <option value="" disabled>
            {t.common.pick}
          </option>
          {locations.map((location) => (
            <option key={location.stockLocationId} value={location.stockLocationId}>
              {location.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.day}
          hint={words.dayHint}
          type="date"
          width="short"
          max={today}
          value={day}
          error={problems.day}
          onChange={(event) => {
            setDay(event.target.value);
          }}
        />
        <SelectField
          label={words.source}
          width="choice"
          value={source}
          onChange={(event) => {
            setSource(event.target.value === 'storehub' ? 'storehub' : 'feedme');
          }}
        >
          <option value="feedme">{words.sources.feedme}</option>
          <option value="storehub">{words.sources.storehub}</option>
        </SelectField>
      </Row>
      <Text tone="muted">{words.pickHint}</Text>
      <Row>
        <FilePick label={words.pick} accept={['.csv', '.tsv', '.txt', 'text/csv', 'text/tab-separated-values']} busy={reading} busyLabel={words.picking} onPick={(picked) => void pick(picked)} />
      </Row>
      {problems.sheet !== undefined && <Notice tone="error">{problems.sheet.message}</Notice>}
      {file !== null && (
        <>
          <Text>{words.picked(file.name, file.sheet.rows.length)}</Text>
          <Row fill>
            {columnChoice(words.columns.id, columns.id, (at) => {
              setColumns({ ...columns, id: at ?? 0 });
            })}
            {columnChoice(
              words.columns.name,
              columns.name,
              (at) => {
                setColumns({ ...columns, name: at });
              },
              words.columns.noName,
            )}
            {columnChoice(words.columns.quantity, columns.quantity, (at) => {
              setColumns({ ...columns, quantity: at ?? 0 });
            })}
            <SelectField
              label={words.soldBy}
              width="choice"
              value={soldBy}
              onChange={(event) => {
                setSoldBy(event.target.value === 'grams' ? 'grams' : 'count');
              }}
            >
              <option value="count">{words.soldByCount}</option>
              <option value="grams">{words.soldByGrams}</option>
            </SelectField>
          </Row>
          {problems.columns !== undefined && <Notice tone="error">{problems.columns.message}</Notice>}
          {read !== null && (
            <>
              <Text>{words.ready(read.lines.length)}</Text>
              {read.problems.length > 0 && (
                <Notice tone="warning">
                  {[...read.problems.slice(0, PROBLEMS_SHOWN).map((each) => words.lineProblem(each.line, words.lineProblems[each.problem])), ...(read.problems.length > PROBLEMS_SHOWN ? [words.moreProblems(read.problems.length - PROBLEMS_SHOWN)] : [])].join(' ')}
                </Notice>
              )}
            </>
          )}
        </>
      )}
    </Form>
  );
}
