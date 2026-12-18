import { useEffect, useState } from 'react';
import { Button, ChoiceField, DetailFacts, DetailSection, Form, Notice, Row, Section, Text, TextField, fieldProblem, rowsOf, type MarketFormat, type Problem } from '@makan/command-center/kit';
import { LOCATION_CHECKS, STARTING_LOCATION_CHECK, WITHIN_METRES } from '../domain/values.ts';
import { issue, wms, type WmsRow } from './stock.ts';
import { t } from './strings.ts';

type LocationCheck = (typeof LOCATION_CHECKS)[number];
type MapPoint = NonNullable<WmsRow<'stock-locations'>['mapPoint']>;

const PAGE = 500;
const WHOLE = /^\d+$/;

/** The group's stock phone location check as it stands: the owner's setting, or flag at 300 m until one is set. */
export async function readLocationCheck(groupId: string): Promise<{ readonly whenAway: LocationCheck; readonly withinMetres: number }> {
  const set = rowsOf(await wms.show(groupId, 'stock-station-location-check'))[0];
  return set === undefined ? STARTING_LOCATION_CHECK : { whenAway: set.whenAway, withinMetres: set.withinMetres };
}

async function awayCount(groupId: string, stockLocationId: string): Promise<number> {
  let away = 0;
  let after: string | undefined;
  for (;;) {
    const page = rowsOf(await wms.show(groupId, 'gps-readings', { stockLocationId, limit: PAGE, after }));
    away += page.filter((reading) => reading.away).length;
    if (page.length < PAGE) return away;
    after = page.at(-1)?.movementId;
  }
}

function hereNow(): Promise<MapPoint | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      },
      () => {
        resolve(null);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  });
}

const pointText = (point: MapPoint) => `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;

/** The stock locations page's location check: the owner picks flag or refuse and the distance (J02); anyone else reads it. */
export function LocationCheckSection({ groupId, check, mayChange, format, onSaved }: { readonly groupId: string; readonly check: { readonly whenAway: LocationCheck; readonly withinMetres: number }; readonly mayChange: boolean; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.locationCheck;
  const [picked, setPicked] = useState<LocationCheck>(check.whenAway);
  const [distance, setDistance] = useState(String(check.withinMetres));
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const options = LOCATION_CHECKS.map((value) => ({ value, label: words.checks[value] }));
  const range = words.distanceHint(format.count(WITHIN_METRES.least), format.count(WITHIN_METRES.most));

  if (!mayChange)
    return (
      <Section>
        <Text tone="strong">{words.title}</Text>
        <DetailFacts items={[{ label: words.title, value: words.checks[check.whenAway] }, { label: words.distance, value: format.count(check.withinMetres) }]} />
      </Section>
    );

  const save = async () => {
    const metres = WHOLE.test(distance.trim()) ? Number(distance.trim()) : Number.NaN;
    if (!(metres >= WITHIN_METRES.least && metres <= WITHIN_METRES.most)) {
      setProblem(fieldProblem(range));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-stock-station-location-check', { whenAway: picked, withinMetres: metres });
    setBusy(false);
    if (issued.kind === 'done') onSaved(words.saved);
    else setFailure(issued.words);
  };

  return (
    <Section>
      <Form label={words.title} onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
        <Text tone="muted" pretty>
          {words.lead}
        </Text>
        <ChoiceField legend={words.title} hint={words.checkHint} look="list" options={options} value={picked} onValue={setPicked} />
        <TextField
          label={words.distance}
          hint={range}
          width="short"
          inputMode="numeric"
          autoComplete="off"
          value={distance}
          error={problem}
          onChange={(event) => {
            setDistance(event.target.value);
          }}
        />
      </Form>
    </Section>
  );
}

/** A stock location sheet's place on the map, set from where the manager stands, and how many stock phone records were made away from it. */
export function MapPointSection({ groupId, location, mayChange, format, onSaved }: { readonly groupId: string; readonly location: WmsRow<'stock-locations'>; readonly mayChange: boolean; readonly format: MarketFormat; readonly onSaved: (text: string) => void }) {
  const words = t.locationCheck;
  const [away, setAway] = useState<number | null>(null);
  const [busy, setBusy] = useState<'here' | 'clear' | null>(null);
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    let live = true;
    awayCount(groupId, location.stockLocationId).then(
      (count) => {
        if (live) setAway(count);
      },
      () => {
        if (live) setAway(null);
      },
    );
    return () => {
      live = false;
    };
  }, [groupId, location.stockLocationId]);

  const setPoint = async (mapPoint: MapPoint | null, which: 'here' | 'clear') => {
    setBusy(which);
    setFailure(undefined);
    const issued = await issue(groupId, 'set-stock-location-map-point', { stockLocationId: location.stockLocationId, mapPoint });
    setBusy(null);
    if (issued.kind === 'done') onSaved(mapPoint === null ? words.cleared(location.name) : words.set(location.name));
    else setFailure(issued.words);
  };

  const useHere = async () => {
    setBusy('here');
    setFailure(undefined);
    const here = await hereNow();
    if (here === null) {
      setBusy(null);
      setFailure(words.noReading);
      return;
    }
    await setPoint(here, 'here');
  };

  return (
    <DetailSection title={words.mapPoint}>
      <DetailFacts
        items={[
          { label: words.mapPoint, value: location.mapPoint === null ? words.notOnMap : pointText(location.mapPoint) },
          ...(away === null ? [] : [{ label: words.away, value: format.count(away) }]),
        ]}
      />
      {mayChange && location.endedAt === null && (
        <>
          <Text tone="muted" pretty>
            {words.useHereHint}
          </Text>
          {failure !== undefined && <Notice tone="error">{failure}</Notice>}
          <Row>
            <Button type="button" variant="secondary" busy={busy === 'here'} busyLabel={words.reading} disabled={busy === 'clear'} onClick={() => void useHere()}>
              {words.useHere}
            </Button>
            {location.mapPoint !== null && (
              <Button type="button" variant="secondary" busy={busy === 'clear'} busyLabel={t.common.saving} disabled={busy === 'here'} onClick={() => void setPoint(null, 'clear')}>
                {words.clear}
              </Button>
            )}
          </Row>
        </>
      )}
    </DetailSection>
  );
}
