import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ChoiceField, Disclosure, FieldGroup, Form, Loading, Notice, Unanswered, sayNoAnswer, Row, Screen, Section, ShareLink, Stack, Text, TextField, Toolbar, Checkbox, canIssue, canList, command, currentStaff, fieldProblem, newCommandId, newSecret, saveQr, toSignIn, type MarketFormat, type PageProps, type Problem, type SignedIn, publicLink, rowsOf, SignedOut } from '@makan/command-center/kit';
import type { OutletRow } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { CampaignResultsRow, CampaignRow, OrderType } from '../domain/index.ts';
import { MAX_OFFER_QUANTITY, MAX_PRINT_RUN_CARDS, MAX_VOUCHER_WEIGHT, SOURCE_TAG_PATTERN, WEEKDAYS, routes } from '../domain/values.ts';
import { BENEFITS, benefitOf, emptyReward, wholeOf, type Reward, type RewardProblems } from './offer.ts';
import { CampaignActions, CampaignDetail, CampaignStatus, campaignSummary, endedOf } from './campaign.tsx';
import { brandOfOffers, formatOf, useFaces } from './face.ts';
import { PrintRuns, serialOf, type CardsShown } from './print-runs.tsx';
import { freeSlug } from './slug.ts';
import { PlacementsField, checkPlacements, outletOf, refusedPlacement, takenTags, type PlacementDraft, type PlacementProblems } from './placements.tsx';
import { useStaffFrame } from './station.ts';
import { t } from './strings.ts';
import { TermsField, loadDefaults, voucherTerms, type Brand, type Defaults } from './terms.tsx';
import { summaryOf, whenOf } from './vouchers.tsx';
import { OrderTypesField } from './order-types.tsx';
import { joinLinks } from './utm.ts';
import { useGroupHost } from './host.ts';
import { crm, organisation } from './reads.ts';
import { SavedBefore, savedBefore } from './saved-before.ts';

/**
 * `/crm/campaigns` (routes.campaigns): the owner's campaigns.
 * Each campaign with how it gives its vouchers, what they are, open or
 * ended, and its results from `campaign-results` (taken, used, use rate, face
 * value used, turned away; draws pressed and claimed; for an audience
 * campaign, how many came back with the voucher against the holdout), said
 * as sentences. Ended campaigns are left out until "Show ended" is ticked,
 * then listed after the open ones;
 * the summary's given and used count the campaigns listed.
 * "New campaign" is one short form: how members get it (an event QR, a
 * voucher station's draws, printed cards, or on joining), one to ten vouchers
 * and, for several, whether a member gets all or one at random; printed cards
 * give each voucher on a range of cards instead. It publishes an offer per
 * voucher and sets the campaign; an event QR shows its QR and link to print or
 * copy, a draw the link a manager opens on the voucher station, printed cards
 * make their print run and show it.
 */

type Weekday = (typeof WEEKDAYS)[number];

interface Listed {
  readonly campaigns: readonly CampaignRow[];
  readonly outlets: readonly OutletRow[];
  readonly brands: readonly Brand[];
  readonly results: ReadonlyMap<string, CampaignResultsRow>;
  readonly defaults: Defaults | undefined;
}

type View = { readonly kind: 'list' } | { readonly kind: 'new'; readonly gives?: Gives } | { readonly kind: 'cards'; readonly campaignId: string } | { readonly kind: 'qr'; readonly name: string; readonly source: string; readonly brand: string | null } | { readonly kind: 'station'; readonly name: string } | { readonly kind: 'detail'; readonly campaignId: string };



const percentOf = (part: number, whole: number) => (whole === 0 ? '0%' : `${String(Math.round((part / whole) * 100))}%`);

