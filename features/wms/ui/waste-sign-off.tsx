import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, DetailFacts, Form, Loading, MediaPreview, Notice, RecordTable, Row, Screen, Section, Stack, Text, TextField, Toast, fieldProblem, mediaUrl, rowsOf, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { MOST_CORRECTION_REASON_CHARS, STARTING_WASTE_REASONS, wasteQuantityTyped, type routes } from '../domain/values.ts';
import { FEATURE, everyRow, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type NightRow = WmsRow<'waste-nights'>;
type WasteRow = WmsRow<'waste-records'>;
type LocationRow = WmsRow<'stock-locations'>;
type ItemRow = WmsRow<'stock-items'>;

const NIGHTS = 120;
const LATELY = 10;
const ENTRIES = 500;

interface Loaded {
  readonly nights: readonly NightRow[];
  readonly locations: readonly LocationRow[];
  readonly items: readonly ItemRow[];
  readonly reasons: readonly { readonly reason: string; readonly name: string }[];
}

async function readNights(groupId: string): Promise<Loaded> {
  const [nights, locations, items, reasons] = await Promise.all([
    wms.show(groupId, 'waste-nights', { limit: NIGHTS }).then(rowsOf),
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    everyRow(groupId, 'stock-items', (row) => row.stockItemId),
    wms.show(groupId, 'waste-reasons').then(rowsOf),
  ]);
  return { nights, locations, items, reasons: reasons[0]?.reasons ?? STARTING_WASTE_REASONS };
}

const nightKey = (night: Pick<NightRow, 'day' | 'stockLocationId'>) => `${night.day} ${night.stockLocationId}`;
const waitingOn = (night: NightRow) => night.logged - night.signedOff;

/**
 * `/stock/waste/sign-off` (routes.wasteSignOff): the manager's night of
 * waste, laid out so nothing needs searching. The nights still waiting on a
 * sign-off come first, oldest first, and the oldest opens by itself; each
 * record shows its photos on the scale, what was logged, by which phone and
 * when, and is signed off as logged or corrected with a reason (`sign off
 * waste`), the original kept. Every record still waiting can be signed off
 * as logged at once.
 */
export default function WasteSignOffPage({ groupId }: PageProps<typeof routes.wasteSignOff>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readNights);
  const [picked, setPicked] = useState<string | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const words = t.wasteSignOff;

  const done = (text: string) => {
    setSaid({ at: Date.now(), text });
    void reload();
  };

  const waiting = loaded === undefined || loaded === null ? [] : loaded.nights.filter((night) => waitingOn(night) > 0).toSorted((a, b) => (a.day === b.day ? a.stockLocationId.localeCompare(b.stockLocationId) : a.day.localeCompare(b.day)));
  const lately = loaded === undefined || loaded === null ? [] : loaded.nights.filter((night) => waitingOn(night) === 0).slice(0, LATELY);
  const shown = loaded?.nights.find((night) => nightKey(night) === picked) ?? waiting[0] ?? lately[0] ?? null;
  const locationName = (stockLocationId: string) => loaded?.locations.find((location) => location.stockLocationId === stockLocationId)?.name ?? stockLocationId;

  const nightsTable = (rows: readonly NightRow[], format: MarketFormat) => (
    <RecordTable
      rows={rows}
      keyOf={nightKey}
      selected={shown === null ? null : nightKey(shown)}
      open={{
        label: (row) => words.open(locationName(row.stockLocationId), format.day(row.day)),
        onOpen: (row) => {
          setPicked(nightKey(row));
        },
      }}
      columns={[
        { label: t.waste.columns.day, cell: (row) => format.day(row.day) },
        { label: t.waste.columns.location, cell: (row) => (row.trading === 'test' ? words.testLocation(locationName(row.stockLocationId)) : locationName(row.stockLocationId)), wrap: true },
        { label: words.entries, cell: (row) => words.nightCount(row.logged, row.signedOff) },
      ]}
    />
  );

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
          {loaded.nights.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <>
              <Section title={words.waiting}>{waiting.length === 0 ? <Text tone="muted">{words.noneWaiting}</Text> : nightsTable(waiting, group.format)}</Section>
              {shown !== null && <Night key={nightKey(shown)} groupId={groupId} night={shown} loaded={loaded} locationName={locationName(shown.stockLocationId)} format={group.format} onSaved={done} />}
              {lately.length > 0 && <Section title={words.lately}>{nightsTable(lately, group.format)}</Section>}
            </>
          )}
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function Night({ groupId, night, loaded, locationName, format, onSaved }: { readonly groupId: string; readonly night: NightRow; readonly loaded: Loaded; readonly locationName: string; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.wasteSignOff;
  const read = useCallback(async () => rowsOf(await wms.show(groupId, 'waste-records', { stockLocationId: night.stockLocationId, day: night.day, limit: ENTRIES })).toSorted((a, b) => a.recordedAt.localeCompare(b.recordedAt)), [groupId, night.stockLocationId, night.day]);
  const [entries, setEntries] = useState<readonly WasteRow[] | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const load = useCallback(() => {
    read().then(setEntries, () => {
      setEntries(null);
    });
  }, [read]);
  useEffect(load, [load]);

  const itemName = (stockItemId: string) => loaded.items.find((item) => item.stockItemId === stockItemId)?.name ?? stockItemId;
  const reasonName = (reason: string) => loaded.reasons.find((each) => each.reason === reason)?.name ?? reason;
  const saved = (text: string) => {
    load();
    onSaved(text);
  };

  if (entries === undefined) return <Loading label={t.common.loading} />;
  if (entries === null) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  const open = entries.filter((row) => row.signedOff === null);

  const signOffAll = async () => {
    setBusy(true);
    setFailure(undefined);
    let signed = 0;
    for (const row of open) {
      const issued = await issue(groupId, 'sign-off-waste', { stockLocationId: row.stockLocationId, movementId: row.movementId, revision: row.revision });
      if (issued.kind === 'done') signed += 1;
    }
    setBusy(false);
    if (signed === open.length) saved(words.allSaved(signed));
    else {
      setFailure(words.someFailed(signed, open.length));
      load();
    }
  };

  return (
    <Section
      title={words.night(locationName, format.day(night.day))}
      aside={open.length > 0 && (
        <Button busy={busy} busyLabel={t.common.saving} onClick={() => void signOffAll()}>
          {words.signOffAll(open.length)}
        </Button>
      )}
    >
      <DetailFacts
        items={[
          { label: words.entries, value: format.count(entries.length) },
          { label: words.stillWaiting, value: format.count(open.length) },
          { label: words.cost, value: format.balance(entries.reduce((sum, row) => sum + row.costSen, 0)) },
        ]}
      />
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {entries.map((row) => (
        <Entry key={row.movementId} groupId={groupId} row={row} itemName={itemName(row.stockItemId)} reasonName={reasonName(row.reason)} format={format} onSaved={saved} />
      ))}
    </Section>
  );
}

const byWhom = (row: WasteRow) => (row.recordedBy.kind === 'device' ? t.wasteSignOff.byPhone : row.recordedBy.kind === 'staff' ? t.wasteSignOff.byStaff : t.wasteSignOff.bySystem);

function Entry({ groupId, row, itemName, reasonName, format, onSaved }: { readonly groupId: string; readonly row: WasteRow; readonly itemName: string; readonly reasonName: string; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.wasteSignOff;
  const [correcting, setCorrecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const amount = (baseUnits: number) => t.common.amount(format.count(baseUnits), row.baseUnit, baseUnits === 1);
  const corrected = row.corrections.length > 0;

  const signOff = async () => {
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'sign-off-waste', { stockLocationId: row.stockLocationId, movementId: row.movementId, revision: row.revision });
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.saved(itemName));
    else setFailure(issued.words);
  };

  return (
    <Section
      look="inset"
      testId="waste-entry"
      title={itemName}
      aside={row.signedOff === null ? <Chip tone="warn">{row.earlierSignOffs.length > 0 ? words.reopenedChip : words.waitingChip}</Chip> : <Chip tone="ok">{corrected ? words.corrected : words.signedOff}</Chip>}
    >
      {row.photos.length === 0 ? (
        <Text tone="muted">{words.noPhotos}</Text>
      ) : (
        <Row gap="tight">
          {row.photos.map((mediaId, at) => (
            <MediaPreview key={mediaId} kind="image" src={mediaUrl(groupId, FEATURE, mediaId)} label={words.photo(at + 1)} />
          ))}
        </Row>
      )}
      <DetailFacts
        items={[
          { label: t.waste.columns.quantity, value: corrected ? `${amount(row.baseUnits)} (${words.loggedAs(amount(row.logged.baseUnits))})` : amount(row.baseUnits) },
          { label: t.waste.columns.cost, value: format.balance(row.costSen) },
          { label: words.reason, value: reasonName },
          { label: words.at, value: format.time(row.recordedAt) },
          { label: words.by, value: byWhom(row) },
          { label: t.common.details, value: row.filing?.outcome.status === 'filed' ? words.filed : words.notFiled },
        ]}
      />
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {row.signedOff === null && !correcting && (
        <Row>
          <Button busy={busy} busyLabel={t.common.saving} onClick={() => void signOff()}>
            {words.signOff}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setCorrecting(true);
            }}
          >
            {words.correct}
          </Button>
        </Row>
      )}
      {row.signedOff === null && correcting && (
        <CorrectAndSignOff
          groupId={groupId}
          row={row}
          unit={t.common.units[row.baseUnit].toLowerCase()}
          onCancel={() => {
            setCorrecting(false);
          }}
          onSaved={() => {
            onSaved(words.savedCorrected(itemName));
          }}
        />
      )}
    </Section>
  );
}

