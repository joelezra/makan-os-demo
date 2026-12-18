import { useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SheetBody, Text, TextField, Toast, canIssue, fieldProblem, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { SOURCE_SYSTEMS, typedText, type routes } from '../domain/values.ts';
import { EndAction, SourceIdFields, sourceIdTakenWords, sourceSystemOf } from './parts.tsx';
import { FEATURE, LONGEST, sourceIdChanges, sourceIdsOf, sourceIdsTyped, everyRow, inUseFirst, isCode, issue, useLoaded, type Issued, type WmsRow } from './stock.ts';
import { t, type SourceSystem } from './strings.ts';

type SupplierRow = WmsRow<'suppliers'>;

async function readSuppliers(groupId: string): Promise<readonly SupplierRow[]> {
  return inUseFirst(await everyRow(groupId, 'suppliers', (row) => row.supplierId));
}

/** `/stock/suppliers` (routes.suppliers): who the group buys from (wms.md 2.3); one no longer used stays listed. */
export default function SuppliersPage({ groupId }: PageProps<typeof routes.suppliers>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readSuppliers);
  /** The supplier a sheet is open on, 'new' for one being added, null with the sheet shut. */
  const [open, setOpen] = useState<SupplierRow | 'new' | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.suppliers;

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
      title={words.title}
      lead={words.lead}
      staff={{ groupId, who: group?.staff ?? null }}
      actions={
        may('add-supplier') && loaded !== undefined && loaded !== null ? (
          <Button
            icon="plus"
            onClick={() => {
              setOpen('new');
            }}
          >
            {words.add}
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
          {loaded.length === 0 ? (
            <Section>
              <Text tone="muted">{words.empty}</Text>
            </Section>
          ) : (
            <RecordTable
              rows={loaded}
              keyOf={(supplier) => supplier.supplierId}
              selected={open === null || open === 'new' ? null : open.supplierId}
              open={{
                label: (supplier) => words.open(supplier.name),
                onOpen: (supplier) => {
                  setOpen(supplier);
                },
              }}
              columns={[
                {
                  label: words.columns.name,
                  cell: (supplier) => (
                    <Row gap="tight">
                      <Text inline tone="strong">
                        {supplier.name}
                      </Text>
                      {supplier.endedAt !== null && <Chip tone="neutral">{words.noLongerUsed}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: words.columns.code, cell: (supplier) => supplier.code },
                ...SOURCE_SYSTEMS.map((system) => ({ label: words.sourceIdColumns[system], cell: (supplier: SupplierRow) => supplier.sourceIds[system] ?? <Text inline tone="muted">{t.common.none}</Text> })),
              ]}
            />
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
                <SupplierForm key="new" groupId={groupId} editing={null} suppliers={loaded} onSaved={done} />
              </SheetBody>
            )}
            {open !== null && open !== 'new' && <SupplierSheet key={open.supplierId} groupId={groupId} supplier={open} suppliers={loaded} format={group.format} mayChange={may('change-supplier')} mayEnd={may('end-supplier')} onSaved={done} />}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

/** A supplier's sheet: its change form and stopping its use, or for one no longer used what it was. */
function SupplierSheet({ groupId, supplier, suppliers, format, mayChange, mayEnd, onSaved }: { readonly groupId: string; readonly supplier: SupplierRow; readonly suppliers: readonly SupplierRow[]; readonly format: MarketFormat; readonly mayChange: boolean; readonly mayEnd: boolean; readonly onSaved: (text: string) => void }) {
  const words = t.suppliers;
  if (supplier.endedAt !== null || !mayChange)
    return (
      <>
        {supplier.endedAt !== null && (
          <SheetBody>
            <Notice tone="info">{words.noLongerUsedOn(format.date(supplier.endedAt))}</Notice>
          </SheetBody>
        )}
        <DetailSection title={t.common.details}>
          <DetailFacts
            items={[
              { label: words.columns.code, value: supplier.code },
              ...SOURCE_SYSTEMS.map((system) => ({ label: words.sourceIdColumns[system], value: supplier.sourceIds[system] ?? t.common.none })),
            ]}
          />
        </DetailSection>
      </>
    );
  return (
    <>
      <DetailSection title={t.common.details}>
        <SupplierForm groupId={groupId} editing={supplier} suppliers={suppliers} onSaved={onSaved} />
      </DetailSection>
      {mayEnd && (
        <EndAction
          lead={words.endLead}
          start={words.end}
          confirm={words.endConfirm}
          busyLabel={words.ending}
          run={() => issue(groupId, 'end-supplier', { supplierId: supplier.supplierId })}
          onDone={() => {
            onSaved(words.ended(supplier.name));
          }}
        />
      )}
    </>
  );
}

type SupplierField = 'code' | 'name';

const SUPPLIER_FIELD_OF: Readonly<Partial<Record<string, SupplierField>>> = { 'supplier code taken': 'code', 'supplier name taken': 'name' };

/**
 * A supplier, added (`editing` null) or changed: its name every time, and of
 * its codes in other systems only the boxes the owner touched; its supplier
 * code once, when it is added. `suppliers`, the list, names the holder of a
 * code in another system.
 */
function SupplierForm({ groupId, editing, suppliers, onSaved }: { readonly groupId: string; readonly editing: SupplierRow | null; readonly suppliers: readonly SupplierRow[]; readonly onSaved: (text: string) => void }) {
  const words = t.suppliers;
  const [code, setCode] = useState(editing?.code ?? '');
  const [name, setName] = useState<string>(editing?.name ?? '');
  const [sourceIds, setSourceIds] = useState(sourceIdsTyped(editing?.sourceIds));
  const [problems, setProblems] = useState<Partial<Record<SupplierField, Problem>>>({});
  const [sourceProblems, setSourceProblems] = useState<Partial<Record<SourceSystem, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const found: Partial<Record<SupplierField, Problem>> = {};
    if (editing === null && !isCode(typedText(code))) found.code = fieldProblem(words.problems.code);
    if (typedText(name) === '') found.name = fieldProblem(words.problems.name);
    setProblems(found);
    setSourceProblems({});
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued: Issued =
      editing === null
        ? await issue(groupId, 'add-supplier', { code: typedText(code), name: typedText(name), sourceIds: sourceIdsOf(sourceIds) })
        : await issue(groupId, 'change-supplier', { supplierId: editing.supplierId, name: typedText(name), sourceIds: sourceIdChanges(editing.sourceIds, sourceIds) });
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(editing === null ? words.added(typedText(name)) : words.changed(typedText(name)));
      return;
    }
    const system = sourceSystemOf(issued);
    if (system !== undefined) {
      setSourceProblems({ [system]: fieldProblem(sourceIdTakenWords(issued, system, suppliers)) });
      return;
    }
    const at = issued.kind === 'refused' ? SUPPLIER_FIELD_OF[issued.refusal] : undefined;
    if (at === undefined) setFailure(issued.words);
    else setProblems({ [at]: fieldProblem(issued.words) });
  };

  return (
    <Form label={editing === null ? words.addTitle : words.editTitle(editing.name)} onSubmit={() => void save()} submit={editing === null ? words.add : t.common.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
      {editing === null ? (
        <TextField
          label={words.code}
          hint={words.codeHint}
          width="short"
          autoComplete="off"
          value={code}
          maxLength={LONGEST.code}
          error={problems.code}
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
      ) : (
        <DetailFacts items={[{ label: words.code, value: editing.code }]} />
      )}
      <TextField
        label={words.name}
        autoComplete="off"
        value={name}
        maxLength={LONGEST.supplierName}
        error={problems.name}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <SourceIdFields fields={words.sourceIdFields} typed={sourceIds} problems={sourceProblems} onChange={setSourceIds} />
    </Form>
  );
}
