import { useState } from 'react';
import { Button, Checkbox, Chip, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Text, TextAreaField, TextField, Toast, canIssue, fieldProblem, rowsOf, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { MOST_COUNT_CHARS, MOST_COUNT_SCOPES, STARTING_COUNT_SCOPES, STARTING_STOCK_CATEGORIES, type routes } from '../domain/values.ts';
import { FEATURE, everyRow, inUseFirst, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type CountRow = WmsRow<'stock-counts'>;
type LocationRow = WmsRow<'stock-locations'>;
type ScopesRow = WmsRow<'count-scopes'>;
type Scope = NonNullable<ScopesRow['scopes']>[number];
type ListedItem = ScopesRow['stockItems'][number];

interface Category {
  readonly category: string;
  readonly name: string;
}

interface ScopeTyped {
  readonly countScopeId: string | null;
  readonly name: string;
  readonly covers: 'every stock item' | 'stock categories' | 'stock items';
  readonly categories: readonly string[];
  readonly stockItemIds: readonly string[];
}

interface Loaded {
  readonly counts: readonly CountRow[];
  readonly locations: readonly LocationRow[];
  readonly scopes: readonly Scope[];
  readonly items: readonly ListedItem[];
  readonly categories: readonly Category[];
}

async function readCounts(groupId: string): Promise<Loaded> {
  const [counts, locations, scopes, categories] = await Promise.all([
    wms.show(groupId, 'stock-counts', { limit: 500 }).then(rowsOf),
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    wms.show(groupId, 'count-scopes').then(rowsOf),
    wms.show(groupId, 'stock-categories').then(rowsOf),
  ]);
  const held = scopes[0];
  return {
    counts,
    locations: inUseFirst(locations),
    scopes: held?.scopes ?? (STARTING_COUNT_SCOPES as unknown as readonly Scope[]),
    items: [...(held?.stockItems ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    categories: (categories[0]?.categories ?? STARTING_STOCK_CATEGORIES).map(({ category, name }) => ({ category, name })),
  };
}

type Open = { readonly kind: 'start' } | { readonly kind: 'scopes' } | { readonly kind: 'count'; readonly countId: string };

/** `/stock/counts` (routes.stockCounts): the counts at each stock location (wms.md 4.5): started from a count scope the owner keeps (J02), keyed on the sheet, then finished into stock on hand or withdrawn. */
export default function StockCountsPage({ groupId }: PageProps<typeof routes.stockCounts>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readCounts);
  const [where, setWhere] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.counts;

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

  const locationName = (stockLocationId: string) => loaded?.locations.find((location) => location.stockLocationId === stockLocationId)?.name ?? stockLocationId;
  const scopeName = (countScopeId: string) => loaded?.scopes.find((scope) => scope.countScopeId === countScopeId)?.name ?? countScopeId;
  const shown = loaded?.counts.filter((row) => where === '' || row.stockLocationId === where) ?? [];
  const opened = open?.kind === 'count' ? loaded?.counts.find((row) => row.countId === open.countId) : undefined;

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
            {may('set-count-scopes') && (
              <Button
                variant="secondary"
                onClick={() => {
                  setOpen({ kind: 'scopes' });
                }}
              >
                {words.scopes.title}
              </Button>
            )}
            {may('start-count') && (
              <Button
                icon="plus"
                onClick={() => {
                  setOpen({ kind: 'start' });
                }}
              >
                {words.start}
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
              keyOf={(row) => row.countId}
              selected={opened?.countId ?? null}
              open={{
                label: (row) => words.open(group.format.day(row.day), locationName(row.stockLocationId)),
                onOpen: (row) => {
                  setOpen({ kind: 'count', countId: row.countId });
                },
              }}
              columns={[
                { label: words.columns.day, cell: (row) => group.format.day(row.day) },
                { label: words.columns.location, cell: (row) => locationName(row.stockLocationId), wrap: true },
                { label: words.columns.scope, cell: (row) => scopeName(row.countScopeId), wrap: true },
                { label: words.columns.state, cell: (row) => <Chip tone={row.state === 'started' ? 'warn' : row.state === 'finished' ? 'ok' : 'muted'}>{words.states[row.state]}</Chip> },
                { label: words.columns.result, cell: (row) => resultOf(row) },
              ]}
            />
          )}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open === null ? '' : open.kind === 'start' ? words.startTitle : open.kind === 'scopes' ? words.scopes.title : opened === undefined ? '' : `${scopeName(opened.countScopeId)}, ${group.format.day(opened.day)}`}
          >
            {open?.kind === 'start' && <StartCount groupId={groupId} loaded={loaded} onSaved={done} />}
            {open?.kind === 'scopes' && <CountScopes groupId={groupId} loaded={loaded} onSaved={done} />}
            {opened !== undefined && <CountSheet key={opened.countId} groupId={groupId} row={opened} location={locationName(opened.stockLocationId)} names={(stockItemId) => loaded.items.find((item) => item.stockItemId === stockItemId)?.name ?? stockItemId} format={group.format} mayKey={may('key-counted-quantities')} mayFinish={may('finish-count')} mayWithdraw={may('withdraw-count')} onChanged={() => void reload()} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function resultOf(row: CountRow): string {
  const words = t.counts;
  if (row.state === 'finished') return words.differ(row.lines.filter((line) => (line.differenceBaseUnits ?? 0) !== 0).length);
  if (row.state === 'started') return words.keyedSoFar(row.lines.filter((line) => line.countedBaseUnits !== null).length, row.lines.length);
  return words.states.withdrawn;
}

function StartCount({ groupId, loaded, onSaved }: { readonly groupId: string; readonly loaded: Loaded; readonly onSaved: (text: string) => void }) {
  const words = t.counts;
  const locations = loaded.locations.filter((location) => location.endedAt === null);
  const [location, setLocation] = useState(locations.length === 1 ? (locations[0]?.stockLocationId ?? '') : '');
  const [scope, setScope] = useState(loaded.scopes.length === 1 ? (loaded.scopes[0]?.countScopeId ?? '') : '');
  const [problems, setProblems] = useState<Partial<Record<'location' | 'scope', Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const found: Partial<Record<'location' | 'scope', Problem>> = {};
    if (location === '') found.location = fieldProblem(words.problems.location);
    if (scope === '') found.scope = fieldProblem(words.problems.scope);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'start-count', { stockLocationId: location, countScopeId: scope });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.started);
      return;
    }
    setFailure(issued.words);
  };

  return (
    <SheetBody>
      <Form label={words.startTitle} onSubmit={() => void save()} submit={words.start} busy={busy} busyLabel={t.common.saving} failure={failure}>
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
          label={words.scope}
          value={scope}
          error={problems.scope}
          onChange={(event) => {
            setScope(event.target.value);
          }}
        >
          <option value="">{t.common.pick}</option>
          {loaded.scopes.map((each) => (
            <option key={each.countScopeId} value={each.countScopeId}>
              {each.name}
            </option>
          ))}
        </SelectField>
      </Form>
    </SheetBody>
  );
}

