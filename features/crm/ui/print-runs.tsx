import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, FilePick, Form, LabelSheet, Loading, Notice, Unanswered, Unbroken, usePhone, sayNoAnswer, Row, Section, Table, Text, TextField, command, fieldProblem, newCommandId, saveFile, toSignIn, type MarketFormat, type Problem, publicLink, SignedOut } from '@makan/command-center/kit';
import type { CampaignRow, PrintRunRow } from '../domain/index.ts';
import { SOURCE_TAG_PATTERN, readCashCardSheet, routes, type CashCardSheetProblem } from '../domain/values.ts';
import { cardFilesName, saveCardFiles } from './card-files.ts';
import { t } from './strings.ts';
import { brandOfOffers } from './face.ts';
import { summaryOf } from './vouchers.tsx';
import { utmQuery } from './utm.ts';
import { CashRun } from './cash-run.tsx';
import { useGroupHost } from './host.ts';
import { crm } from './reads.ts';

/**
 * A campaign by card's print runs, from `print-runs`: each range of serials
 * with its label, its reward and how many cards were scanned, claimed, used and voided.
 * The printer gets a file of every card (serial, the link its QR opens, the
 * reward), or the owner prints a sheet of the QR codes here. Lost or stolen
 * cards are voided by serial, from one number to another. A cash voucher
 * run keeps no codes, so it has no file to download again: its QR files are
 * made again from the codes file the manager kept. The campaigns page
 * draws it under its own title (the campaign's name).
 */

export const serialOf = (run: { readonly prefix: string; readonly digits: number }, serial: number) => `${run.prefix}${String(serial).padStart(run.digits, '0')}`;

/** The source tag a print run's cards join with: its prefix in lowercase, so members are listed by where their card came from. */
const sourceOf = (prefix: string) => {
  const tag = prefix.toLowerCase().replace(/-+$/, '');
  return SOURCE_TAG_PATTERN.test(tag) ? tag : 'card';
};

/** A card's link: its print run and code, and the brand of the campaign's offers, whose page it opens. */
const cardLinkOf = (groupId: string, host: string | null, run: PrintRunRow, code: string, brand: string | null) => publicLink(routes.join, { groupId }, { s: sourceOf(run.prefix), b: run.printRunId, c: code, ...(brand !== null && { brand }), ...utmQuery(sourceOf(run.prefix), 'print') }, host);

/** A cell of the printer's file: plain spaces, since the no-break ones are for the page's layout only. */
const csvCell = (text: string) => {
  const value = text.replaceAll('\u00a0', ' ').replaceAll('\u2011', '-');
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
};

