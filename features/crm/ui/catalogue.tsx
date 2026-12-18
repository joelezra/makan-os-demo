import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Chip, ChoiceField, DetailSheet, Form, Loading, Notice, Unanswered, sayNoAnswer, PictureField, RecordTable, Row, Screen, Section, SheetBody, SelectField, ShareLink, Stack, Text, TextField, Toolbar, canIssue, canList, command, currentStaff, fieldProblem, newCommandId, publicMediaUrl, saveQr, strings, toSignIn, uploadMedia, type MarketFormat, type PageProps, type Problem, type SignedIn, rowsOf, SignedOut } from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { CampaignResultsRow, CampaignRow, OfferRow, OrderType } from '../domain/index.ts';
import { MEDIA_SLOTS, type routes } from '../domain/values.ts';
import { endedOf } from './campaign.tsx';
import { formatOf, useFaces } from './face.ts';
import { BENEFITS, benefitOf, emptyReward, wholeOf, type Reward, type RewardProblems } from './offer.ts';
import { takenTags } from './placements.tsx';
import { freeSlug } from './slug.ts';
import { useStaffFrame } from './station.ts';
import { SavedBefore, savedBefore } from './saved-before.ts';
import { t } from './strings.ts';
import { DefaultTermsForm, TermsField, linesOf, loadDefaults, voucherTerms, type Brand, type Defaults } from './terms.tsx';
import { offerTermsOf } from './vouchers.tsx';
import { OrderTypesField } from './order-types.tsx';
import { AutomaticOffers } from './automatic.tsx';
import { joinLinks } from './utm.ts';
import { useGroupHost } from './host.ts';
import { crm, organisation } from './reads.ts';

/**
 * `/crm/vouchers` (routes.vouchers): the voucher catalogue, the
 * `offers` projection, each offer with how many of its vouchers campaigns
 * gave and how many were used (`campaign-results`, per offer, summed over
 * campaigns). "New voucher" publishes an offer (`publish offer`); then
 * either an open campaign gives it too (`set campaign` again with its offers
 * and this one: a campaign that takes one offer only says so), or it gets a
 * QR of its own (an event-QR campaign giving only it), shown to print or
 * save. `?campaign=<id>` opens the form set to that campaign (a campaign's
 * Add a voucher). Each voucher has its own terms and conditions, which the
 * form starts at the default terms; "Default terms" sets those
 * (`set voucher conditions`), for new vouchers only.
 *
 * Opening a voucher edits it: `publish offer` with its id makes its next
 * revision, its terms and conditions as the form holds them, the terms the
 * form does not hold (days and hours, outlets and brands) kept as they were.
 * The open campaigns that give it give the new revision from then on; the
 * unused vouchers already given follow it too, unless the person unticks it
 * (`vouchersGiven: 'keep'`, new pick-ups only).
 *
 * Archived vouchers are left out until "Show archived" is ticked; the
 * summary's given and used count the vouchers listed. Vouchers already
 * given from an archived offer stand: the member page and the counter read
 * them, not this list.
 */



interface Loaded {
  readonly offers: readonly OfferRow[];
  readonly campaigns: readonly CampaignRow[];
  readonly given: ReadonlyMap<string, number>;
  readonly used: ReadonlyMap<string, number>;
  readonly brands: readonly Brand[];
}

const tally = (rows: readonly CampaignResultsRow[], of: (row: CampaignResultsRow) => Readonly<Record<string, number>>) => {
  const sums = new Map<string, number>();
  for (const row of rows) for (const [offerId, count] of Object.entries(of(row))) sums.set(offerId, (sums.get(offerId) ?? 0) + count);
  return sums;
};

