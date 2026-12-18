import { useEffect, useState } from 'react';
import { Button, Camera, Form, Notice, Row, Screen, Section, SelectField, StatusChip, Table, Text, TextField, Unanswered, canIssue, command, currentStaff, fieldProblem, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type PageProps, type Problem, type ShownRow, type SignedIn, type Status } from '@makan/command-center/kit';
import type { AnyFeature } from '@makan/contracts';
import { readPairingCode, STATION_CODE_PATTERN } from '@makan/contracts/client';
import type { feature } from '../domain/index.ts';
import { WMS_STOCK_LOCATIONS } from '../../wms/domain/values.ts';
import { ORGANISATION, STATION_ROLES, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const organisation = reader<typeof feature>(ORGANISATION.feature);
const wms = reader<AnyFeature>(WMS_STOCK_LOCATIONS.feature);

type Station = ShownRow<typeof feature, 'stations'>;
type Outlet = ShownRow<typeof feature, 'outlets'>;
interface StockLocation {
  readonly stockLocationId: string;
  readonly name: string;
}
type Role = (typeof STATION_ROLES)[number];
type Standing = keyof typeof t.stations.states;

interface Places {
  readonly stations: readonly Station[];
  readonly outlets: readonly Outlet[];
  readonly stockLocations: readonly StockLocation[];
}

const MOST = { limit: 500 };

/** A stock location WMS still uses, read off its stock-locations row; organisation reads WMS by name only, so a group without WMS builds and shows none (F18). */
export function openStockLocation(row: unknown): readonly StockLocation[] {
  if (typeof row !== 'object' || row === null) return [];
  const { stockLocationId, name, endedAt } = row as Readonly<Record<string, unknown>>;
  return typeof stockLocationId === 'string' && typeof name === 'string' && endedAt === null ? [{ stockLocationId, name }] : [];
}

async function loadPlaces(groupId: string, staff: SignedIn | null): Promise<Places> {
  const [stations, outlets] = await Promise.all([organisation.show(groupId, ORGANISATION.stations, MOST), organisation.show(groupId, ORGANISATION.outlets, MOST)]);
  if (stations.outcome !== 'rows' || outlets.outcome !== 'rows') throw new Error('stations: the stations or outlets were not read');
  const stock = staff?.features === undefined || staff.features.includes(WMS_STOCK_LOCATIONS.feature) ? await wms.show(groupId, WMS_STOCK_LOCATIONS.projection, MOST).catch(() => null) : null;
  return { stations: rowsOf(stations), outlets: rowsOf(outlets), stockLocations: stock?.outcome === 'rows' ? rowsOf(stock).flatMap(openStockLocation) : [] };
}

/** Where a station stands: never scanned, scanned and not yet claimed by its device, held by a device, or cut off since its last scan. */
export function standingOf(station: { readonly series: number | null; readonly claimHash: string | null; readonly claimedAt: string | null; readonly loginHash: string | null; readonly boundAt: string | null; readonly unboundAt: string | null }): Standing {
  if (station.series === null) return 'unscanned';
  if (station.unboundAt !== null && (station.boundAt === null || station.boundAt <= station.unboundAt)) return 'cutOff';
  if (station.claimHash !== null && station.claimedAt === null) return 'waiting';
  return station.loginHash === null ? 'unscanned' : 'authorised';
}

const CHIP: Readonly<Record<Standing, Status>> = { unscanned: 'scheduled', waiting: 'scheduled', authorised: 'live', cutOff: 'ended' };

/** A station id from its name: lower-case letters, digits and dashes, starting with a letter, with a random tail so two stations named alike never share one. */
export function stationIdFor(name: string, random: () => number = Math.random): string {
  const stem = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 26)
    .replace(/-+$/, '');
  const tail = Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `${stem === '' ? 'station' : stem}-${tail}`;
}

const placeBody = (station: Pick<Station, 'outletId' | 'stockLocationId'>) => (station.stockLocationId === undefined ? { outletId: station.outletId } : { stockLocationId: station.stockLocationId });