export default function CampaignsPage({ groupId }: PageProps<typeof routes.campaigns>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [listed, setListed] = useState<Listed | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'failed' | 'not a manager'>('loading');
  const [failure, setFailure] = useState<string>();
  const [view, setView] = useState<View>({ kind: 'list' });
  /** What the cards view shows, which its lead follows: a sheet to print is named only once a run has one. */
  const [cardsShown, setCardsShown] = useState<CardsShown>('none');
  /** Whether the list shows the ended campaigns too: left out until ticked. */
  const [showEnded, setShowEnded] = useState(false);
  const faces = useFaces(groupId);
  const format = formatOf(faces);
  /** Making campaigns is a manager's: a cashier reads them only. */
  const manages = canIssue(staff, 'crm', 'set-campaign');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const who = await currentStaff();
      if (who === null) throw new SignedOut();
      setStaff(who);
      if (!canList(who, 'crm', 'campaigns')) {
        setState('not a manager');
        return;
      }
      const [campaigns, outlets, brands, results, defaults] = await Promise.all([
        crm.show(groupId, 'campaigns', { limit: 500 }).then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.brands, { limit: 500 }).then((o) => rowsOf(o)),
        crm.show(groupId, 'campaign-results', { limit: 500 }).then((o) => rowsOf(o)),
        loadDefaults(groupId),
      ]);
      setListed({ campaigns: [...campaigns].sort((a, b) => b.setAt.localeCompare(a.setAt)), outlets, brands, results: new Map(results.map((row) => [row.campaignId, row])), defaults });
      setState('idle');
    } catch (error) {
      if (error instanceof SignedOut) {
        toSignIn();
        return;
      }
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.campaigns.loadFailed);
      setState('failed');
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const back = () => {
    setView({ kind: 'list' });
    void load();
  };
  const frame = useStaffFrame(groupId, staff, back);

  const cardsOf = view.kind === 'cards' ? listed?.campaigns.find((row) => row.campaignId === view.campaignId) : undefined;
  const detailOf = view.kind === 'detail' ? listed?.campaigns.find((row) => row.campaignId === view.campaignId) : undefined;
  const today = format.today();
  const open = listed?.campaigns.filter((row) => !endedOf(row, today)) ?? [];
  const endedRows = listed?.campaigns.filter((row) => endedOf(row, today)) ?? [];
  const ended = endedRows.length;
  const shown = showEnded ? [...open, ...endedRows] : open;
  const sum = (of: (row: CampaignResultsRow) => number) =>
    shown.reduce((total, row) => {
      const results = listed?.results.get(row.campaignId);
      return total + (results === undefined ? 0 : of(results));
    }, 0);
  const listSummary =
    listed === null
      ? undefined
      : t.campaigns.summary(
          open.length,
          ended,
          showEnded,
          sum((row) => row.issued),
          sum((row) => row.redeemed),
          format.count,
        );
  const { title, lead } =
    view.kind === 'detail' && detailOf !== undefined
      ? { title: detailOf.campaign.name, lead: undefined }
      : view.kind === 'new'
      ? { title: t.eventQr.title, lead: undefined }
      : view.kind === 'qr'
        ? { title: view.name, lead: t.campaignQr.lead }
        : view.kind === 'station'
          ? { title: view.name, lead: t.stationLink.lead }
          : view.kind === 'cards' && cardsOf !== undefined
            ? { title: cardsOf.campaign.name, lead: { none: t.printRuns.leadNone, cash: t.printRuns.cash.page, other: t.printRuns.lead }[cardsShown] }
            : { title: t.campaigns.title, lead: undefined };

  return (
    <Screen
      kind="office"
      wide={view.kind === 'list' || view.kind === 'detail'}
      configures={view.kind === 'qr' || view.kind === 'station' ? false : view.kind}
      title={title}
      {...(lead !== undefined && { lead })}
      {...(view.kind === 'list' && state === 'idle' && listSummary !== undefined && { summary: listSummary })}
      {...(detailOf !== undefined && { summary: campaignSummary(detailOf, listed?.results.get(detailOf.campaignId), format), badge: <CampaignStatus row={detailOf} format={format} />, crumb: { label: t.campaign.crumb, onBack: back } })}
      staff={frame}
      actions={
        view.kind === 'list' && manages ? (
          <Button
            icon="plus"
            onClick={() => {
              setView({ kind: 'new' });
            }}
          >
            {t.campaigns.newCampaign}
          </Button>
        ) : (
          detailOf !== undefined && <CampaignActions groupId={groupId} row={detailOf} results={listed?.results.get(detailOf.campaignId)} format={format} mayAdd={canIssue(staff, 'crm', 'publish-offer')} mayEnd={canIssue(staff, 'crm', 'end-campaign')} onEnded={() => void load()} />
        )
      }
    >
      {view.kind === 'list' && (
        <>
          {state === 'not a manager' && <Notice tone="warning">{t.campaigns.managersOnly}</Notice>}
          {state === 'loading' && <Loading label={t.campaigns.loading} />}
          {state === 'failed' && failure !== undefined && (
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
          {state === 'idle' && manages && listed !== null && !listed.campaigns.some((row) => row.campaign.distribution.kind === 'on join' && !endedOf(row, format.today())) && (
            <Notice
              tone="warning"
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setView({ kind: 'new', gives: 'on join' });
                  }}
                >
                  {t.campaigns.makeOnJoin}
                </Button>
              }
            >
              {t.campaigns.noOnJoin}
            </Notice>
          )}
          {state === 'idle' && listed !== null && listed.campaigns.length === 0 && (
            <Section>
              <Text tone="muted">{t.campaigns.none}</Text>
            </Section>
          )}
          {state === 'idle' && ended > 0 && (
            <Toolbar>
              <Checkbox
                label={t.campaigns.showEnded(ended, format.count)}
                checked={showEnded}
                onChange={(event) => {
                  setShowEnded(event.target.checked);
                }}
              />
            </Toolbar>
          )}
          {state === 'idle' && listed !== null && listed.campaigns.length > 0 && shown.length === 0 && (
            <Section>
              <Text tone="muted">{t.campaigns.allEnded}</Text>
            </Section>
          )}
          {state === 'idle' && listed !== null && shown.length > 0 && (
            <Stack>
              {shown.map((row) => (
                <CampaignCard
                  key={row.campaignId}
                  groupId={groupId}
                  format={format}
                  row={row}
                  results={listed.results.get(row.campaignId)}
                  mayEnd={canIssue(staff, 'crm', 'end-campaign')}
                  onQr={(source) => {
                    setView({ kind: 'qr', name: row.campaign.name, source, brand: brandOfOffers(row.offers) });
                  }}
                  onStation={() => {
                    setView({ kind: 'station', name: row.campaign.name });
                  }}
                  onCards={() => {
                    setView({ kind: 'cards', campaignId: row.campaignId });
                  }}
                  onDetail={() => {
                    setView({ kind: 'detail', campaignId: row.campaignId });
                  }}
                  onEnded={() => void load()}
                />
              ))}
            </Stack>
          )}
        </>
      )}
      {view.kind === 'new' && (
        <CampaignForm
          groupId={groupId}
          format={format}
          gives={view.gives ?? 'by link'}
          outlets={listed?.outlets ?? []}
          brands={listed?.brands ?? []}
          defaults={listed?.defaults}
          taken={takenTags(listed?.campaigns ?? [])}
          onMade={(made) => {
            if (made.gives === 'by link') setView({ kind: 'qr', name: made.name, source: made.source, brand: made.brand });
            else if (made.gives === 'by draw') setView({ kind: 'station', name: made.name });
            else if (made.gives === 'by card') {
              setView({ kind: 'cards', campaignId: made.campaignId });
              void load();
            } else back();
          }}
          onCancel={back}
        />
      )}
      {view.kind === 'detail' && (detailOf === undefined ? <Loading label={t.campaigns.loading} /> : <CampaignDetail groupId={groupId} row={detailOf} results={listed?.results.get(detailOf.campaignId)} format={format} taken={takenTags(listed?.campaigns ?? [], detailOf.campaignId)} mayEdit={manages} onChanged={() => void load()} outlets={listed?.outlets ?? []} />)}
      {view.kind === 'qr' && <CampaignQr groupId={groupId} source={view.source} brand={view.brand} onBack={back} />}
      {view.kind === 'station' && <StationLink groupId={groupId} onBack={back} />}
      {view.kind === 'cards' && (cardsOf === undefined ? <Loading label={t.printRuns.loading} /> : <PrintRuns groupId={groupId} format={format} campaign={cardsOf} onShown={setCardsShown} mayPrint={canIssue(staff, 'crm', 'print-cards')} mayVoid={canIssue(staff, 'crm', 'void-cards')} onBack={back} />)}
    </Screen>
  );
}

