import { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, DetailSheet, Form, Loading, Notice, RecordTable, Row, SheetBody, TextField, fieldProblem, type PageProps } from '@makan/command-center/kit';
import { DEFAULT_KITCHEN_DEPARTMENTS, type routes } from '../domain/values.ts';
import { BOUNDS, KitchenPage, cookTime, issue, optionalNumber, rows, wholeNumber, type At } from './kitchen.tsx';
import { t } from './strings.ts';

/** A kitchen department as `set kitchen department` takes it; a `kitchen-departments` row's departments are one each. */
export interface Department {
  readonly department: string;
  readonly name: string;
  readonly cooks: number;
  readonly cookSeconds: number;
  readonly takesUnnamed: boolean;
  readonly dineInTargetMinutes: number | null;
  readonly takeawayTargetMinutes: number | null;
}


/** The outlet's departments, and whether they are the starter kitchen it runs before a manager sets one. */
export interface Kitchen {
  readonly departments: readonly Department[];
  readonly starter: boolean;
}

/** An outlet's kitchen departments, as `set kitchen department` left them; an outlet that set none runs the starter kitchen (DEFAULT_KITCHEN_DEPARTMENTS). */
export async function kitchenOf(at: At): Promise<Kitchen> {
  const row = (await rows(at.groupId, 'kitchen-departments')).find((each) => each.outletId === at.outlet.outletId);
  return row === undefined ? { departments: DEFAULT_KITCHEN_DEPARTMENTS, starter: true } : { departments: row.departments, starter: false };
}

const KEY = /^[a-z][a-z0-9-]{0,23}$/;

/** A department's key from its name ("Stir-fry" -> "stir-fry"), or null when the name makes none (it is not in Latin letters). */
function keyOf(name: string): string | null {
  const key = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '');
  return KEY.test(key) ? key : null;
}

/** `/kitchen/departments` (routes.departments): the outlet's kitchen departments, added and changed with `set kitchen department`. */
export default function DepartmentsPage({ groupId }: PageProps<typeof routes.departments>) {
  return (
    <KitchenPage groupId={groupId} here="departments" configures title={t.departments.title} lead={t.departments.lead}>
      {(at) => <Departments at={at} />}
    </KitchenPage>
  );
}