type Said = { readonly tone: 'info' | 'error'; readonly words: string };

async function send(groupId: string, name: string, body: object): Promise<Said | 'accepted' | 'nothing'> {
  const words = t.stations;
  try {
    const answer = await command(groupId, ORGANISATION.feature, name, body, newCommandId());
    if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') {
      toSignIn();
      return { tone: 'error', words: words.failed };
    }
    if (answer.outcome === 'refused') return { tone: 'error', words: words.refused[answer.refusal] ?? words.failed };
    if (answer.outcome !== 'accepted') return { tone: 'error', words: words.failed };
    return answer.events.length === 0 ? 'nothing' : 'accepted';
  } catch (error) {
    return { tone: 'error', words: error instanceof Unanswered ? sayNoAnswer(error) : words.failed };
  }
}

/**
 * `/stations` (routes.stations): the stations of the group, by outlet and
 * by stock location. A manager adds a station (`set station`), authorises a
 * device onto it by scanning the pairing QR the device shows (`bind
 * station` with the QR's hash; the device then claims its login), renames
 * it (`rename station`) or cuts a lost device off (`unbind station`). A
 * stock phone is set at one stock location and records stock only there.
 */
export default function StationsPage({ groupId }: PageProps<typeof routes.stations>) {
  const words = t.stations;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [places, setPlaces] = useState<Places | null>();
  const [chosen, setChosen] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);

  const load = async (who: SignedIn | null) => {
    try {
      setPlaces(await loadPlaces(groupId, who));
    } catch {
      setPlaces(null);
    }
  };

  useEffect(() => {
    void currentStaff().then((who) => {
      setStaff(who);
      void load(who);
    });
  }, [groupId]);

  const sets = canIssue(staff, ORGANISATION.feature, ORGANISATION.setStation);
  const after = async (next: Said) => {
    setSaid(next);
    await load(staff);
  };

  const station = places?.stations.find((row) => row.stationId === chosen);
  const placeName = (row: Pick<Station, 'outletId' | 'stockLocationId'>) =>
    row.stockLocationId === undefined ? words.at(places?.outlets.find((outlet) => outlet.outletId === row.outletId)?.name ?? '') : words.stockAt(places?.stockLocations.find((place) => place.stockLocationId === row.stockLocationId)?.name ?? '');

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {places === undefined && <Text tone="muted">{words.loading}</Text>}
      {places === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {said !== null && <Notice tone={said.tone}>{said.words}</Notice>}
      {places !== undefined && places !== null && (
        <>
          {places.stations.length === 0 ? (
            <Text tone="muted">{words.none}</Text>
          ) : (
            <Table
              rowTestId="station"
              keyOf={(row: Station) => row.stationId}
              rows={places.stations}
              columns={[
                { label: words.name, cell: (row) => ({ text: row.name, note: placeName(row) }) },
                { label: words.kind, cell: (row) => ({ text: words.roles[row.role] }) },
                { label: words.letters, cell: (row) => ({ text: row.stationCode ?? '', tone: 'figures' }) },
                { label: words.state, cell: (row) => ({ text: <StatusChip status={CHIP[standingOf(row)]}>{words.states[standingOf(row)]}</StatusChip> }) },
                {
                  label: words.manage,
                  cell: (row) => ({
                    text: sets ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setChosen(row.stationId);
                          setSaid(null);
                        }}
                      >
                        {words.manage}
                      </Button>
                    ) : (
                      ''
                    ),
                  }),
                },
              ]}
            />
          )}
          {!sets && <Text tone="muted">{words.notYours}</Text>}
          {sets && station !== undefined && <Manage key={station.stationId} groupId={groupId} station={station} onDone={after} />}
          {sets && <AddStation groupId={groupId} places={places} onDone={after} />}
        </>
      )}
    </Screen>
  );
}