function CampaignCard({
  groupId,
  format,
  row,
  results,
  mayEnd,
  onQr,
  onStation,
  onCards,
  onDetail,
  onEnded,
}: {
  readonly groupId: string;
  readonly format: MarketFormat;
  readonly row: CampaignRow;
  readonly results: CampaignResultsRow | undefined;
  readonly mayEnd: boolean;
  readonly onQr: (source: string) => void;
  readonly onStation: () => void;
  readonly onCards: () => void;
  readonly onDetail: () => void;
  readonly onEnded: () => void;
}) {
  const [ending, setEnding] = useState<'idle' | 'confirm' | 'busy' | 'failed'>('idle');
  /** While asked to confirm, the card shows only End now and Keep open, side by side. */
  const confirming = ending === 'confirm' || ending === 'busy';
  const pending = useRef<string | null>(null);
  const { campaign } = row;
  const today = format.today();
  const ended = endedOf(row, today);
  const issued = results?.issued ?? 0;
  const redeemed = results?.redeemed ?? 0;
  const countOf = (reasons: readonly (keyof NonNullable<typeof results>['withheld'])[]) => reasons.reduce((sum, reason) => sum + (results?.withheld[reason] ?? 0), 0);
  const turnedAway = countOf(['campaign not open', 'campaign ended', 'campaign full', 'over budget']);
  const cardsTurnedAway = countOf(['card used', 'card void']);
  const { distribution } = campaign;
  const [first] = row.offers;
  /** A money value is only honest for a fixed amount off or a capped percent off; the rest count what they gave. */
  const facedOf = (benefit: CampaignRow['offers'][number]['terms']['benefit']) => benefit.kind === 'amount off' || (benefit.kind === 'percent off' && benefit.capSen !== null);
  const inMoney = row.offers.some((offer) => facedOf(offer.terms.benefit));
  /** How many of each voucher were given, when there are several: together they make the taken figure. */
  const given = row.offers.length < 2 ? [] : row.offers.flatMap((offer) => {
    const count = results?.issuedByOffer[offer.offer.offerId] ?? 0;
    return count > 0 ? [{ count, what: summaryOf(offer.terms, format) }] : [];
  });
  /** What gram, item and uncapped percent vouchers were used for, which no money value says. */
  const used = row.offers.flatMap((offer) => {
    const count = results?.redeemedByOffer[offer.offer.offerId] ?? 0;
    return count > 0 && !facedOf(offer.terms.benefit) ? [{ count, what: summaryOf(offer.terms, format) }] : [];
  });
  /** A voucher's when and least weight say the campaign's only when every voucher has the same; else each voucher's own page says it. */
  const whenKey = (terms: CampaignRow['offers'][number]['terms']) => [terms.startsOn ?? '', terms.window?.weekdays.join(',') ?? '', terms.window?.hours?.from ?? '', terms.window?.hours?.until ?? ''].join('|');
  const sharedWhen = first !== undefined && row.offers.every((offer) => whenKey(offer.terms) === whenKey(first.terms));
  const sharedGrams = first?.terms.minSpendGrams !== undefined && row.offers.every((offer) => offer.terms.minSpendGrams === first.terms.minSpendGrams);
  const terms = [
    t.campaigns.kind[distribution.kind],
    distribution.kind === 'by card' ? t.campaigns.givesPerCard(row.offers.map((offer) => summaryOf(offer.terms, format))) : t.campaigns.gives(row.offers.map((offer) => summaryOf(offer.terms, format)), campaign.rule),
    ...(first === undefined || !sharedWhen ? [] : whenOf({ terms: first.terms, validFrom: first.terms.startsOn === null ? null : (format.startOf(first.terms.startsOn) as CampaignRow['setAt']), expiresAt: null }, format).filter((part) => part !== t.voucher.noEnd)),
    ...(first?.terms.minSpendGrams === undefined || !sharedGrams ? [] : [t.voucher.minGrams(first.terms.minSpendGrams)]),
  ].join(' · ');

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

  const status = <CampaignStatus row={row} format={format} />;
  const opens = !confirming && (distribution.kind === 'by card' ? (
    <Button variant="secondary" onClick={onCards}>
      {t.campaigns.cards}
    </Button>
  ) : distribution.kind === 'by draw' && !ended ? (
    <Button variant="secondary" onClick={onStation}>
      {t.campaigns.station}
    </Button>
  ) : distribution.kind === 'by link' && !ended ? (
    <Button
      variant="secondary"
      onClick={() => {
        onQr(distribution.source);
      }}
    >
      {t.campaigns.showQr}
    </Button>
  ) : null);
  const endable = !ended && mayEnd;

  return (
    <Section title={campaign.name} aside={status} testId="campaign">
      <Text tone="muted">{terms}</Text>
      <Stack gap="tight">
        <Text>
          <strong data-testid="campaign-taken">{format.count(issued)}</strong> {t.campaigns.taken}
          {t.campaigns.and}
          <strong data-testid="campaign-used">{format.count(redeemed)}</strong> {t.campaigns.used(percentOf(redeemed, issued))}
          {inMoney && (
            <>
              {' '}
              <strong>{format.money(results?.faceSenRedeemed ?? 0)}</strong> {t.campaigns.valueUsed}
            </>
          )}
        </Text>
        {given.length > 0 && <Text>{t.campaigns.given(given, format.count)}</Text>}
        {used.length > 0 && <Text>{t.campaigns.usedSplit(used, format.count)}</Text>}
        {distribution.kind === 'by draw' && <Text>{t.campaigns.drawn(results?.drawn ?? 0, results?.claimed ?? 0, format.count)}</Text>}
        {turnedAway > 0 && <Text>{t.campaigns.turnedAway(turnedAway)}</Text>}
        {cardsTurnedAway > 0 && <Text>{t.campaigns.cardsTurnedAway(cardsTurnedAway)}</Text>}
        {distribution.kind === 'to audience' && results !== undefined && results.treated + results.holdout > 0 && <Text>{t.campaigns.lift(percentOf(results.treatedVisited, results.treated), percentOf(results.holdoutVisited, results.holdout))}</Text>}
      </Stack>
      <Row gap="tight">
          {!confirming && (
            <Button variant="secondary" onClick={onDetail}>
              {t.campaigns.details}
            </Button>
          )}
          {opens}
          {endable &&
            (confirming ? (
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
            ) : (
              <Button
                variant="danger"
                onClick={() => {
                  setEnding('confirm');
                }}
              >
                {t.campaigns.end}
              </Button>
            ))}
        </Row>
      {ending === 'failed' && <Notice tone="error">{t.campaigns.endFailed}</Notice>}
    </Section>
  );
}

/** A sensible link name for a campaign called `name`, one no other campaign uses. */
const sourceFor = (name: string, taken: ReadonlySet<string>) => freeSlug(name, taken, { max: 40, fallback: 'event' });

type Gives = 'by link' | 'by draw' | 'by card' | 'on join' | 'referral' | 'by game';
const GIVES = ['by link', 'by draw', 'by card', 'on join', 'referral', 'by game'] as const satisfies readonly Gives[];
type ReferralTrigger = 'on sign-up' | 'on first redemption';
/** The routes besides a plain sign-up a joining voucher can also give on. */
const ROUTES = ['event QR', 'draw', 'printed card', 'referral'] as const;
type Route = (typeof ROUTES)[number];
type ReferralTo = 'inviter' | 'invitee' | 'both';
type Rule = 'all' | 'random one';

/** The rewards one inviter may earn, until the manager types another; unused when only the invitee is rewarded. */
const PER_INVITER = 10;

type FormProblems = Partial<Record<'name' | 'days' | 'validDays' | 'hours' | 'minSpend' | 'until' | 'campaignCap' | 'budget' | 'source' | 'minGrams' | 'perInviter' | 'referral' | 'prefix' | 'digits' | 'first' | 'perMember' | 'orderTypes', Problem>> & { readonly rewards?: Readonly<Record<number, RewardProblems>> };