/** Whether customers' phones could open this address: an https name, not localhost, a LAN name or a bare IP. */
const isPublic = ({ protocol, hostname }: URL) => protocol === 'https:' && hostname !== 'localhost' && !hostname.endsWith('.local') && !/^[\d.]+$|^\[/.test(hostname);


/** What the cards on a campaign's cards view are: none made yet, cash voucher cards only (made or being made), or some with a sheet to print. */
export type CardsShown = 'none' | 'cash' | 'other';

export function PrintRuns({ groupId, format, campaign, mayPrint, mayVoid, onShown, onBack }: { readonly groupId: string; readonly format: MarketFormat; readonly campaign: CampaignRow; /** May make cards: the cash voucher run is made here. */ readonly mayPrint: boolean; readonly mayVoid: boolean; /** Told what the view's cards are, so the page says what holds for them. */ readonly onShown: (shown: CardsShown) => void; readonly onBack: () => void }) {
  const [runs, setRuns] = useState<readonly PrintRunRow[] | null>(null);
  const [failure, setFailure] = useState<string>();
  const host = useGroupHost(groupId);
  /** A new object at each press, so pressing again prints again. */
  const [sheet, setSheet] = useState<{ readonly run: PrintRunRow } | null>(null);
  /** Making a run of cash voucher cards: the form and its file take the view, so nothing leads away while the file is unsaved. */
  const [making, setMaking] = useState(false);
  const phone = usePhone();
  const shown: CardsShown = making ? 'cash' : runs === null || runs.length === 0 ? 'none' : runs.every((run) => run.kind === 'cash voucher card') ? 'cash' : 'other';
  useEffect(() => {
    onShown(shown);
    return () => {
      onShown('none');
    };
  }, [shown, onShown]);

  const load = useCallback(async () => {
    setFailure(undefined);
    try {
      const outcome = await crm.show(groupId, 'print-runs', { campaignId: campaign.campaignId });
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') throw new SignedOut();
      if (outcome.outcome !== 'rows') throw new Error(outcome.outcome);
      setRuns(outcome.rows);
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.printRuns.loadFailed);
    }
  }, [groupId, campaign.campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  // The sheet stays in the page once made, shown on paper only, so printing it again is instant.
  useEffect(() => {
    if (sheet !== null) print();
  }, [sheet]);

  const rewardOf = (offerId: string) => {
    const offer = campaign.offers.find((o) => o.offer.offerId === offerId);
    return offer === undefined ? '' : summaryOf(offer.terms, format);
  };

  const exportRun = (run: PrintRunRow) => {
    if (host === undefined) return;
    const cards = Object.entries(run.cards).sort(([, a], [, b]) => a.serial - b.serial);
    const lines = cards.map(([code, card]) => {
      const range = run.ranges.find((r) => card.serial >= r.from && card.serial <= r.to);
      return [serialOf(run, card.serial), code, cardLinkOf(groupId, host, run, code, brandOfOffers(campaign.offers)), range === undefined ? '' : rewardOf(range.offerId), range?.label ?? ''].map(csvCell).join(',');
    });
    saveFile(`${run.prefix.replace(/-+$/, '')}-cards.csv`, [t.printRuns.csvHeader.join(','), ...lines].join('\n') + '\n', 'text/csv;charset=utf-8');
  };

  if (making && runs !== null)
    return (
      <CashRun
        groupId={groupId}
        format={format}
        campaign={campaign}
        runs={runs}
        mayVoid={mayVoid}
        onDone={(made) => {
          setMaking(false);
          if (made) void load();
        }}
      />
    );

  return (
    <>
      {failure !== undefined && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void load()}>
              {t.campaigns.retry}
            </Button>
          }
        >
          {failure}
        </Notice>
      )}
      {(runs === null || host === undefined) && failure === undefined && <Loading label={t.printRuns.loading} />}
      {host !== undefined && runs?.length === 0 && (
        <Section>
          <Text tone="muted">{t.printRuns.none}</Text>
        </Section>
      )}
      {host !== undefined &&
        runs?.map((run) => (
          <PrintRun
            key={run.printRunId}
            groupId={groupId}
            host={host}
            format={format}
            run={run}
            rewardOf={rewardOf}
            mayVoid={mayVoid}
            onExport={() => {
              exportRun(run);
            }}
            onSheet={() => {
              setSheet({ run });
            }}
            onVoided={() => void load()}
          />
        ))}
      {mayPrint && campaign.endedAt === null && runs !== null && phone && <Notice tone="info">{t.printRuns.cash.phone}</Notice>}
      <Row>
        {mayPrint && campaign.endedAt === null && runs !== null && !phone && (
          <Button
            variant="secondary"
            onClick={() => {
              setMaking(true);
            }}
          >
            {t.printRuns.cash.open}
          </Button>
        )}
        <Button variant="secondary" onClick={onBack}>
          {t.printRuns.back}
        </Button>
      </Row>
      {sheet !== null && host !== undefined && <CardSheet groupId={groupId} host={host} run={sheet.run} brand={brandOfOffers(campaign.offers)} rewardOf={rewardOf} />}
    </>
  );
}