function Manage({ groupId, station, onDone }: { readonly groupId: string; readonly station: Station; readonly onDone: (said: Said) => Promise<void> }) {
  const words = t.stations;
  return (
    <>
      <Scan groupId={groupId} station={station} onDone={onDone} />
      <Rename groupId={groupId} station={station} onDone={onDone} />
      {standingOf(station) !== 'unscanned' && standingOf(station) !== 'cutOff' && <CutOff groupId={groupId} station={station} onDone={onDone} />}
      <Text tone="muted">{words.roles[station.role]}</Text>
    </>
  );
}

function Scan({ groupId, station, onDone }: { readonly groupId: string; readonly station: Station; readonly onDone: (said: Said) => Promise<void> }) {
  const words = t.stations.scan;
  const [scanning, setScanning] = useState(false);
  const [noCamera, setNoCamera] = useState(false);
  const [pasted, setPasted] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);

  const bind = async (text: string) => {
    const claimHash = readPairingCode(text.trim());
    if (claimHash === null) {
      setProblem(fieldProblem(words.notPairing));
      return;
    }
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    const answer = await send(groupId, ORGANISATION.bindStation, { stationId: station.stationId, ...placeBody(station), claimHash });
    setBusy(false);
    if (answer === 'accepted' || answer === 'nothing') {
      setScanning(false);
      await onDone({ tone: 'info', words: words.bound(station.name) });
      return;
    }
    setProblem(fieldProblem(answer.words));
  };

  return (
    <Section title={words.title(station.name)} lead={words.lead} testId="station-scan">
      {scanning && !noCamera && (
        <Camera
          onScan={(text) => void bind(text)}
          onUnavailable={() => {
            setNoCamera(true);
          }}
        />
      )}
      <Row>
        <Button
          variant={scanning ? 'secondary' : 'primary'}
          onClick={() => {
            setScanning(!scanning);
            setProblem(undefined);
          }}
        >
          {scanning ? words.close : words.open}
        </Button>
      </Row>
      {noCamera && <Text tone="muted">{words.noCamera}</Text>}
      {problem !== undefined && scanning && !noCamera && <Notice tone="error">{problem.message}</Notice>}
      {(noCamera || !scanning) && (
        <Form onSubmit={() => void bind(pasted)} submit={words.use} busy={busy} busyLabel={words.binding}>
          <TextField
            label={words.pasteLabel}
            hint={words.pasteHint}
            error={problem}
            value={pasted}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setPasted(event.target.value);
              setProblem(undefined);
            }}
          />
        </Form>
      )}
    </Section>
  );
}

function Rename({ groupId, station, onDone }: { readonly groupId: string; readonly station: Station; readonly onDone: (said: Said) => Promise<void> }) {
  const words = t.stations.rename;
  const [name, setName] = useState<string>(station.name);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next = name.trim();
    if (next === '') {
      setProblem(fieldProblem(t.stations.nameNeeded));
      return;
    }
    setBusy(true);
    const answer = await send(groupId, ORGANISATION.renameStation, { stationId: station.stationId, ...placeBody(station), name: next });
    setBusy(false);
    if (answer === 'accepted' || answer === 'nothing') await onDone({ tone: 'info', words: words.done(next) });
    else setProblem(fieldProblem(answer.words));
  };

  return (
    <Section title={words.title} testId="station-rename">
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={words.saving}>
        <TextField
          label={words.label}
          error={problem}
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
            setProblem(undefined);
          }}
        />
      </Form>
    </Section>
  );
}