type CorrectField = 'quantity' | 'reason';

/** The form that corrects one waste record and signs it off, for the revision of the record as the form opened on it. */
export function CorrectAndSignOff({ groupId, row, unit, onCancel, onSaved }: { readonly groupId: string; readonly row: WasteRow; readonly unit: string; readonly onCancel: () => void; readonly onSaved: () => void }) {
  const words = t.wasteSignOff;
  const [reviewed] = useState(row.revision);
  const [quantity, setQuantity] = useState(String(row.baseUnits));
  const [reason, setReason] = useState('');
  const [problems, setProblems] = useState<Partial<Record<CorrectField, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const found: Partial<Record<CorrectField, Problem>> = {};
    const typed = wasteQuantityTyped(quantity);
    if (typed === null) found.quantity = fieldProblem(words.problems.quantity);
    if (reason.trim() === '') found.reason = fieldProblem(words.problems.reason);
    setProblems(found);
    if (typed === null || Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'sign-off-waste', { stockLocationId: row.stockLocationId, movementId: row.movementId, revision: reviewed, baseUnits: typed, reason: reason.trim() });
    setBusy(false);
    if (issued.kind === 'done') onSaved();
    else setFailure(issued.words);
  };

  return (
    <Stack>
      <Form label={words.correct} onSubmit={() => void save()} submit={words.signOffCorrected} busy={busy} busyLabel={t.common.saving} failure={failure}>
        <TextField
          label={words.quantity(unit)}
          inputMode="numeric"
          width="short"
          autoComplete="off"
          value={quantity}
          error={problems.quantity}
          onChange={(event) => {
            setQuantity(event.target.value);
          }}
        />
        <TextField
          label={words.reasonForChange}
          maxLength={MOST_CORRECTION_REASON_CHARS}
          autoComplete="off"
          value={reason}
          error={problems.reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
      </Form>
      <Row>
        <Button variant="secondary" onClick={onCancel}>
          {words.cancel}
        </Button>
      </Row>
    </Stack>
  );
}
