import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Columns,
  DEFAULT_STICKER_SIDE,
  Facts,
  Form,
  Loading,
  Notice,
  Row,
  STICKER_SIDES_MM,
  Screen,
  Section,
  SelectField,
  SignedOut,
  Stack,
  Text,
  TextField,
  Toast,
  Unanswered,
  command,
  currentStaff,
  fieldProblem,
  marketFormat,
  newCommandId,
  reader,
  rowsOf,
  saveFile,
  sayNoAnswer,
  sheetLayout,
  stickerPdf,
  stickerZip,
  toSignIn,
  type MarketFormat,
  type PageProps,
  type Problem,
  type SignedIn,
  type Sticker,
  type StickerSide,
} from '@makan/command-center/kit';
import { marketAt, type Market } from '@makan/contracts/client';
import type { OutletRow, feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { MOST_NUMBER, MOST_PER_RUN, liveTokens, lowestFree, rangesOf, tokenQr, type PoolTokens, type TokenKind, type routes } from '../domain/values.ts';
import { sheet, t } from './strings.ts';

/**
 * `/kiosk/buzzers-and-clips` (routes.pool), the Kiosk menu entry: an
 * outlet's buzzers and clips (fnb-pos docs/spec/token-pool-page.md section
 * 4). A manager makes them by how many, each taking the lowest free number,
 * deletes one by its number, and downloads the stickers as an A4 PDF or a ZIP
 * of PNGs, both made here in the browser.
 */

const FEATURE = 'token-pool';
const words = t.pool;
const pool = reader<typeof feature>(FEATURE);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type Tokens = PoolTokens['tokens'];

/** The stickers of `tokens` of `kind`: the QR holds the token's code, the sticker prints its number, its PNG is `<kind>-<number>.png`. */
export function stickersOf(kind: TokenKind, tokens: Tokens): readonly Sticker[] {
  return tokens.map((token) => ({ label: sheet.stickerLabel[kind], big: String(token.number), value: tokenQr(kind, token.code), file: `${kind}-${String(token.number)}` }));
}

/** A whole number typed in a field, or null. */
const whole = (text: string): number | null => (/^\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : null);

const pickedKey = (groupId: string) => `makan.token-pool-outlet.${groupId}`;

/** The outlet picked last in this tab, so a reload stays on it. */
function keptOutlet(groupId: string): string | null {
  try {
    return sessionStorage.getItem(pickedKey(groupId));
  } catch {
    return null;
  }
}

function keepOutlet(groupId: string, outletId: string): void {
  try {
    sessionStorage.setItem(pickedKey(groupId), outletId);
  } catch {
    return;
  }
}

interface Group {
  readonly staff: SignedIn;
  readonly outlets: readonly OutletRow[];
  readonly market: Market | undefined;
}

export default function PoolPage({ groupId }: PageProps<typeof routes.pool>) {
  const [group, setGroup] = useState<Group | null>(null);
  const [pools, setPools] = useState<readonly PoolTokens[] | null>(null);
  const [failed, setFailed] = useState<string>();
  const [outletId, setOutletId] = useState<string | null>(() => keptOutlet(groupId));

  const readPools = useCallback(async () => {
    const rows = rowsOf(await pool.show(groupId, 'token-pool'));
    setPools(rows);
    return rows;
  }, [groupId]);

  const load = useCallback(async () => {
    setFailed(undefined);
    try {
      const [staff, outlets, market] = await Promise.all([currentStaff(), organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf), organisation.show(groupId, ORGANISATION.market).then(rowsOf), readPools()]);
      if (staff === null) throw new SignedOut();
      setGroup({ staff, outlets, market: market[0]?.market });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : words.loadFailed);
    }
  }, [groupId, readPools]);

  useEffect(() => {
    void load();
  }, [load]);

  // A live outlet before a test one, so the pilot's outlet comes first.
  const outlets = [...(group?.outlets ?? [])].sort((a, b) => Number(a.trading !== undefined) - Number(b.trading !== undefined));
  const outlet = outlets.find((row) => row.outletId === outletId) ?? outlets[0];
  const format = marketFormat(marketAt(outlet, group?.market));
  const ready = group !== null && pools !== null;
  // Keyed by the outlet, so a section's forms start again when another outlet is picked.
  const section = (kind: TokenKind) => (outlet === undefined || pools === null ? null : <KindSection key={`${outlet.outletId}:${kind}`} groupId={groupId} kind={kind} outlet={outlet} tokens={liveTokens(pools, outlet.outletId, kind)} format={format} onChanged={readPools} />);

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: group?.staff ?? null, outlet: outlet?.name ?? null }}>
      {failed !== undefined && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void load()}>
              {words.retry}
            </Button>
          }
        >
          {failed}
        </Notice>
      )}
      {failed === undefined && !ready && <Loading label={words.loading} />}
      {ready && outlet === undefined && <Notice tone="info">{words.noOutlets}</Notice>}
      {ready && outlets.length > 1 && outlet !== undefined && (
        <SelectField
          label={words.outlet}
          value={outlet.outletId}
          onChange={(event) => {
            setOutletId(event.target.value);
            keepOutlet(groupId, event.target.value);
          }}
        >
          {outlets.map((row) => (
            <option key={row.outletId} value={row.outletId}>
              {row.trading === undefined ? row.name : words.testOutlet(row.name)}
            </option>
          ))}
        </SelectField>
      )}
      {ready && outlet !== undefined && (
        <Columns>
          {[section('buzzer'), section('clip')]}
        </Columns>
      )}
    </Screen>
  );
}