function PrintRun({
  groupId,
  host,
  format,
  run,
  rewardOf,
  mayVoid,
  onExport,
  onSheet,
  onVoided,
}: {
  readonly groupId: string;
  readonly host: string | null;
  readonly format: MarketFormat;
  readonly run: PrintRunRow;
  readonly rewardOf: (offerId: string) => string;
  readonly mayVoid: boolean;
  readonly onExport: () => void;
  readonly onSheet: () => void;
  readonly onVoided: () => void;
}) {
  // Where the cards' QR codes open: the group's own host once it holds one, else this page's.
  const opens = new URL(publicLink(routes.join, { groupId }, {}, host));
  const [voiding, setVoiding] = useState(false);
  const first = run.ranges[0]?.from ?? 0;
  const last = run.ranges.at(-1)?.to ?? 0;
  const { count } = format;
  const cash = run.kind === 'cash voucher card';
  return (
    <Section title={<Unbroken keep={[serialOf(run, first), serialOf(run, last)]}>{t.printRuns.serials(serialOf(run, first), serialOf(run, last))}</Unbroken>} lead={t.printRuns.made(format.date(run.madeAt))} testId="print-run">
      <Table
        rows={run.ranges}
        keyOf={(range) => String(range.from)}
        rowTestId="card-range"
        columns={[
          { label: t.printRuns.cards, cell: (range) => ({ text: range.label ?? t.printRuns.serials(String(range.from), String(range.to)), note: t.printRuns.serials(serialOf(run, range.from), serialOf(run, range.to)) }) },
          { label: t.printRuns.reward, cell: (range) => ({ text: rewardOf(range.offerId) }) },
          // A cash voucher card is never opened on a phone or claimed by a member: it is held and used at a kiosk, so those two columns would always read 0.
          ...(cash
            ? []
            : [
                { label: t.printRuns.scanned, cell: (range: PrintRunRow['ranges'][number]) => ({ text: count(range.scanned), tone: 'figures' as const, testId: 'range-scanned' }) },
                { label: t.printRuns.claimed, cell: (range: PrintRunRow['ranges'][number]) => ({ text: count(range.claimed), tone: 'figures' as const, testId: 'range-claimed' }) },
              ]),
          { label: t.printRuns.used, cell: (range) => ({ text: count(range.redeemed), tone: 'figures', testId: 'range-used' }) },
          { label: t.printRuns.voided, cell: (range) => ({ text: count(range.voided), tone: 'figures', testId: 'range-voided' }) },
        ]}
      />
      {voiding ? (
        <VoidCards
          groupId={groupId}
          count={format.count}
          run={run}
          onDone={(voided) => {
            setVoiding(false);
            if (voided) onVoided();
          }}
        />
      ) : (
        <>
          {/* A cash voucher card's code is no link and is kept nowhere: there is nothing to download or print again, but from the file the manager kept. */}
          {cash && run.orderTypes !== null && run.lastDay !== null && <Text>{t.printRuns.cash.terms(t.printRuns.cash.where(run.orderTypes), format.day(run.lastDay))}</Text>}
          {cash && run.heldSerials.length > 0 && <Text>{t.printRuns.cashHeldNow(run.heldSerials.length, count(run.heldSerials.length))}</Text>}
          {cash && run.redeemedAgain > 0 && <Notice tone="warning">{t.printRuns.cashUsedAgain(run.redeemedAgain, count(run.redeemedAgain))}</Notice>}
          {cash ? <Text tone="muted">{t.printRuns.cashCodesOnce}</Text> : isPublic(opens) ? <Text tone="muted">{t.printRuns.linksTo(opens.host)}</Text> : <Notice tone="warning">{t.printRuns.notPublic(opens.host)}</Notice>}
          {cash && run.lastDay !== null && run.cashCards.some((card) => card.voidedAt === null) && <CardFiles run={{ ...run, lastDay: run.lastDay }} count={count} />}
          <Row gap="tight">
            {!cash && (
              <>
                <Button variant="secondary" onClick={onExport}>
                  {t.printRuns.download}
                </Button>
                <Button variant="secondary" onClick={onSheet}>
                  {t.printRuns.sheet}
                </Button>
              </>
            )}
            {mayVoid && (
              <Button
                variant="danger"
                onClick={() => {
                  setVoiding(true);
                }}
              >
                {t.printRuns.void}
              </Button>
            )}
          </Row>
        </>
      )}
    </Section>
  );
}

/** A codes file is a line of some 40 characters per card: one far larger is not one, and is not read. */
const MAX_CODES_FILE_BYTES = 1_000_000;

/**
 * A cash voucher run's QR files, made again from its codes file: the manager
 * picks the file on this computer, the page checks it is this run's, line by
 * line, and hands back the ZIP. The file is read and the ZIP made in the
 * browser: no request carries either. Not on a phone, where the file may be
 * lost or synced away.
 */