;


function CampaignForm({
  groupId,
  format,
  gives: initial,
  outlets,
  brands,
  defaults,
  taken,
  onMade,
  onCancel,
}: {
  readonly groupId: string;
  readonly format: MarketFormat;
  readonly gives: Gives;
  readonly outlets: readonly OutletRow[];
  readonly brands: readonly Brand[];
  /** The default terms each voucher starts with, for the brands ticked. */
  readonly defaults: Defaults | undefined;
  readonly taken: ReadonlySet<string>;
  readonly onMade: (made: { readonly name: string; readonly gives: Gives; readonly source: string; readonly campaignId: string; readonly brand: string | null }) => void;
  readonly onCancel: () => void;
}) {
  const currency = format.facts.currency.symbol;
  const [name, setName] = useState('');
  const [gives, setGives] = useState<Gives>(initial);
  const [rewards, setRewards] = useState<readonly Reward[]>([emptyReward(1)]);
  const [rule, setRule] = useState<Rule>('all');
  const [days, setDays] = useState<readonly Weekday[]>(WEEKDAYS);
  const [validDays, setValidDays] = useState('7');
  const [foodOnly, setFoodOnly] = useState(true);
  /** The orders its vouchers work on: none ticked at the start, so the manager says which. */
  const [orderTypes, setOrderTypes] = useState<readonly OrderType[]>([]);
  const [onePerMember, setOnePerMember] = useState(false);
  const [placements, setPlacements] = useState<readonly PlacementDraft[]>([]);
  /** The outlet the campaign's own QR stands at, '' for none. */
  const [ownOutlet, setOwnOutlet] = useState('');
  const [placementProblems, setPlacementProblems] = useState<PlacementProblems>({});
  const [hoursFrom, setHoursFrom] = useState('');
  const [hoursUntil, setHoursUntil] = useState('');
  const [minSpend, setMinSpend] = useState('');
  const [minGrams, setMinGrams] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [from, setFrom] = useState(() => format.today());
  const [until, setUntil] = useState('');
  const [cap, setCap] = useState('');
  const [budget, setBudget] = useState('');
  const [only, setOnly] = useState<readonly string[]>([]);
  const [forBrands, setForBrands] = useState<readonly string[]>([]);
  // The client's deck: everyone who joins gets the joining voucher, whichever way they came.
  const [alsoOn, setAlsoOn] = useState<readonly Route[]>(ROUTES);
  const [source, setSource] = useState<string | null>(null);
  const [prefix, setPrefix] = useState('');
  const [digits, setDigits] = useState('4');
  const [first, setFirst] = useState('1');
  const [perMember, setPerMember] = useState('1');
  // The client's referral (deck p.7): paid as the friend joins, to both.
  const [trigger, setTrigger] = useState<ReferralTrigger>('on sign-up');
  const [to, setTo] = useState<ReferralTo>('both');
  const [perInviter, setPerInviter] = useState(String(PER_INVITER));
  const [problems, setProblems] = useState<FormProblems>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const pending = useRef<{ readonly offers: Map<number, { commandId: string; offerId: string | null }>; campaign: string; campaignId: string | null; readonly print: { readonly commandId: string; readonly secret: string } } | null>(null);
  const link = source ?? sourceFor(name, taken);
  const several = rewards.length > 1;
  const cards = gives === 'by card';
  const weighted = several && !cards && rule === 'random one';
  const counts = rewards.map((reward) => wholeOf(reward.count));
  const total = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
  const firstSerial = /^\d+$/.test(first.trim()) ? Number(first.trim()) : null;
  const width = wholeOf(digits);
  const foodOnlyApplies = rewards.some((reward) => reward.benefit !== 'free item');

  const weights = rewards.map((reward) => wholeOf(reward.weight));
  /** How many of each voucher to issue, as typed: null for no limit (empty), undefined for what is no whole number. */
  const quantities = rewards.map((reward) => (reward.quantity.trim() === '' ? null : (wholeOf(reward.quantity) ?? undefined)));
  const weightTotal = weights.every((weight) => weight !== null && weight >= 1) ? weights.reduce<number>((sum, weight) => sum + (weight ?? 0), 0) : null;
  /** A voucher's chance from the weights as typed, once every one is a whole number from 1. */
  const chanceOf = (at: number) => {
    const weight = weights[at];
    return weightTotal === null || weight == null ? null : t.campaign.chance(format.count(weight), format.count(weightTotal), percentOf(weight, weightTotal));
  };

  const change = (key: number, next: Partial<Reward>) => {
    setRewards(rewards.map((reward) => (reward.key === key ? { ...reward, ...next } : reward)));
  };

  const pickGives = (next: Gives) => {
    setGives(next);
    if (next === 'referral') setRewards(rewards.slice(0, 1));
    setRule(next === 'by draw' && several ? 'random one' : next === 'by card' ? 'all' : rule);
  };

  const addReward = () => {
    setRewards([...rewards, emptyReward(Math.max(...rewards.map((reward) => reward.key)) + 1)]);
    if (gives === 'by draw' && !several) setRule('random one');
  };

  const submit = async () => {
    const found: { -readonly [K in keyof FormProblems]: FormProblems[K] } = {};
    if (name.trim() === '') found.name = fieldProblem(t.eventQr.invalid.name);
    const offered = rewards.map((reward) => ({ reward, given: benefitOf(reward, format) }));
    const rewardProblems = Object.fromEntries(offered.flatMap(({ reward, given }) => ('problems' in given ? [[reward.key, given.problems]] : [])));
    if (Object.keys(rewardProblems).length > 0) found.rewards = rewardProblems;
    if (days.length === 0) found.days = fieldProblem(t.eventQr.invalid.days);
    if (orderTypes.length === 0) found.orderTypes = fieldProblem(t.eventQr.invalid.orderTypes);
    const valid = wholeOf(validDays);
    if (valid === null) found.validDays = fieldProblem(t.eventQr.invalid.validDays);
    const hours = hoursFrom === '' && hoursUntil === '' ? null : { from: hoursFrom, until: hoursUntil };
    if (hours !== null && (hours.from === '' || hours.until === '' || hours.from >= hours.until)) found.hours = fieldProblem(t.eventQr.invalid.hours);
    const minSpendSen = minSpend.trim() === '' ? null : format.parseMoney(minSpend);
    if (minSpendSen === null && minSpend.trim() !== '') found.minSpend = fieldProblem(t.eventQr.invalid.amount(currency));
    const minSpendGrams = minGrams.trim() === '' ? null : wholeOf(minGrams);
    if (minSpendGrams === null && minGrams.trim() !== '') found.minGrams = fieldProblem(t.eventQr.invalid.whole);
    if (until !== '' && until < from) found.until = fieldProblem(t.eventQr.invalid.until);
    const campaignCap = cap.trim() === '' ? null : wholeOf(cap);
    if (campaignCap === null && cap.trim() !== '') found.campaignCap = fieldProblem(t.eventQr.invalid.whole);
    const budgetSen = budget.trim() === '' ? null : format.parseMoney(budget);
    if (budgetSen === null && budget.trim() !== '') found.budget = fieldProblem(t.eventQr.invalid.amount(currency));
    if (gives === 'by link' && !SOURCE_TAG_PATTERN.test(link)) found.source = fieldProblem(t.eventQr.invalid.source);
    const limitPerMember = perMember.trim() === '' ? null : wholeOf(perMember);
    const rewardsPerInviter = wholeOf(perInviter);
    if (gives === 'referral' && to !== 'invitee' && (rewardsPerInviter === null || rewardsPerInviter > 100)) found.perInviter = fieldProblem(t.eventQr.invalid.perInviter);
    if (weighted)
      rewards.forEach((reward, at) => {
        const weight = weights[at] ?? null;
        if (weight === null || weight < 1 || weight > MAX_VOUCHER_WEIGHT) found.rewards = { ...found.rewards, [reward.key]: { ...found.rewards?.[reward.key], weight: fieldProblem(t.eventQr.invalid.weight(MAX_VOUCHER_WEIGHT)) } };
      });
    if (!cards)
      rewards.forEach((reward, at) => {
        const quantity = quantities[at];
        if (quantity === undefined || (quantity !== null && (quantity < 1 || quantity > MAX_OFFER_QUANTITY))) found.rewards = { ...found.rewards, [reward.key]: { ...found.rewards?.[reward.key], quantity: fieldProblem(t.eventQr.invalid.quantity(MAX_OFFER_QUANTITY, format.count)) } };
      });
    if (cards) {
      rewards.forEach((reward, at) => {
        if (counts[at] === null) found.rewards = { ...found.rewards, [reward.key]: { ...found.rewards?.[reward.key], count: fieldProblem(t.eventQr.invalid.cards) } };
      });
      if (!SERIAL_PREFIX.test(prefix)) found.prefix = fieldProblem(t.eventQr.invalid.prefix);
      if (firstSerial === null) found.first = fieldProblem(t.eventQr.invalid.first);
      if (width === null || width > 8) found.digits = fieldProblem(t.eventQr.invalid.digits);
      else if (firstSerial !== null && firstSerial + total - 1 >= 10 ** width) found.digits = fieldProblem(t.eventQr.invalid.moreDigits);
      if (total > MAX_PRINT_RUN_CARDS) found.rewards = { ...found.rewards, [rewards.at(-1)?.key ?? 0]: { count: fieldProblem(t.eventQr.invalid.tooMany(MAX_PRINT_RUN_CARDS, format.count)) } };
      if (limitPerMember === null && perMember.trim() !== '') found.perMember = fieldProblem(t.eventQr.invalid.whole);
    }
    setProblems(found);
    /** The tags a placement may not use: other campaigns', and this campaign's own link. */
    const reserved = new Set([...taken, link]);
    const placed = gives === 'by link' ? checkPlacements(placements, taken, link) : { placements: [], problems: {} };
    setPlacementProblems(placed.problems);
    if (Object.keys(placed.problems).length > 0) return;
    if (Object.keys(found).some((key) => ['hours', 'minSpend', 'minGrams', 'until', 'campaignCap', 'budget', 'source'].includes(key))) setMore(true);
    if (Object.keys(found).length > 0 || valid === null || (gives === 'referral' && rewardsPerInviter === null)) return;

    const window = days.length === 7 && hours === null ? null : { weekdays: days, hours };
    const offers = offered.flatMap(({ reward, given }) => {
      if ('problems' in given) return [];
      const at = outlets.filter((outlet) => only.includes(outlet.outletId)).map(({ outletId, name }) => ({ outletId, name }));
      const ofBrands = brands.filter((brand) => forBrands.includes(brand.brandId)).map(({ brandId, name }) => ({ brandId, name }));
      const terms = { benefit: given.benefit, window, minSpendSen, foodOnly: given.benefit.kind !== 'free item' && foodOnly, validity: { kind: 'days', days: valid }, startsOn: startsOn === '' ? null : startsOn, orderTypes, ...(minSpendGrams !== null && { minSpendGrams }), ...(at.length > 0 && { outlets: at }), ...(ofBrands.length > 0 && { brands: ofBrands }), ...voucherTerms(reward.terms, defaults, forBrands).publish } as const;
      return [{ key: reward.key, name: several ? summaryOf(terms, format) : name.trim(), terms }];
    });
    const distribution = gives === 'by link' ? { kind: 'by link', source: link, ...outletOf(ownOutlet) } : gives === 'referral' ? { kind: gives, rewardsPerInviter: to === 'invitee' ? PER_INVITER : rewardsPerInviter, trigger, to } : gives === 'on join' ? { kind: gives, alsoOn } : { kind: gives };
    const campaign = { name: name.trim(), distribution, rule: several && !cards && gives !== 'by game' ? rule : 'all', ...(cards && { limitPerMember }), ...(gives === 'by game' && { limitPerMember: null }), ...(gives === 'by link' && { onePerMember }), entry: { from, until: until === '' ? null : until, window: null }, cap: campaignCap, budgetSen };
    pending.current ??= { offers: new Map(), campaign: newCommandId(), campaignId: null, print: { commandId: newCommandId(), secret: newSecret() } };
    const ids = pending.current;
    setBusy(true);
    setFailure(undefined);
    try {
      const offerIds: string[] = [];
      for (const offer of offers) {
        const known = ids.offers.get(offer.key) ?? { commandId: newCommandId(), offerId: null };
        ids.offers.set(offer.key, known);
        if (known.offerId === null) {
          const publish = () => command(groupId, 'crm', 'publish-offer', { name: offer.name, terms: offer.terms }, known.commandId);
          let published = await publish();
          if (savedBefore(published)) {
            known.commandId = newCommandId();
            published = await publish();
          }
          if (published.outcome === 'unauthenticated' || published.outcome === 'not allowed') throw new SignedOut();
          if (published.outcome !== 'accepted') throw new Error(published.outcome);
          known.offerId = (published.events.find((e) => e.kind === 'offer published')?.payload as { offerId: string }).offerId;
        }
        offerIds.push(known.offerId);
      }
      if (ids.campaignId === null) {
        // A placement's own voucher is named by its offer, known once the vouchers are published.
        const offerOf = (key: string) => ids.offers.get(Number(key))?.offerId ?? null;
        const listed = placed.placements.map((one) => ({ name: one.name, source: one.source, ...(one.voucher !== '' && offerOf(one.voucher) !== null && { offer: offerOf(one.voucher) }), ...outletOf(one.outlet) }));
        const withPlacements = listed.length > 0 ? { ...campaign, distribution: { kind: 'by link', source: link, ...outletOf(ownOutlet), placements: listed } } : campaign;
        const set = await command(groupId, 'crm', 'set-campaign', { offerIds, ...(weighted && { weights }), ...(!cards && quantities.some((quantity) => quantity != null) && { quantities: quantities.map((quantity) => quantity ?? null) }), campaign: withPlacements }, ids.campaign);
        if (set.outcome === 'unauthenticated' || set.outcome === 'not allowed') throw new SignedOut();
        const onPlacement = set.outcome === 'refused' ? refusedPlacement(set.refusal, 'detail' in set ? set.detail : undefined, placements, reserved) : null;
        if (onPlacement !== null) {
          ids.campaign = newCommandId();
          setPlacementProblems(onPlacement);
          return;
        }
        if (set.outcome === 'refused' && (set.refusal === 'source in use' || set.refusal === 'ends before it starts' || set.refusal === 'referral campaign open')) {
          ids.campaign = newCommandId();
          if (set.refusal === 'referral campaign open') setProblems({ referral: fieldProblem(t.eventQr.refused[set.refusal]) });
          else if (set.refusal === 'source in use') {
            setMore(true);
            setProblems({ source: fieldProblem(t.eventQr.refused[set.refusal]) });
          } else setProblems({ until: fieldProblem(t.eventQr.refused[set.refusal]) });
          return;
        }
        if (savedBefore(set)) throw new SavedBefore();
        if (set.outcome !== 'accepted') throw new Error(set.outcome);
        ids.campaignId = (set.events.find((e) => e.kind === 'campaign set')?.payload as { campaignId: string }).campaignId;
      }
      if (cards && firstSerial !== null && width !== null) {
        const ranges = offerIds.map((offerId, at) => {
          const label = rewards[at]?.label.trim() ?? '';
          return { count: counts[at] ?? 0, offerId, ...(label !== '' && { label }) };
        });
        const printed = await command(groupId, 'crm', 'print-cards', { campaignId: ids.campaignId, prefix, digits: width, first: firstSerial, ranges, secret: ids.print.secret }, ids.print.commandId);
        if (printed.outcome === 'unauthenticated' || printed.outcome === 'not allowed') throw new SignedOut();
        if (savedBefore(printed)) throw new SavedBefore();
        if (printed.outcome !== 'accepted') throw new Error(printed.outcome);
      }
      pending.current = null;
      onMade({ name: name.trim(), gives, source: link, campaignId: ids.campaignId, brand: forBrands.length === 1 ? (forBrands[0] ?? null) : null });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else if (error instanceof SavedBefore) {
        // Its ids name what the cloud kept: a new make starts with new ones, never a second copy under these.
        pending.current = null;
        setFailure(t.eventQr.alreadySaved);
      } else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.eventQr.failed[gives]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section lead={t.eventQr.lead[gives]}>
      <Form
        onSubmit={() => void submit()}
        submit={t.eventQr.submit[gives]}
        busy={busy}
        busyLabel={t.eventQr.submitting[gives]}
        failure={failure}
        also={
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {t.eventQr.cancel}
          </Button>
        }
      >
        <TextField
          label={t.eventQr.name}
          hint={t.eventQr.nameHint}
          error={problems.name}
          maxLength={60}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <ChoiceField legend={t.eventQr.gives} look="chips" options={GIVES.map((kind) => ({ value: kind, label: t.eventQr.givesBy[kind] }))} value={gives} onValue={pickGives} />
        {several && !cards && <ChoiceField legend={t.eventQr.rule} hint={t.eventQr.ruleHint} look="chips" options={(['all', 'random one'] as const).map((kind) => ({ value: kind, label: t.eventQr.rules[kind] }))} value={rule} onValue={setRule} />}
        {rewards.map((reward, at) => (
          <RewardFields
            key={reward.key}
            currency={currency}
            reward={reward}
            title={several ? t.eventQr.rewardN(at + 1) : t.eventQr.benefit}
            problems={problems.rewards?.[reward.key] ?? {}}
            cards={cards}
            weighted={weighted}
            chance={chanceOf(at)}
            terms={voucherTerms(reward.terms, defaults, forBrands).shown}
            onChange={(next) => {
              change(reward.key, next);
            }}
            onRemove={
              several
                ? () => {
                    setRewards(rewards.filter((other) => other.key !== reward.key));
                  }
                : undefined
            }
          />
        ))}
        {rewards.length < MAX_REWARDS && gives !== 'referral' && (
          <Row>
            <Button type="button" variant="secondary" onClick={addReward}>
              {t.eventQr.addReward}
            </Button>
          </Row>
        )}
        {gives === 'by link' && <PlacementsField rows={placements} vouchers={several ? rewards.map((reward, at) => ({ value: String(reward.key), label: t.eventQr.rewardN(at + 1) })) : []} problems={placementProblems} taken={new Set([...taken, link])} onRows={setPlacements} outlets={outlets} ownOutlet={ownOutlet} onOwnOutlet={setOwnOutlet} />}
        {gives === 'on join' && <ChoiceField legend={t.eventQr.alsoOn} hint={t.eventQr.alsoOnHint} look="list" multiple options={ROUTES.map((route) => ({ value: route, label: t.eventQr.routes[route] }))} value={alsoOn} onValue={setAlsoOn} />}
        {gives === 'referral' && <ReferralTerms trigger={trigger} to={to} perInviter={perInviter} problems={problems} onTrigger={setTrigger} onTo={setTo} onPerInviter={setPerInviter} />}
        {cards && <CardFormat count={format.count} prefix={prefix} digits={digits} first={first} perMember={perMember} problems={problems} serials={firstSerial !== null && width !== null && total > 0 ? [serialOf({ prefix, digits: width }, firstSerial), serialOf({ prefix, digits: width }, firstSerial + total - 1)] : null} total={total} onPrefix={setPrefix} onDigits={setDigits} onFirst={setFirst} onPerMember={setPerMember} />}
        <ChoiceField legend={t.eventQr.days} error={problems.days} look="chips" multiple options={WEEKDAYS.map((day) => ({ value: day, label: t.voucher.day[day] }))} value={days} onValue={setDays} />
        <TextField
          label={t.eventQr.validDays}
          hint={t.eventQr.validDaysHint}
          error={problems.validDays}
          inputMode="numeric"
          width="short"
          value={validDays}
          onChange={(event) => {
            setValidDays(event.target.value);
          }}
        />
        {gives === 'by link' && (
          <Checkbox
            label={t.eventQr.onePerMember}
            checked={onePerMember}
            onChange={(event) => {
              setOnePerMember(event.target.checked);
            }}
          />
        )}
        {foodOnlyApplies && (
          <Checkbox
            label={t.eventQr.foodOnly}
            checked={foodOnly}
            onChange={(event) => {
              setFoodOnly(event.target.checked);
            }}
          />
        )}
        <OrderTypesField ticked={orderTypes} onTicked={setOrderTypes} error={problems.orderTypes} />
        <Disclosure summary={t.eventQr.more} open={more} onOpenChange={setMore}>
          <FieldGroup legend={t.eventQr.hours} optionalLabel={t.eventQr.optional} error={problems.hours}>
            {() => (
              <Row fill>
                <TextField
                  label={t.eventQr.hoursFrom}
                  type="time"
                  value={hoursFrom}
                  onChange={(event) => {
                    setHoursFrom(event.target.value);
                  }}
                />
                <TextField
                  label={t.eventQr.hoursUntil}
                  type="time"
                  value={hoursUntil}
                  onChange={(event) => {
                    setHoursUntil(event.target.value);
                  }}
                />
              </Row>
            )}
          </FieldGroup>
          {brands.length > 1 && <ChoiceField legend={t.eventQr.brands} optionalLabel={t.eventQr.optional} hint={t.eventQr.brandsHint} look="list" multiple options={brands.map((brand) => ({ value: brand.brandId, label: brand.name }))} value={forBrands} onValue={setForBrands} />}
          {outlets.length > 1 && <ChoiceField legend={t.eventQr.outlets} optionalLabel={t.eventQr.optional} hint={t.eventQr.outletsHint} look="list" multiple options={outlets.map((outlet) => ({ value: outlet.outletId, label: outlet.name }))} value={only} onValue={setOnly} />}
          <Row fill>
            <TextField
              label={t.eventQr.minSpend(currency)}
              optionalLabel={t.eventQr.optional}
              error={problems.minSpend}
              inputMode="decimal"
              value={minSpend}
              onChange={(event) => {
                setMinSpend(event.target.value);
              }}
            />
            <TextField
              label={t.eventQr.minGrams}
              optionalLabel={t.eventQr.optional}
              error={problems.minGrams}
              inputMode="numeric"
              value={minGrams}
              onChange={(event) => {
                setMinGrams(event.target.value);
              }}
            />
          </Row>
          <TextField
            label={t.eventQr.startsOn}
            optionalLabel={t.eventQr.optional}
            hint={t.eventQr.startsOnHint}
            type="date"
            width="short"
            value={startsOn}
            onChange={(event) => {
              setStartsOn(event.target.value);
            }}
          />
          <Row fill>
            <TextField
              label={t.eventQr.giveFrom}
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
              }}
            />
            <TextField
              label={t.eventQr.giveUntil}
              optionalLabel={t.eventQr.optional}
              type="date"
              error={problems.until}
              value={until}
              onChange={(event) => {
                setUntil(event.target.value);
              }}
            />
          </Row>
          <TextField
            label={t.eventQr.cap}
            optionalLabel={t.eventQr.optional}
            hint={t.eventQr.capHint}
            error={problems.campaignCap}
            inputMode="numeric"
            width="short"
            value={cap}
            onChange={(event) => {
              setCap(event.target.value);
            }}
          />
          <TextField
            label={t.eventQr.budget(currency)}
            optionalLabel={t.eventQr.optional}
            hint={t.eventQr.budgetHint}
            error={problems.budget}
            inputMode="decimal"
            width="short"
            value={budget}
            onChange={(event) => {
              setBudget(event.target.value);
            }}
          />
          {gives === 'by link' && (
            <TextField
              label={t.eventQr.source}
              hint={t.eventQr.sourceHint}
              error={problems.source}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={40}
              value={link}
              onChange={(event) => {
                setSource(event.target.value.trim());
              }}
            />
          )}
        </Disclosure>
      </Form>
    </Section>
  );
}

