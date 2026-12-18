import { useEffect, useState } from 'react';
import { Checkbox, Form, Notice, Row, Screen, Section, SelectField, Table, TextField, Unanswered, canIssue, command, currentStaff, fieldProblem, marketFormat, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type PageProps, type Problem, type SignedIn } from '@makan/command-center/kit';
import { marketAt } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { DEFAULT_STATION_IDLE_TIMES, DEFAULT_MINIMUM_GRAMS, DEFAULT_ORDERS_WITHOUT_A_BOWL, STATION_IDLE_TIME_BOUNDS, MINIMUM_WEIGHTS, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('bill-and-receipt');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

interface OutletSetting {
  readonly outletId: string;
  readonly name: string;
  readonly format: MarketFormat;
  readonly allowed: boolean;
  readonly minimum: number;
  readonly askAfterSeconds: number;
  readonly countdownSeconds: number;
}

async function outletSettings(groupId: string): Promise<readonly OutletSetting[] | null> {
  const [outlets, market, withoutABowl, minimums, idleTimes] = await Promise.all([
    organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }),
    organisation.show(groupId, ORGANISATION.market).then(rowsOf),
    reads.show(groupId, 'orders-without-a-bowl', { limit: 500 }),
    reads.show(groupId, 'minimum-weights', { limit: 500 }),
    reads.show(groupId, 'station-idle-times', { limit: 500 }),
  ]);
  if (outlets.outcome !== 'rows' || withoutABowl.outcome !== 'rows' || minimums.outcome !== 'rows' || idleTimes.outcome !== 'rows') return null;
  const allowedAt = new Map(withoutABowl.rows.map((row) => [row.outletId, row.allowed]));
  const minimumAt = new Map(minimums.rows.map((row) => [row.outletId, row.grams]));
  const idleAt = new Map(idleTimes.rows.map((row) => [row.outletId, row]));
  return outlets.rows.map((outlet) => ({
    outletId: outlet.outletId,
    name: outlet.name,
    format: marketFormat(marketAt(outlet, market[0]?.market)),
    allowed: allowedAt.get(outlet.outletId) ?? DEFAULT_ORDERS_WITHOUT_A_BOWL,
    minimum: minimumAt.get(outlet.outletId) ?? DEFAULT_MINIMUM_GRAMS,
    askAfterSeconds: idleAt.get(outlet.outletId)?.askAfterSeconds ?? DEFAULT_STATION_IDLE_TIMES.askAfterSeconds,
    countdownSeconds: idleAt.get(outlet.outletId)?.countdownSeconds ?? DEFAULT_STATION_IDLE_TIMES.countdownSeconds,
  }));
}

function minimumOf(typed: string): number | null {
  const grams = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : Number.NaN;
  return Number.isInteger(grams) && grams >= MINIMUM_WEIGHTS.least && grams <= MINIMUM_WEIGHTS.most ? grams : null;
}

function secondsOf(typed: string, range: { readonly least: number; readonly most: number }): number | null {
  const seconds = /^\d+$/.test(typed.trim()) ? Number(typed.trim()) : Number.NaN;
  return Number.isInteger(seconds) && seconds >= range.least && seconds <= range.most ? seconds : null;
}

/**
 * `/orders/settings` (routes.orderSettings): each outlet's order settings,
 * whether its kiosks take an order of only drinks and snacks (`set orders
 * without a bowl`), the lightest bowl it takes (`set minimum weight`) and how
 * long its kiosks wait before they ask a diner to continue (`set station
 * idle times`). Each is a
 * control only for who may issue its command, else a figure in the outlet's
 * row. An outlet manager sees their own outlets only.
 */