function CountSheet({ groupId, row, location, names, format, mayKey, mayFinish, mayWithdraw, onChanged }: { readonly groupId: string; readonly row: CountRow; readonly location: string; readonly names: (stockItemId: string) => string; readonly format: MarketFormat; readonly mayKey: boolean; readonly mayFinish: boolean; readonly mayWithdraw: boolean; readonly onChanged: () => void }) {
  const words = t.counts;
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const amount = (units: number, unit: CountRow['lines'][number]['baseUnit']) => t.common.amount(format.count(units), unit, units === 1);
  const onSaved = (text: string) => {
    setSaid({ at: Date.now(), text });
    onChanged();
  };
  return (
    <>
      <SheetBody>
        {said !== null && (
          <Notice key={said.at} tone="info">
            {said.text}
          </Notice>
        )}
        <Text tone="muted">{`${location}, ${words.states[row.state]}`}</Text>
        {row.reason !== null && <Text>{words.withdrawnBecause(row.reason)}</Text>}
      </SheetBody>
      {row.state === 'started' && mayKey && <KeySheet key={row.lines.map((line) => String(line.countedBaseUnits)).join(' ')} groupId={groupId} row={row} names={names} onSaved={onSaved} />}
      {row.state === 'finished' && (
        <DetailSection title={words.result.title}>
          {row.lines.map((line) => (
            <Text key={line.stockItemId}>{words.result.line(names(line.stockItemId), amount(line.expectedBaseUnits ?? 0, line.baseUnit), amount(line.countedBaseUnits ?? 0, line.baseUnit), `${(line.differenceBaseUnits ?? 0) > 0 ? '+' : ''}${amount(line.differenceBaseUnits ?? 0, line.baseUnit)}`, format.balance(line.differenceSen ?? 0))}</Text>
          ))}
        </DetailSection>
      )}
      {row.state === 'started' && mayFinish && <FinishCount groupId={groupId} countId={row.countId} onSaved={onSaved} />}
      {row.state === 'started' && mayWithdraw && <WithdrawCount groupId={groupId} countId={row.countId} onSaved={onSaved} />}
    </>
  );
}