const MAX_REWARDS = 10;

/** When an invite pays, whom, and how many rewards one member can earn. */
function ReferralTerms(props: {
  readonly trigger: ReferralTrigger;
  readonly to: ReferralTo;
  readonly perInviter: string;
  readonly problems: FormProblems;
  readonly onTrigger: (value: ReferralTrigger) => void;
  readonly onTo: (value: ReferralTo) => void;
  readonly onPerInviter: (value: string) => void;
}) {
  return (
    <>
      {props.problems.referral !== undefined && <Notice tone="error">{props.problems.referral.message}</Notice>}
      <ChoiceField legend={t.eventQr.referralWhen} look="chips" options={(['on sign-up', 'on first redemption'] as const).map((kind) => ({ value: kind, label: t.eventQr.referralWhenBy[kind] }))} value={props.trigger} onValue={props.onTrigger} />
      <ChoiceField legend={t.eventQr.referralTo} look="chips" options={(['both', 'inviter', 'invitee'] as const).map((kind) => ({ value: kind, label: t.eventQr.referralToBy[kind] }))} value={props.to} onValue={props.onTo} />
      {props.to !== 'invitee' && (
        <TextField
          label={t.eventQr.perInviter}
          hint={t.eventQr.perInviterHint}
          error={props.problems.perInviter}
          inputMode="numeric"
          width="short"
          value={props.perInviter}
          onChange={(event) => {
            props.onPerInviter(event.target.value);
          }}
        />
      )}
    </>
  );
}

