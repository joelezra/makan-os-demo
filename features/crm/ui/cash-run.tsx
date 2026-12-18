import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Facts, FieldGroup, FileLines, Form, Kpi, KpiRow, Notice, Row, Section, SelectField, Text, TextField, Unanswered, Unbroken, askBeforeLeaving, usePhone, command, fieldProblem, newCommandId, sayNoAnswer, toSignIn, type MarketFormat, type Problem } from '@makan/command-center/kit';
import type { CampaignRow, OrderType, PrintRunRow } from '../domain/index.ts';
import { CASH_CARD_QR_PREFIX, CASH_CARD_SHEET_HEADER, MAX_PRINT_RUN_CARDS, ORDER_TYPES, cashCardSheet, readCashCardSheet, type CashCardLine } from '../domain/values.ts';
import { cardFilesName, saveCardFiles } from './card-files.ts';
import { t } from './strings.ts';
import { summaryOf } from './vouchers.tsx';

/**
 * Making a print run of cash voucher cards, on a campaign's cards view: the
 * form, then the file of its codes, given once: a ZIP of a QR picture per
 * card and codes.csv, made here in the browser. The cloud makes the codes and
 * answers them in the one answer that made the run; this page holds them only
 * until the file is saved, shows none of them, and keeps them nowhere. When
 * that answer never arrived (the page asked again and was answered without
 * codes), the codes are gone: the page says so and voids the cards.
 */

/** As the print cards command takes it: capitals, digits and dashes, starting with a capital or a digit. */
const SERIAL_PREFIX = /^[A-Z0-9][A-Z0-9-]{0,15}$/;

const wholeOf = (typed: string): number | null => (/^\d+$/.test(typed.trim()) ? Number(typed.trim()) : null);

const serialOf = (prefix: string, digits: number, serial: number) => `${prefix}${String(serial).padStart(digits, '0')}`;

/** A run just made: what its file needs, and its cards with their codes while the page still holds them (null when the codes never reached it). */
interface Made {
  readonly printRunId: string;
  readonly prefix: string;
  readonly digits: number;
  readonly first: number;
  readonly count: number;
  readonly lastDay: string;
  readonly orderTypes: readonly OrderType[];
  readonly cards: readonly CashCardLine[] | null;
}

type Problems = Partial<Record<'voucher' | 'count' | 'prefix' | 'digits' | 'first' | 'firstDay' | 'lastDay' | 'orderTypes', Problem>>;

export function CashRun({ groupId, format, campaign, runs, mayVoid, onDone }: { readonly groupId: string; readonly format: MarketFormat; readonly campaign: CampaignRow; readonly runs: readonly PrintRunRow[]; readonly mayVoid: boolean; /** Back to the runs, read again when one was made. */ readonly onDone: (made: boolean) => void }) {
  const [made, setMade] = useState<Made | null>(null);
  if (made === null) return <CashRunForm groupId={groupId} format={format} campaign={campaign} runs={runs} onMade={setMade} onCancel={() => { onDone(false); }} />;
  if (made.cards === null) return <CashRunLost groupId={groupId} format={format} made={made} mayVoid={mayVoid} onDone={() => { onDone(true); }} />;
  return <CashRunExport format={format} made={made} cards={made.cards} onDone={() => { onDone(true); }} />;
}