export default function CataloguePage({ groupId, query }: PageProps<typeof routes.vouchers>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const faces = useFaces(groupId);
  const format = formatOf(faces);
  const frame = useStaffFrame(groupId, staff);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'failed' | 'not a manager'>('loading');
  const preset = query.get('campaign');
  const [sheet, setSheet] = useState(preset !== null);
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  /** The default terms in force, which a new voucher starts with. */
  const [defaults, setDefaults] = useState<Defaults>();
  const [editId, setEditId] = useState<string | null>(null);
  /** The voucher the edit sheet shows: kept while it slides away after closing. */
  const [editing, setEditing] = useState<OfferRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const who = await currentStaff();
      if (who === null) throw new SignedOut();
      setStaff(who);
      if (!canList(who, 'crm', 'campaigns')) {
        setState('not a manager');
        return;
      }
      const [offers, campaigns, results, brands, terms] = await Promise.all([
        crm.show(groupId, 'offers', { limit: 500 }).then((o) => rowsOf(o)),
        crm.show(groupId, 'campaigns', { limit: 500 }).then((o) => rowsOf(o)),
        crm.show(groupId, 'campaign-results', { limit: 500 }).then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.brands, { limit: 500 }).then((o) => rowsOf(o)),
        loadDefaults(groupId),
      ]);
      setDefaults(terms);
      setLoaded({ offers: [...offers].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)), campaigns, given: tally(results, (row) => row.issuedByOffer), used: tally(results, (row) => row.redeemedByOffer), brands });
      setState('idle');
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setState('failed');
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const mayPublish = canIssue(staff, 'crm', 'publish-offer');
  const maySetDefaults = canIssue(staff, 'crm', 'set-voucher-conditions');
  const live = loaded?.offers.filter((offer) => offer.archivedAt === null) ?? [];
  const archived = (loaded?.offers.length ?? 0) - live.length;
  const listed = showArchived ? (loaded?.offers ?? []) : live;
  const sum = (counts: ReadonlyMap<string, number>) => listed.reduce((total, offer) => total + (counts.get(offer.offerId) ?? 0), 0);
  const c = t.catalogue.columns;

  return (
    <Screen
      kind="office"
      configures
      wide
      title={t.catalogue.title}
      {...(loaded !== null && { summary: t.catalogue.summary(live.length, archived, showArchived, sum(loaded.given), sum(loaded.used), format.count) })}
      staff={frame}
      actions={
        <>
          {maySetDefaults && (
            <Button
              variant="secondary"
              onClick={() => {
                setDefaultsOpen(true);
              }}
            >
              {t.defaultTerms.open}
            </Button>
          )}
          {mayPublish && (
            <Button
              icon="plus"
              onClick={() => {
                setSheet(true);
              }}
            >
              {t.catalogue.newVoucher}
            </Button>
          )}
        </>
      }
    >
      {state === 'not a manager' && <Notice tone="warning">{t.campaigns.managersOnly}</Notice>}
      {state === 'loading' && <Loading label={t.catalogue.loading} />}
      {state === 'failed' && (
        <Notice
          tone="error"
          action={
            <Button variant="secondary" onClick={() => void load()}>
              {t.campaigns.retry}
            </Button>
          }
        >
          {t.catalogue.loadFailed}
        </Notice>
      )}
      {loaded !== null && loaded.offers.length === 0 && (
        <Section>
          <Text tone="muted">{t.catalogue.none}</Text>
        </Section>
      )}
      {archived > 0 && (
        <Toolbar>
          <Checkbox
            label={t.catalogue.showArchived(archived, format.count)}
            checked={showArchived}
            onChange={(event) => {
              setShowArchived(event.target.checked);
            }}
          />
        </Toolbar>
      )}
      {loaded !== null && loaded.offers.length > 0 && listed.length === 0 && (
        <Section>
          <Text tone="muted">{t.catalogue.allArchived}</Text>
        </Section>
      )}
      {loaded !== null && listed.length > 0 && (
        <RecordTable
          rows={listed}
          keyOf={(offer) => offer.offerId}
          selected={editId}
          {...(mayPublish && {
            open: {
              label: (offer: OfferRow) => t.catalogue.edit(offer.name),
              onOpen: (offer: OfferRow) => {
                if (offer.archivedAt !== null) return;
                setEditId(offer.offerId);
                setEditing(offer);
              },
            },
          })}
          columns={[
            {
              label: c.voucher,
              cell: (offer) => (
                <Stack gap="tight">
                  <Row gap="tight">
                    <Text inline tone="strong">
                      {offer.name}
                    </Text>
                    {offer.revision > 1 && (
                      <Text inline tone="caption">
                        {t.catalogue.revision(offer.revision)}
                      </Text>
                    )}
                  </Row>
                  <Text tone="caption">{offerTermsOf(offer.terms, format)}</Text>
                  <Text tone="caption">{t.catalogue.termsCount(offer.terms.conditions?.length ?? 0)}</Text>
                </Stack>
              ),
            },
            {
              label: c.given,
              cell: (offer) => (
                <Text inline tone="figures">
                  {format.count(loaded.given.get(offer.offerId) ?? 0)}
                </Text>
              ),
            },
            {
              label: c.used,
              cell: (offer) => (
                <Text inline tone="figures">
                  {format.count(loaded.used.get(offer.offerId) ?? 0)}
                </Text>
              ),
            },
            { label: c.status, cell: (offer) => (offer.archivedAt === null ? <Chip tone="ok">{t.catalogue.active}</Chip> : <Chip tone="muted">{t.catalogue.archived}</Chip>) },
          ]}
        />
      )}
      {state === 'idle' && <AutomaticOffers groupId={groupId} format={format} staff={staff} />}
      <DetailSheet
        open={sheet && loaded !== null}
        onClose={() => {
          setSheet(false);
        }}
        title={t.catalogue.newVoucher}
      >
        {loaded !== null && <NewVoucher groupId={groupId} format={format} campaigns={loaded.campaigns} defaults={defaults} preset={preset} onSaved={() => void load()} />}
      </DetailSheet>
      <DetailSheet
        open={defaultsOpen && loaded !== null}
        onClose={() => {
          setDefaultsOpen(false);
        }}
        title={t.defaultTerms.title}
      >
        {loaded !== null && (
          <SheetBody>
            <DefaultTermsForm groupId={groupId} brands={loaded.brands} defaults={defaults} onSaved={setDefaults} />
          </SheetBody>
        )}
      </DetailSheet>
      <DetailSheet
        open={editId !== null}
        onClose={() => {
          setEditId(null);
        }}
        title={t.catalogue.editTitle}
      >
        {loaded !== null && editing !== null && <EditVoucher key={editing.offerId} groupId={groupId} format={format} offer={editing} onSaved={(next) => {
          setEditing(next);
          void load();
        }} />}
      </DetailSheet>
    </Screen>
  );
}

