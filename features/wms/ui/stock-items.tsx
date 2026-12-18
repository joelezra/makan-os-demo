import { useState } from 'react';
import { Button, Checkbox, Chip, DetailFacts, DetailSection, DetailSheet, FieldGroup, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Stack, Text, TextField, Toast, canIssue, fieldProblem, rowsOf, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { BASE_UNITS, SOURCE_SYSTEMS, MOST_PACK_SIZES, MOST_PER_PACK, MOST_STOCK_CATEGORIES, STARTING_STOCK_CATEGORIES, nameKey, typedText, type routes } from '../domain/values.ts';
import { EndAction, SourceIdFields, sourceIdTakenWords, sourceSystemOf } from './parts.tsx';
import { FEATURE, LONGEST, sourceIdChanges, sourceIdsOf, sourceIdsTyped, everyRow, inUseFirst, isCode, issue, useLoaded, wms, type Issued, type WmsRow } from './stock.ts';
import { t, type SourceSystem } from './strings.ts';

type ItemRow = WmsRow<'stock-items'>;
type ImportRow = WmsRow<'stock-list-imports'>;
type BaseUnit = (typeof BASE_UNITS)[number];

/** One stock category of the list, as `set stock categories` takes it. */
interface Category {
  readonly category: string;
  readonly name: string;
  readonly weighed: boolean;
}

interface Loaded {
  readonly items: readonly ItemRow[];
  /** The group's stock categories: as the owner last set them, or the starting list while none are set (`starting`). */
  readonly categories: readonly Category[];
  readonly starting: boolean;
  /** By key, each category an item names, on the list or taken off it (so it cannot be dropped): how many items on the list are in it, and how many taken off it. */
  readonly inUse: ReadonlyMap<string, { readonly itemCount: number; readonly endedCount: number }>;
  /** Each import that landed, the newest first: the newest 500 (stock-list-imports lists newest first). */
  readonly imports: readonly ImportRow[];
}

async function readItems(groupId: string): Promise<Loaded> {
  const [items, categories, imports] = await Promise.all([everyRow(groupId, 'stock-items', (row) => row.stockItemId), wms.show(groupId, 'stock-categories').then(rowsOf), wms.show(groupId, 'stock-list-imports', { limit: 500 }).then(rowsOf)]);
  const row = categories[0];
  const set = row?.categories ?? null;
  return {
    items: inUseFirst(items),
    categories: (set ?? STARTING_STOCK_CATEGORIES).map(({ category, name, weighed }) => ({ category, name, weighed })),
    starting: set === null,
    inUse: new Map((row?.inUse ?? []).map((use) => [use.category, { itemCount: use.itemCount, endedCount: use.endedCount }])),
    imports: [...imports].sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
  };
}

/** A pack size as the form holds it: its name and how many base units it holds, as typed. */
interface PackTyped {
  readonly name: string;
  readonly units: string;
}

/** An item's pack sizes in words, one each: "carton = 10,000 g". */
const packsOf = (item: Pick<ItemRow, 'packSizes' | 'baseUnit'>, format: MarketFormat): readonly string[] => item.packSizes.map((pack) => t.common.pack(pack.name, t.common.amount(format.count(pack.baseUnits), item.baseUnit, pack.baseUnits === 1)));

/** An item's pack sizes, a line each so a pack never breaks across lines, or None. */
function Packs({ item, format }: { readonly item: Pick<ItemRow, 'packSizes' | 'baseUnit'>; readonly format: MarketFormat }) {
  const packs = packsOf(item, format);
  if (packs.length === 0) return <Text inline tone="muted">{t.common.none}</Text>;
  return (
    <Stack gap="tight">
      {packs.map((pack) => (
        <Text key={pack}>{pack}</Text>
      ))}
    </Stack>
  );
}

/** An item's codes in other systems, each under its system's name, so a code never breaks across lines, or None: one column, so the list fits a laptop's width. */
function SourceIds({ item }: { readonly item: Pick<ItemRow, 'sourceIds'> }) {
  const held = SOURCE_SYSTEMS.flatMap((system) => {
    const id = item.sourceIds[system];
    return id === undefined ? [] : [{ system, id }];
  });
  if (held.length === 0) return <Text inline tone="muted">{t.common.none}</Text>;
  return (
    <Stack gap="normal">
      {held.map(({ system, id }) => (
        <Stack key={system} gap="tight">
          <Text tone="muted">{t.common.systems[system]}</Text>
          <Text>{id}</Text>
        </Stack>
      ))}
    </Stack>
  );
}

const categoryName = (categories: readonly Category[], key: string) => categories.find((category) => category.category === key)?.name ?? key;

/** Said for a moment after a save: what changed, keyed so the same words twice show twice. */
interface Said {
  readonly at: number;
  readonly text: string;
}

/** `/stock/items` (routes.stockItems): what the group stocks, its stock categories and the imports that landed (wms.md 2.2, 2.7). */
export default function StockItemsPage({ groupId }: PageProps<typeof routes.stockItems>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readItems);
  /** The item a sheet is open on, 'new' for one being added, null with the sheet shut. */
  const [open, setOpen] = useState<ItemRow | 'new' | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);

  const done = (text: string) => {
    setOpen(null);
    setSaid({ at: Date.now(), text });
    void reload();
  };

  return (
    <Screen
      kind="office"
      wide
      configures
      title={t.items.title}
      lead={t.items.lead}
      staff={{ groupId, who: group?.staff ?? null }}
      actions={
        may('add-stock-item') && loaded !== undefined && loaded !== null ? (
          <Button
            icon="plus"
            onClick={() => {
              setOpen('new');
            }}
          >
            {t.items.add}
          </Button>
        ) : undefined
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
          {loaded.items.length === 0 ? (
            <Section>
              <Text tone="muted">{t.items.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded.items}
              keyOf={(item) => item.stockItemId}
              selected={open === null || open === 'new' ? null : open.stockItemId}
              open={{
                label: (item) => t.items.open(item.name),
                onOpen: (item) => {
                  setOpen(item);
                },
              }}
              columns={[
                {
                  label: t.items.columns.name,
                  cell: (item) => (
                    <Row gap="tight">
                      <Text inline tone="strong">
                        {item.name}
                      </Text>
                      {item.lotTracked && <Chip tone="ok">{t.items.lotsChip}</Chip>}
                      {item.endedAt !== null && <Chip tone="neutral">{t.items.offList}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: t.items.columns.code, cell: (item) => item.code },
                { label: t.items.columns.heldIn, cell: (item) => t.common.units[item.baseUnit] },
                { label: t.items.columns.category, cell: (item) => categoryName(loaded.categories, item.category), wrap: true },
                {
                  label: t.items.columns.packs,
                  cell: (item) => <Packs item={item} format={group.format} />,
                },
                { label: t.items.columns.codes, cell: (item) => <SourceIds item={item} />, wrap: true },
              ]}
            />
          )}
          <Categories groupId={groupId} loaded={loaded} format={group.format} mayChange={may('set-stock-categories')} onSaved={done} />
          {loaded.imports.length > 0 && <Imports imports={loaded.imports} format={group.format} />}
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open === null || open === 'new' ? t.items.addTitle : open.name}
          >
            {open === 'new' && (
              <SheetBody>
                <ItemForm key="new" groupId={groupId} editing={null} categories={loaded.categories} items={loaded.items} onSaved={done} />
              </SheetBody>
            )}
            {open !== null && open !== 'new' && <ItemSheet key={open.stockItemId} groupId={groupId} item={open} items={loaded.items} categories={loaded.categories} format={group.format} mayChange={may('change-stock-item')} mayEnd={may('end-stock-item')} onSaved={done} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

/** An item's sheet: its change form and taking it off the list, or for an item off the list what it was. */
function ItemSheet({ groupId, item, items, categories, format, mayChange, mayEnd, onSaved }: { readonly groupId: string; readonly item: ItemRow; readonly items: readonly ItemRow[]; readonly categories: readonly Category[]; readonly format: MarketFormat; readonly mayChange: boolean; readonly mayEnd: boolean; readonly onSaved: (text: string) => void }) {
  if (item.endedAt !== null || !mayChange)
    return (
      <>
        {item.endedAt !== null && (
          <SheetBody>
            <Notice tone="info">{t.items.offListOn(format.date(item.endedAt))}</Notice>
          </SheetBody>
        )}
        <DetailSection title={t.common.details}>
          <DetailFacts
            items={[
              { label: t.items.columns.code, value: item.code },
              { label: t.items.columns.heldIn, value: t.common.units[item.baseUnit] },
              { label: t.items.columns.category, value: categoryName(categories, item.category) },
              { label: t.items.columns.packs, value: <Packs item={item} format={format} /> },
              { label: t.items.columns.lots, value: item.lotTracked ? t.items.lotsKept : t.items.lotsNotKept },
              ...SOURCE_SYSTEMS.map((system) => ({ label: t.items.sourceIdColumns[system], value: item.sourceIds[system] ?? t.common.none })),
            ]}
          />
        </DetailSection>
      </>
    );
  return (
    <>
      <DetailSection title={t.common.details}>
        <ItemForm groupId={groupId} editing={item} categories={categories} items={items} onSaved={onSaved} />
      </DetailSection>
      {mayEnd && <EndItem groupId={groupId} item={item} onEnded={onSaved} />}
    </>
  );
}

type ItemField = 'code' | 'name' | 'unit' | 'category' | 'packs';

/** Which field a refusal of `add stock item` or `change stock item` is about; the rest show under the form. */
const ITEM_FIELD_OF: Readonly<Partial<Record<string, ItemField>>> = {
  'stock item code taken': 'code',
  'stock item name taken': 'name',
  'unknown stock category': 'category',
  'weighed category takes grams': 'category',
  'base unit in use': 'unit',
  'pack size of zero': 'packs',
  'pack named twice': 'packs',
  'pack sizes needed for new unit': 'packs',
};

/**
 * A stock item, added (`editing` null) or changed: every field given, as the
 * commands take them, but the codes in other systems, of which a change names
 * only the boxes the owner touched. Its item code is typed once, when it is
 * added. `items`, the list, names the holder of a code in another system.
 */
function ItemForm({ groupId, editing, categories, items, onSaved }: { readonly groupId: string; readonly editing: ItemRow | null; readonly categories: readonly Category[]; readonly items: readonly ItemRow[]; readonly onSaved: (text: string) => void }) {
  const [code, setCode] = useState(editing?.code ?? '');
  const [name, setName] = useState<string>(editing?.name ?? '');
  const [unit, setUnit] = useState<BaseUnit>(editing?.baseUnit ?? 'gram');
  const [category, setCategory] = useState<string>(editing?.category ?? '');
  const [packs, setPacks] = useState<readonly PackTyped[]>(editing?.packSizes.map((pack) => ({ name: pack.name, units: String(pack.baseUnits) })) ?? []);
  const [lotTracked, setLotTracked] = useState(editing?.lotTracked ?? false);
  const [sourceIds, setSourceIds] = useState(sourceIdsTyped(editing?.sourceIds));
  const [problems, setProblems] = useState<Partial<Record<ItemField, Problem>>>({});
  const [sourceProblems, setSourceProblems] = useState<Partial<Record<SourceSystem, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const found: Partial<Record<ItemField, Problem>> = {};
    if (editing === null && !isCode(typedText(code))) found.code = fieldProblem(t.items.problems.code);
    if (typedText(name) === '') found.name = fieldProblem(t.items.problems.name);
    if (category === '') found.category = fieldProblem(t.items.problems.category);
    if (packs.some((pack) => typedText(pack.name) === '')) found.packs = fieldProblem(t.items.problems.packName);
    else if (packs.some((pack) => !/^\d+$/.test(pack.units.trim()) || Number(pack.units) < 1 || Number(pack.units) > MOST_PER_PACK)) found.packs = fieldProblem(t.items.problems.packUnits);
    setProblems(found);
    setSourceProblems({});
    if (Object.keys(found).length > 0) return;
    const facts = { name: typedText(name), baseUnit: unit, category, packSizes: packs.map((pack) => ({ name: typedText(pack.name), baseUnits: Number(pack.units) })), lotTracked };
    setBusy(true);
    setFailure(undefined);
    const issued: Issued =
      editing === null
        ? await issue(groupId, 'add-stock-item', { code: typedText(code), ...facts, sourceIds: sourceIdsOf(sourceIds) })
        : await issue(groupId, 'change-stock-item', { stockItemId: editing.stockItemId, ...facts, sourceIds: sourceIdChanges(editing.sourceIds, sourceIds) });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(editing === null ? t.items.added(facts.name) : t.items.changed(facts.name));
      return;
    }
    const system = sourceSystemOf(issued);
    if (system !== undefined) {
      setSourceProblems({ [system]: fieldProblem(sourceIdTakenWords(issued, system, items)) });
      return;
    }
    const at = issued.kind === 'refused' ? ITEM_FIELD_OF[issued.refusal] : undefined;
    if (at === undefined) setFailure(issued.words);
    else setProblems({ [at]: fieldProblem(issued.words) });
  };

  const unitWords = t.common.units[unit].toLowerCase();
  const problem = (field: ItemField) => problems[field];
  return (
    <Form label={editing === null ? t.items.addTitle : t.items.editTitle(editing.name)} onSubmit={() => void save()} submit={editing === null ? t.items.add : t.common.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
      {editing === null ? (
        <TextField
          label={t.items.code}
          hint={t.items.codeHint}
          width="short"
          autoComplete="off"
          value={code}
          maxLength={LONGEST.code}
          error={problem('code')}
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
      ) : (
        <DetailFacts items={[{ label: t.items.code, value: editing.code }]} />
      )}
      <TextField
        label={t.items.name}
        autoComplete="off"
        value={name}
        maxLength={LONGEST.itemName}
        error={problem('name')}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <SelectField
        label={t.items.unit}
        hint={t.items.unitHint}
        width="choice"
        value={unit}
        error={problem('unit')}
        onChange={(event) => {
          const picked = BASE_UNITS.find((each) => each === event.target.value);
          if (picked !== undefined) setUnit(picked);
        }}
      >
        {BASE_UNITS.map((each) => (
          <option key={each} value={each}>
            {t.common.units[each]}
          </option>
        ))}
      </SelectField>
      <SelectField
        label={t.items.category}
        width="choice"
        value={category}
        error={problem('category')}
        onChange={(event) => {
          setCategory(event.target.value);
        }}
      >
        <option value="" disabled>
          {t.common.pick}
        </option>
        {categories.map((each) => (
          <option key={each.category} value={each.category}>
            {each.name}
          </option>
        ))}
      </SelectField>
      <FieldGroup legend={t.items.packs.legend} optionalLabel={t.common.optional} hint={t.items.packs.hint(unitWords)} error={problem('packs')}>
        {() => (
          <>
            {packs.map((pack, at) => (
              <Section
                key={at}
                look="inset"
                title={t.items.packs.title(at + 1)}
                aside={
                  <Button
                    type="button"
                    variant="quiet"
                    aria-label={t.items.packs.remove(at + 1)}
                    onClick={() => {
                      setPacks(packs.filter((_, index) => index !== at));
                    }}
                  >
                    {t.items.packs.removeShort}
                  </Button>
                }
              >
                <Row fill>
                  <TextField
                    label={t.items.packs.name}
                    autoComplete="off"
                    value={pack.name}
                    maxLength={LONGEST.packName}
                    onChange={(event) => {
                      setPacks(packs.map((other, index) => (index === at ? { ...other, name: event.target.value } : other)));
                    }}
                  />
                  <TextField
                    label={t.items.packs.units(t.common.units[unit])}
                    inputMode="numeric"
                    autoComplete="off"
                    value={pack.units}
                    onChange={(event) => {
                      setPacks(packs.map((other, index) => (index === at ? { ...other, units: event.target.value } : other)));
                    }}
                  />
                </Row>
              </Section>
            ))}
            {packs.length < MOST_PACK_SIZES && (
              <Row>
                <Button
                  type="button"
                  variant="secondary"
                  icon="plus"
                  onClick={() => {
                    setPacks([...packs, { name: '', units: '' }]);
                  }}
                >
                  {t.items.packs.add}
                </Button>
              </Row>
            )}
          </>
        )}
      </FieldGroup>
      <Checkbox
        label={t.items.lots}
        hint={t.items.lotsHint}
        checked={lotTracked}
        onChange={(event) => {
          setLotTracked(event.target.checked);
        }}
      />
      <SourceIdFields fields={t.items.sourceIdFields} typed={sourceIds} problems={sourceProblems} onChange={setSourceIds} />
    </Form>
  );
}

/** Taking an item off the list: asked once more, since it cannot be undone. */
function EndItem({ groupId, item, onEnded }: { readonly groupId: string; readonly item: ItemRow; readonly onEnded: (text: string) => void }) {
  return (
    <EndAction
      lead={t.items.endLead}
      start={t.items.end}
      confirm={t.items.endConfirm}
      busyLabel={t.items.ending}
      run={() => issue(groupId, 'end-stock-item', { stockItemId: item.stockItemId })}
      onDone={() => {
        onEnded(t.items.ended(item.name));
      }}
    />
  );
}

/** The most characters a stock category's key holds (StockCategoryKey in the domain). */
const LONGEST_KEY = 40;

/**
 * A new category's key, made from its name and free on the list: its Latin
 * letters and digits ("Dry goods" -> "dry-goods"), or `category` for a name
 * with none ("冷冻食品", decision D-050), with -2, -3 and on when that key is
 * held. The key is never shown; the name, in any script, is.
 */
function keyFor(name: string, categories: readonly Category[]): string {
  const latin = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, LONGEST_KEY)
    .replace(/-+$/, '');
  const base = latin === '' ? 'category' : latin;
  const held = new Set(categories.map((category) => category.category));
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? '' : `-${String(n)}`;
    const key = `${base.slice(0, LONGEST_KEY - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!held.has(key)) return key;
  }
}

/** The stock categories with how many items each holds: one added, renamed, or an unused one dropped, by `set stock categories` with the whole list. */
function Categories({ groupId, loaded, format, mayChange, onSaved }: { readonly groupId: string; readonly loaded: Loaded; readonly format: MarketFormat; readonly mayChange: boolean; readonly onSaved: (text: string) => void }) {
  const [open, setOpen] = useState<Category | 'new' | null>(null);
  const set = (categories: readonly Category[]) => issue(groupId, 'set-stock-categories', { categories });
  const words = t.categories;
  return (
    <Section
      look="plain"
      title={words.title}
      lead={loaded.starting ? `${words.lead} ${words.starting}` : words.lead}
    >
      <RecordTable
        rows={loaded.categories}
        keyOf={(category) => category.category}
        selected={open === null || open === 'new' ? null : open.category}
        {...(mayChange && {
          open: {
            label: (category: Category) => words.open(category.name),
            onOpen: (category: Category) => {
              setOpen(category);
            },
          },
        })}
        columns={[
          { label: words.columns.name, cell: (category) => <Text inline tone="strong">{category.name}</Text> },
          { label: words.columns.weighed, cell: (category) => (category.weighed ? words.weighedYes : <Text inline tone="muted">{words.weighedNo}</Text>) },
          { label: words.columns.items, cell: (category) => <Text inline tone="figures">{format.count(loaded.inUse.get(category.category)?.itemCount ?? 0)}</Text> },
        ]}
      />
      {mayChange && loaded.categories.length < MOST_STOCK_CATEGORIES && (
        <Row>
          <Button
            variant="secondary"
            icon="plus"
            onClick={() => {
              setOpen('new');
            }}
          >
            {words.add}
          </Button>
        </Row>
      )}
      <DetailSheet
        open={open !== null}
        onClose={() => {
          setOpen(null);
        }}
        title={open === null || open === 'new' ? words.addTitle : open.name}
      >
        {open === 'new' && (
          <SheetBody>
            <AddCategory
              categories={loaded.categories}
              set={set}
              onSaved={(text) => {
                setOpen(null);
                onSaved(text);
              }}
            />
          </SheetBody>
        )}
        {open !== null && open !== 'new' && (
          <CategorySheet
            key={open.category}
            category={open}
            use={loaded.inUse.get(open.category)}
            categories={loaded.categories}
            format={format}
            set={set}
            onSaved={(text) => {
              setOpen(null);
              onSaved(text);
            }}
          />
        )}
      </DetailSheet>
    </Section>
  );
}

/** A category's name as typed, spacing tidied, or the problem with it: blank, or another category's name (`others`), judged as the decider judges names (nameKey). */
function categoryNameOf(typed: string, others: readonly Category[]): { readonly name: string } | { readonly problem: string } {
  const name = typedText(typed).replace(/\s+/g, ' ');
  if (name === '') return { problem: t.categories.nameProblem };
  if (others.some((each) => nameKey(each.name) === nameKey(name))) return { problem: t.categories.nameTaken };
  return { name };
}

/** A category's sheet: what it is, renaming it, and dropping it while no item, on the list or off it, names it. */
function CategorySheet({ category, use, categories, format, set, onSaved }: { readonly category: Category; readonly use: { readonly itemCount: number; readonly endedCount: number } | undefined; readonly categories: readonly Category[]; readonly format: MarketFormat; readonly set: (categories: readonly Category[]) => Promise<Issued>; readonly onSaved: (text: string) => void }) {
  const words = t.categories;
  const [name, setName] = useState(category.name);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const rename = async () => {
    const checked = categoryNameOf(name, categories.filter((each) => each.category !== category.category));
    if ('problem' in checked) {
      setProblem(fieldProblem(checked.problem));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await set(categories.map((each) => (each.category === category.category ? { ...each, name: checked.name } : each)));
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.renamed(checked.name));
    else setFailure(issued.words);
  };

  return (
    <>
      <DetailSection title={t.common.details}>
        <DetailFacts
          items={[
            { label: words.columns.weighed, value: category.weighed ? words.weighedYes : words.weighedNo },
            { label: words.columns.items, value: format.count(use?.itemCount ?? 0) },
            { label: words.endedItems, value: format.count(use?.endedCount ?? 0) },
          ]}
        />
      </DetailSection>
      <SheetBody>
        <Form label={words.renameTitle} onSubmit={() => void rename()} submit={t.common.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
          <TextField
            label={words.renameName}
            autoComplete="off"
            value={name}
            maxLength={LONGEST.categoryName}
            error={problem}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Form>
      </SheetBody>
      {use !== undefined ? (
        <SheetBody>
          <Notice tone="info">{t.refused['stock category in use']({ category: category.category })}</Notice>
        </SheetBody>
      ) : (
        <EndAction
          title={words.drop(category.name)}
          lead={words.dropLead}
          start={words.drop(category.name)}
          confirm={words.dropConfirm}
          busyLabel={t.common.saving}
          run={() => set(categories.filter((each) => each.category !== category.category))}
          onDone={() => {
            onSaved(words.dropped(category.name));
          }}
        />
      )}
    </>
  );
}

/** A new stock category: its name, and whether it is weighed; its key is made from its name. */
function AddCategory({ categories, set, onSaved }: { readonly categories: readonly Category[]; readonly set: (categories: readonly Category[]) => Promise<Issued>; readonly onSaved: (text: string) => void }) {
  const words = t.categories;
  const [name, setName] = useState('');
  const [weighed, setWeighed] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const checked = categoryNameOf(name, categories);
    if ('problem' in checked) {
      setProblem(fieldProblem(checked.problem));
      return;
    }
    const trimmed = checked.name;
    const key = keyFor(trimmed, categories);
    setBusy(true);
    setFailure(undefined);
    const issued = await set([...categories, { category: key, name: trimmed, weighed }]);
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.added(trimmed));
    else setFailure(issued.words);
  };

  return (
    <Form label={words.addTitle} onSubmit={() => void save()} submit={words.add} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <TextField
        label={words.name}
        hint={words.nameHint}
        autoComplete="off"
        value={name}
        maxLength={LONGEST.categoryName}
        error={problem}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <Checkbox
        label={words.weighed}
        hint={words.weighedHint}
        checked={weighed}
        onChange={(event) => {
          setWeighed(event.target.checked);
        }}
      />
    </Form>
  );
}

/** Each import of our ops that landed, the newest first: when, and what it added and changed. */
function Imports({ imports, format }: { readonly imports: readonly ImportRow[]; readonly format: MarketFormat }) {
  const words = t.imports;
  const figure = (value: number) => (
    <Text inline tone="figures">
      {format.count(value)}
    </Text>
  );
  return (
    <Section look="plain" title={words.title} lead={words.lead}>
      <RecordTable
        rows={imports}
        keyOf={(row) => `${row.importedAt} ${row.importHash}`}
        columns={[
          { label: words.columns.when, cell: (row) => <Text inline tone="strong">{format.dateTime(row.importedAt)}</Text> },
          { label: words.columns.system, cell: (row) => t.common.systems[row.sourceSystem] },
          { label: words.columns.items, cell: (row) => <Text inline tone="figures">{words.counts(format.count(row.stockItemsAdded), format.count(row.stockItemsChanged))}</Text> },
          { label: words.columns.suppliers, cell: (row) => <Text inline tone="figures">{words.counts(format.count(row.suppliersAdded), format.count(row.suppliersChanged))}</Text> },
          { label: words.columns.unchanged, cell: (row) => figure(row.unchanged) },
        ]}
      />
    </Section>
  );
}
