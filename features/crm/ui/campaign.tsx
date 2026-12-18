import { useEffect, useRef, useState } from 'react';
import { ActionDialog, Bars, Button, Kpi, KpiRow, Notice, RateBar, RecordTable, Row, Section, ShareLink, SplitBars, Stack, StatusChip, Swatch, Text, command, navigate, newCommandId, saveFile, saveQr, type MarketFormat, type Words } from '@makan/command-center/kit';
import { href } from '@makan/contracts/client';
import type { CampaignResultsRow, CampaignRow } from '../domain/index.ts';
import { medianRedeemBound, routes } from '../domain/values.ts';
import { serialOf } from './print-runs.tsx';
import { brandOfOffers } from './face.ts';
import { t } from './strings.ts';
import { freeSlug } from './slug.ts';
import { PlacementsSection, type QrOutlets } from './placements.tsx';
import { joinLinks } from './utm.ts';
import { useGroupHost } from './host.ts';
import { crm } from './reads.ts';

/**
 * A campaign's own view, off the campaigns list ("Campaigns / its name"):
 * its five figures, how its vouchers split between given and used, and each
 * voucher's counts and face value used, all from `campaign-results`; a
 * printed-card campaign's card ranges from `print-runs`. The time to use is
 * the median read from the projection's fixed buckets, so it is a bucket's
 * bound ("2 h or less"), said as such.
 *
 * A campaign given by link shows how its vouchers were taken (the utm medium
 * of the link: QR, link, printed card, station) and its own QR among the
 * actions, which gives what its rule says: every voucher, or one at random by
 * weight. Each voucher row has a QR of its own too: the campaign's link with
 * the voucher (`?v=`), which gives that voucher alone, whatever the rule. A
 * campaign that gives one at random shows each voucher's chance (its weight
 * of the sum) beside what it actually gave.
 */

/** Ended: ended by hand, or past its last day. */
export const endedOf = (row: CampaignRow, today: string) => row.endedAt !== null || (row.campaign.entry.until !== null && row.campaign.entry.until < today);

/** Where a campaign stands, as a chip: open, starting on a day, or ended. */
export function CampaignStatus({ row, format }: { readonly row: CampaignRow; readonly format: MarketFormat }) {
  const today = format.today();
  if (endedOf(row, today)) return <StatusChip status="ended">{t.campaigns.ended}</StatusChip>;
  if (row.campaign.entry.from > today) return <StatusChip status="scheduled">{t.campaigns.starts(format.day(row.campaign.entry.from))}</StatusChip>;
  return <StatusChip status="live">{t.campaigns.open}</StatusChip>;
}

const percentOf = (part: number, whole: number, format: MarketFormat) => `${format.count(whole === 0 ? 0 : Math.round((part / whole) * 100))}%`;

/** The sentence under the campaign's name: how it gives, how many vouchers, its dates, given and used. */
export function campaignSummary(row: CampaignRow, results: CampaignResultsRow | undefined, format: MarketFormat): Words {
  const { entry, distribution } = row.campaign;
  return t.campaign.summary(
    t.campaigns.kind[distribution.kind],
    row.offers.length,
    t.campaign.dates(format.day(entry.from), entry.until === null ? null : format.day(entry.until)),
    results?.issued ?? 0,
    results?.redeemed ?? 0,
    format.count,
    topOf(row, results),
  );
}

/** The voucher that gave the most, when a campaign has several and one gave more than any other. */
function topOf(row: CampaignRow, results: CampaignResultsRow | undefined): string | null {
  if (row.offers.length < 2 || results === undefined) return null;
  const ranked = [...row.offers].map((offer) => ({ name: offer.name, given: results.issuedByOffer[offer.offer.offerId] ?? 0 })).sort((a, b) => b.given - a.given);
  const [first, second] = ranked;
  return first !== undefined && first.given > 0 && first.given > (second?.given ?? 0) ? first.name : null;
}

