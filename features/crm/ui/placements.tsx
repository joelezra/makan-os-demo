import { useRef, useState, type ReactNode } from 'react';
import { Button, Mono, Notice, RateBar, RecordTable, Row, Section, SelectField, Stack, Text, TextField, command, fieldProblem, newCommandId, sayNoAnswer, toSignIn, Unanswered, type Column, type MarketFormat, type Problem, SignedOut } from '@makan/command-center/kit';
import type { OutletRow } from '../../organisation/domain/index.ts';
import type { CampaignResultsRow, CampaignRow } from '../domain/index.ts';
import { MAX_PLACEMENTS, SOURCE_TAG_PATTERN } from '../domain/values.ts';
import { freeSlug } from './slug.ts';
import { t } from './strings.ts';

/**
 * A campaign's placements: the places it is shown (a poster, a table tent, a
 * post), each with a name, its own source tag and so its own QR, and
 * optionally its own voucher of the campaign, and the outlet it stands at,
 * which recruits whoever joins by it; the campaign's own QR names one too.
 *
 * `PlacementsField` is the list as typed, in the new-campaign form and in the
 * campaign page's editor. `PlacementsSection` is the campaign page's part:
 * per placement its sign-ups, vouchers given and used from
 * `campaign-results` (joinedBySource, issuedBySource, redeemedBySource) and
 * its QR, and the editor that revises the campaign with the list as changed.
 */

/** A placement as typed. `tag` null follows the name; `voucher` '' is the campaign's usual reward, else the voucher's key in the form; `outlet` '' stands at none, else the outlet's id. */
export interface PlacementDraft {
  readonly key: number;
  readonly name: string;
  readonly tag: string | null;
  readonly voucher: string;
  readonly outlet: string;
}

/** The group's outlets a QR may stand at. */
export type QrOutlets = readonly Pick<OutletRow, 'outletId' | 'name'>[];

/** A QR's outlet as the campaign takes it: left out for none. */
export const outletOf = (outlet: string) => (outlet === '' ? {} : { outletId: outlet });

export type PlacementProblems = Readonly<Record<number, { readonly name?: Problem; readonly tag?: Problem }>>;

export interface VoucherChoice {
  readonly value: string;
  readonly label: string;
}

/** Every source tag the open campaigns hold, their own and their placements', but for `except`'s. */
export function takenTags(campaigns: readonly CampaignRow[], except?: string): ReadonlySet<string> {
  return new Set(
    campaigns.flatMap((row) => {
      const { distribution } = row.campaign;
      if (row.endedAt !== null || row.campaignId === except || distribution.kind !== 'by link') return [];
      return [distribution.source, ...(distribution.placements ?? []).map((placement) => placement.source)];
    }),
  );
}

/** Each row's tag: as typed, or made from its name so that no tag of `taken` or of an earlier row is repeated. */
export function tagsOf(rows: readonly PlacementDraft[], taken: ReadonlySet<string>): readonly string[] {
  const used = new Set(taken);
  return rows.map((row) => {
    const tag = row.tag ?? (row.name.trim() === '' ? '' : freeSlug(row.name, used, { max: 40, fallback: 'placement' }));
    if (tag !== '') used.add(tag);
    return tag;
  });
}

/** The list as the campaign takes it, or what is wrong with each row. `taken`: the tags other campaigns hold; `own`: this campaign's own link tag. */
export function checkPlacements(rows: readonly PlacementDraft[], taken: ReadonlySet<string>, own: string): { readonly placements: readonly { readonly name: string; readonly source: string; readonly voucher: string; readonly outlet: string }[]; readonly problems: PlacementProblems } {
  const tags = tagsOf(rows, new Set([...taken, own]));
  const problems: Record<number, { name?: Problem; tag?: Problem }> = {};
  rows.forEach((row, at) => {
    const tag = tags[at] ?? '';
    const found: { name?: Problem; tag?: Problem } = {};
    if (row.name.trim() === '') found.name = fieldProblem(t.placements.invalid.name);
    if (!SOURCE_TAG_PATTERN.test(tag)) found.tag = fieldProblem(t.placements.invalid.tag);
    else if (taken.has(tag)) found.tag = fieldProblem(t.placements.refused['source in use']);
    else if (tag === own || tags.indexOf(tag) !== at) found.tag = fieldProblem(t.placements.refused['source listed twice']);
    if (found.name !== undefined || found.tag !== undefined) problems[row.key] = found;
  });
  return { placements: rows.map((row, at) => ({ name: row.name.trim(), source: tags[at] ?? '', voucher: row.voucher, outlet: row.outlet })), problems };
}

