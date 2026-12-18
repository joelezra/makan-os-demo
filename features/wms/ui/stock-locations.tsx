import { useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, SignedOut, Text, TextAreaField, TextField, Toast, canIssue, canList, currentStaff, fieldProblem, rowsOf, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { typedText, type routes } from '../domain/values.ts';
import { LocationCheckSection, MapPointSection, readLocationCheck } from './location-check.tsx';
import { EndAction } from './parts.tsx';
import { FEATURE, LONGEST, everyRow, inUseFirst, issue, organisation, useLoaded, type Issued, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type LocationRow = WmsRow<'stock-locations'>;

interface Outlet {
  readonly outletId: string;
  readonly name: string;
}

interface LegalEntity {
  readonly legalEntityId: string;
  readonly name: string;
}

interface Loaded {
  readonly locations: readonly LocationRow[];
  readonly outlets: readonly Outlet[];
  readonly legalEntities: readonly LegalEntity[] | 'not read';
  readonly check: Awaited<ReturnType<typeof readLocationCheck>>;
}

async function legalEntitiesOf(groupId: string): Promise<readonly LegalEntity[]> {
  const rows = rowsOf(await organisation.show(groupId, ORGANISATION.legalEntities, { limit: 500 }));
  return rows.flatMap(({ legalEntityId, versions }) => {
    const latest = versions.at(-1);
    return latest === undefined ? [] : [{ legalEntityId, name: latest.values.registeredName }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

async function readLocations(groupId: string): Promise<Loaded> {
  const staff = await currentStaff();
  if (staff === null) throw new SignedOut('no staff session');
  const mayAddWarehouse = canIssue(staff, FEATURE, 'add-warehouse') && canList(staff, ORGANISATION.feature, ORGANISATION.legalEntities);
  const [locations, outlets, legalEntities, check] = await Promise.all([
    everyRow(groupId, 'stock-locations', (row) => row.stockLocationId),
    organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf),
    mayAddWarehouse ? legalEntitiesOf(groupId) : Promise.resolve('not read' as const),
    readLocationCheck(groupId),
  ]);
  return {
    locations: inUseFirst(locations),
    outlets: outlets.map(({ outletId, name }) => ({ outletId, name })).sort((a, b) => a.name.localeCompare(b.name)),
    legalEntities,
    check,
  };
}

const outletName = (outlets: readonly Outlet[], outletId: string) => outlets.find((outlet) => outlet.outletId === outletId)?.name ?? t.locations.unknownOutlet;
const legalEntityName = (legalEntities: readonly LegalEntity[], legalEntityId: string) => legalEntities.find((legalEntity) => legalEntity.legalEntityId === legalEntityId)?.name ?? t.locations.unknownLegalEntity;
const outletIdOf = ({ place }: LocationRow) => (place.kind === 'outlet' ? place.outletId : null);
const placeName = (outlets: readonly Outlet[], location: LocationRow) => {
  const outletId = outletIdOf(location);
  return outletId === null ? t.locations.warehouse : outletName(outlets, outletId);
};

interface Fact {
  readonly label: string;
  readonly value: string;
}

const placeFact = (loaded: Loaded, { place }: LocationRow): Fact => {
  if (place.kind === 'outlet') return { label: t.locations.outlet, value: outletName(loaded.outlets, place.outletId) };
  return loaded.legalEntities === 'not read' ? { label: t.locations.columns.outlet, value: t.locations.warehouse } : { label: t.locations.legalEntity, value: legalEntityName(loaded.legalEntities, place.legalEntityId) };
};

interface Choice {
  readonly id: string;
  readonly name: string;
}

type Adding = 'outlet' | 'warehouse';

type Opened = { readonly kind: 'change'; readonly location: LocationRow; readonly place: Fact } | { readonly kind: Adding; readonly choices: readonly Choice[] };

/** `/stock/locations` (routes.stockLocations): each outlet's stock location and each warehouse, a warehouse naming the legal entity that owns its stock (wms.md 2.1; board task #368). */
export default function StockLocationsPage({ groupId }: PageProps<typeof routes.stockLocations>) {
  const { group, loaded, failure, reload } = useLoaded(groupId, readLocations);
  const [open, setOpen] = useState<LocationRow | Adding | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const may = (name: string) => canIssue(group?.staff ?? null, FEATURE, name);
  const words = t.locations;
  /** The outlets with no stock location in use: one whose location was ended may be given a new one (decision D-050). */
  const without = loaded === undefined || loaded === null ? [] : loaded.outlets.filter((outlet) => !loaded.locations.some((location) => outletIdOf(location) === outlet.outletId && location.endedAt === null));
  const legalEntities = loaded === undefined || loaded === null || loaded.legalEntities === 'not read' ? [] : loaded.legalEntities;
  const mayAddWarehouse = loaded !== undefined && loaded !== null && loaded.legalEntities !== 'not read' && may('add-warehouse');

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
        <>
          {mayAddWarehouse && legalEntities.length > 0 && (
            <Button
              icon="plus"
              variant="secondary"
              onClick={() => {
                setOpen('warehouse');
              }}
            >
              {words.addWarehouse}
            </Button>
          )}
          {may('add-outlet-stock-location') && without.length > 0 && (
            <Button
              icon="plus"
              onClick={() => {
                setOpen('outlet');
              }}
            >
              {words.add}
            </Button>
          )}
        </>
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
          {loaded.outlets.length === 0 && <Notice tone="info">{words.noOutlets}</Notice>}
          {mayAddWarehouse && legalEntities.length === 0 && <Notice tone="info">{words.noLegalEntities}</Notice>}
          {loaded.locations.length === 0 ? (
            (loaded.outlets.length > 0 || legalEntities.length > 0) && (
              <Section>
                <Text tone="muted">{words.empty}</Text>
              </Section>
            )
          ) : (
            <RecordTable
              rows={loaded.locations}
              keyOf={(location) => location.stockLocationId}
              selected={open === null || typeof open === 'string' ? null : open.stockLocationId}
              open={{
                label: (location) => words.open(location.name),
                onOpen: (location) => {
                  setOpen(location);
                },
              }}
              columns={[
                {
                  label: words.columns.name,
                  cell: (location) => (
                    <Row gap="tight">
                      <Text inline tone="strong">
                        {location.name}
                      </Text>
                      {location.endedAt !== null && <Chip tone="neutral">{words.noLongerUsed}</Chip>}
                    </Row>
                  ),
                  wrap: true,
                },
                { label: words.columns.outlet, cell: (location) => placeName(loaded.outlets, location) },
                { label: words.columns.address, cell: (location) => location.address, wrap: true },
              ]}
            />
          )}
          {loaded.locations.length > 0 && without.length === 0 && (
            <Text tone="muted">{words.everyOutletHasOne}</Text>
          )}
          <LocationCheckSection key={`${loaded.check.whenAway} ${String(loaded.check.withinMetres)}`} groupId={groupId} check={loaded.check} mayChange={may('set-stock-station-location-check')} format={group.format} onSaved={done} />
          <DetailSheet
            open={open !== null}
            onClose={() => {
              setOpen(null);
            }}
            title={open === 'warehouse' ? words.addWarehouseTitle : open === null || open === 'outlet' ? words.addTitle : open.name}
          >
            {open === 'outlet' && (
              <SheetBody>
                <LocationForm key="outlet" groupId={groupId} opened={{ kind: 'outlet', choices: without.map(({ outletId, name }) => ({ id: outletId, name })) }} onSaved={done} />
              </SheetBody>
            )}
            {open === 'warehouse' && (
              <SheetBody>
                <LocationForm key="warehouse" groupId={groupId} opened={{ kind: 'warehouse', choices: legalEntities.map(({ legalEntityId, name }) => ({ id: legalEntityId, name })) }} onSaved={done} />
              </SheetBody>
            )}
            {open !== null && typeof open !== 'string' && (
              <>
                <LocationSheet key={open.stockLocationId} groupId={groupId} location={open} place={placeFact(loaded, open)} format={group.format} mayChange={may('change-stock-location')} mayEnd={may('end-stock-location')} onSaved={done} />
                <MapPointSection key={`map ${open.stockLocationId}`} groupId={groupId} location={open} mayChange={may('set-stock-location-map-point')} format={group.format} onSaved={done} />
              </>
            )}
          </DetailSheet>
        </>
      )}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

/** A location's sheet: its change form and stopping its use, or for one no longer used what it was. */
function LocationSheet({ groupId, location, place, format, mayChange, mayEnd, onSaved }: { readonly groupId: string; readonly location: LocationRow; readonly place: Fact; readonly format: MarketFormat; readonly mayChange: boolean; readonly mayEnd: boolean; readonly onSaved: (text: string) => void }) {
  const words = t.locations;
  if (location.endedAt !== null || !mayChange)
    return (
      <>
        {location.endedAt !== null && (
          <SheetBody>
            <Notice tone="info">{words.noLongerUsedOn(format.date(location.endedAt))}</Notice>
          </SheetBody>
        )}
        <DetailSection title={t.common.details}>
          <DetailFacts
            items={[
              place,
              { label: words.columns.address, value: location.address, whole: true },
            ]}
          />
        </DetailSection>
      </>
    );
  return (
    <>
      <DetailSection title={t.common.details}>
        <LocationForm groupId={groupId} opened={{ kind: 'change', location, place }} onSaved={onSaved} />
      </DetailSection>
      {mayEnd && (
        <EndAction
          lead={words.endLead}
          start={words.end}
          confirm={words.endConfirm}
          busyLabel={words.ending}
          run={() => issue(groupId, 'end-stock-location', { stockLocationId: location.stockLocationId })}
          onDone={() => {
            onSaved(words.ended(location.name));
          }}
        />
      )}
    </>
  );
}

type LocationField = 'place' | 'name' | 'address';

const LOCATION_FIELD_OF: Readonly<Partial<Record<string, LocationField>>> = { 'stock location name taken': 'name', 'outlet has a stock location': 'place', 'unknown outlet': 'place', 'unknown legal entity': 'place' };

function LocationForm({ groupId, opened, onSaved }: { readonly groupId: string; readonly opened: Opened; readonly onSaved: (text: string) => void }) {
  const words = t.locations;
  const editing = opened.kind === 'change' ? opened.location : null;
  const [placeId, setPlaceId] = useState(opened.kind === 'change' ? '' : (opened.choices[0]?.id ?? ''));
  const [name, setName] = useState<string>(editing?.name ?? '');
  const [address, setAddress] = useState<string>(editing?.address ?? '');
  const [problems, setProblems] = useState<Partial<Record<LocationField, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const run = (): Promise<Issued> => {
    const body = { name: typedText(name), address: address.trim() };
    if (opened.kind === 'change') return issue(groupId, 'change-stock-location', { stockLocationId: opened.location.stockLocationId, ...body });
    if (opened.kind === 'warehouse') return issue(groupId, 'add-warehouse', { legalEntityId: placeId, ...body });
    return issue(groupId, 'add-outlet-stock-location', { outletId: placeId, ...body });
  };

  const save = async () => {
    const found: Partial<Record<LocationField, Problem>> = {};
    if (typedText(name) === '') found.name = fieldProblem(words.problems.name);
    if (address.trim() === '') found.address = fieldProblem(words.problems.address);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const issued = await run();
    setBusy(false);
    if (issued.kind === 'done') {
      onSaved(editing === null ? words.added(typedText(name)) : words.changed(typedText(name)));
      return;
    }
    const at = issued.kind === 'refused' ? LOCATION_FIELD_OF[issued.refusal] : undefined;
    if (at === undefined) setFailure(issued.words);
    else setProblems({ [at]: fieldProblem(issued.words) });
  };

  const title = opened.kind === 'change' ? words.editTitle(opened.location.name) : opened.kind === 'warehouse' ? words.addWarehouseTitle : words.addTitle;
  const submit = opened.kind === 'change' ? t.common.save : opened.kind === 'warehouse' ? words.addWarehouse : words.add;

  return (
    <Form label={title} onSubmit={() => void save()} submit={submit} busy={busy} busyLabel={t.common.saving} failure={failure}>
      {opened.kind === 'change' ? (
        <DetailFacts items={[opened.place]} />
      ) : (
        <SelectField
          label={opened.kind === 'warehouse' ? words.legalEntity : words.outlet}
          hint={opened.kind === 'warehouse' ? words.legalEntityHint : words.outletHint}
          width="choice"
          value={placeId}
          error={problems.place}
          onChange={(event) => {
            setPlaceId(event.target.value);
          }}
        >
          {opened.choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.name}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label={words.name}
        hint={opened.kind === 'warehouse' ? words.warehouseNameHint : words.nameHint}
        autoComplete="off"
        value={name}
        maxLength={LONGEST.locationName}
        error={problems.name}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <TextAreaField
        label={words.address}
        rows={2}
        autoComplete="off"
        value={address}
        maxLength={LONGEST.address}
        error={problems.address}
        onChange={(event) => {
          setAddress(event.target.value);
        }}
      />
    </Form>
  );
}