interface PerVoucher {
  readonly offerId: string;
  readonly at: number;
  readonly name: string;
  /** Its weight in a campaign that gives one at random; 1 when none was set. */
  readonly weight: number;
  /** How many of it the campaign issues; null for no limit. */
  readonly quantity: number | null;
  readonly given: number;
  readonly used: number;
  /** Face value used, in minor units, as the projection sums it per offer. */
  readonly valueUsed: number;
}

function perVoucher(row: CampaignRow, results: CampaignResultsRow | undefined): readonly PerVoucher[] {
  return row.offers.map((offer, at) => {
    const id = offer.offer.offerId;
    return { offerId: id, at, name: offer.name, weight: offer.weight ?? 1, quantity: offer.quantity ?? null, given: results?.issuedByOffer[id] ?? 0, used: results?.redeemedByOffer[id] ?? 0, valueUsed: results?.faceSenRedeemedByOffer[id] ?? 0 };
  });
}

const csvCell = (value: string | number) => (typeof value === 'number' ? String(value) : `"${value.replaceAll('"', '""')}"`);

/** The view's actions: the per-voucher table as a CSV file, a new voucher for this campaign (the catalogue's form), and ending it. */
export function CampaignActions({
  groupId,
  row,
  results,
  format,
  mayAdd,
  mayEnd,
  onEnded,
}: {
  readonly groupId: string;
  readonly row: CampaignRow;
  readonly results: CampaignResultsRow | undefined;
  readonly format: MarketFormat;
  readonly mayAdd: boolean;
  readonly mayEnd: boolean;
  readonly onEnded: () => void;
}) {
  const [ending, setEnding] = useState<'idle' | 'confirm' | 'busy' | 'failed'>('idle');
  const pending = useRef<string | null>(null);
  const ended = endedOf(row, format.today());
  const c = t.campaign.columns;

  const exportCsv = () => {
    const rows = perVoucher(row, results);
    const lines = [
      [c.voucher, c.given, c.used, c.rate],
      ...rows.map((one) => [one.name, one.given, one.used, percentOf(one.used, one.given, format)]),
      [t.campaign.total, results?.issued ?? 0, results?.redeemed ?? 0, percentOf(results?.redeemed ?? 0, results?.issued ?? 0, format)],
    ];
    saveFile(`${t.campaign.csvName(row.campaign.name)}.csv`, `${lines.map((line) => line.map(csvCell).join(',')).join('\n')}\n`, 'text/csv');
  };

  const end = async () => {
    pending.current ??= newCommandId();
    setEnding('busy');
    try {
      const outcome = await command(groupId, 'crm', 'end-campaign', { campaignId: row.campaignId }, pending.current);
      pending.current = null;
      if (outcome.outcome === 'accepted' || (outcome.outcome === 'refused' && outcome.refusal === 'campaign ended')) onEnded();
      else setEnding('failed');
    } catch {
      setEnding('failed');
    }
  };

  if (ending === 'confirm' || ending === 'busy')
    return (
      <>
        <Button variant="danger" busy={ending === 'busy'} busyLabel={t.campaigns.ending} onClick={() => void end()}>
          {t.campaigns.endConfirm}
        </Button>
        <Button
          variant="secondary"
          disabled={ending === 'busy'}
          onClick={() => {
            setEnding('idle');
          }}
        >
          {t.campaigns.keep}
        </Button>
      </>
    );
  const { distribution } = row.campaign;
  return (
    <>
      {distribution.kind === 'by link' && (
        <LinkQr
          groupId={groupId}
          source={distribution.source}
          brand={brandOfOffers(row.offers)}
          offerId={null}
          label={t.campaign.campaignQr}
          title={t.campaign.campaignQr}
          description={t.campaign.campaignQrGives(row.offers.length, row.campaign.rule === 'random one')}
          testId="campaign"
        />
      )}
      <Button variant="secondary" onClick={exportCsv}>
        {t.campaign.exportCsv}
      </Button>
      {mayAdd && !ended && (
        <Button
          variant="secondary"
          icon="plus"
          onClick={() => {
            navigate(href(routes.vouchers, {}, { campaign: row.campaignId }));
          }}
        >
          {t.campaign.addVoucher}
        </Button>
      )}
      {mayEnd && !ended && (
        <Button
          variant="danger"
          onClick={() => {
            setEnding('confirm');
          }}
        >
          {t.campaigns.end}
        </Button>
      )}
      {ending === 'failed' && <Notice tone="error">{t.campaigns.endFailed}</Notice>}
    </>
  );
}