function KeySheet({ groupId, row, names, onSaved }: { readonly groupId: string; readonly row: CountRow; readonly names: (stockItemId: string) => string; readonly onSaved: (text: string) => void }) {
  const words = t.counts.sheet;
  const [typed, setTyped] = useState<readonly string[]>(row.lines.map((line) => (line.countedBaseUnits === null ? '' : String(line.countedBaseUnits))));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    if (typed.some((figure) => figure.trim() !== '' && !/^\d+$/.test(figure.trim()))) {
      setProblem(words.bad);
      return;
    }
    const lines = row.lines.flatMap((line, at) => {
      const figure = typed[at]?.trim() ?? '';
      return figure === '' || Number(figure) === line.countedBaseUnits ? [] : [{ stockItemId: line.stockItemId, baseUnits: Number(figure) }];
    });
    if (lines.length === 0) {
      setProblem(words.nothing);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'key-counted-quantities', { countId: row.countId, lines });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.saved);
      return;
    }
    setFailure(issued.words);
  };

  return (
    <DetailSection title={words.title}>
      <Text tone="muted" pretty>
        {words.lead}
      </Text>
      <Form label={words.title} onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
        {problem !== undefined && <Notice tone="error">{problem}</Notice>}
        {row.lines.map((line, at) => (
          <TextField
            key={line.stockItemId}
            label={words.counted(names(line.stockItemId), t.common.units[line.baseUnit].toLowerCase())}
            inputMode="numeric"
            width="short"
            autoComplete="off"
            value={typed[at] ?? ''}
            onChange={(event) => {
              setTyped(typed.map((each, index) => (index === at ? event.target.value : each)));
            }}
          />
        ))}
      </Form>
    </DetailSection>
  );
}

function FinishCount({ groupId, countId, onSaved }: { readonly groupId: string; readonly countId: string; readonly onSaved: (text: string) => void }) {
  const words = t.counts;
  const [state, setState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [failure, setFailure] = useState<string>();
  const finish = async () => {
    setState('busy');
    setFailure(undefined);
    const issued = await issue(groupId, 'finish-count', { countId });
    if (issued.kind === 'done') {
      onSaved(words.finished);
      return;
    }
    setState('idle');
    setFailure(issued.words);
  };
  return (
    <DetailSection title={words.finish}>
      <Text tone="muted" pretty>
        {words.finishLead}
      </Text>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      <Row>
        {state === 'idle' ? (
          <Button
            type="button"
            onClick={() => {
              setState('confirm');
            }}
          >
            {words.finish}
          </Button>
        ) : (
          <>
            <Button type="button" busy={state === 'busy'} busyLabel={words.finishing} onClick={() => void finish()}>
              {words.finishConfirm}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={state === 'busy'}
              onClick={() => {
                setState('idle');
                setFailure(undefined);
              }}
            >
              {t.common.cancel}
            </Button>
          </>
        )}
      </Row>
    </DetailSection>
  );
}

function WithdrawCount({ groupId, countId, onSaved }: { readonly groupId: string; readonly countId: string; readonly onSaved: (text: string) => void }) {
  const words = t.counts;
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const withdraw = async () => {
    if (reason.trim() === '') {
      setProblem(fieldProblem(words.problems.reason));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'withdraw-count', { countId, reason: reason.trim() });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.withdrawn);
      return;
    }
    setFailure(issued.words);
  };
  return (
    <DetailSection title={words.withdraw}>
      <Text tone="muted" pretty>
        {words.withdrawLead}
      </Text>
      <Form label={words.withdraw} onSubmit={() => void withdraw()} submit={words.withdrawConfirm} submitVariant="secondary" busy={busy} busyLabel={t.common.saving} failure={failure}>
        <TextAreaField
          label={words.withdrawReason}
          maxLength={MOST_COUNT_CHARS.reason}
          value={reason}
          error={problem}
          onChange={(event) => {
            setReason(event.target.value);
          }}
        />
      </Form>
    </DetailSection>
  );
}

