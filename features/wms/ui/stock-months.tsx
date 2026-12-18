import { useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Loading, Notice, RecordTable, Row, Screen, Section, SheetBody, Text, Toast, canIssue, rowsOf, saveFile, takeDownload, type MarketFormat, type PageProps } from '@makan/command-center/kit';
import { lastDayOf, monthAfter, type routes } from '../domain/values.ts';
import { FEATURE, everyRow, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type MonthsRow = WmsRow<'stock-months'>;
type MonthEnd = MonthsRow['months'][number];

interface Place {
  readonly stockLocationId: string;
  readonly name: string;
  readonly closedThrough: string | null;
  readonly ends: readonly MonthEnd[];
}

async function readMonths(groupId: string): Promise<readonly Place[]> {
  const [locations, rows] = await Promise.all([everyRow(groupId, 'stock-locations', (row) => row.stockLocationId), wms.show(groupId, 'stock-months').then(rowsOf)]);
  const names = new Map(locations.map((location) => [location.stockLocationId, location.name]));
  return rows
    .filter((row) => row.months.length > 0)
    .map((row) => ({ stockLocationId: row.stockLocationId, name: names.get(row.stockLocationId) ?? row.stockLocationId, closedThrough: row.closedThrough, ends: [...row.months].sort((a, b) => a.month.localeCompare(b.month)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const valueOf = (end: MonthEnd | undefined) => Object.values(end?.items ?? {}).reduce((sum, position) => sum + position.valueSen, 0);
const belowZero = (end: MonthEnd) => Object.values(end.items).filter((position) => position.baseUnits < 0).length;
const held = (end: MonthEnd) => Object.values(end.items).filter((position) => position.baseUnits !== 0).length;

function nextOf(place: Place): string | null {
  const first = place.ends[0]?.month;
  if (place.closedThrough !== null) return monthAfter(place.closedThrough);
  return first ?? null;
}

const endOf = (place: Place, month: string | null) => (month === null ? undefined : [...place.ends].reverse().find((end) => end.month <= month));

/** `/stock/months` (routes.stockMonths): each stock location's stock months, closed in order (wms.md 7.8, wms.period-lock); it lists the rows the signed-in staff may read and adds no gate of its own. */
export default function StockMonthsPage({ groupId }: PageProps<typeof routes.stockMonths>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readMonths);
  const [open, setOpen] = useState<Place | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const words = t.months;

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

  return (
    <Screen kind="office" wide configures title={words.title} lead={words.lead} staff={{ groupId, who: group?.staff ?? null }}>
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
            <Text tone="muted" pretty>
              {words.lockLead}
            </Text>
          </Section>
          {loaded.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded}
              keyOf={(place) => place.stockLocationId}
              selected={open?.stockLocationId ?? null}
              open={{
                label: (place) => words.open(place.name),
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
                        {place.name}
                      </Text>
                      {place.ends.some((end) => belowZero(end) > 0) && <Chip tone="warn">{words.belowZero(Math.max(...place.ends.map(belowZero)))}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: words.columns.closedThrough, cell: (place) => (place.closedThrough === null ? words.noneClosed : words.name(place.closedThrough)) },
                { label: words.columns.next, cell: (place) => nextLabel(place, group.format) },
                { label: words.columns.value, cell: (place) => (place.closedThrough === null ? t.common.none : group.format.balance(valueOf(endOf(place, place.closedThrough)))) },
              ]}
            />
          )}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open?.name ?? ''}
          >
            {open !== null && <PlaceSheet key={open.stockLocationId} groupId={groupId} place={open} format={group.format} mayClose={canIssue(group.staff, FEATURE, 'close-stock-month')} mayTake={wms.canList(group.staff, 'month-end-packs')} onClosed={done} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function nextLabel(place: Place, format: MarketFormat): string {
  const next = nextOf(place);
  if (next === null) return t.months.nothingYet;
  const lastDay = lastDayOf(next);
  return lastDay < format.today() ? t.months.name(next) : t.months.notOver(format.day(lastDay));
}

function PlaceSheet({ groupId, place, format, mayClose, mayTake, onClosed }: { readonly groupId: string; readonly place: Place; readonly format: MarketFormat; readonly mayClose: boolean; readonly mayTake: boolean; readonly onClosed: (text: string) => void }) {
  const words = t.months;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const next = nextOf(place);
  const canClose = mayClose && next !== null && lastDayOf(next) < format.today();
  const anyBelow = place.ends.some((end) => belowZero(end) > 0);

  const [taking, setTaking] = useState<string>();
  const [packFailure, setPackFailure] = useState<string>();
  const take = async (month: string) => {
    setTaking(month);
    setPackFailure(undefined);
    const failed = await takePack(groupId, place.stockLocationId, month);
    setTaking(undefined);
    if (failed !== null) setPackFailure(failed);
  };

  const close = async (month: string) => {
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'close-stock-month', { stockLocationId: place.stockLocationId, month });
    setBusy(false);
    if (issued.kind === 'done') onClosed(words.closedSaid(words.name(month), place.name));
    else setFailure(issued.words);
  };

  return (
    <>
      {canClose && (
        <SheetBody>
          <Text tone="muted" pretty>
            {words.closeLead(words.name(next))}
          </Text>
          {failure !== undefined && <Notice tone="error">{failure}</Notice>}
          <Button variant="primary" busy={busy} busyLabel={words.closing} onClick={() => void close(next)}>
            {words.close(words.name(next))}
          </Button>
        </SheetBody>
      )}
      {anyBelow && (
        <SheetBody>
          <Notice tone="warning">{words.belowZeroLead}</Notice>
        </SheetBody>
      )}
      {mayTake && place.closedThrough !== null && (
        <SheetBody>
          <Text tone="muted" pretty>
            {words.packLead}
          </Text>
          {packFailure !== undefined && <Notice tone="error">{packFailure}</Notice>}
        </SheetBody>
      )}
      <DetailSection title={words.ends}>
        <DetailFacts
          items={[...place.ends].reverse().map((end) => ({
            label: words.name(end.month),
            value: (
              <Row gap="tight">
                <Text inline>{words.endFacts(format.count(held(end)), format.balance(valueOf(end)))}</Text>
                <Chip tone={place.closedThrough !== null && end.month <= place.closedThrough ? 'muted' : 'brand'}>{place.closedThrough !== null && end.month <= place.closedThrough ? words.closed : words.openNow}</Chip>
                {belowZero(end) > 0 && <Chip tone="warn">{words.belowZero(belowZero(end))}</Chip>}
                {mayTake && place.closedThrough !== null && end.month <= place.closedThrough && (
                  <Button variant="secondary" busy={taking === end.month} busyLabel={words.takingPack} onClick={() => void take(end.month)}>
                    {words.takePack}
                  </Button>
                )}
              </Row>
            ),
          }))}
        />
      </DetailSection>
    </>
  );
}

async function takePack(groupId: string, stockLocationId: string, month: string): Promise<string | null> {
  const words = t.months;
  try {
    const taken = await takeDownload(groupId, FEATURE, 'month-end-pack', { stockLocationId, month }, 'month-end-pack.xlsx');
    if (taken.ok) {
      saveFile(taken.name, taken.bytes, taken.type);
      return null;
    }
    const said = taken.refusal === undefined ? undefined : words.packRefused[taken.refusal];
    return said === undefined ? words.packUnavailable : said(taken.detail ?? {});
  } catch {
    return words.packUnavailable;
  }
}