type Saved = { readonly kind: 'saved'; readonly text: string } | { readonly kind: 'qr'; readonly name: string; readonly source: string };

/** What `set campaign` refused, in words, when adding the new voucher to a campaign. */
const refusalOf = (refusal: string) => (refusal === 'one offer only' ? t.catalogue.severalTake : refusal === 'campaign ended' ? t.campaigns.ended : strings.common.unexpected);

/** `set campaign` for a campaign as it stands, its offers keeping their weights and quantities, with `added` given too at weight 1 and no limit. */
function resetBody(row: CampaignRow, added?: string) {
  const offers = [...row.offers.map((one) => ({ offerId: one.offer.offerId, weight: one.weight, quantity: one.quantity })), ...(added === undefined ? [] : [{ offerId: added, weight: undefined, quantity: undefined }])];
  const weighted = row.offers.some((one) => one.weight !== undefined);
  const limited = row.offers.some((one) => one.quantity !== undefined);
  return {
    campaignId: row.campaignId,
    offerIds: offers.map((one) => one.offerId),
    ...(weighted && { weights: offers.map((one) => one.weight ?? 1) }),
    ...(limited && { quantities: offers.map((one) => one.quantity ?? null) }),
    campaign: row.campaign,
  };
}

function NewVoucher({ groupId, format, campaigns, defaults, preset, onSaved }: { readonly groupId: string; readonly format: MarketFormat; readonly campaigns: readonly CampaignRow[]; readonly defaults: Defaults | undefined; readonly preset: string | null; readonly onSaved: () => void }) {
  const today = format.today();
  const host = useGroupHost(groupId);
  const open = campaigns.filter((row) => !endedOf(row, today));
  const currency = format.facts.currency.symbol;
  const [name, setName] = useState('');
  const [reward, setReward] = useState<Reward>(emptyReward(0));
  const [days, setDays] = useState('30');
  const [minSpend, setMinSpend] = useState('');
  const [foodOnly, setFoodOnly] = useState(true);
  /** The orders its vouchers work on: none ticked at the start, so the manager says which. */
  const [orderTypes, setOrderTypes] = useState<readonly OrderType[]>([]);
  const [partOf, setPartOf] = useState(preset !== null && open.some((row) => row.campaignId === preset));
  const [campaignId, setCampaignId] = useState(preset ?? '');
  const [makeQr, setMakeQr] = useState(false);
  /** Its terms and conditions as staff changed them; null while they are the defaults. */
  const [ownTerms, setOwnTerms] = useState<readonly string[] | null>(null);
  const conditions = voucherTerms(ownTerms, defaults, []);
  const [problems, setProblems] = useState<RewardProblems & { readonly name?: Problem; readonly days?: Problem; readonly minSpend?: Problem; readonly orderTypes?: Problem; readonly campaign?: Problem }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  /** The command ids of this save, and the offer once published, so a retry after a dropped answer publishes nothing twice. */
  const pending = useRef<{ publish: string; readonly set: string; offerId: string | null } | null>(null);
  const q = t.eventQr;

  const submit = async () => {
    if (busy) return;
    const given = benefitOf(reward, format);
    const valid = wholeOf(days);
    const minSpendSen = minSpend.trim() === '' ? null : format.parseMoney(minSpend);
    const found = {
      ...('problems' in given && given.problems),
      ...(name.trim() === '' && { name: fieldProblem(t.catalogue.invalidName) }),
      ...(valid === null && { days: fieldProblem(t.catalogue.invalidDays) }),
      ...(minSpendSen === null && minSpend.trim() !== '' && { minSpend: fieldProblem(q.invalid.amount(currency)) }),
      ...(orderTypes.length === 0 && { orderTypes: fieldProblem(q.invalid.orderTypes) }),
      ...(partOf && campaignId === '' && { campaign: fieldProblem(t.catalogue.campaignPick) }),
    };
    setProblems(found);
    if (Object.keys(found).length > 0 || 'problems' in given || valid === null) return;
    const terms = { benefit: given.benefit, window: null, minSpendSen, foodOnly: given.benefit.kind !== 'free item' && foodOnly, validity: { kind: 'days', days: valid }, startsOn: null, orderTypes, ...conditions.publish } as const;
    pending.current ??= { publish: newCommandId(), set: newCommandId(), offerId: null };
    const ids = pending.current;
    setBusy(true);
    setFailure(undefined);
    try {
      const into = partOf ? open.find((row) => row.campaignId === campaignId) : undefined;
      if (ids.offerId === null) {
        const publish = () => command(groupId, 'crm', 'publish-offer', { name: name.trim(), terms }, ids.publish);
        let published = await publish();
        if (savedBefore(published)) {
          if (into === undefined && !makeQr) throw new SavedBefore();
          ids.publish = newCommandId();
          published = await publish();
        }
        if (published.outcome === 'unauthenticated' || published.outcome === 'not allowed') throw new SignedOut();
        if (published.outcome !== 'accepted') throw new Error(published.outcome);
        ids.offerId = (published.events.find((e) => e.kind === 'offer published')?.payload as { offerId: string }).offerId;
      }
      if (into !== undefined) {
        const set = await command(groupId, 'crm', 'set-campaign', resetBody(into, ids.offerId), ids.set);
        if (savedBefore(set)) throw new SavedBefore();
        pending.current = null;
        if (set.outcome === 'refused') setSaved({ kind: 'saved', text: t.catalogue.refused(into.campaign.name, refusalOf(set.refusal)) });
        else if (set.outcome === 'accepted') setSaved({ kind: 'saved', text: t.catalogue.savedIn(name.trim(), into.campaign.name) });
        else throw new Error(set.outcome);
      } else if (makeQr) {
        const source = freeSlug(name, takenTags(campaigns), { max: 40, fallback: 'voucher' });
        const set = await command(
          groupId,
          'crm',
          'set-campaign',
          { offerIds: [ids.offerId], campaign: { name: name.trim(), distribution: { kind: 'by link', source }, entry: { from: today, until: null, window: null }, cap: null, budgetSen: null } },
          ids.set,
        );
        if (savedBefore(set)) throw new SavedBefore();
        if (set.outcome !== 'accepted') throw new Error(set.outcome);
        pending.current = null;
        setSaved({ kind: 'qr', name: name.trim(), source });
      } else {
        pending.current = null;
        setSaved({ kind: 'saved', text: t.catalogue.saved(name.trim()) });
      }
      onSaved();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else if (error instanceof SavedBefore) {
        pending.current = null;
        setFailure(t.eventQr.alreadySaved);
      } else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.catalogue.failed);
    } finally {
      setBusy(false);
    }
  };

  if (saved?.kind === 'qr') {
    const { link, qr } = joinLinks(groupId, host, { s: saved.source }, saved.source);
    return (
      <SheetBody>
        <Text tone="strong">{t.catalogue.qrTitle(saved.name)}</Text>
        <ShareLink
          look="poster"
          link={link}
          qrLink={qr}
          testId="campaign-link"
          words={{ copy: t.campaignQr.copy, copied: t.campaignQr.copied, failed: t.campaignQr.copyFailed }}
          qr={{ label: t.campaignQr.label(link), testId: 'campaign-qr' }}
          actions={
            <>
              <Button variant="secondary" onClick={() => void saveQr(qr, saved.source, 'svg')}>
                {t.campaignQr.saveSvg}
              </Button>
              <Button variant="secondary" onClick={() => void saveQr(qr, saved.source, 'png')}>
                {t.campaignQr.savePng}
              </Button>
            </>
          }
        />
      </SheetBody>
    );
  }

  return (
    <SheetBody>
      {saved !== null && <Notice tone="info">{saved.text}</Notice>}
      <Form onSubmit={() => void submit()} submit={t.catalogue.save} busy={busy} busyLabel={t.catalogue.saving} failure={failure}>
        <TextField
          label={t.catalogue.name}
          hint={t.catalogue.nameHint}
          error={problems.name}
          maxLength={60}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <ChoiceField
          legend={q.benefitKind}
          look="chips"
          options={BENEFITS.map((kind) => ({ value: kind, label: q.benefits(currency)[kind] }))}
          value={reward.benefit}
          onValue={(benefit) => {
            setReward({ ...reward, benefit, value: '', cap: '' });
          }}
        />
        <Row fill>
          <TextField
            label={reward.benefit === 'amount off' ? q.amount(currency) : reward.benefit === 'percent off' ? q.percent : reward.benefit === 'free item' ? q.item : q.grams}
            error={problems.value}
            inputMode={reward.benefit === 'free item' ? 'text' : 'decimal'}
            value={reward.value}
            onChange={(event) => {
              setReward({ ...reward, value: event.target.value });
            }}
          />
          {reward.benefit === 'percent off' && (
            <TextField
              label={q.percentCap(currency)}
              optionalLabel={q.optional}
              error={problems.cap}
              inputMode="decimal"
              value={reward.cap}
              onChange={(event) => {
                setReward({ ...reward, cap: event.target.value });
              }}
            />
          )}
        </Row>
        <TextField
          label={q.validDays}
          hint={q.validDaysHint}
          error={problems.days}
          inputMode="numeric"
          value={days}
          onChange={(event) => {
            setDays(event.target.value);
          }}
        />
        <TextField
          label={q.minSpend(currency)}
          optionalLabel={q.optional}
          error={problems.minSpend}
          inputMode="decimal"
          value={minSpend}
          onChange={(event) => {
            setMinSpend(event.target.value);
          }}
        />
        {reward.benefit !== 'free item' && (
          <Checkbox
            label={q.foodOnly}
            checked={foodOnly}
            onChange={(event) => {
              setFoodOnly(event.target.checked);
            }}
          />
        )}
        <OrderTypesField ticked={orderTypes} onTicked={setOrderTypes} error={problems.orderTypes} />
        <TermsField lines={conditions.shown} onLines={setOwnTerms} hint={t.terms.hintNew} />
        <Checkbox
          label={t.catalogue.partOf}
          checked={partOf}
          onChange={(event) => {
            setPartOf(event.target.checked);
          }}
        />
        {partOf &&
          (open.length === 0 ? (
            <Text tone="muted">{t.catalogue.noCampaigns}</Text>
          ) : (
            <>
              <SelectField
                label={t.catalogue.campaign}
                error={problems.campaign}
                value={campaignId}
                onChange={(event) => {
                  setCampaignId(event.target.value);
                }}
              >
                {campaignId === '' && (
                  <option value="" disabled>
                    {t.catalogue.campaignPick}
                  </option>
                )}
                {open.map((row) => (
                  <option key={row.campaignId} value={row.campaignId}>
                    {`${row.campaign.name} · ${t.campaigns.kind[row.campaign.distribution.kind]}`}
                  </option>
                ))}
              </SelectField>
              <Text tone="caption">{t.catalogue.severalTake}</Text>
            </>
          ))}
        {!partOf && (
          <>
            <Checkbox
              label={t.catalogue.makeQr}
              checked={makeQr}
              onChange={(event) => {
                setMakeQr(event.target.checked);
              }}
            />
            <Text tone="caption">{t.catalogue.makeQrHint}</Text>
          </>
        )}
      </Form>
    </SheetBody>
  );
}