function keyFrom(name: string, taken: readonly string[]): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const base = (/^[a-z]/.test(slug) ? slug : `scope-${slug}`).slice(0, 32).replace(/-+$/, '');
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}-${String(n)}`;
  return key;
}

const typedOf = (scope: Scope): ScopeTyped => ({
  countScopeId: scope.countScopeId,
  name: scope.name,
  covers: scope.covers.kind,
  categories: scope.covers.kind === 'stock categories' ? scope.covers.categories : [],
  stockItemIds: scope.covers.kind === 'stock items' ? scope.covers.stockItemIds : [],
});

function CountScopes({ groupId, loaded, onSaved }: { readonly groupId: string; readonly loaded: Loaded; readonly onSaved: (text: string) => void }) {
  const words = t.counts.scopes;
  const [rows, setRows] = useState<readonly ScopeTyped[]>(loaded.scopes.map(typedOf));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const change = (at: number, next: Partial<ScopeTyped>) => {
    setRows(rows.map((each, index) => (index === at ? { ...each, ...next } : each)));
  };
  const toggled = (list: readonly string[], value: string, on: boolean) => (on ? [...list, value] : list.filter((each) => each !== value));

  const save = async () => {
    const named = rows.map((row) => ({ ...row, name: row.name.trim() }));
    const folded = named.map((row) => row.name.toLowerCase().replace(/\s+/g, ' '));
    const found =
      named.length === 0 || named.some((row) => row.name === '')
        ? t.counts.problems.scopes
        : new Set(folded).size !== folded.length
          ? t.counts.problems.twice
          : named.some((row) => (row.covers === 'stock categories' && row.categories.length === 0) || (row.covers === 'stock items' && row.stockItemIds.length === 0))
            ? t.counts.problems.empty
            : undefined;
    setProblem(found);
    if (found !== undefined) return;
    const taken: string[] = named.flatMap((row) => (row.countScopeId === null ? [] : [row.countScopeId]));
    const scopes = named.map((row) => {
      const countScopeId = row.countScopeId ?? keyFrom(row.name, taken);
      taken.push(countScopeId);
      const covers = row.covers === 'stock categories' ? { kind: row.covers, categories: row.categories } : row.covers === 'stock items' ? { kind: row.covers, stockItemIds: row.stockItemIds } : { kind: row.covers };
      return { countScopeId, name: row.name, covers };
    });
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-count-scopes', { scopes });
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
        {problem !== undefined && <Notice tone="error">{problem}</Notice>}
        {rows.map((row, at) => (
          <Section key={row.countScopeId ?? `new-${String(at)}`} look="inset" title={words.scopeTitle(at + 1)}>
            <TextField
              label={words.name}
              maxLength={MOST_COUNT_CHARS.scopeName}
              autoComplete="off"
              value={row.name}
              onChange={(event) => {
                change(at, { name: event.target.value });
              }}
            />
            <SelectField
              label={words.covers}
              value={row.covers}
              onChange={(event) => {
                const covers = event.target.value;
                if (covers === 'every stock item' || covers === 'stock categories' || covers === 'stock items') change(at, { covers });
              }}
            >
              <option value="every stock item">{words.coversKinds.every}</option>
              <option value="stock categories">{words.coversKinds.categories}</option>
              <option value="stock items">{words.coversKinds.items}</option>
            </SelectField>
            {row.covers === 'stock categories' &&
              loaded.categories.map((category) => (
                <Checkbox
                  key={category.category}
                  label={category.name}
                  checked={row.categories.includes(category.category)}
                  onChange={(event) => {
                    change(at, { categories: toggled(row.categories, category.category, event.target.checked) });
                  }}
                />
              ))}
            {row.covers === 'stock items' &&
              loaded.items.map((item) => (
                <Checkbox
                  key={item.stockItemId}
                  label={item.name}
                  checked={row.stockItemIds.includes(item.stockItemId)}
                  onChange={(event) => {
                    change(at, { stockItemIds: toggled(row.stockItemIds, item.stockItemId, event.target.checked) });
                  }}
                />
              ))}
            <Row>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setRows(rows.filter((_each, index) => index !== at));
                }}
              >
                {words.remove}
              </Button>
            </Row>
          </Section>
        ))}
        {rows.length < MOST_COUNT_SCOPES && (
          <Row>
            <Button
              type="button"
              variant="secondary"
              icon="plus"
              onClick={() => {
                setRows([...rows, { countScopeId: null, name: '', covers: 'every stock item', categories: [], stockItemIds: [] }]);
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