export default function OrderSettingsPage({ groupId }: PageProps<typeof routes.orderSettings>) {
  const words = t.orders;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [outlets, setOutlets] = useState<readonly OutletSetting[] | null>();
  const [outletId, setOutletId] = useState('');
  const [allowed, setAllowed] = useState(DEFAULT_ORDERS_WITHOUT_A_BOWL);
  const [minimum, setMinimum] = useState(String(DEFAULT_MINIMUM_GRAMS));
  const [minimumProblem, setMinimumProblem] = useState<Problem>();
  const [askAfter, setAskAfter] = useState(String(DEFAULT_STATION_IDLE_TIMES.askAfterSeconds));
  const [askAfterProblem, setAskAfterProblem] = useState<Problem>();
  const [countdown, setCountdown] = useState(String(DEFAULT_STATION_IDLE_TIMES.countdownSeconds));
  const [countdownProblem, setCountdownProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const show = (row: OutletSetting) => {
    setOutletId(row.outletId);
    setAllowed(row.allowed);
    setMinimum(String(row.minimum));
    setMinimumProblem(undefined);
    setAskAfter(String(row.askAfterSeconds));
    setAskAfterProblem(undefined);
    setCountdown(String(row.countdownSeconds));
    setCountdownProblem(undefined);
  };

  const load = (keep?: string) =>
    outletSettings(groupId).then(
      (rows) => {
        setOutlets(rows);
        const kept = rows?.find((row) => row.outletId === keep);
        const first = rows?.[0];
        if (kept === undefined && first !== undefined) show(first);
      },
      () => {
        setOutlets(null);
      },
    );

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  const current = outlets?.find((row) => row.outletId === outletId);
  const count = (current ?? outlets?.[0])?.format.count ?? String;
  const range = [count(MINIMUM_WEIGHTS.least), count(MINIMUM_WEIGHTS.most)] as const;
  const setsMinimum = canIssue(staff, 'bill-and-receipt', 'set-minimum-weight');
  const setsIdleTimes = canIssue(staff, 'bill-and-receipt', 'set-station-idle-times');
  const secondsRange = (range: { readonly least: number; readonly most: number }) => [count(range.least), count(range.most)] as const;

  const sayRefused = (refusal: string) => (refusal === 'unknown outlet' ? words.unknownOutlet : refusal === 'outside your outlets' ? words.outsideOutlets : words.failed);

  const submit = async () => {
    if (current === undefined) return;
    const grams = setsMinimum ? minimumOf(minimum) : current.minimum;
    const askAfterSeconds = setsIdleTimes ? secondsOf(askAfter, STATION_IDLE_TIME_BOUNDS.askAfterSeconds) : current.askAfterSeconds;
    const countdownSeconds = setsIdleTimes ? secondsOf(countdown, STATION_IDLE_TIME_BOUNDS.countdownSeconds) : current.countdownSeconds;
    if (grams === null) setMinimumProblem(fieldProblem(words.minimumRange(...range)));
    if (askAfterSeconds === null) setAskAfterProblem(fieldProblem(words.secondsRange(...secondsRange(STATION_IDLE_TIME_BOUNDS.askAfterSeconds))));
    if (countdownSeconds === null) setCountdownProblem(fieldProblem(words.secondsRange(...secondsRange(STATION_IDLE_TIME_BOUNDS.countdownSeconds))));
    if (grams === null || askAfterSeconds === null || countdownSeconds === null) return;
    const idleChanged = askAfterSeconds !== current.askAfterSeconds || countdownSeconds !== current.countdownSeconds;
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    let done = 0;
    const changes = [
      ...(!setsMinimum || grams === current.minimum ? [] : [['set-minimum-weight', { outletId, grams }] as const]),
      ...(allowed === current.allowed ? [] : [['set-orders-without-a-bowl', { outletId, allowed }] as const]),
      ...(!setsIdleTimes || !idleChanged ? [] : [['set-station-idle-times', { outletId, askAfterSeconds, countdownSeconds }] as const]),
    ];
    let why: string | undefined;
    try {
      for (const [name, body] of changes) {
        const outcome = await command(groupId, 'bill-and-receipt', name, body, newCommandId());
        if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
          toSignIn();
          return;
        }
        if (outcome.outcome === 'accepted') done += 1;
        else why ??= outcome.outcome === 'refused' ? sayRefused(outcome.refusal) : words.failed;
      }
      if (why === undefined) setSaved(true);
      else setFailure(done > 0 ? words.othersSaved(why) : why);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      if (done > 0) await load(outletId);
      setBusy(false);
    }
  };

  const pick = (id: string) => {
    setSaved(false);
    setFailure(undefined);
    const row = outlets?.find((outlet) => outlet.outletId === id);
    if (row !== undefined) show(row);
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {outlets === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {outlets !== undefined && outlets !== null && outlets.length > 0 && (
        <>
          <Table
            rows={outlets}
            keyOf={(row) => row.outletId}
            rowTestId="order-setting"
            columns={[
              { label: words.columns.outlet, cell: (row) => ({ text: row.name }) },
              { label: words.columns.minimum, cell: (row) => ({ text: words.grams(row.format.count(row.minimum)), tone: 'figures' }) },
              { label: words.columns.withoutABowl, cell: (row) => ({ text: row.allowed ? words.allowed : words.notAllowed }) },
              { label: words.columns.idle, cell: (row) => ({ text: words.idleTimes(row.format.count(row.askAfterSeconds), row.format.count(row.countdownSeconds)), tone: 'figures' }) },
            ]}
          />
          <Section title={words.change} lead={words.changeLead}>
            {saved && <Notice tone="info">{words.saved}</Notice>}
            <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
              <Row fill>
                <SelectField
                  label={words.outlet}
                  value={outletId}
                  onChange={(event) => {
                    pick(event.target.value);
                  }}
                >
                  {outlets.map((outlet) => (
                    <option key={outlet.outletId} value={outlet.outletId}>
                      {outlet.name}
                    </option>
                  ))}
                </SelectField>
              </Row>
              {setsMinimum && (
                <TextField
                  label={words.minimum}
                  hint={words.minimumHint(...range)}
                  width="short"
                  inputMode="numeric"
                  value={minimum}
                  error={minimumProblem}
                  onChange={(event) => {
                    setMinimum(event.target.value);
                    setMinimumProblem(undefined);
                    setSaved(false);
                  }}
                />
              )}
              {setsIdleTimes && (
                <Row>
                  <TextField
                    label={words.askAfter}
                    hint={words.askAfterHint(...secondsRange(STATION_IDLE_TIME_BOUNDS.askAfterSeconds))}
                    width="short"
                    inputMode="numeric"
                    value={askAfter}
                    error={askAfterProblem}
                    onChange={(event) => {
                      setAskAfter(event.target.value);
                      setAskAfterProblem(undefined);
                      setSaved(false);
                    }}
                  />
                  <TextField
                    label={words.countdown}
                    hint={words.countdownHint(...secondsRange(STATION_IDLE_TIME_BOUNDS.countdownSeconds))}
                    width="short"
                    inputMode="numeric"
                    value={countdown}
                    error={countdownProblem}
                    onChange={(event) => {
                      setCountdown(event.target.value);
                      setCountdownProblem(undefined);
                      setSaved(false);
                    }}
                  />
                </Row>
              )}
              <Checkbox
                label={words.allow}
                hint={words.allowHint}
                checked={allowed}
                onChange={(event) => {
                  setAllowed(event.target.checked);
                  setSaved(false);
                }}
              />
            </Form>
          </Section>
        </>
      )}
    </Screen>
  );
}
