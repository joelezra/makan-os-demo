import { useCallback, useEffect, useState } from 'react';
import { DetailSheet, Form, Loading, Notice, RecordTable, SelectField, SheetBody, TextField, fieldProblem, type PageProps, type ShownRow } from '@makan/command-center/kit';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import type { routes } from '../domain/values.ts';
import { kitchenOf, type Department } from './departments.tsx';
import { BOUNDS, KitchenPage, cookTime, issue, optionalNumber, rows, type At, type KitchenRow } from './kitchen.tsx';
import { t } from './strings.ts';
import { menu } from './reads.ts';


/** An `item-cooking` row: the items of the outlet it names. */
type CookingRow = KitchenRow<'item-cooking'>;

/** What `set item cooking` set for an item: the department that makes it, and its own cook time or none. */
type Cooking = CookingRow['items'][number];


/** A menu item as menu-catalogue's `menu-items` lists it. */
type MenuItem = ShownRow<typeof menuFeature, typeof MENU.menuItems>;

interface Data {
  readonly items: readonly MenuItem[];
  readonly departments: readonly Department[];
  readonly cooking: ReadonlyMap<string, Cooking>;
}

/** The menu's bases, snacks (its add-ons, K36) and drinks, in their menu order: the queue cooks a bowl by its base, and each snack and drink line on its own; spice goes with the bowl. */
async function menuOf(groupId: string): Promise<readonly MenuItem[]> {
  const answer = await menu.show(groupId, MENU.menuItems);
  if (answer.outcome !== 'rows') throw new Error(`the menu answered '${answer.outcome}'`);
  return [...answer.rows].filter((item) => item.price !== null && item.price.section !== 'spice').sort((a, b) => Number(b.active) - Number(a.active) || (a.position ?? 0) - (b.position ?? 0));
}

/** `/kitchen/items` (routes.items): each menu item's department and cook time at the outlet, set with `set item cooking`. */
export default function ItemsPage({ groupId }: PageProps<typeof routes.items>) {
  return (
    <KitchenPage groupId={groupId} here="items" configures title={t.items.title} lead={t.items.lead}>
      {(at) => <Items at={at} />}
    </KitchenPage>
  );
}

function Items({ at }: { readonly at: At }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<MenuItem | null>(null);

  const load = useCallback(() => {
    Promise.all([menuOf(at.groupId), kitchenOf(at), rows(at.groupId, 'item-cooking')]).then(
      ([items, kitchen, cooking]) => {
        const own = cooking.find((row) => row.outletId === at.outlet.outletId)?.items ?? [];
        setData({ items, departments: kitchen.departments, cooking: new Map(own.map((item) => [item.itemId, item])) });
      },
      () => {
        setFailed(true);
      },
    );
  }, [at]);

  useEffect(load, [load]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (data === null) return <Loading label={t.common.loading} />;
  if (data.items.length === 0) return <Notice tone="info">{t.items.empty}</Notice>;

  const unnamed = data.departments.find((department) => department.takesUnnamed);
  const departmentOf = (item: MenuItem) => data.departments.find((department) => department.department === data.cooking.get(item.itemId)?.department);
  const cookingOf = (item: MenuItem) => {
    const set = data.cooking.get(item.itemId);
    const department = departmentOf(item) ?? unnamed;
    return { department, cookSeconds: set?.cookSeconds ?? null, named: set !== undefined };
  };

  return (
    <>
      <RecordTable
        rows={data.items}
        keyOf={(item) => item.itemId}
        open={{
          label: (item) => t.items.sheetTitle(item.name),
          onOpen: (item) => {
            setEditing(item);
          },
        }}
        columns={[
          { label: t.items.item, cell: (item) => (item.active ? item.name : `${item.name} · ${t.items.inactive}`), wrap: true },
          {
            label: t.items.department,
            cell: (item) => {
              const { department, named } = cookingOf(item);
              return department === undefined ? '' : named ? department.name : t.items.unnamed(department.name);
            },
          },
          {
            label: t.items.cookTime,
            cell: (item) => {
              const { department, cookSeconds } = cookingOf(item);
              return cookSeconds !== null ? cookTime(cookSeconds) : department === undefined ? '' : t.items.usual(cookTime(department.cookSeconds));
            },
          },
        ]}
      />
      <DetailSheet
        open={editing !== null}
        onClose={() => {
          setEditing(null);
        }}
        title={editing === null ? '' : t.items.sheetTitle(editing.name)}
      >
        {editing !== null && (
          <SheetBody>
            <CookingForm
              at={at}
              item={editing}
              departments={data.departments}
              department={cookingOf(editing).department?.department ?? data.departments[0]?.department ?? ''}
              cookSeconds={cookingOf(editing).cookSeconds}
              onSaved={() => {
                setEditing(null);
                load();
              }}
            />
          </SheetBody>
        )}
      </DetailSheet>
    </>
  );
}

/** One item's department and own cook time (empty for the department's usual), as `set item cooking` takes them. */
function CookingForm({ at, item, departments, department: given, cookSeconds: givenSeconds, onSaved }: { readonly at: At; readonly item: MenuItem; readonly departments: readonly Department[]; readonly department: string; readonly cookSeconds: number | null; readonly onSaved: () => void }) {
  const [department, setDepartment] = useState(given);
  const [seconds, setSeconds] = useState(givenSeconds === null ? '' : String(givenSeconds));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const read = optionalNumber(seconds, ...BOUNDS.cookSeconds);
    if ('problem' in read) {
      setProblem(read.problem);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(at.groupId, 'set-item-cooking', { outletId: at.outlet.outletId, itemId: item.itemId, department, cookSeconds: read.value });
    setBusy(false);
    if (issued.kind === 'done') onSaved();
    else setFailure(issued.words);
  };

  const usual = departments.find((each) => each.department === department);
  return (
    <Form label={t.items.sheetTitle(item.name)} onSubmit={() => void save()} submit={t.common.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <SelectField
        label={t.items.department}
        value={department}
        onChange={(event) => {
          setDepartment(event.target.value);
        }}
      >
        {departments.map((each) => (
          <option key={each.department} value={each.department}>
            {each.name}
          </option>
        ))}
      </SelectField>
      <TextField
        label={t.items.cookSecondsLabel}
        hint={usual === undefined ? t.items.cookSecondsHint : `${t.items.cookSecondsHint} ${t.items.usual(cookTime(usual.cookSeconds))}`}
        width="short"
        inputMode="numeric"
        value={seconds}
        error={problem === undefined ? undefined : fieldProblem(problem)}
        onChange={(event) => {
          setSeconds(event.target.value);
        }}
      />
    </Form>
  );
}
