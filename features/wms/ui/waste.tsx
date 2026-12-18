import { useState } from 'react';
import { Button, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Text, TextField, Toast, canIssue, fieldProblem, rowsOf, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { MOST_WASTE_REASONS, MOST_WASTE_REASON_CHARS, STARTING_WASTE_REASONS, type routes } from '../domain/values.ts';
import { CorrectMovement } from './correction.tsx';
import { FEATURE, everyRow, inUseFirst, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type WasteRow = WmsRow<'waste-records'>;
type LocationRow = WmsRow<'stock-locations'>;
type ItemRow = WmsRow<'stock-items'>;
type OnHandRow = WmsRow<'stock-on-hand'>;

interface Reason {
  readonly reason: string;
  readonly name: string;
}

interface Loaded {
  readonly records: readonly WasteRow[];
  readonly locations: readonly LocationRow[];
  readonly items: readonly ItemRow[];
  readonly reasons: readonly Reason[];
  readonly inUse: readonly string[];
  readonly onHand: ReadonlyMap<string, OnHandRow>;
}

async function readWaste(groupId: string): Promise<Loaded> {
  const [records, locations, items, reasons, onHand] = await Promise.all([
    wms.show(groupId, 'waste-records', { limit: 500 }).then(rowsOf),
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    everyRow(groupId, 'stock-items', (row) => row.stockItemId),
    wms.show(groupId, 'waste-reasons').then(rowsOf),
    wms.show(groupId, 'stock-on-hand', { limit: 500 }).then(rowsOf),
  ]);
  const held = reasons[0];
  return {
    records,
    locations: inUseFirst(locations),
    items: inUseFirst(items),
    reasons: held?.reasons ?? STARTING_WASTE_REASONS,
    inUse: held?.inUse ?? [],
    onHand: new Map(onHand.map((row) => [row.stockLocationId, row])),
  };
}

type Open = { readonly kind: 'record' } | { readonly kind: 'reasons' } | { readonly kind: 'waste'; readonly row: WasteRow };

/** `/stock/waste` (routes.waste): what was thrown away at each stock location (wms.md 4.4), recorded from the group's waste reasons, which the owner keeps (J02); a waste keyed wrong is corrected from its record (4.7). */
export default function WastePage({ groupId }: PageProps<typeof routes.waste>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readWaste);
  const [where, setWhere] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.waste;

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

  const locationName = (stockLocationId: string) => loaded?.locations.find((location) => location.stockLocationId === stockLocationId)?.name ?? stockLocationId;
  const itemName = (stockItemId: string) => loaded?.items.find((item) => item.stockItemId === stockItemId)?.name ?? stockItemId;
  const reasonName = (reason: string) => loaded?.reasons.find((each) => each.reason === reason)?.name ?? reason;
  const shown = loaded?.records.filter((row) => where === '' || row.stockLocationId === where) ?? [];

  return (
    <Screen
      kind="office"
      wide
      configures
      title={words.title}
      lead={words.lead}
      staff={{ groupId, who: group?.staff ?? null }}
      actions={
        loaded !== undefined &&
        loaded !== null && (
          <>
            {may('set-waste-reasons') && (
              <Button
                variant="secondary"
                onClick={() => {
                  setOpen({ kind: 'reasons' });
                }}
              >
                {words.reasons.title}
              </Button>
            )}
            {may('record-waste') && (
              <Button
                icon="plus"
                onClick={() => {
                  setOpen({ kind: 'record' });
                }}
              >
                {words.record}
              </Button>
            )}
          </>
        )
      }
    >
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
          <SelectField
            label={words.location}
            width="choice"
            value={where}
            onChange={(event) => {
              setWhere(event.target.value);
            }}
          >
            <option value="">{words.everyLocation}</option>
            {loaded.locations.map((location) => (
              <option key={location.stockLocationId} value={location.stockLocationId}>
                {location.name}
              </option>
            ))}
          </SelectField>
          {shown.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={shown}
              keyOf={(row) => row.movementId}
              selected={open?.kind === 'waste' ? open.row.movementId : null}
              open={{
                label: (row) => words.open(itemName(row.stockItemId)),
                onOpen: (row) => {
                  setOpen({ kind: 'waste', row });
                },
              }}
              columns={[
                { label: words.columns.day, cell: (row) => group.format.day(row.day) },
                { label: words.columns.item, cell: (row) => itemName(row.stockItemId), wrap: true },
                { label: words.columns.location, cell: (row) => locationName(row.stockLocationId), wrap: true },
                { label: words.columns.quantity, cell: (row) => t.common.amount(group.format.count(row.baseUnits), row.baseUnit, row.baseUnits === 1) },
                { label: words.columns.cost, cell: (row) => group.format.balance(row.costSen) },
                { label: words.columns.reason, cell: (row) => reasonName(row.reason) },
              ]}
            />
          )}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open === null ? '' : open.kind === 'record' ? words.recordTitle : open.kind === 'reasons' ? words.reasons.title : itemName(open.row.stockItemId)}
          >
            {open?.kind === 'record' && <RecordWaste groupId={groupId} loaded={loaded} format={group.format} onSaved={done} />}
            {open?.kind === 'reasons' && <WasteReasons groupId={groupId} reasons={loaded.reasons} inUse={loaded.inUse} onSaved={done} />}
            {open?.kind === 'waste' && (
              <WasteSheet key={open.row.movementId} groupId={groupId} row={open.row} itemName={itemName(open.row.stockItemId)} locationName={locationName(open.row.stockLocationId)} reasonName={reasonName(open.row.reason)} format={group.format} mayCorrect={may('correct-stock-movement')} onSaved={done} />
            )}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

type RecordField = 'location' | 'item' | 'quantity' | 'reason' | 'day';

function RecordWaste({ groupId, loaded, format, onSaved }: { readonly groupId: string; readonly loaded: Loaded; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.waste;
  const locations = loaded.locations.filter((location) => location.endedAt === null);
  const items = loaded.items.filter((item) => item.endedAt === null);
  const [location, setLocation] = useState(locations.length === 1 ? (locations[0]?.stockLocationId ?? '') : '');
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [day, setDay] = useState(format.today());
  const [problems, setProblems] = useState<Partial<Record<RecordField, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const picked = items.find((each) => each.stockItemId === item);
  const held = picked === undefined ? undefined : (loaded.onHand.get(location)?.items[picked.stockItemId]?.baseUnits ?? 0);

  const save = async () => {
    const found: Partial<Record<RecordField, Problem>> = {};
    if (location === '') found.location = fieldProblem(words.problems.location);
    if (picked === undefined) found.item = fieldProblem(words.problems.item);
    if (!/^\d+$/.test(quantity.trim()) || Number(quantity) < 1) found.quantity = fieldProblem(words.problems.quantity);
    if (reason === '') found.reason = fieldProblem(words.problems.reason);
    if (day === '' || day > format.today()) found.day = fieldProblem(words.problems.day);
    setProblems(found);
    if (Object.keys(found).length > 0 || picked === undefined) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'record-waste', { stockLocationId: location, stockItemId: picked.stockItemId, baseUnits: Number(quantity), reason, day });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.saved(picked.name));
      return;
    }
    setFailure(issued.words);
  };

  return (
    <SheetBody>
      <Form label={words.recordTitle} onSubmit={() => void save()} submit={words.record} busy={busy} busyLabel={t.common.saving} failure={failure}>
        <SelectField
          label={words.location}
          value={location}
          error={problems.location}
          onChange={(event) => {
            setLocation(event.target.value);
          }}
        >
          <option value="">{t.common.pick}</option>
          {locations.map((each) => (
            <option key={each.stockLocationId} value={each.stockLocationId}>
              {each.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={words.item}
          value={item}
          error={problems.item}
          onChange={(event) => {
            setItem(event.target.value);
          }}
        >
          <option value="">{t.common.pick}</option>
          {items.map((each) => (
            <option key={each.stockItemId} value={each.stockItemId}>
              {each.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.quantity((picked === undefined ? t.common.units.gram : t.common.units[picked.baseUnit]).toLowerCase())}
          {...(picked !== undefined && location !== '' && held !== undefined && { hint: (held < 0 ? words.onHandBelowZero : words.onHand)(t.common.amount(format.count(held), picked.baseUnit, held === 1)) })}
          inputMode="numeric"
          width="short"
          autoComplete="off"
          value={quantity}
          error={problems.quantity}
          onChange={(event) => {
            setQuantity(event.target.value);
          }}
        />
        <SelectField
          label={words.reason}
          value={reason}
          error={problems.reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        >
          <option value="">{t.common.pick}</option>
          {loaded.reasons.map((each) => (
            <option key={each.reason} value={each.reason}>
              {each.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.day}
          hint={words.dayHint}
          type="date"
          width="short"
          max={format.today()}
          value={day}
          error={problems.day}
          onChange={(event) => {
            setDay(event.target.value);
          }}
        />
      </Form>
    </SheetBody>
  );
}

function keyFrom(name: string, taken: readonly string[]): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const base = (/^[a-z]/.test(slug) ? slug : `reason-${slug}`).slice(0, 32).replace(/-+$/, '');
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}-${String(n)}`;
  return key;
}

function WasteReasons({ groupId, reasons, inUse, onSaved }: { readonly groupId: string; readonly reasons: readonly Reason[]; readonly inUse: readonly string[]; readonly onSaved: (text: string) => void }) {
  const words = t.waste.reasons;
  const [rows, setRows] = useState<readonly { readonly reason: string | null; readonly name: string }[]>(reasons);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const named = rows.map((row) => ({ ...row, name: row.name.trim() }));
    const folded = named.map((row) => row.name.toLowerCase().replace(/\s+/g, ' '));
    if (named.length === 0 || named.some((row) => row.name === '')) {
      setProblem(fieldProblem(t.waste.problems.reasons));
      return;
    }
    if (new Set(folded).size !== folded.length) {
      setProblem(fieldProblem(t.waste.problems.twice));
      return;
    }
    setProblem(undefined);
    const taken: string[] = named.flatMap((row) => (row.reason === null ? [] : [row.reason]));
    const given = named.map((row) => {
      if (row.reason !== null) return { reason: row.reason, name: row.name };
      const reason = keyFrom(row.name, taken);
      taken.push(reason);
      return { reason, name: row.name };
    });
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-waste-reasons', { reasons: given });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.saved);
      return;
    }
    setFailure(issued.words);
  };

  return (
    <SheetBody>
      <Text tone="muted" pretty>
        {words.lead}
      </Text>
      <Form label={words.title} onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
        {problem !== undefined && <Notice tone="error">{problem.message}</Notice>}
        {rows.map((row, at) => {
          const used = row.reason !== null && inUse.includes(row.reason);
          return (
            <Row key={row.reason ?? `new-${String(at)}`} fill>
              <TextField
                label={words.name(at + 1)}
                {...(used && { hint: words.inUse })}
                maxLength={MOST_WASTE_REASON_CHARS}
                autoComplete="off"
                value={row.name}
                onChange={(event) => {
                  setRows(rows.map((each, index) => (index === at ? { ...each, name: event.target.value } : each)));
                }}
              />
              {!used && (
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={words.remove(row.name === '' ? words.name(at + 1) : row.name)}
                  onClick={() => {
                    setRows(rows.filter((_each, index) => index !== at));
                  }}
                >
                  {words.removeShort}
                </Button>
              )}
            </Row>
          );
        })}
        {rows.length < MOST_WASTE_REASONS && (
          <Row>
            <Button
              type="button"
              variant="secondary"
              icon="plus"
              onClick={() => {
                setRows([...rows, { reason: null, name: '' }]);
              }}
            >
              {words.add}
            </Button>
          </Row>
        )}
      </Form>
    </SheetBody>
  );
}

function WasteSheet({ groupId, row, itemName, locationName, reasonName, format, mayCorrect, onSaved }: { readonly groupId: string; readonly row: WasteRow; readonly itemName: string; readonly locationName: string; readonly reasonName: string; readonly format: MarketFormat; readonly mayCorrect: boolean; readonly onSaved: (text: string) => void }) {
  const words = t.waste;
  return (
    <>
      <DetailSection title={t.common.details}>
        <DetailFacts
          items={[
            { label: words.columns.day, value: format.day(row.day) },
            { label: words.columns.location, value: locationName },
            { label: words.columns.quantity, value: t.common.amount(format.count(row.baseUnits), row.baseUnit, row.baseUnits === 1) },
            { label: words.columns.cost, value: format.balance(row.costSen) },
            { label: words.columns.reason, value: reasonName },
            { label: words.keyedAt, value: format.dateTime(row.recordedAt) },
          ]}
        />
      </DetailSection>
      {mayCorrect && (
        <DetailSection title={t.correct.title}>
          <CorrectMovement groupId={groupId} movementId={row.movementId} names={() => itemName} format={format} onSaved={onSaved} />
        </DetailSection>
      )}
    </>
  );
}