/** The median time to use as its bucket's bound: minutes under an hour, hours under two days, days after; past the last bound, its bound and more. */
function timeOf(results: CampaignResultsRow | undefined, format: MarketFormat): string {
  const median = medianRedeemBound(results?.redeemedWithinMinutes ?? {});
  if (median === null) return t.campaign.noneUsed;
  if (median.bound === null) return t.campaign.beyond;
  const minutes = median.bound;
  return t.campaign.within(minutes < 60 ? t.campaign.minutes(format.count(minutes)) : minutes < 2880 ? t.campaign.hours(format.count(minutes / 60)) : t.campaign.days(format.count(minutes / 1440)));
}

/** A printed-card campaign's card ranges per voucher, from its print runs: "0001 to 0600". */
function useCardRanges(groupId: string, row: CampaignRow): ReadonlyMap<string, string> | null {
  const [ranges, setRanges] = useState<ReadonlyMap<string, string> | null>(null);
  const cards = row.campaign.distribution.kind === 'by card';
  useEffect(() => {
    if (!cards) return;
    void crm.show(groupId, 'print-runs', { campaignId: row.campaignId, limit: 100 }).then((answer) => {
      if (answer.outcome !== 'rows') return;
      const byOffer = new Map<string, string[]>();
      for (const run of answer.rows) for (const range of run.ranges) byOffer.set(range.offerId, [...(byOffer.get(range.offerId) ?? []), t.campaign.range(serialOf({ prefix: '', digits: run.digits }, range.from), serialOf({ prefix: '', digits: run.digits }, range.to))]);
      setRanges(new Map([...byOffer].map(([offerId, parts]) => [offerId, parts.join(', ')])));
    });
  }, [groupId, cards, row.campaignId]);
  return cards ? ranges : null;
}