/** As the print cards command takes it: capitals, digits and dashes, starting with a capital or a digit. */
const SERIAL_PREFIX = /^[A-Z0-9][A-Z0-9-]{0,15}$/;

/** How printed cards are numbered: the prefix, the digits, the first number; and how many one member can claim. */
function CardFormat(props: {
  readonly count: (value: number) => string;
  readonly prefix: string;
  readonly digits: string;
  readonly first: string;
  readonly perMember: string;
  readonly problems: FormProblems;
  readonly serials: readonly [string, string] | null;
  readonly total: number;
  readonly onPrefix: (value: string) => void;
  readonly onDigits: (value: string) => void;
  readonly onFirst: (value: string) => void;
  readonly onPerMember: (value: string) => void;
}) {
  const { problems } = props;
  return (
    <FieldGroup legend={t.eventQr.serials} {...(props.serials !== null && { hint: t.eventQr.serialsPreview(props.total, props.serials[0], props.serials[1], props.count) })}>
      {() => (
        <>
          <TextField
            label={t.eventQr.prefix}
            hint={t.eventQr.prefixHint}
            error={problems.prefix}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={16}
            value={props.prefix}
            onChange={(event) => {
              props.onPrefix(event.target.value.toUpperCase());
            }}
          />
          <Row fill>
            <TextField
              label={t.eventQr.digits}
              error={problems.digits}
              inputMode="numeric"
              value={props.digits}
              onChange={(event) => {
                props.onDigits(event.target.value);
              }}
            />
            <TextField
              label={t.eventQr.firstSerial}
              error={problems.first}
              inputMode="numeric"
              value={props.first}
              onChange={(event) => {
                props.onFirst(event.target.value);
              }}
            />
          </Row>
          <TextField
            label={t.eventQr.perMember}
            optionalLabel={t.eventQr.optional}
            hint={t.eventQr.perMemberHint}
            error={problems.perMember}
            inputMode="numeric"
            width="short"
            value={props.perMember}
            onChange={(event) => {
              props.onPerMember(event.target.value);
            }}
          />
        </>
      )}
    </FieldGroup>
  );
}