/** What a refused `set campaign` says about a tag, on the row that holds it; null when the refusal is about no row. */
export function refusedPlacement(refusal: string, detail: unknown, rows: readonly PlacementDraft[], taken: ReadonlySet<string>): PlacementProblems | null {
  if (refusal !== 'source in use' && refusal !== 'source listed twice') return null;
  const source = typeof detail === 'object' && detail !== null && 'source' in detail ? detail.source : undefined;
  const at = tagsOf(rows, taken).findIndex((tag) => tag === source);
  const row = rows[at];
  return row === undefined ? null : { [row.key]: { tag: fieldProblem(t.placements.refused[refusal]) } };
}

export function PlacementsField(props: {
  readonly rows: readonly PlacementDraft[];
  /** The campaign's vouchers to pick a placement's own from; the picker shows with two or more. */
  readonly vouchers: readonly VoucherChoice[];
  readonly problems: PlacementProblems;
  readonly taken: ReadonlySet<string>;
  readonly onRows: (rows: readonly PlacementDraft[]) => void;
  /** The outlets a QR may stand at; the pickers show with one or more. */
  readonly outlets: QrOutlets;
  /** The outlet the campaign's own QR stands at, '' for none. */
  readonly ownOutlet: string;
  readonly onOwnOutlet: (outlet: string) => void;
}) {
  const { rows, vouchers, problems, taken, onRows, outlets, ownOutlet, onOwnOutlet } = props;
  const tags = tagsOf(rows, taken);
  const change = (key: number, over: Partial<PlacementDraft>) => {
    onRows(rows.map((row) => (row.key === key ? { ...row, ...over } : row)));
  };
  return (
    <Section look="plain" title={t.placements.title} lead={t.placements.lead} testId="placements">
      <Stack gap="normal">
        {outlets.length > 0 && <OutletField label={t.placements.ownOutlet} hint={t.placements.outletHint} outlets={outlets} value={ownOutlet} onValue={onOwnOutlet} />}
        {rows.map((row, at) => (
          <Section
            look="inset"
            key={row.key}
            title={t.placements.placementN(at + 1)}
            testId="placement"
            aside={
              <Button
                type="button"
                variant="quiet"
                aria-label={t.placements.removeN(t.placements.placementN(at + 1))}
                onClick={() => {
                  onRows(rows.filter((other) => other.key !== row.key));
                }}
              >
                {t.placements.remove}
              </Button>
            }
          >
            <Row fill>
              <TextField
                label={t.placements.name}
                error={problems[row.key]?.name}
                maxLength={60}
                value={row.name}
                onChange={(event) => {
                  change(row.key, { name: event.target.value });
                }}
              />
              <TextField
                label={t.placements.tag}
                error={problems[row.key]?.tag}
                maxLength={40}
                autoCapitalize="none"
                spellCheck={false}
                value={tags[at] ?? ''}
                onChange={(event) => {
                  change(row.key, { tag: event.target.value });
                }}
              />
              {vouchers.length > 1 && (
                <SelectField
                  label={t.placements.voucher}
                  value={vouchers.some((one) => one.value === row.voucher) ? row.voucher : ''}
                  onChange={(event) => {
                    change(row.key, { voucher: event.target.value });
                  }}
                >
                  <option value="">{t.placements.usual}</option>
                  {vouchers.map((one) => (
                    <option key={one.value} value={one.value}>
                      {one.label}
                    </option>
                  ))}
                </SelectField>
              )}
              {outlets.length > 0 && (
                <OutletField
                  label={t.placements.outlet}
                  outlets={outlets}
                  value={row.outlet}
                  onValue={(outlet) => {
                    change(row.key, { outlet });
                  }}
                />
              )}
            </Row>
          </Section>
        ))}
        {rows.length < MAX_PLACEMENTS && (
          <Row>
            <Button
              type="button"
              variant="secondary"
              icon="plus"
              onClick={() => {
                onRows([...rows, { key: rows.reduce((most, row) => Math.max(most, row.key), 0) + 1, name: '', tag: null, voucher: '', outlet: '' }]);
              }}
            >
              {t.placements.add}
            </Button>
          </Row>
        )}
      </Stack>
    </Section>
  );
}