export function CampaignDetail({
  groupId,
  row,
  results,
  format,
  taken,
  mayEdit,
  onChanged,
  outlets,
}: {
  readonly groupId: string;
  readonly row: CampaignRow;
  readonly results: CampaignResultsRow | undefined;
  readonly format: MarketFormat;
  /** The source tags other open campaigns hold. */
  readonly taken: ReadonlySet<string>;
  /** Whether this staff may revise the campaign's placements. */
  readonly mayEdit: boolean;
  readonly onChanged: () => void;
  /** The group's outlets, which the campaign's QRs may stand at. */
  readonly outlets: QrOutlets;
}) {
  const issued = results?.issued ?? 0;
  const redeemed = results?.redeemed ?? 0;
  const heldBack = Object.values(results?.withheld ?? {}).reduce((sum, count) => sum + count, 0);
  const vouchers = perVoucher(row, results);
  const ranges = useCardRanges(groupId, row);
  const c = t.campaign.columns;
  const percent = (part: number, whole: number) => percentOf(part, whole, format);
  const name = { label: c.voucher, cell: (one: PerVoucher) => (
    <Row gap="tight">
      <Swatch at={one.at} />
      <Text inline tone="strong">
        {one.name}
      </Text>
    </Row>
  ) };
  /** How many of a voucher the campaign can still give: shown only when one has a limit. */
  const limited = vouchers.some((one) => one.quantity !== null);
  const leftOf = (one: PerVoucher) => (one.quantity === null ? t.campaign.noLimit : format.count(Math.max(0, one.quantity - one.given)));
  const figures = [
    { label: c.given, cell: (one: PerVoucher) => <Text inline tone="figures">{format.count(one.given)}</Text> },
    ...(limited ? [{ label: c.left, cell: (one: PerVoucher) => <Text inline tone="figures">{leftOf(one)}</Text> }] : []),
    { label: c.used, cell: (one: PerVoucher) => <Text inline tone="figures">{format.count(one.used)}</Text> },
    { label: c.rate, cell: (one: PerVoucher) => <RateBar rate={one.given === 0 ? 0 : one.used / one.given} percent={percent(one.used, one.given)} /> },
    { label: c.valueUsed, cell: (one: PerVoucher) => <Text inline tone="figures">{format.money(one.valueUsed)}</Text> },
  ];
  const distribution = row.campaign.distribution;
  const weights = vouchers.reduce((sum, one) => sum + one.weight, 0);
  const chance =
    row.campaign.rule === 'random one'
      ? [{ label: c.chance, cell: (one: PerVoucher) => <Text inline tone="figures">{t.campaign.chance(format.count(one.weight), format.count(weights), percent(one.weight, weights))}</Text> }]
      : [];
  const qr =
    distribution.kind === 'by link'
      ? [
          {
            label: t.campaign.qr,
            cell: (one: PerVoucher) => (
              <LinkQr
                groupId={groupId}
                source={distribution.source}
                brand={brandOfOffers(row.offers)}
                offerId={one.offerId}
                label={t.campaign.qr}
                title={t.campaign.qrTitle(one.name)}
                description={t.campaign.qrGives(row.offers.length)}
                fileName={`${distribution.source}-${freeSlug(one.name, new Set(), { max: 40, fallback: 'voucher' })}`}
                testId="voucher"
              />
            ),
          },
        ]
      : [];
  const marked = (['qr', 'link', 'print', 'station'] as const).map((medium) => ({ label: t.mediums[medium], value: results?.issuedByMedium[medium] ?? 0 }));
  /**
   * Vouchers taken by a link of the campaign that said no medium: a bare link someone typed or passed on.
   * What its links gave (issuedBySource, the campaign's own tag and its placements') less those with a medium;
   * never under zero, so vouchers given before the tags were counted add nothing.
   */
  const sumOf = (counts: Readonly<Record<string, number>> | undefined) => Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);
  const plain = Math.max(0, sumOf(results?.issuedBySource) - sumOf(results?.issuedByMedium));
  const mediums = [...marked, { label: t.campaign.plainLink, value: plain }];
  const leftTotal = vouchers.every((one) => one.quantity !== null) ? format.count(vouchers.reduce((sum, one) => sum + Math.max(0, (one.quantity ?? 0) - one.given), 0)) : t.campaign.noLimit;
  const totals = [format.count(issued), ...(limited ? [leftTotal] : []), format.count(redeemed), <RateBar key="rate" rate={issued === 0 ? 0 : redeemed / issued} percent={percent(redeemed, issued)} />, format.money(results?.faceSenRedeemed ?? 0)];
  return (
    <Stack gap="loose">
      <KpiRow>
        <Kpi label={t.campaign.given} value={format.count(issued)} note={t.campaign.givenNote(format.count(heldBack), format.count(results?.viewed ?? 0))} />
        <Kpi label={t.campaign.used} value={format.count(redeemed)} note={t.campaign.usedNote(percent(redeemed, issued))} />
        <Kpi label={t.campaign.valueGiven} value={format.money(results?.faceSenIssued ?? 0)} note={t.campaign.valueNote} />
        <Kpi label={t.campaign.valueUsed} value={format.money(results?.faceSenRedeemed ?? 0)} note={t.campaign.valueNote} />
        <Kpi label={t.campaign.timeToUse} value={timeOf(results, format)} note={t.campaign.timeNote(format.count(results?.revoked ?? 0), format.count(results?.lapsedUnused ?? 0), medianRedeemBound(results?.redeemedWithinMinutes ?? {}) !== null)} />
      </KpiRow>
      {vouchers.length > 1 && (
        <SplitBars
          title={t.campaign.split}
          legend={vouchers.map((one) => one.name)}
          bars={[
            { label: t.campaign.splitGiven, parts: vouchers.map((one) => one.given) },
            { label: t.campaign.splitUsed, parts: vouchers.map((one) => one.used) },
          ]}
          count={format.count}
          percent={percent}
          empty={t.campaign.splitEmpty}
        />
      )}
      <Section look="plain" title={t.campaign.vouchersTitle}>
        {ranges === null ? (
          <RecordTable rows={vouchers} keyOf={(one) => one.offerId} columns={[name, ...chance, ...figures, ...qr]} foot={[t.campaign.totalOf(vouchers.length, format.count), ...chance.map(() => ''), ...totals, ...qr.map(() => '')]} />
        ) : (
          <RecordTable
            rows={vouchers}
            keyOf={(one) => one.offerId}
            columns={[name, { label: c.cards, cell: (one: PerVoucher) => <Text inline tone="figures">{ranges.get(one.offerId) ?? '-'}</Text> }, ...figures]}
            foot={[t.campaign.totalOf(vouchers.length, format.count), '', ...totals]}
          />
        )}
      </Section>
      <PlacementsSection
        groupId={groupId}
        row={row}
        results={results}
        format={format}
        taken={taken}
        mayEdit={mayEdit && !endedOf(row, format.today())}
        onChanged={onChanged}
        outlets={outlets}
        qrOf={(source, name) => <LinkQr groupId={groupId} source={source} campaign={distribution.kind === 'by link' ? distribution.source : source} brand={brandOfOffers(row.offers)} offerId={null} label={t.campaign.qr} title={t.placements.qrTitle(name)} description={t.placements.qrGives} testId="placement" />}
      />
      {distribution.kind === 'by link' && (
        <Section title={t.campaign.byMedium}>
          <Bars items={mediums.filter((one) => one.value > 0)} count={format.count} empty={t.campaign.byMediumEmpty} />
        </Section>
      )}
    </Stack>
  );
}

