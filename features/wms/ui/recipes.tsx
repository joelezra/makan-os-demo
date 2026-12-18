import { useState } from 'react';
import { addDaysToDate } from '@makan/contracts/client';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, FieldGroup, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Text, TextField, Toast, canIssue, fieldProblem, reader, rowsOf, type MarketFormat, type PageProps, type Problem, type ShownRow } from '@makan/command-center/kit';
import type { feature as menuItemListFeature } from '../../menu-item-list/domain/index.ts';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import { MOST_GRAMS_SOLD, MOST_RECIPE_LINES, type routes } from '../domain/values.ts';
import { EndAction } from './parts.tsx';
import { FEATURE, everyRow, issue, useLoaded, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type MenuItem = ShownRow<typeof menuItemListFeature, typeof MENU_ITEM_LIST.items>;
type RecipeRow = WmsRow<'menu-item-recipes'>;
type Version = RecipeRow['versions'][number];
type StockItem = WmsRow<'stock-items'>;

const menu = reader<typeof menuItemListFeature>(MENU_ITEM_LIST.feature);

interface Loaded {
  readonly items: readonly MenuItem[];
  readonly recipes: ReadonlyMap<string, RecipeRow>;
  readonly stock: readonly StockItem[];
}

async function readRecipes(groupId: string): Promise<Loaded> {
  const [items, recipes, stock] = await Promise.all([menu.show(groupId, MENU_ITEM_LIST.items).then(rowsOf), wms.show(groupId, 'menu-item-recipes').then(rowsOf), everyRow(groupId, 'stock-items', (row) => row.stockItemId)]);
  const byItem = new Map(recipes.map((row) => [row.menuItemId, row]));
  const listed = items.filter((item) => item.active || byItem.has(item.itemId));
  return {
    items: [...listed].sort((a, b) => Number(!a.active) - Number(!b.active) || a.name.localeCompare(b.name)),
    recipes: byItem,
    stock: [...stock].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const inForceOn = (versions: readonly Version[], day: string): Version | undefined => versions.filter((version) => version.startsOn <= day).at(-1);

const nextAfter = (versions: readonly Version[], day: string): Version | undefined => versions.find((version) => version.startsOn > day);

function described(version: Version | undefined, format: MarketFormat): string {
  if (version?.lines == null) return t.recipes.noRecipe;
  return t.recipes.summary(version.lines.length, version.perGramsSold === null ? t.recipes.perSale : t.recipes.perGrams(format.count(version.perGramsSold)));
}

const changeOn = (version: Version, format: MarketFormat): string => (version.lines === null ? t.recipes.stopsOnDay(format.day(version.startsOn)) : t.recipes.startsOnDay(format.day(version.startsOn)));

/** `/stock/recipes` (routes.recipes): what one sale of each menu item uses of stock items (wms.md 5.1), set by the owner (rule J02). */
export default function RecipesPage({ groupId }: PageProps<typeof routes.recipes>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readRecipes);
  const [open, setOpen] = useState<MenuItem | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.recipes;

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
          {loaded.items.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded.items}
              keyOf={(item) => item.itemId}
              selected={open?.itemId ?? null}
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
                    <Row gap="tight">
                      <Text inline tone="strong">
                        {item.name}
                      </Text>
                      {!item.active && <Chip tone="neutral">{words.offList}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: words.columns.today, cell: (item) => described(inForceOn(loaded.recipes.get(item.itemId)?.versions ?? [], group.format.today()), group.format) },
                {
                  label: words.columns.next,
                  cell: (item) => {
                    const next = nextAfter(loaded.recipes.get(item.itemId)?.versions ?? [], group.format.today());
                    return next === undefined ? <Text inline tone="muted">{t.common.none}</Text> : changeOn(next, group.format);
                  },
                },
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
            {open !== null && <RecipeSheet key={open.itemId} groupId={groupId} item={open} versions={loaded.recipes.get(open.itemId)?.versions ?? []} stock={loaded.stock} format={group.format} maySet={may('set-recipe')} mayEnd={may('end-recipe')} onSaved={done} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function RecipeSheet({ groupId, item, versions, stock, format, maySet, mayEnd, onSaved }: { readonly groupId: string; readonly item: MenuItem; readonly versions: readonly Version[]; readonly stock: readonly StockItem[]; readonly format: MarketFormat; readonly maySet: boolean; readonly mayEnd: boolean; readonly onSaved: (text: string) => void }) {
  const words = t.recipes;
  const tomorrow = addDaysToDate(format.today(), 1);
  const stockName = (stockItemId: string) => stock.find((each) => each.stockItemId === stockItemId)?.name ?? stockItemId;
  const latest = [...versions].reverse().find((version) => version.lines !== null);
  return (
    <>
      {!item.active && (
        <SheetBody>
          <Notice tone="info">{words.offList}</Notice>
        </SheetBody>
      )}
      <DetailSection title={words.versions}>
        {versions.length === 0 ? (
          <Text tone="muted">{words.noRecipe}</Text>
        ) : (
          <>
            <Text tone="muted" pretty>
              {words.versionsLead}
            </Text>
            <DetailFacts
              items={versions.map((version) => ({
                label: format.day(version.startsOn),
                value: version.lines === null ? words.noRecipe : `${described(version, format)}: ${version.lines.map((line) => `${stockName(line.stockItemId)} ${t.common.amount(format.count(line.baseUnits), line.baseUnit, line.baseUnits === 1)}`).join(', ')}`,
              }))}
            />
          </>
        )}
      </DetailSection>
      {maySet && item.active && (
        <DetailSection title={words.setTitle}>
          <RecipeForm groupId={groupId} item={item} from={latest} stock={stock} tomorrow={tomorrow} format={format} onSaved={onSaved} />
        </DetailSection>
      )}
      {mayEnd && inForceOn(versions, tomorrow)?.lines != null && (
        <EndAction
          lead={words.endLead}
          start={words.end}
          confirm={words.endConfirm}
          busyLabel={words.ending}
          run={() => issue(groupId, 'end-recipe', { menuItemId: item.itemId })}
          onDone={() => {
            onSaved(words.ended(item.name));
          }}
        />
      )}
    </>
  );
}

interface LineTyped {
  readonly stockItemId: string;
  readonly units: string;
}

type RecipeField = 'startsOn' | 'grams' | 'lines';

const RECIPE_FIELD_OF: Readonly<Partial<Record<string, RecipeField>>> = { 'recipe starts before tomorrow': 'startsOn', 'stock item named twice': 'lines', 'unknown stock item': 'lines', 'stock item ended': 'lines' };

const isWhole = (typed: string, most: number) => /^\d+$/.test(typed.trim()) && Number(typed) >= 1 && Number(typed) <= most;

function RecipeForm({ groupId, item, from, stock, tomorrow, format, onSaved }: { readonly groupId: string; readonly item: MenuItem; readonly from: Version | undefined; readonly stock: readonly StockItem[]; readonly tomorrow: string; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.recipes;
  const [startsOn, setStartsOn] = useState(tomorrow);
  const [perGrams, setPerGrams] = useState(from?.perGramsSold != null);
  const [grams, setGrams] = useState(from?.perGramsSold == null ? '' : String(from.perGramsSold));
  const [lines, setLines] = useState<readonly LineTyped[]>(from?.lines?.map((line) => ({ stockItemId: line.stockItemId, units: String(line.baseUnits) })) ?? [{ stockItemId: '', units: '' }]);
  const [problems, setProblems] = useState<Partial<Record<RecipeField, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const inUse = stock.filter((each) => each.endedAt === null);

  const save = async () => {
    const found: Partial<Record<RecipeField, Problem>> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || startsOn < tomorrow) found.startsOn = fieldProblem(words.problems.startsOn);
    if (perGrams && !isWhole(grams, MOST_GRAMS_SOLD)) found.grams = fieldProblem(words.problems.grams);
    if (lines.length === 0 || lines.some((line) => line.stockItemId === '' || !isWhole(line.units, Number.MAX_SAFE_INTEGER))) found.lines = fieldProblem(words.problems.lines);
    else if (new Set(lines.map((line) => line.stockItemId)).size < lines.length) found.lines = fieldProblem(words.problems.twice);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-recipe', { menuItemId: item.itemId, startsOn, perGramsSold: perGrams ? Number(grams) : null, lines: lines.map((line) => ({ stockItemId: line.stockItemId, baseUnits: Number(line.units) })) });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(words.saved(item.name, format.day(startsOn)));
      return;
    }
    const at = issued.kind === 'refused' ? RECIPE_FIELD_OF[issued.refusal] : undefined;
    if (at === undefined) setFailure(issued.words);
    else setProblems({ [at]: fieldProblem(issued.words) });
  };

  return (
    <Form label={words.setTitle} onSubmit={() => void save()} submit={words.set} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <TextField
        label={words.startsOn}
        hint={words.startsOnHint(format.day(tomorrow))}
        type="date"
        width="short"
        min={tomorrow}
        value={startsOn}
        error={problems.startsOn}
        onChange={(event) => {
          setStartsOn(event.target.value);
        }}
      />
      <SelectField
        label={words.basis}
        width="choice"
        value={perGrams ? 'grams' : 'sale'}
        onChange={(event) => {
          setPerGrams(event.target.value === 'grams');
        }}
      >
        <option value="sale">{words.basisPerSale}</option>
        <option value="grams">{words.basisPerGrams}</option>
      </SelectField>
      {perGrams && (
        <TextField
          label={words.grams}
          hint={words.gramsHint}
          inputMode="numeric"
          width="short"
          autoComplete="off"
          value={grams}
          error={problems.grams}
          onChange={(event) => {
            setGrams(event.target.value);
          }}
        />
      )}
      <FieldGroup legend={words.lines.legend} hint={words.lines.hint} error={problems.lines}>
        {() => (
          <>
            {lines.map((line, at) => {
              const unit = inUse.find((each) => each.stockItemId === line.stockItemId)?.baseUnit;
              return (
                <Section
                  key={at}
                  look="inset"
                  title={words.lines.title(at + 1)}
                  aside={
                    lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="quiet"
                        aria-label={words.lines.remove(at + 1)}
                        onClick={() => {
                          setLines(lines.filter((_, index) => index !== at));
                        }}
                      >
                        {words.lines.removeShort}
                      </Button>
                    ) : undefined
                  }
                >
                  <Row fill>
                    <SelectField
                      label={words.lines.item}
                      value={line.stockItemId}
                      onChange={(event) => {
                        setLines(lines.map((other, index) => (index === at ? { ...other, stockItemId: event.target.value } : other)));
                      }}
                    >
                      <option value="" disabled>
                        {t.common.pick}
                      </option>
                      {inUse.map((each) => (
                        <option key={each.stockItemId} value={each.stockItemId}>
                          {each.name}
                        </option>
                      ))}
                    </SelectField>
                    <TextField
                      label={words.lines.quantity(unit === undefined ? t.common.units.gram : t.common.units[unit])}
                      inputMode="numeric"
                      autoComplete="off"
                      value={line.units}
                      onChange={(event) => {
                        setLines(lines.map((other, index) => (index === at ? { ...other, units: event.target.value } : other)));
                      }}
                    />
                  </Row>
                </Section>
              );
            })}
            {lines.length < MOST_RECIPE_LINES && (
              <Row>
                <Button
                  type="button"
                  variant="secondary"
                  icon="plus"
                  onClick={() => {
                    setLines([...lines, { stockItemId: '', units: '' }]);
                  }}
                >
                  {words.lines.add}
                </Button>
              </Row>
            )}
          </>
        )}
      </FieldGroup>
    </Form>
  );
}