/** The outlet a QR stands at, or none. */
function OutletField({ label, hint, outlets, value, onValue }: { readonly label: string; readonly hint?: string; readonly outlets: QrOutlets; readonly value: string; readonly onValue: (outlet: string) => void }) {
  return (
    <SelectField
      label={label}
      hint={hint}
      value={outlets.some((one) => one.outletId === value) ? value : ''}
      onChange={(event) => {
        onValue(event.target.value);
      }}
    >
      <option value="">{t.placements.noOutlet}</option>
      {outlets.map((one) => (
        <option key={one.outletId} value={one.outletId}>
          {one.name}
        </option>
      ))}
    </SelectField>
  );
}

/** A row of the campaign page's table: a placement, or the campaign's own link last. */
interface Counted {
  readonly name: string;
  readonly source: string;
  readonly voucher: string;
  readonly own: boolean;
  readonly signUps: number;
  readonly given: number;
  readonly used: number;
}


export function PlacementsSection(props: {
  readonly groupId: string;
  readonly row: CampaignRow;
  readonly results: CampaignResultsRow | undefined;
  readonly format: MarketFormat;
  /** The tags other open campaigns hold. */
  readonly taken: ReadonlySet<string>;
  readonly mayEdit: boolean;
  readonly onChanged: () => void;
  /** The QR of one of the campaign's tags, to scan, print or save. */
  readonly qrOf: (source: string, name: string) => ReactNode;
  /** The group's outlets, which a QR may stand at. */
  readonly outlets: QrOutlets;
}) {
  const { groupId, row, results, format, mayEdit, onChanged, qrOf, outlets } = props;
  const { distribution } = row.campaign;
  const [editing, setEditing] = useState<readonly PlacementDraft[] | null>(null);
  /** The outlet the campaign's own QR stands at, as edited: '' for none. */
  const [ownOutlet, setOwnOutlet] = useState('');
  const [problems, setProblems] = useState<PlacementProblems>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The set-campaign id kept until an answer arrives, with the body it was sent with: a retry of that body reuses it, an edited one does not. */
  const commandId = useRef<{ readonly sent: string; readonly id: string } | null>(null);
  if (distribution.kind !== 'by link') return null;
  const placements = distribution.placements ?? [];
  if (placements.length === 0 && !mayEdit) return null;

  const nameOf = (offerId: string | undefined) => (offerId === undefined ? t.placements.usual : (row.offers.find((one) => one.offer.offerId === offerId)?.name ?? t.placements.usual));
  const count = (counts: Readonly<Record<string, number>> | undefined, source: string) => counts?.[source] ?? 0;
  const counted = (name: string, source: string, voucher: string, own: boolean): Counted => ({ name, source, voucher, own, signUps: count(results?.joinedBySource, source), given: count(results?.issuedBySource, source), used: count(results?.redeemedBySource, source) });
  const rows: readonly Counted[] = [...placements.map((placement) => counted(placement.name, placement.source, nameOf(placement.offer), false)), counted(t.placements.ownLink, distribution.source, t.placements.usual, true)];
  const sum = (of: (one: Counted) => number) => rows.reduce((total, one) => total + of(one), 0);
  const percent = (part: number, whole: number) => `${format.count(whole === 0 ? 0 : Math.round((part / whole) * 100))}%`;
  const figure = (value: number) => (
    <Text inline tone="figures">
      {format.count(value)}
    </Text>
  );
  const c = t.placements.columns;
  const several = row.offers.length > 1;
  const columns: readonly [Column<Counted>, ...Column<Counted>[]] = [
    { label: c.placement, wrap: true, cell: (one) => <Text inline tone={one.own ? 'muted' : 'strong'}>{one.name}</Text> },
    { label: c.tag, whole: true, cell: (one) => <Mono>{one.source}</Mono> },
    ...(several ? [{ label: c.voucher, cell: (one: Counted) => <Text inline>{one.voucher}</Text> }] : []),
    { label: c.signUps, cell: (one) => figure(one.signUps) },
    { label: c.given, cell: (one) => figure(one.given) },
    { label: c.used, cell: (one) => figure(one.used) },
    { label: c.rate, cell: (one) => <RateBar rate={one.given === 0 ? 0 : one.used / one.given} percent={percent(one.used, one.given)} /> },
    { label: c.qr, cell: (one) => qrOf(one.source, one.name) },
  ];
  const foot = [t.placements.total, '', ...(several ? [''] : []), format.count(sum((one) => one.signUps)), format.count(sum((one) => one.given)), format.count(sum((one) => one.used)), <RateBar key="rate" rate={sum((one) => one.given) === 0 ? 0 : sum((one) => one.used) / sum((one) => one.given)} percent={percent(sum((one) => one.used), sum((one) => one.given))} />, ''];

  /** The tags the list as edited may not use: other campaigns', and this campaign's own link. */
  const taken = new Set([...props.taken, distribution.source]);
  const vouchers = row.offers.map((one) => ({ value: one.offer.offerId, label: one.name }));
  /** Placements the edit drops that people already came by: their printed QR stops giving the voucher. */
  const dropped = editing === null ? [] : placements.filter((placement) => !tagsOf(editing, taken).includes(placement.source) && count(results?.joinedBySource, placement.source) + count(results?.issuedBySource, placement.source) > 0);

  const save = async () => {
    if (editing === null) return;
    const checked = checkPlacements(editing, props.taken, distribution.source);
    setProblems(checked.problems);
    if (Object.keys(checked.problems).length > 0) return;
    const list = checked.placements.map((one) => ({ name: one.name, source: one.source, ...(one.voucher !== '' && { offer: one.voucher }), ...outletOf(one.outlet) }));
    const weighted = row.offers.some((one) => one.weight !== undefined);
    const limited = row.offers.some((one) => one.quantity !== undefined);
    const body = {
      campaignId: row.campaignId,
      offerIds: row.offers.map((one) => one.offer.offerId),
      ...(weighted && { weights: row.offers.map((one) => one.weight ?? 1) }),
      ...(limited && { quantities: row.offers.map((one) => one.quantity ?? null) }),
      campaign: { ...row.campaign, distribution: { kind: distribution.kind, source: distribution.source, ...outletOf(ownOutlet), ...(list.length > 0 && { placements: list }) } },
    };
    const sent = JSON.stringify(body);
    if (commandId.current?.sent !== sent) commandId.current = { sent, id: newCommandId() };
    setBusy(true);
    setFailure(undefined);
    try {
      const set = await command(groupId, 'crm', 'set-campaign', body, commandId.current.id);
      if (set.outcome === 'unauthenticated' || set.outcome === 'not allowed') throw new SignedOut();
      if (set.outcome === 'refused') {
        commandId.current = null;
        const onRow = refusedPlacement(set.refusal, 'detail' in set ? set.detail : undefined, editing, taken);
        if (onRow !== null) setProblems(onRow);
        else setFailure(set.refusal === 'offer not in campaign' || set.refusal === 'unknown outlet' ? t.placements.refused[set.refusal] : set.refusal === 'campaign ended' ? t.placements.ended : t.placements.failed);
        return;
      }
      if (set.outcome !== 'accepted') throw new Error(set.outcome);
      commandId.current = null;
      setEditing(null);
      onChanged();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.placements.failed);
    } finally {
      setBusy(false);
    }
  };

  if (editing !== null)
    return (
      <Stack gap="tight">
        <PlacementsField rows={editing} vouchers={vouchers} problems={problems} taken={taken} onRows={setEditing} outlets={outlets} ownOutlet={ownOutlet} onOwnOutlet={setOwnOutlet} />
        {dropped.length > 0 && (
          <Notice tone="warning">
            {t.placements.removeWarning(dropped.map((placement) => placement.name))}
          </Notice>
        )}
        {failure !== undefined && <Notice tone="error">{failure}</Notice>}
        <Row>
          <Button disabled={busy} onClick={() => void save()}>
            {t.placements.save}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setEditing(null);
              setProblems({});
              setFailure(undefined);
            }}
          >
            {t.placements.cancel}
          </Button>
        </Row>
      </Stack>
    );

  const edit = mayEdit ? (
    <Button
      variant="secondary"
      {...(placements.length === 0 && { icon: 'plus' as const })}
      onClick={() => {
        setEditing(placements.map((placement, at) => ({ key: at + 1, name: placement.name, tag: placement.source, voucher: placement.offer ?? '', outlet: placement.outletId ?? '' })));
        setOwnOutlet(distribution.outletId ?? '');
      }}
    >
      {placements.length === 0 ? t.placements.addFirst : t.placements.edit}
    </Button>
  ) : undefined;
  return (
    <Section look="plain" title={t.placements.title} {...(placements.length === 0 && { lead: t.placements.lead })} aside={edit} testId="placements">
      {placements.length > 0 && <RecordTable rows={rows} keyOf={(one) => one.source} columns={columns} foot={foot} />}
    </Section>
  );
}