function CashRunForm({ groupId, format, campaign, runs, onMade, onCancel }: { readonly groupId: string; readonly format: MarketFormat; readonly campaign: CampaignRow; readonly runs: readonly PrintRunRow[]; readonly onMade: (made: Made) => void; readonly onCancel: () => void }) {
  // A cash voucher card is worth a fixed amount: only such vouchers can go on one.
  const fixed = campaign.offers.flatMap((offer) => (offer.terms.benefit.kind === 'amount off' ? [{ offerId: offer.offer.offerId, name: offer.name, sen: offer.terms.benefit.sen, summary: summaryOf(offer.terms, format) }] : []));
  const [offerId, setOfferId] = useState(fixed[0]?.offerId ?? '');
  const [count, setCount] = useState('');
  const [prefix, setPrefix] = useState('');
  const [digits, setDigits] = useState('4');
  const [first, setFirst] = useState('1');
  const [firstDay, setFirstDay] = useState('');
  const [lastDay, setLastDay] = useState('');
  /** The order types ticked: none at the start, so the manager says which, and a run names at least one. */
  const [ticked, setTicked] = useState<ReadonlySet<OrderType>>(new Set());
  const orderTypes = ORDER_TYPES.filter((type) => ticked.has(type));
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  /**
   * A press not yet answered: its command id with the body it was sent with. Pressing again sends that body as it was, so the cloud
   * answers the run it made, not the form as changed since, and never makes a second one.
   */
  const [pending, setPending] = useState<{ readonly id: string; readonly body: object } | null>(null);
  const phone = usePhone();
  const words = t.printRuns.cash;

  const offer = fixed.find((o) => o.offerId === offerId);
  const cards = wholeOf(count);
  const width = wholeOf(digits);
  const from = wholeOf(first);
  const today = format.today();
  const starts = firstDay === '' ? today : firstDay;
  const serials = cards !== null && cards > 0 && width !== null && width >= 1 && width <= 8 && from !== null && SERIAL_PREFIX.test(prefix) ? ([serialOf(prefix, width, from), serialOf(prefix, width, from + cards - 1)] as const) : null;

  // No run starts on a phone, whose file may be lost or synced away. A run already sent has started: its form stays until it is answered.
  if (phone && !busy && pending === null)
    return (
      <Section title={words.title}>
        <Notice tone="info">{words.phone}</Notice>
        <Row>
          <Button variant="secondary" onClick={onCancel}>
            {words.cancel}
          </Button>
        </Row>
      </Section>
    );

  if (fixed.length === 0)
    return (
      <Section title={words.title}>
        <Notice tone="warning">{words.noFixed}</Notice>
        <Row>
          <Button variant="secondary" onClick={onCancel}>
            {words.cancel}
          </Button>
        </Row>
      </Section>
    );

  const submit = async () => {
    setFailure(undefined);
    const found: Problems = {};
    if (offer === undefined) found.voucher = fieldProblem(words.invalid.voucher);
    if (cards === null || cards < 1) found.count = fieldProblem(words.invalid.count);
    else if (cards > MAX_PRINT_RUN_CARDS) found.count = fieldProblem(t.eventQr.invalid.tooMany(MAX_PRINT_RUN_CARDS, format.count));
    if (!SERIAL_PREFIX.test(prefix)) found.prefix = fieldProblem(t.eventQr.invalid.prefix);
    if (from === null) found.first = fieldProblem(t.eventQr.invalid.first);
    if (width === null || width < 1 || width > 8) found.digits = fieldProblem(t.eventQr.invalid.digits);
    else if (from !== null && cards !== null && from + cards - 1 >= 10 ** width) found.digits = fieldProblem(t.eventQr.invalid.moreDigits);
    if (found.first === undefined && found.digits === undefined && found.prefix === undefined && found.count === undefined && from !== null && cards !== null && width !== null) {
      // Two cards with one serial cannot be told apart when one is lost: serials a run of this campaign holds are not printed again.
      const making = new Set(Array.from({ length: cards }, (_, at) => serialOf(prefix, width, from + at)));
      const taken = runs.find((run) => run.ranges.some((range) => Array.from({ length: range.to - range.from + 1 }, (_, at) => serialOf(run.prefix, run.digits, range.from + at)).some((serial) => making.has(serial))));
      const holds = taken?.ranges;
      if (taken !== undefined && holds !== undefined) found.first = fieldProblem(words.invalid.taken(serialOf(taken.prefix, taken.digits, holds[0]?.from ?? 0), serialOf(taken.prefix, taken.digits, holds.at(-1)?.to ?? 0)));
    }
    if (firstDay !== '' && firstDay < today) found.firstDay = fieldProblem(words.invalid.dayPassed);
    if (lastDay === '') found.lastDay = fieldProblem(words.invalid.lastDay);
    else if (lastDay < today) found.lastDay = fieldProblem(words.invalid.dayPassed);
    else if (lastDay < starts) found.lastDay = fieldProblem(words.invalid.lastBeforeFirst);
    if (orderTypes.length === 0) found.orderTypes = fieldProblem(words.invalid.orderTypes);
    setProblems(found);
    if (Object.keys(found).length > 0 || offer === undefined || cards === null || width === null || from === null) return;

    const sent = pending ?? { id: newCommandId(), body: { campaignId: campaign.campaignId, prefix, digits: width, first: from, ranges: [{ count: cards, offerId: offer.offerId }], kind: 'cash voucher card', ...(firstDay !== '' && { firstDay }), lastDay, orderTypes } };
    setPending(sent);
    setBusy(true);
    try {
      const outcome = await command(groupId, 'crm', 'print-cards', sent.body, sent.id);
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      setPending(null);
      if (outcome.outcome === 'refused') {
        if (outcome.refusal === 'last day passed') setProblems({ lastDay: fieldProblem(words.invalid.dayPassed) });
        else if (outcome.refusal === 'last day before first day') setProblems({ lastDay: fieldProblem(words.invalid.lastBeforeFirst) });
        else if (outcome.refusal === 'not a fixed amount') setProblems({ voucher: fieldProblem(words.invalid.voucher) });
        else if (outcome.refusal === 'campaign ended') setFailure(words.ended);
        else setFailure(words.failed);
        return;
      }
      if (outcome.outcome !== 'accepted') {
        setFailure(words.failed);
        return;
      }
      const run = outcome.events.find((event) => event.kind === 'cards printed')?.payload as { readonly printRunId: string; readonly prefix: string; readonly digits: number; readonly ranges: readonly { readonly from: number; readonly to: number }[]; readonly lastDay: string; readonly orderTypes: readonly OrderType[] } | undefined;
      const firstRange = run?.ranges[0];
      const lastRange = run?.ranges.at(-1);
      if (run === undefined || firstRange === undefined || lastRange === undefined) {
        setFailure(words.failed);
        return;
      }
      // The codes come in the first answer only. Asked again (a dropped connection), the cloud answers the run and no codes.
      const codes = outcome.minted;
      const about = { printRunId: run.printRunId, prefix: run.prefix, digits: run.digits, first: firstRange.from, count: lastRange.to - firstRange.from + 1, lastDay: run.lastDay, orderTypes: run.orderTypes };
      // The codes are read as a codes file is, so the file given here is one the run's page takes back. Codes that do not read are codes nobody holds.
      const read = codes?.length === about.count ? readCashCardSheet(cashCardSheet(about, codes), { ...about, cards: Array.from({ length: about.count }, (_, at) => ({ serial: about.first + at, voided: false })) }) : null;
      onMade({ ...about, cards: read?.ok === true ? read.cards : null });
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={words.title} lead={words.lead}>
      <Form
        onSubmit={() => void submit()}
        submit={words.submit(cards !== null && cards > 0 ? cards : null, format.count)}
        busy={busy}
        busyLabel={words.submitting}
        failure={failure}
        also={
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {words.cancel}
          </Button>
        }
      >
        <Row fill>
          <SelectField
            label={words.voucher}
            error={problems.voucher}
            value={offerId}
            onChange={(event) => {
              setOfferId(event.target.value);
            }}
          >
            {fixed.map((o) => (
              <option key={o.offerId} value={o.offerId}>
                {o.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label={words.count}
            error={problems.count}
            inputMode="numeric"
            autoComplete="off"
            value={count}
            onChange={(event) => {
              setCount(event.target.value);
            }}
          />
        </Row>
        <Row fill>
          <TextField
            label={t.eventQr.prefix}
            error={problems.prefix}
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={16}
            value={prefix}
            onChange={(event) => {
              setPrefix(event.target.value.toUpperCase());
            }}
          />
          <TextField
            label={t.eventQr.digits}
            error={problems.digits}
            inputMode="numeric"
            autoComplete="off"
            value={digits}
            onChange={(event) => {
              setDigits(event.target.value);
            }}
          />
          <TextField
            label={t.eventQr.firstSerial}
            error={problems.first}
            inputMode="numeric"
            autoComplete="off"
            value={first}
            onChange={(event) => {
              setFirst(event.target.value);
            }}
          />
        </Row>
        <Text tone="muted">{words.prefixHint}</Text>
        <Row fill>
          <TextField
            label={words.firstDay}
            optionalLabel={t.eventQr.optional}
            hint={words.firstDayHint}
            error={problems.firstDay}
            type="date"
            min={today}
            value={firstDay}
            onChange={(event) => {
              setFirstDay(event.target.value);
            }}
          />
          <TextField
            label={words.lastDay}
            hint={words.lastDayHint}
            error={problems.lastDay}
            type="date"
            min={starts}
            value={lastDay}
            onChange={(event) => {
              setLastDay(event.target.value);
            }}
          />
        </Row>
        <FieldGroup legend={words.orderTypes} hint={words.orderTypesHint} error={problems.orderTypes}>
          {() =>
            ORDER_TYPES.map((type) => (
              <Checkbox
                key={type}
                label={words.orderType[type]}
                checked={ticked.has(type)}
                onChange={(event) => {
                  setTicked(new Set(ORDER_TYPES.filter((other) => (other === type ? event.target.checked : ticked.has(other)))));
                }}
              />
            ))
          }
        </FieldGroup>
        <Section title={words.check} look="plain" testId="cash-run-check">
          <KpiRow>
            <Kpi label={words.stat.cards} value={cards !== null && cards > 0 ? format.count(cards) : words.stat.none} note={serials === null ? '' : <Unbroken keep={serials}>{t.printRuns.serials(serials[0], serials[1])}</Unbroken>} />
            <Kpi label={words.stat.each} value={offer === undefined ? words.stat.none : format.money(offer.sen)} note={offer?.summary ?? ''} />
            <Kpi label={words.stat.total} value={offer === undefined || cards === null || cards < 1 ? words.stat.none : format.money(offer.sen * cards)} />
          </KpiRow>
          <Facts
            items={[
              { label: words.stat.first, value: format.day(starts) },
              { label: words.stat.last, value: lastDay === '' ? words.stat.none : format.day(lastDay) },
              { label: words.stat.where, value: orderTypes.length === 0 ? words.stat.none : words.where(orderTypes) },
            ]}
          />
          <Notice tone="warning">
            <strong>{words.onceLead}</strong> {words.once}
          </Notice>
        </Section>
      </Form>
    </Section>
  );
}

/** The file of a run just made: saved here or never. Leaving waits until the manager says the file is saved. */
function CashRunExport({ format, made, cards, onDone }: { readonly format: MarketFormat; readonly made: Made; readonly cards: readonly CashCardLine[]; readonly onDone: () => void }) {
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);
  const words = t.printRuns.cash.given;
  const file = cardFilesName(made.prefix);
  const first = serialOf(made.prefix, made.digits, made.first);
  const last = serialOf(made.prefix, made.digits, made.first + made.count - 1);

  // Leaving loses the codes: the app (a menu link, the back button) and the browser (closing or reloading the tab) ask first, until the file is said to be saved.
  useEffect(() => {
    if (saved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    addEventListener('beforeunload', ask);
    const release = askBeforeLeaving(words.leaveAsk);
    return () => {
      removeEventListener('beforeunload', ask);
      release();
    };
  }, [saved, words.leaveAsk]);

  const download = async () => {
    setFailure(undefined);
    setBusy(true);
    try {
      await saveCardFiles(made, cards);
      setDownloaded(true);
    } catch {
      setFailure(words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={words.title} lead={words.lead} testId="cash-run-export">
      <Text>
        <Unbroken keep={[first, last]}>{words.about(format.count(made.count), t.printRuns.serials(first, last), format.day(made.lastDay), t.printRuns.cash.where(made.orderTypes))}</Unbroken>
      </Text>
      <Row>
        <Button busy={busy} busyLabel={words.making} onClick={() => void download()}>
          {words.download(file)}
        </Button>
      </Row>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      <Text tone="muted">{words.lines(format.count(made.count))}</Text>
      {/* A line of the file as it reads, with its code left out: the page shows no code. */}
      <Text tone="muted">{words.sample}</Text>
      <FileLines label={words.sample} lines={[CASH_CARD_SHEET_HEADER, `${first},${CASH_CARD_QR_PREFIX}${'X'.repeat(10)},${made.lastDay}`]} testId="cash-run-sample" />
      <Text tone="muted">{words.notLink}</Text>
      <Checkbox
        label={words.saved}
        checked={saved}
        disabled={!downloaded}
        onChange={(event) => {
          setSaved(event.target.checked);
        }}
      />
      <Row>
        <Button variant="secondary" disabled={!saved} onClick={onDone}>
          {words.done}
        </Button>
        <Text tone="muted">{words.leave}</Text>
      </Row>
    </Section>
  );
}

/** A run whose codes never reached this page: nobody holds them, so its cards can never be printed. */
function CashRunLost({ groupId, format, made, mayVoid, onDone }: { readonly groupId: string; readonly format: MarketFormat; readonly made: Made; readonly mayVoid: boolean; readonly onDone: () => void }) {
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  const words = t.printRuns.cash.lost;

  const voidAll = async () => {
    setFailure(undefined);
    pending.current ??= newCommandId();
    setBusy(true);
    try {
      const outcome = await command(groupId, 'crm', 'void-cards', { printRunId: made.printRunId, firstSerial: made.first, lastSerial: made.first + made.count - 1 }, pending.current);
      pending.current = null;
      if (outcome.outcome === 'accepted') onDone();
      else if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') toSignIn();
      else setFailure(t.printRuns.voidFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.printRuns.voidFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={words.title} testId="cash-run-lost">
      <Text>
        <Unbroken keep={[serialOf(made.prefix, made.digits, made.first), serialOf(made.prefix, made.digits, made.first + made.count - 1)]}>{t.printRuns.serials(serialOf(made.prefix, made.digits, made.first), serialOf(made.prefix, made.digits, made.first + made.count - 1))}</Unbroken>
      </Text>
      <Text>{words.body}</Text>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      <Row>
        {mayVoid && (
          <Button variant="danger" busy={busy} busyLabel={t.printRuns.voiding} onClick={() => void voidAll()}>
            {words.void(made.count, format.count)}
          </Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={onDone}>
          {mayVoid ? words.later : t.printRuns.cash.given.done}
        </Button>
      </Row>
      {!mayVoid && <Text tone="muted">{words.askManager}</Text>}
    </Section>
  );
}