/** What a command came to: done with its events, refused with the decider's reason and detail, or failed with words to show. */
type Issued =
  | { readonly kind: 'done'; readonly events: readonly { readonly kind: string; readonly payload: unknown }[] }
  | { readonly kind: 'refused'; readonly refusal: string; readonly detail: Readonly<Record<string, unknown>> }
  | { readonly kind: 'failed'; readonly words: string };

/** Issues one of token-pool's commands under `commandId`; a signed-out answer goes to sign-in. */
async function issue(groupId: string, name: 'make-tokens' | 'delete-token' | 'print-stickers', body: object, commandId: string): Promise<Issued> {
  try {
    const outcome = await command(groupId, FEATURE, name, body, commandId);
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
      toSignIn();
      return { kind: 'failed', words: words.failed };
    }
    if (outcome.outcome === 'accepted') return { kind: 'done', events: outcome.events };
    if (outcome.outcome === 'refused') return { kind: 'refused', refusal: outcome.refusal, detail: outcome.detail ?? {} };
    return { kind: 'failed', words: words.failed };
  } catch (error) {
    return { kind: 'failed', words: error instanceof Unanswered ? sayNoAnswer(error) : words.failed };
  }
}

interface KindProps {
  readonly groupId: string;
  readonly kind: TokenKind;
  readonly outlet: OutletRow;
  readonly tokens: Tokens;
  readonly format: MarketFormat;
  /** Reads the pools again, as the cloud holds them now: after a command, and before a delete or a print uses what the page shows. */
  readonly onChanged: () => Promise<readonly PoolTokens[]>;
}

function KindSection(props: KindProps) {
  const { kind, tokens, format } = props;
  const kindWords = words.kinds[kind];
  const [justMade, setJustMade] = useState<readonly number[] | null>(null);
  const [said, setSaid] = useState<{ readonly text: string; readonly at: number } | null>(null);
  const say = (text: string) => {
    setSaid({ text, at: Date.now() });
  };
  const numbers = tokens.map((token) => token.number);
  return (
    <Section title={kindWords.title} testId={`pool-${kind}`}>
      {tokens.length === 0 ? (
        <Text tone="muted" pretty>
          {words.noneYet(kindWords.many, kindWords.one)}
        </Text>
      ) : (
        <Facts
          items={[
            { label: words.made, value: format.count(tokens.length) },
            { label: words.numbers, value: words.ranges(rangesOf(numbers), format.count) },
          ]}
        />
      )}
      <MakeForm
        {...props}
        onMade={async (made) => {
          setJustMade(made);
          say(words.make.done(made.length === 1 ? kindWords.one : kindWords.many, words.listed(rangesOf(made), format.count)));
          await props.onChanged();
        }}
      />
      {tokens.length > 0 && (
        <DeleteForm
          {...props}
          onDeleted={async (number) => {
            setJustMade((made) => made?.filter((each) => each !== number) ?? null);
            say(words.remove.done(kindWords.named(number)));
            await props.onChanged();
          }}
        />
      )}
      {tokens.length > 0 && <PrintPanel {...props} justMade={justMade} />}
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Section>
  );
}