function CardFiles({ run, count }: { readonly run: PrintRunRow & { readonly lastDay: string }; readonly count: (value: number) => string }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ readonly tone: 'error' | 'info'; readonly text: string } | null>(null);
  const phone = usePhone();
  const words = t.printRuns.cash.files;
  if (phone) return <Notice tone="info">{words.phone}</Notice>;

  const make = async (file: File) => {
    setSaid(null);
    setBusy(true);
    try {
      const tooLarge: { readonly ok: false; readonly problem: CashCardSheetProblem } = { ok: false, problem: { kind: 'size' } };
      const read = file.size > MAX_CODES_FILE_BYTES ? tooLarge : readCashCardSheet(await file.text(), { prefix: run.prefix, digits: run.digits, lastDay: run.lastDay, cards: run.cashCards.map((card) => ({ serial: card.serial, voided: card.voidedAt !== null })) });
      if (!read.ok) {
        setSaid({ tone: 'error', text: words.problem(read.problem) });
        return;
      }
      await saveCardFiles(run, read.cards);
      setSaid({ tone: 'info', text: words.made(read.cards.length, read.voided, cardFilesName(run.prefix), count) });
    } catch {
      setSaid({ tone: 'error', text: words.failed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Text tone="muted">{words.hint}</Text>
      <Row>
        <FilePick label={words.pick} accept={['.csv', 'text/csv']} busy={busy} busyLabel={words.making} onPick={(file) => void make(file)} />
      </Row>
      {said !== null && <Notice tone={said.tone}>{said.text}</Notice>}
    </>
  );
}

/** Void lost or stolen cards: from one card number to another, as printed on them. */
function VoidCards({ groupId, count: countOf, run, onDone }: { readonly groupId: string; readonly count: (value: number) => string; readonly run: PrintRunRow; readonly onDone: (voided: boolean) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  const numberOf = (text: string) => {
    const digits = text.trim().toUpperCase().replace(run.prefix, '');
    return /^\d+$/.test(digits) ? Number(digits) : null;
  };
  const first = numberOf(from);
  const last = to.trim() === '' ? first : numberOf(to);
  const count = first !== null && last !== null && last >= first ? last - first + 1 : null;

  const submit = async () => {
    setFailure(undefined);
    if (first === null || last === null || count === null) {
      setProblem(fieldProblem(t.printRuns.invalidSerial));
      return;
    }
    setProblem(undefined);
    pending.current ??= newCommandId();
    setBusy(true);
    try {
      const outcome = await command(groupId, 'crm', 'void-cards', { printRunId: run.printRunId, firstSerial: first, lastSerial: last }, pending.current);
      pending.current = null;
      if (outcome.outcome === 'accepted') onDone(true);
      else if (outcome.outcome === 'refused' && outcome.refusal === 'outside the print run') setProblem(fieldProblem(t.printRuns.outside));
      else if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') toSignIn();
      else setFailure(t.printRuns.voidFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.printRuns.voidFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form
      label={t.printRuns.void}
      onSubmit={() => void submit()}
      submit={t.printRuns.voidSubmit(count, countOf)}
      busy={busy}
      busyLabel={t.printRuns.voiding}
      failure={failure}
      also={
        <Button
          type="button"
          variant="quiet"
          disabled={busy}
          onClick={() => {
            onDone(false);
          }}
        >
          {t.printRuns.keep}
        </Button>
      }
    >
      <Text tone="muted">{t.printRuns.voidLead}</Text>
      <Row fill>
        <TextField
          label={t.printRuns.firstSerial}
          error={problem}
          autoComplete="off"
          placeholder={serialOf(run, run.ranges[0]?.from ?? 1)}
          value={from}
          onChange={(event) => {
            setFrom(event.target.value);
          }}
        />
        <TextField
          label={t.printRuns.lastSerial}
          optionalLabel={t.eventQr.optional}
          autoComplete="off"
          value={to}
          onChange={(event) => {
            setTo(event.target.value);
          }}
        />
      </Row>
    </Form>
  );
}

/** Every card of a print run as its QR code with its number and reward, laid out for printing. Only shown in print. */
function CardSheet({ groupId, host, run, brand, rewardOf }: { readonly groupId: string; readonly host: string | null; readonly run: PrintRunRow; readonly brand: string | null; readonly rewardOf: (offerId: string) => string }) {
  const cards = Object.entries(run.cards).sort(([, a], [, b]) => a.serial - b.serial);
  return (
    <LabelSheet
      testId="card-sheet"
      qrTestId="card-qr"
      labels={cards.map(([code, card]) => {
        const range = run.ranges.find((r) => card.serial >= r.from && card.serial <= r.to);
        const serial = serialOf(run, card.serial);
        return { key: code, value: cardLinkOf(groupId, host, run, code, brand), label: t.printRuns.qrLabel(serial), title: serial, ...(range !== undefined && { caption: range.label ?? rewardOf(range.offerId) }) };
      })}
    />
  );
}