function Departments({ at }: { readonly at: At }) {
  const [kitchen, setKitchen] = useState<Kitchen | null>(null);
  const [failed, setFailed] = useState(false);
  /** The department being changed, 'new' for one being added, null with the sheet shut. */
  const [editing, setEditing] = useState<Department | 'new' | null>(null);

  const load = useCallback(() => {
    kitchenOf(at).then(setKitchen, () => {
      setFailed(true);
    });
  }, [at]);

  useEffect(load, [load]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (kitchen === null) return <Loading label={t.common.loading} />;

  const own = (minutes: number | null) => (minutes === null ? t.common.outletsOwn : t.common.minutes(minutes));
  return (
    <>
      {kitchen.starter && <Notice tone="info">{t.departments.starter}</Notice>}
      <Row justify="end">
        <Button
          type="button"
          icon="plus"
          onClick={() => {
            setEditing('new');
          }}
        >
          {t.departments.add}
        </Button>
      </Row>
      <RecordTable
        rows={kitchen.departments}
        keyOf={(row) => row.department}
        open={{
          label: (row) => t.departments.editTitle(row.name),
          onOpen: (row) => {
            setEditing(row);
          },
        }}
        columns={[
          { label: t.departments.name, cell: (row) => row.name },
          { label: t.departments.cooks, cell: (row) => String(row.cooks) },
          { label: t.departments.cookTime, cell: (row) => cookTime(row.cookSeconds) },
          { label: t.departments.takesUnnamed, cell: (row) => (row.takesUnnamed ? t.common.yes : t.common.no) },
          { label: t.departments.targets, cell: (row) => (row.dineInTargetMinutes === null && row.takeawayTargetMinutes === null ? t.departments.targetsOutlets : t.departments.targetsValue(own(row.dineInTargetMinutes), own(row.takeawayTargetMinutes))), wrap: true },
        ]}
      />
      <DetailSheet
        open={editing !== null}
        onClose={() => {
          setEditing(null);
        }}
        title={editing === 'new' || editing === null ? t.departments.addTitle : t.departments.editTitle(editing.name)}
      >
        {editing !== null && (
          <SheetBody>
            <DepartmentForm
              at={at}
              editing={editing === 'new' ? null : editing}
              others={kitchen.starter ? [] : kitchen.departments.filter((row) => editing === 'new' || row.department !== editing.department)}
              first={kitchen.starter}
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

type Field = 'key' | 'name' | 'cooks' | 'cookSeconds' | 'dineIn' | 'takeaway';

/**
 * One department, added (`editing` null) or changed: every field given, as
 * `set kitchen department` takes it. A new department's key comes from its
 * name; only a name that makes none asks for one.
 */
function DepartmentForm({ at, editing, others, first, onSaved }: { readonly at: At; readonly editing: Department | null; readonly others: readonly Department[]; readonly first: boolean; readonly onSaved: () => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [key, setKey] = useState('');
  const [cooks, setCooks] = useState(String(editing?.cooks ?? 1));
  const [cookSeconds, setCookSeconds] = useState(String(editing?.cookSeconds ?? 240));
  // An outlet's first department takes the items no department names: one always must.
  const [takesUnnamed, setTakesUnnamed] = useState(editing?.takesUnnamed ?? first);
  const [dineIn, setDineIn] = useState(String(editing?.dineInTargetMinutes ?? ''));
  const [takeaway, setTakeaway] = useState(String(editing?.takeawayTargetMinutes ?? ''));
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const madeKey = editing === null ? keyOf(name) : editing.department;
  const asksKey = editing === null && name.trim() !== '' && madeKey === null;

  const save = async () => {
    const found: Partial<Record<Field, string>> = {};
    const trimmed = name.trim();
    if (trimmed === '' || trimmed.length > 24) found.name = t.departments.nameNeeded;
    else if (others.some((other) => other.name.toLowerCase() === trimmed.toLowerCase())) found.name = t.refused['name taken'];
    const department = editing?.department ?? madeKey ?? (KEY.test(key.trim()) ? key.trim() : null);
    if (department === null) found.key = t.departments.keyProblem;
    else if (editing === null && others.some((other) => other.department === department)) found[asksKey ? 'key' : 'name'] = t.refused['name taken'];
    const readCooks = wholeNumber(cooks, ...BOUNDS.cooks);
    const readSeconds = wholeNumber(cookSeconds, ...BOUNDS.cookSeconds);
    const readDineIn = optionalNumber(dineIn, ...BOUNDS.targetMinutes);
    const readTakeaway = optionalNumber(takeaway, ...BOUNDS.targetMinutes);
    if ('problem' in readCooks) found.cooks = readCooks.problem;
    if ('problem' in readSeconds) found.cookSeconds = readSeconds.problem;
    if ('problem' in readDineIn) found.dineIn = readDineIn.problem;
    if ('problem' in readTakeaway) found.takeaway = readTakeaway.problem;
    setProblems(found);
    if (Object.keys(found).length > 0 || department === null || 'problem' in readCooks || 'problem' in readSeconds || 'problem' in readDineIn || 'problem' in readTakeaway) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(at.groupId, 'set-kitchen-department', {
      outletId: at.outlet.outletId,
      kitchenDepartment: { department, name: trimmed, cooks: readCooks.value, cookSeconds: readSeconds.value, takesUnnamed, dineInTargetMinutes: readDineIn.value, takeawayTargetMinutes: readTakeaway.value },
    });
    setBusy(false);
    if (issued.kind === 'done') onSaved();
    else if (issued.kind === 'refused' && issued.refusal === 'name taken') setProblems({ name: issued.words });
    else setFailure(issued.words);
  };

  const problem = (field: Field) => (problems[field] === undefined ? undefined : fieldProblem(problems[field]));
  return (
    <Form label={editing === null ? t.departments.addTitle : t.departments.editTitle(editing.name)} onSubmit={() => void save()} submit={t.common.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
      <TextField
        label={t.departments.name}
        hint={t.departments.nameHint}
        value={name}
        maxLength={24}
        error={problem('name')}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      {asksKey && (
        <TextField
          label={t.departments.key.label}
          hint={t.departments.key.hint}
          width="short"
          value={key}
          error={problem('key')}
          onChange={(event) => {
            setKey(event.target.value);
          }}
        />
      )}
      <TextField
        label={t.departments.cooks}
        hint={t.departments.cooksHint}
        width="short"
        inputMode="numeric"
        value={cooks}
        error={problem('cooks')}
        onChange={(event) => {
          setCooks(event.target.value);
        }}
      />
      <TextField
        label={t.departments.cookSecondsLabel}
        hint={t.departments.cookSecondsHint}
        width="short"
        inputMode="numeric"
        value={cookSeconds}
        error={problem('cookSeconds')}
        onChange={(event) => {
          setCookSeconds(event.target.value);
        }}
      />
      <TextField
        label={t.departments.dineInTarget.label}
        hint={t.departments.dineInTarget.hint}
        width="short"
        inputMode="numeric"
        value={dineIn}
        error={problem('dineIn')}
        onChange={(event) => {
          setDineIn(event.target.value);
        }}
      />
      <TextField
        label={t.departments.takeawayTarget.label}
        hint={t.departments.takeawayTarget.hint}
        width="short"
        inputMode="numeric"
        value={takeaway}
        error={problem('takeaway')}
        onChange={(event) => {
          setTakeaway(event.target.value);
        }}
      />
      <Checkbox
        label={t.departments.takesUnnamedLabel}
        checked={takesUnnamed}
        onChange={(event) => {
          setTakesUnnamed(event.target.checked);
        }}
      />
    </Form>
  );
}