/** A yes or no under a form: the line it asks, and its two buttons. */
function Confirm({ tone, line, yes, yesVariant, busy, busyLabel, cancel, onYes, onCancel, failure }: { readonly tone: 'info' | 'warning'; readonly line: string; readonly yes: string; readonly yesVariant: 'primary' | 'danger'; readonly busy: boolean; readonly busyLabel: string; readonly cancel: string; readonly onYes: () => void; readonly onCancel: () => void; readonly failure: string | undefined }) {
  return (
    <Stack gap="tight">
      <Notice
        tone={tone}
        action={
          <Row>
            <Button variant={yesVariant} busy={busy} busyLabel={busyLabel} onClick={onYes}>
              {yes}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={onCancel}>
              {cancel}
            </Button>
          </Row>
        }
      >
        {line}
      </Notice>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
    </Stack>
  );
}

function MakeForm({ groupId, kind, outlet, tokens, format, onMade }: KindProps & { readonly onMade: (numbers: readonly number[]) => Promise<void> }) {
  const kindWords = words.kinds[kind];
  const [count, setCount] = useState('');
  const [problem, setProblem] = useState<Problem | undefined>();
  const [failure, setFailure] = useState<string | undefined>();
  const [asking, setAsking] = useState<{ readonly count: number; readonly numbers: readonly number[] } | null>(null);
  const [busy, setBusy] = useState(false);
  // One id until the answer: a second press, or a resend after a dropped connection, makes the run once.
  const pending = useRef<string | null>(null);

  const ask = () => {
    setFailure(undefined);
    const n = whole(count);
    if (n === null || n < 1 || n > MOST_PER_RUN) {
      setProblem(fieldProblem(words.make.invalid(MOST_PER_RUN, format.count)));
      return;
    }
    const numbers = lowestFree(
      tokens.map((token) => token.number),
      n,
    );
    if (numbers.length < n) {
      setProblem(fieldProblem(words.make.notEnough(numbers.length, kindWords.many, format.count)));
      return;
    }
    setProblem(undefined);
    pending.current = null;
    setAsking({ count: n, numbers });
  };

  const make = async () => {
    if (asking === null) return;
    pending.current ??= newCommandId();
    setBusy(true);
    const issued = await issue(groupId, 'make-tokens', { outletId: outlet.outletId, kind, count: asking.count }, pending.current);
    if (issued.kind !== 'failed') pending.current = null;
    if (issued.kind === 'done') {
      const made = issued.events.find((event) => event.kind === 'tokens made')?.payload as { readonly tokens: Tokens } | undefined;
      setAsking(null);
      setCount('');
      await onMade((made?.tokens ?? []).map((token) => token.number));
    } else if (issued.kind === 'refused' && issued.refusal === 'not enough numbers') {
      setAsking(null);
      setProblem(fieldProblem(words.make.notEnough(Number(issued.detail['free'] ?? 0), kindWords.many, format.count)));
    } else if (issued.kind === 'refused' && issued.refusal === 'too many at once') {
      setAsking(null);
      setProblem(fieldProblem(words.make.invalid(Number(issued.detail['most'] ?? MOST_PER_RUN), format.count)));
    } else setFailure(issued.kind === 'failed' ? issued.words : words.failed);
    setBusy(false);
  };

  if (asking !== null)
    return (
      <Confirm
        tone="info"
        line={words.make.confirm(asking.numbers.length === 1 ? kindWords.one : kindWords.many, words.listed(rangesOf(asking.numbers), format.count))}
        yes={words.make.yes}
        yesVariant="primary"
        busy={busy}
        busyLabel={words.make.making}
        cancel={words.make.cancel}
        onYes={() => void make()}
        onCancel={() => {
          setAsking(null);
          setFailure(undefined);
        }}
        failure={failure}
      />
    );
  const first = tokens.length === 0;
  return (
    <Form label={words.make.button(kindWords.many)} onSubmit={ask} submit={first ? words.make.button(kindWords.many) : words.make.more} submitVariant={first ? 'primary' : 'secondary'} failure={failure}>
      <TextField
        label={words.make.count}
        width="short"
        inputMode="numeric"
        value={count}
        error={problem}
        onChange={(event) => {
          setCount(event.target.value);
        }}
      />
    </Form>
  );
}