/** One voucher of the campaign: what it gives. Several are numbered, each removable. */
function RewardFields({
  currency,
  reward,
  title,
  problems,
  cards,
  weighted,
  chance,
  terms,
  onChange,
  onRemove,
}: {
  /** The market's currency symbol, which the amount fields are labelled in. */
  readonly currency: string;
  readonly reward: Reward;
  readonly title: string;
  readonly problems: RewardProblems;
  readonly cards: boolean;
  /** The campaign gives one at random: the voucher's weight is asked. */
  readonly weighted: boolean;
  /** Its chance from the weights typed so far, or null while one is not a whole number. */
  readonly chance: string | null;
  /** Its terms and conditions as the form shows them: staff's, else the defaults. */
  readonly terms: readonly string[];
  readonly onChange: (next: Partial<Reward>) => void;
  readonly onRemove: (() => void) | undefined;
}) {
  const valueField = {
    'amount off': { label: t.eventQr.amount(currency), inputMode: 'decimal' as const },
    'percent off': { label: t.eventQr.percent, inputMode: 'numeric' as const },
    'free item': { label: t.eventQr.item, inputMode: 'text' as const },
    'free grams': { label: t.eventQr.grams, inputMode: 'numeric' as const },
  }[reward.benefit];
  return (
    <Section
      look="inset"
      title={title}
      testId="reward"
      aside={
        onRemove !== undefined && (
          <Button type="button" variant="quiet" aria-label={t.eventQr.removeReward(title)} onClick={onRemove}>
            {t.eventQr.remove}
          </Button>
        )
      }
    >
      <ChoiceField
        legend={t.eventQr.benefitKind}
        look="chips"
        options={BENEFITS.map((kind) => ({ value: kind, label: t.eventQr.benefits(currency)[kind] }))}
        value={reward.benefit}
        onValue={(kind) => {
          onChange({ benefit: kind, value: '', cap: '' });
        }}
      />
      <Row fill>
        <TextField
          label={valueField.label}
          error={problems.value}
          inputMode={valueField.inputMode}
          autoComplete="off"
          maxLength={60}
          value={reward.value}
          onChange={(event) => {
            onChange({ value: event.target.value });
          }}
        />
        {reward.benefit === 'percent off' && (
          <TextField
            label={t.eventQr.percentCap(currency)}
            optionalLabel={t.eventQr.optional}
            error={problems.cap}
            inputMode="decimal"
            value={reward.cap}
            onChange={(event) => {
              onChange({ cap: event.target.value });
            }}
          />
        )}
      </Row>
      {weighted && (
        <TextField
          label={t.eventQr.weight}
          hint={t.eventQr.weightHint(chance)}
          error={problems.weight}
          inputMode="numeric"
          autoComplete="off"
          width="short"
          value={reward.weight}
          onChange={(event) => {
            onChange({ weight: event.target.value });
          }}
        />
      )}
      {!cards && (
        <TextField
          label={t.eventQr.quantity}
          optionalLabel={t.eventQr.optional}
          hint={t.eventQr.quantityHint}
          error={problems.quantity}
          inputMode="numeric"
          autoComplete="off"
          width="short"
          value={reward.quantity}
          onChange={(event) => {
            onChange({ quantity: event.target.value });
          }}
        />
      )}
      {cards && (
        <Row fill>
          <TextField
            label={t.eventQr.cardCount}
            error={problems.count}
            inputMode="numeric"
            autoComplete="off"
            value={reward.count}
            onChange={(event) => {
              onChange({ count: event.target.value });
            }}
          />
          <TextField
            label={t.eventQr.cardLabel}
            optionalLabel={t.eventQr.optional}
            hint={t.eventQr.cardLabelHint}
            autoComplete="off"
            maxLength={40}
            value={reward.label}
            onChange={(event) => {
              onChange({ label: event.target.value });
            }}
          />
        </Row>
      )}
      <TermsField
        lines={terms}
        onLines={(lines) => {
          onChange({ terms: lines });
        }}
        hint={t.terms.hintNew}
      />
    </Section>
  );
}