function CutOff({ groupId, station, onDone }: { readonly groupId: string; readonly station: Station; readonly onDone: (said: Said) => Promise<void> }) {
  const words = t.stations.cutOff;
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const answer = await send(groupId, ORGANISATION.unbindStation, { stationId: station.stationId, ...placeBody(station), reason: reason.trim() });
    setBusy(false);
    if (answer === 'accepted') await onDone({ tone: 'info', words: words.done(station.name) });
    else if (answer === 'nothing') await onDone({ tone: 'info', words: words.nothing });
    else setProblem(fieldProblem(answer.words));
  };

  return (
    <Section title={words.title} lead={words.lead} testId="station-cut-off">
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={words.saving}>
        <TextField
          label={words.reason}
          hint={words.reasonHint}
          error={problem}
          value={reason}
          maxLength={500}
          onChange={(event) => {
            setReason(event.target.value);
            setProblem(undefined);
          }}
        />
      </Form>
    </Section>
  );
}

function AddStation({ groupId, places, onDone }: { readonly groupId: string; readonly places: Places; readonly onDone: (said: Said) => Promise<void> }) {
  const words = t.stations.add;
  const [place, setPlace] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('unattended');
  const [letters, setLetters] = useState('');
  const [problem, setProblem] = useState<{ readonly field: 'place' | 'name' | 'letters' | 'form'; readonly problem: Problem }>();
  const [busy, setBusy] = useState(false);

  const atStock = place.startsWith('stock:');
  const roles = STATION_ROLES.filter((one) => (one === 'stock') === atStock);
  const pickedRole: Role = roles.includes(role) ? role : (roles[0] ?? 'unattended');
  const errorOf = (field: 'place' | 'name' | 'letters') => (problem?.field === field ? problem.problem : undefined);

  const save = async () => {
    const named = name.trim();
    const code = letters.trim().toUpperCase();
    const missing = place === '' ? { field: 'place' as const, words: words.pickPlace } : named === '' ? { field: 'name' as const, words: t.stations.nameNeeded } : STATION_CODE_PATTERN.test(code) ? null : { field: 'letters' as const, words: t.stations.lettersNeeded };
    if (missing !== null) {
      setProblem({ field: missing.field, problem: fieldProblem(missing.words) });
      return;
    }
    const where = atStock ? { stockLocationId: place.slice('stock:'.length) } : { outletId: place.slice('outlet:'.length) };
    setBusy(true);
    const answer = await send(groupId, ORGANISATION.setStation, { stationId: stationIdFor(named), ...where, name: named, role: pickedRole, stationCode: code });
    setBusy(false);
    if (answer === 'accepted' || answer === 'nothing') {
      setName('');
      setLetters('');
      setProblem(undefined);
      await onDone({ tone: 'info', words: words.added(named) });
      return;
    }
    setProblem({ field: 'form', problem: fieldProblem(answer.words) });
  };

  return (
    <Section title={words.title} lead={words.lead} testId="station-add">
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={words.saving} failure={problem?.field === 'form' ? problem.problem.message : undefined}>
        <SelectField
          label={words.place}
          error={errorOf('place')}
          value={place}
          onChange={(event) => {
            setPlace(event.target.value);
            setProblem(undefined);
          }}
        >
          <option value="">{words.pickPlace}</option>
          {places.outlets.map((outlet) => (
            <option key={outlet.outletId} value={`outlet:${outlet.outletId}`}>
              {outlet.name}
            </option>
          ))}
          {places.stockLocations.map((stock) => (
            <option key={stock.stockLocationId} value={`stock:${stock.stockLocationId}`}>
              {t.stations.stockAt(stock.name)}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.name}
          error={errorOf('name')}
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
            setProblem(undefined);
          }}
        />
        <SelectField
          label={words.kind}
          value={pickedRole}
          onChange={(event) => {
            setRole(event.target.value as Role);
          }}
        >
          {roles.map((one) => (
            <option key={one} value={one}>
              {t.stations.roles[one]}
            </option>
          ))}
        </SelectField>
        <TextField
          label={words.letters}
          hint={words.lettersHint}
          error={errorOf('letters')}
          value={letters}
          maxLength={3}
          autoCapitalize="characters"
          onChange={(event) => {
            setLetters(event.target.value.toUpperCase());
            setProblem(undefined);
          }}
        />
      </Form>
    </Section>
  );
}