const PICTURE = MEDIA_SLOTS['offer-image'];

/** An upload the cloud refused, with the words to say. */
class PictureRefused extends Error {}

/**
 * An offer's picture: picked, uploaded to crm's offer-image slot, then set on
 * the offer (`set offer image`) at once, apart from the revision form; or
 * taken off. The cloud checks the type and the size again.
 */
function OfferPicture({ groupId, offer, onSet }: { readonly groupId: string; readonly offer: OfferRow; readonly onSet: (image: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const set = async (image: string | null) => {
    const outcome = await command(groupId, 'crm', 'set-offer-image', { offerId: offer.offerId, image }, newCommandId());
    if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') throw new SignedOut();
    if (outcome.outcome !== 'accepted') throw new Error(outcome.outcome);
    onSet(image);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setProblem(error instanceof Unanswered ? sayNoAnswer(error) : error instanceof PictureRefused ? error.message : t.catalogue.pictureFailed);
    } finally {
      setBusy(false);
    }
  };
  const pick = (file: File) => {
    if (!(PICTURE.types as readonly string[]).includes(file.type)) {
      setProblem(t.catalogue.pictureWrongType);
      return;
    }
    if (file.size > PICTURE.maxBytes) {
      setProblem(t.catalogue.pictureTooBig);
      return;
    }
    void run(async () => {
      const uploaded = await uploadMedia(groupId, 'crm', 'offer-image', file);
      if (!uploaded.ok) {
        if (uploaded.status === 401 || uploaded.status === 403) throw new SignedOut();
        throw new PictureRefused(uploaded.status === 413 ? t.catalogue.pictureTooBig : uploaded.status === 415 ? t.catalogue.pictureWrongType : t.catalogue.pictureFailed);
      }
      await set(uploaded.mediaId);
    });
  };
  return (
    <PictureField
      label={t.catalogue.picture}
      hint={t.catalogue.pictureHint}
      src={offer.image === null ? null : publicMediaUrl(groupId, 'crm', 'offer-image', offer.image)}
      accept={PICTURE.types}
      pickLabel={offer.image === null ? t.catalogue.picturePick : t.catalogue.pictureChange}
      removeLabel={t.catalogue.pictureRemove}
      busy={busy}
      busyLabel={t.catalogue.pictureUploading}
      {...(problem !== undefined && { error: problem })}
      onPick={pick}
      onRemove={() => void run(() => set(null))}
    />
  );
}

/** The form's reward from an offer's benefit: its kind and the value as staff would type it. */
function rewardOf(benefit: OfferRow['terms']['benefit'], format: MarketFormat): Reward {
  const typed = (minor: number) => String(minor / 10 ** format.facts.currency.minorUnits);
  const base = emptyReward(0);
  switch (benefit.kind) {
    case 'amount off':
      return { ...base, benefit: benefit.kind, value: typed(benefit.sen) };
    case 'percent off':
      return { ...base, benefit: benefit.kind, value: String(benefit.percent), cap: benefit.capSen === null ? '' : typed(benefit.capSen) };
    case 'free item':
      return { ...base, benefit: benefit.kind, value: benefit.item };
    case 'free grams':
      return { ...base, benefit: benefit.kind, value: String(benefit.grams) };
  }
}

/**
 * A voucher's next revision: its name, what it gives, its days valid (when
 * it is valid for a number of days), its least spend, food only and its
 * terms and conditions; the rest of its terms as they were. Says first that the campaigns giving it
 * give the new terms, and asks whether the vouchers already given follow them too (ticked).
 */
function EditVoucher({ groupId, format, offer, onSaved }: { readonly groupId: string; readonly format: MarketFormat; readonly offer: OfferRow; readonly onSaved: (next: OfferRow) => void }) {
  const currency = format.facts.currency.symbol;
  const { terms } = offer;
  const typed = (minor: number | null) => (minor === null ? '' : String(minor / 10 ** format.facts.currency.minorUnits));
  const [name, setName] = useState<string>(offer.name);
  const [reward, setReward] = useState<Reward>(rewardOf(terms.benefit, format));
  const [days, setDays] = useState(terms.validity.kind === 'days' ? String(terms.validity.days) : '');
  const [minSpend, setMinSpend] = useState(typed(terms.minSpendSen));
  const [foodOnly, setFoodOnly] = useState(terms.foodOnly);
  /** As the offer names them now (one published before the term reads as both). */
  const [orderTypes, setOrderTypes] = useState<readonly OrderType[]>(terms.orderTypes);
  const [conditions, setConditions] = useState<readonly string[]>(terms.conditions ?? []);
  const [alsoGiven, setAlsoGiven] = useState(true);
  const [problems, setProblems] = useState<RewardProblems & { readonly name?: Problem; readonly days?: Problem; readonly minSpend?: Problem; readonly orderTypes?: Problem }>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  /** The publish-offer id kept until an answer arrives, with the body it was sent with: a retry of that body reuses it, an edited one does not. */
  const pending = useRef<{ readonly sent: string; readonly id: string } | null>(null);
  const q = t.eventQr;

  const submit = async () => {
    if (busy) return;
    const given = benefitOf(reward, format);
    const valid = terms.validity.kind === 'days' ? wholeOf(days) : null;
    const minSpendSen = minSpend.trim() === '' ? null : format.parseMoney(minSpend);
    const found = {
      ...('problems' in given && given.problems),
      ...(name.trim() === '' && { name: fieldProblem(t.catalogue.invalidName) }),
      ...(terms.validity.kind === 'days' && valid === null && { days: fieldProblem(t.catalogue.invalidDays) }),
      ...(minSpendSen === null && minSpend.trim() !== '' && { minSpend: fieldProblem(q.invalid.amount(currency)) }),
      ...(orderTypes.length === 0 && { orderTypes: fieldProblem(q.invalid.orderTypes) }),
    };
    setProblems(found);
    if (Object.keys(found).length > 0 || 'problems' in given) return;
    const next = { ...terms, benefit: given.benefit, minSpendSen, foodOnly: given.benefit.kind !== 'free item' && foodOnly, orderTypes: [...orderTypes], validity: valid === null ? terms.validity : { kind: 'days' as const, days: valid }, conditions: linesOf(conditions) };
    const body = { offerId: offer.offerId, name: name.trim(), terms: next, vouchersGiven: alsoGiven ? 'follow' : 'keep' };
    const sent = JSON.stringify(body);
    if (pending.current?.sent !== sent) pending.current = { sent, id: newCommandId() };
    setBusy(true);
    setFailure(undefined);
    try {
      const published = await command(groupId, 'crm', 'publish-offer', body, pending.current.id);
      if (published.outcome === 'unauthenticated' || published.outcome === 'not allowed') throw new SignedOut();
      if (published.outcome !== 'accepted') throw new Error(published.outcome);
      const { revision } = published.events.find((e) => e.kind === 'offer published')?.payload as { revision: number };
      const did = published.events.find((e) => e.kind === 'offer revised')?.payload as { moved: number; keptPastLastDay: number; keptPersonalised: number } | undefined;
      pending.current = null;
      setSaved([t.catalogue.editSaved(name.trim(), revision), ...(did !== undefined && did.moved + did.keptPastLastDay + did.keptPersonalised > 0 ? [t.catalogue.editSavedGiven(did.moved, did.keptPastLastDay, did.keptPersonalised)] : [])].join(' '));
      onSaved({ ...offer, name: name.trim() as OfferRow['name'], revision, terms: next as OfferRow['terms'] });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.catalogue.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetBody>
      <OfferPicture
        groupId={groupId}
        offer={offer}
        onSet={(image) => {
          onSaved({ ...offer, image: image as OfferRow['image'] });
        }}
      />
      <Notice tone="info">{t.catalogue.editLead(offer.revision)}</Notice>
      {saved !== null && <Notice tone="info">{saved}</Notice>}
      <Form onSubmit={() => void submit()} submit={t.catalogue.editSave} busy={busy} busyLabel={t.catalogue.saving} failure={failure}>
        <TextField
          label={t.catalogue.name}
          hint={t.catalogue.nameHint}
          error={problems.name}
          maxLength={60}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <ChoiceField
          legend={q.benefitKind}
          look="chips"
          options={BENEFITS.map((kind) => ({ value: kind, label: q.benefits(currency)[kind] }))}
          value={reward.benefit}
          onValue={(benefit) => {
            setReward({ ...reward, benefit, value: '', cap: '' });
          }}
        />
        <Row fill>
          <TextField
            label={reward.benefit === 'amount off' ? q.amount(currency) : reward.benefit === 'percent off' ? q.percent : reward.benefit === 'free item' ? q.item : q.grams}
            error={problems.value}
            inputMode={reward.benefit === 'free item' ? 'text' : 'decimal'}
            value={reward.value}
            onChange={(event) => {
              setReward({ ...reward, value: event.target.value });
            }}
          />
          {reward.benefit === 'percent off' && (
            <TextField
              label={q.percentCap(currency)}
              optionalLabel={q.optional}
              error={problems.cap}
              inputMode="decimal"
              value={reward.cap}
              onChange={(event) => {
                setReward({ ...reward, cap: event.target.value });
              }}
            />
          )}
        </Row>
        {terms.validity.kind === 'days' && (
          <TextField
            label={q.validDays}
            hint={q.validDaysHint}
            error={problems.days}
            inputMode="numeric"
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
            }}
          />
        )}
        <TextField
          label={q.minSpend(currency)}
          optionalLabel={q.optional}
          error={problems.minSpend}
          inputMode="decimal"
          value={minSpend}
          onChange={(event) => {
            setMinSpend(event.target.value);
          }}
        />
        {reward.benefit !== 'free item' && (
          <Checkbox
            label={q.foodOnly}
            checked={foodOnly}
            onChange={(event) => {
              setFoodOnly(event.target.checked);
            }}
          />
        )}
        <OrderTypesField ticked={orderTypes} onTicked={setOrderTypes} error={problems.orderTypes} />
        <TermsField lines={conditions} onLines={setConditions} hint={t.terms.hintEdit} />
        <Text tone="caption">{t.catalogue.editTermsKept}</Text>
        <Checkbox
          label={t.catalogue.editGiven}
          checked={alsoGiven}
          onChange={(event) => {
            setAlsoGiven(event.target.checked);
          }}
        />
        <Text tone="caption">{t.catalogue.editGivenHint}</Text>
      </Form>
    </SheetBody>
  );
}