/** Where a manager sets a voucher station up: the station page, opened on the device at the outlet. */
function StationLink({ groupId, onBack }: { readonly groupId: string; readonly onBack: () => void }) {
  const link = publicLink(routes.voucherStation, { groupId }, {}, useGroupHost(groupId));
  return (
    <Section>
      <ShareLink
        look="poster"
        link={link}
        testId="station-link"
        words={{ copy: t.campaignQr.copy, copied: t.campaignQr.copied, failed: t.campaignQr.copyFailed }}
        qr={{ label: t.campaignQr.label(link), testId: 'station-qr' }}
        actions={
          <Button variant="quiet" onClick={onBack}>
            {t.campaignQr.back}
          </Button>
        }
      />
    </Section>
  );
}

function CampaignQr({ groupId, source, brand, onBack }: { readonly groupId: string; readonly source: string; readonly brand: string | null; readonly onBack: () => void }) {
  const host = useGroupHost(groupId);
  const { link, qr } = joinLinks(groupId, host, { s: source, ...(brand !== null && { brand }) }, source);
  return (
    <Section>
      <ShareLink
        look="poster"
        link={link}
        qrLink={qr}
        testId="campaign-link"
        words={{ copy: t.campaignQr.copy, copied: t.campaignQr.copied, failed: t.campaignQr.copyFailed }}
        qr={{ label: t.campaignQr.label(link), testId: 'campaign-qr' }}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                print();
              }}
            >
              {t.campaignQr.print}
            </Button>
            <Button variant="secondary" onClick={() => void saveQr(qr, source, 'svg')}>
              {t.campaignQr.saveSvg}
            </Button>
            <Button variant="secondary" onClick={() => void saveQr(qr, source, 'png')}>
              {t.campaignQr.savePng}
            </Button>
            <Button variant="quiet" onClick={onBack}>
              {t.campaignQr.back}
            </Button>
          </>
        }
      />
    </Section>
  );
}