function DeleteForm({ groupId, kind, outlet, tokens, onChanged, onDeleted }: KindProps & { readonly onDeleted: (number: number) => Promise<void> }) {
  const kindWords = words.kinds[kind];
  const [number, setNumber] = useState('');
  const [problem, setProblem] = useState<Problem | undefined>();
  const [failure, setFailure] = useState<string | undefined>();
  // The number asked about and the code the page showed for it: the delete is for that sticker only.
  const [asking, setAsking] = useState<{ readonly number: number; readonly code: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // One id until the answer: a second press, or a resend after a dropped connection, deletes once.
  const pending = useRef<string | null>(null);

  const ask = () => {
    setFailure(undefined);
    const n = whole(number);
    if (n === null || n < 1 || n > MOST_NUMBER) {
      setProblem(fieldProblem(words.remove.invalid));
      return;
    }
    const token = tokens.find((held) => held.number === n);
    if (token === undefined) {
      setProblem(fieldProblem(words.remove.notThere(kindWords.named(n))));
      return;
    }
    setProblem(undefined);
    pending.current = null;
    setAsking({ number: n, code: token.code });
  };

  const stop = (said: Problem) => {
    pending.current = null;
    setAsking(null);
    setProblem(said);
  };

  const remove = async () => {
    if (asking === null) return;
    setBusy(true);
    setFailure(undefined);
    if (pending.current === null) {
      // Another manager may have deleted it, or deleted and made the number again, since this page read the pool.
      let now: readonly PoolTokens[];
      try {
        now = await onChanged();
      } catch (error) {
        setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
        setBusy(false);
        return;
      }
      const held = liveTokens(now, outlet.outletId, kind).find((token) => token.number === asking.number);
      if (held?.code !== asking.code) {
        stop(fieldProblem(held === undefined ? words.remove.notThere(kindWords.named(asking.number)) : words.remove.changed(kindWords.named(asking.number))));
        setBusy(false);
        return;
      }
      pending.current = newCommandId();
    }
    const issued = await issue(groupId, 'delete-token', { outletId: outlet.outletId, kind, number: asking.number }, pending.current);
    if (issued.kind === 'done') {
      pending.current = null;
      setAsking(null);
      setNumber('');
      await onDeleted(asking.number);
    } else if (issued.kind === 'refused' && issued.refusal === 'no such token') stop(fieldProblem(words.remove.notThere(kindWords.named(asking.number))));
    else {
      if (issued.kind === 'refused') pending.current = null;
      setFailure(issued.kind === 'failed' ? issued.words : words.failed);
    }
    setBusy(false);
  };

  if (asking !== null)
    return (
      <Confirm
        tone="warning"
        line={words.remove.confirm(kindWords.named(asking.number))}
        yes={words.remove.yes}
        yesVariant="danger"
        busy={busy}
        busyLabel={words.remove.deleting}
        cancel={words.remove.cancel}
        onYes={() => void remove()}
        onCancel={() => {
          setAsking(null);
          setFailure(undefined);
        }}
        failure={failure}
      />
    );
  return (
    <Form label={`${words.remove.title}: ${kindWords.many}`} onSubmit={ask} submit={words.remove.submit} submitVariant="secondary" failure={failure}>
      <TextField
        label={words.remove.title}
        width="short"
        inputMode="numeric"
        value={number}
        error={problem}
        onChange={(event) => {
          setNumber(event.target.value);
        }}
      />
    </Form>
  );
}

type Which = 'made' | 'all' | 'range';

function drawnOf(events: readonly { readonly kind: string; readonly payload: unknown }[]): Tokens {
  const drawn = events.find((event) => event.kind === 'stickers printed')?.payload as { readonly tokens?: Tokens } | undefined;
  return drawn?.tokens ?? [];
}

function PrintPanel({ groupId, kind, outlet, tokens, format, justMade, onChanged }: KindProps & { readonly justMade: readonly number[] | null }) {
  const [which, setWhich] = useState<Which>(justMade === null ? 'all' : 'made');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [side, setSide] = useState<StickerSide>(DEFAULT_STICKER_SIDE);
  const [busy, setBusy] = useState<'pdf' | 'zip' | null>(null);
  const [failure, setFailure] = useState<string | undefined>();
  useEffect(() => {
    setWhich(justMade === null || justMade.length === 0 ? 'all' : 'made');
  }, [justMade]);

  const range = which === 'range' ? { from: whole(from), to: whole(to) } : null;
  const badRange = range !== null && (range.from === null || range.to === null || range.from < 1 || range.to > MOST_NUMBER || range.from > range.to);
  const pick = (from: Tokens) =>
    from.filter((token) => {
      if (which === 'made') return justMade?.includes(token.number) ?? false;
      if (range === null) return true;
      return !badRange && token.number >= (range.from ?? 0) && token.number <= (range.to ?? 0);
    });
  const picked = pick(tokens);
  const pages = Math.ceil(picked.length / sheetLayout(side).perPage);
  const numbersOf = (some: readonly Sticker[]) => rangesOf(some.map((sticker) => Number(sticker.big)));
  const nameOf = (stickers: readonly Sticker[]) =>
    `${outlet.name}-${sheet.kinds[kind].many}-${numbersOf(stickers)
      .map((run) => (run.from === run.to ? String(run.from) : `${String(run.from)}-${String(run.to)}`))
      .join('_')}-${String(side)}mm`.replace(/[^A-Za-z0-9_-]+/g, '-');

  /** The stickers as the cloud holds the pool now, so a token deleted or made again since the page read it is never printed with an old code. */
  const download = async (as: 'pdf' | 'zip') => {
    setBusy(as);
    setFailure(undefined);
    try {
      const live = pick(liveTokens(await onChanged(), outlet.outletId, kind));
      if (live.length === 0) {
        setFailure(words.print.goneSince);
        return;
      }
      const numbers = rangesOf(live.map((token) => token.number)).map((run) => (run.from === run.to ? String(run.from) : `${String(run.from)}-${String(run.to)}`));
      const printed = await issue(groupId, 'print-stickers', { outletId: outlet.outletId, kind, numbers, sideMm: side, output: as === 'pdf' ? 'sheet' : 'png' }, newCommandId());
      if (printed.kind === 'failed') {
        setFailure(printed.words);
        return;
      }
      if (printed.kind === 'refused') {
        setFailure(words.print.goneSince);
        return;
      }
      const stickers = stickersOf(kind, drawnOf(printed.events));
      if (as === 'pdf')
        saveFile(
          `${nameOf(stickers)}.pdf`,
          stickerPdf(stickers, side, {
            headingOf: (page) => sheet.print.heading(outlet.name, sheet.kinds[kind].title, sheet.ranges(numbersOf(page), String), side),
            printNote: sheet.print.printNote,
            checkLabel: sheet.print.checkLabel,
          }),
          'application/pdf',
        );
      else saveFile(`${nameOf(stickers)}.zip`, await stickerZip(stickers, side), 'application/zip');
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(null);
    }
  };

  const madeNow = justMade !== null && justMade.length > 0 ? justMade : null;
  return (
    <Section look="inset" title={words.print.title}>
      <Row fill>
        <SelectField
          label={words.print.which}
          value={which}
          onChange={(event) => {
            setWhich(event.target.value as Which);
          }}
        >
          {madeNow !== null && <option value="made">{words.print.justMade(words.listed(rangesOf(madeNow), format.count))}</option>}
          <option value="all">{words.print.all}</option>
          <option value="range">{words.print.range}</option>
        </SelectField>
        <SelectField
          label={words.print.size}
          value={String(side)}
          onChange={(event) => {
            setSide(Number(event.target.value) as StickerSide);
          }}
        >
          {STICKER_SIDES_MM.map((mm) => (
            <option key={mm} value={String(mm)}>
              {words.print.sizeMm(mm)}
            </option>
          ))}
        </SelectField>
      </Row>
      {which === 'range' && (
        <Row fill>
          <TextField
            label={words.print.from}
            width="short"
            inputMode="numeric"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
          <TextField
            label={words.print.to}
            width="short"
            inputMode="numeric"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </Row>
      )}
      <Text tone="muted">{badRange ? words.print.invalidRange : picked.length === 0 ? words.print.nothing : words.print.summary(picked.length, pages, format.count)}</Text>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      <Stack gap="tight">
        <Button
          wide
          disabled={picked.length === 0 || busy !== null}
          busy={busy === 'pdf'}
          onClick={() => {
            void download('pdf');
          }}
        >
          {words.print.pdf}
        </Button>
        <Button
          wide
          variant="secondary"
          disabled={picked.length === 0 || busy !== null}
          busy={busy === 'zip'}
          onClick={() => {
            void download('zip');
          }}
        >
          {words.print.zip}
        </Button>
      </Stack>
    </Section>
  );
}