/**
 * A link's QR to scan, print or save, with what scanning it gives: the
 * campaign's own (`offerId` null), or a voucher's, which names that voucher.
 */
function LinkQr(props: {
  readonly groupId: string;
  readonly source: string;
  readonly brand: string | null;
  readonly offerId: string | null;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  /** The campaign's own tag, for a placement's link: its utm campaign. The source tag when not given. */
  readonly campaign?: string;
  /** The saved file's name; the source tag when not given. */
  readonly fileName?: string;
  /** `campaign` or `voucher`: the link and the QR are `<testId>-link` and `<testId>-qr`. */
  readonly testId: string;
}) {
  const { groupId, source, brand, offerId } = props;
  const host = useGroupHost(groupId);
  const { link, qr } = joinLinks(groupId, host, { s: source, ...(offerId !== null && { v: offerId }), ...(brand !== null && { brand }) }, source, props.campaign ?? source);
  const fileName = props.fileName ?? source;
  return (
    <ActionDialog label={props.label} icon="qr" variant="secondary" title={props.title} description={props.description}>
      <ShareLink
        look="poster"
        link={link}
        qrLink={qr}
        testId={`${props.testId}-link`}
        words={{ copy: t.campaignQr.copy, copied: t.campaignQr.copied, failed: t.campaignQr.copyFailed }}
        qr={{ label: t.campaignQr.label(link), testId: `${props.testId}-qr` }}
        actions={
          <>
            <Button variant="secondary" onClick={() => void saveQr(qr, fileName, 'svg')}>
              {t.campaignQr.saveSvg}
            </Button>
            <Button variant="secondary" onClick={() => void saveQr(qr, fileName, 'png')}>
              {t.campaignQr.savePng}
            </Button>
          </>
        }
      />
    </ActionDialog>
  );
}
