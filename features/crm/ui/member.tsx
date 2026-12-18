import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { marketOf, type MarketFacts } from '@makan/contracts/client';
import { BrandBar, Button, ButtonLink, Chip, Disclosure, Form, InlineAction, InviteCard, Loading, MemberHero, MemberStanding, ListCard, ListRow, Notice, noteFailure, sayFailure, Row, Screen, Section, Text, TicketRow, Toast, Token, WithToken, command, fieldProblem, newCommandId, newSecret, publicMediaUrl, strings, type CashbackSheet, type CashbackView, locale, type Face, type MarketFormat, type PageProps, type Problem, type TierView, type WireOutcome, publicLink, publicPath } from '@makan/command-center/kit';
import type { InviteRow, MembershipRow, OpenReferralRow, VoucherRow, feature as crmFeature } from '../domain/index.ts';
import { DEFAULT_CRM_SETTINGS, SOURCE_TAG_PATTERN, boldRuns, cashbackSen, cashbackTermsIn, rateOf, ratePercent, routes, tierNameIn, type CashbackTermsSet, type ParsedPhone, type ProgrammeShown } from '../domain/values.ts';
import { CAMPAIGN_TAKEN, cashbackCodeOf, claimOf, voucherOf } from './claim.ts';
import { brandOfMost, faceFor, formatOf, useFaces } from './face.ts';
import { forgetPass, keepPass, storedPass } from './pass.ts';
import { forgetStanding, rememberStanding, rememberedStanding, type Remembered } from './standing.ts';
import { CodeField, PhoneStep, useResendWait, useStartSignUp } from './sign-up.tsx';
import { t } from './strings.ts';
import { rulesOf, summaryOf, valueOf, whenOf } from './vouchers.tsx';
import { utmOf } from './utm.ts';
import { laterProgramme, programmeShown, standingNow } from './standing-of.ts';
import { crm, type CrmRow } from './reads.ts';

type Withheld = keyof typeof t.member.withheld;

type Collected = ({ readonly kind: 'added'; readonly cashbackSen: number; readonly tierId: string } | { readonly kind: 'said'; readonly tone: 'info' | 'error'; readonly text: string }) & { readonly ends: boolean };

async function collectCashback(groupId: string, code: string, pass: string): Promise<Collected> {
  try {
    const outcome = await command(groupId, 'crm', 'collect-bill-rewards', { code }, newCommandId(), { pass });
    switch (outcome.outcome) {
      case 'accepted': {
        const collected = outcome.events.find((e) => e.kind === 'bill rewards collected')?.payload as { readonly test?: unknown } | undefined;
        if (collected === undefined) return { kind: 'said', tone: 'info', text: t.member.cashback.yours, ends: true };
        const earned = outcome.events.find((e) => e.kind === 'cashback earned')?.payload as { readonly cashbackSen?: unknown; readonly tierId?: unknown } | undefined;
        if (earned !== undefined) return { kind: 'added', cashbackSen: Number(earned.cashbackSen ?? 0), tierId: String(earned.tierId), ends: true };
        return { kind: 'said', tone: 'info', text: collected.test === true ? t.member.cashback.test : t.member.cashback.none, ends: true };
      }
      case 'refused': {
        if (outcome.refusal === 'collect window closed') return { kind: 'said', tone: 'error', text: t.member.cashback.expired(Number(outcome.detail?.collectHours)), ends: true };
        const said: Readonly<Record<string, string | undefined>> = t.member.cashback.refused;
        return { kind: 'said', tone: outcome.refusal === 'already collected' ? 'info' : 'error', text: said[outcome.refusal] ?? sayFailure(outcome), ends: true };
      }
      case 'invalid':
        return { kind: 'said', tone: 'error', text: sayFailure(outcome), ends: true };
      case 'rate limited':
        return { kind: 'said', tone: 'error', text: t.member.enterRateLimited, ends: false };
      default:
        return { kind: 'said', tone: 'error', text: sayFailure(outcome), ends: false };
    }
  } catch (failure) {
    return { kind: 'said', tone: 'error', text: sayFailure(failure), ends: false };
  }
}

function forgetCashbackCode(): void {
  history.replaceState(history.state, '', `${location.pathname}${location.search}`);
}

type View = { readonly name: 'sign in'; readonly replaced: boolean } | { readonly name: 'member'; readonly pass: string };

const SIGN_IN_SOURCE = 'member-page';

export default function MemberPage({ params: { groupId }, query }: PageProps<typeof routes.member>) {
  const faces = useFaces(groupId);
  const linked = query.get('brand');
  const [voucherBrand, setVoucherBrand] = useState<string | null>(null);
  /** The link's brand, else the brand of most of the member's vouchers, else the group. */
  const brand = [linked, voucherBrand].find((id): id is string => id !== null && faces?.brands.has(id) === true) ?? null;
  const face = faceFor(faces, brand);
  const [view, setView] = useState<View>(() => {
    const pass = storedPass(groupId);
    return pass === null ? { name: 'sign in', replaced: false } : { name: 'member', pass };
  });

  useEffect(() => {
    document.title = t.member.title;
  }, []);

  const signedOut = useCallback(
    (replaced: boolean) => {
      forgetPass(groupId);
      forgetStanding(groupId);
      setView({ name: 'sign in', replaced });
    },
    [groupId],
  );

  return view.name === 'sign in' ? (
    <SignIn
      groupId={groupId}
      face={face}
      market={faces?.market ?? null}
      replaced={view.replaced}
      onSignedIn={(pass) => {
        keepPass(groupId, pass);
        setView({ name: 'member', pass });
      }}
    />
  ) : (
    <Member groupId={groupId} format={formatOf(faces)} pass={view.pass} query={query} face={face} headerPhotoUrl={faces?.group?.headerPhotoUrl ?? null} brand={brand} onBrand={setVoucherBrand} onSignedOut={signedOut} />
  );
}

// --- signed in ------------------------------------------------------------------

type Load =
  | { readonly name: 'loading' }
  | { readonly name: 'failed' }
  | {
      readonly name: 'ready';
      readonly vouchers: readonly VoucherRow[];
      readonly invite: InviteRow | undefined;
      /** The invite campaign not ended, which the invite is shown (inside its entry dates) and worded by; undefined for a row not read or none open. */
      readonly referral: OpenReferralRow | undefined;
      readonly membership: MembershipRow | undefined;
      readonly programme: ProgrammeShown;
      readonly pictures: PicturesRow['pictures'];
      /** The group's cashback terms, behind the cashback (i); null when it set none, or they could not be read: no (i) then. */
      readonly terms: CashbackTermsSet | null;
      /** Each offer's picture, by offer id. */
      readonly images: ReadonlyMap<string, string>;
      /** The member's own name and masked phone, which the cloud joins onto their rows. */
      readonly identity: Identity | null;
    };

type PicturesRow = CrmRow<'membership-pictures'>;

type Referral = NonNullable<OpenReferralRow['referral']>;

/** The invite campaign the row holds, when today is inside its entry dates. */
function openOn(row: OpenReferralRow | undefined, today: string): Referral | null {
  const referral = row?.referral ?? null;
  if (referral === null || referral.from > today || (referral.until !== null && referral.until < today)) return null;
  return referral;
}

/** What the cloud joins onto a member's own rows: their name (null when they gave none) and masked phone. */
interface Identity {
  readonly name: string | null;
  readonly phone: string | null;
}

function Member(props: {
  readonly groupId: string;
  readonly pass: string;
  readonly query: URLSearchParams;
  /** The brand the page is in, else the group. */
  readonly face: Face | null;
  /** The group's header photo, behind the band whichever brand the page is in; null for the plain red band. */
  readonly headerPhotoUrl: string | null;
  /** The brand the page is in, which an invite link carries on. */
  readonly brand: string | null;
  readonly onBrand: (brandId: string | null) => void;
  readonly onSignedOut: (replaced: boolean) => void;
  /** How the vouchers' money and dates are written: the group's market. */
  readonly format: MarketFormat;
}) {
  const { groupId, pass, query, onSignedOut, onBrand, format } = props;
  const [load, setLoad] = useState<Load>({ name: 'loading' });
  // Until the page reads the member's standing: the tier's name and the pictures as this phone last drew them (no amount, no label), else blank parts of the same size (a first visit).
  const [remembered] = useState(() => rememberedStanding(groupId));
  const [entered, setEntered] = useState<{
    readonly tone: 'info' | 'error';
    readonly text: string;
    /** A voucher's own QR the member was refused at as already entered: if they hold none of its vouchers, the campaign gives one voucher per member and they took another of its vouchers. */
    readonly scanned?: { readonly source: string; readonly offer: string };
  }>();
  const [collected, setCollected] = useState<Collected>();
  const as = { pass };
  const welcome = query.get('welcome');
  const withheldNames = (query.get('withheld') ?? '').split(',');
  const withheld = withheldNames.filter((reason): reason is Withheld => reason in t.member.withheld);
  const campaignTaken = withheldNames.includes(CAMPAIGN_TAKEN);

  const read = useCallback(async () => {
    try {
      const [vouchers, invites, membership, programme, former, pictures, images, referral, terms] = await Promise.all([
        crm.show(groupId, 'vouchers', { limit: 100 }, { pass }),
        crm.show(groupId, 'invites', {}, { pass }),
        crm.show(groupId, 'membership', {}, { pass }),
        crm.show(groupId, 'programme'),
        crm.show(groupId, 'former-tiers'),
        crm.show(groupId, 'membership-pictures'),
        crm.show(groupId, 'offer-images', { limit: 500 }),
        crm.show(groupId, 'open-referral'),
        crm.show(groupId, 'cashback-terms'),
      ]);
      if (vouchers.outcome === 'unauthenticated' || invites.outcome === 'unauthenticated' || membership.outcome === 'unauthenticated') {
        onSignedOut(true);
        return;
      }
      if (vouchers.outcome !== 'rows' || invites.outcome !== 'rows' || membership.outcome !== 'rows') {
        setLoad({ name: 'failed' });
        return;
      }
      const rows = vouchers.rows;
      onBrand(brandOfMost(rows.filter((row) => row.status === 'usable')));
      const shown = programmeShown(programme.outcome === 'rows' ? programme.rows[0] : undefined, former.outcome === 'rows' ? former.rows[0] : undefined);
      setLoad((before) => ({
        name: 'ready',
        vouchers: rows,
        invite: invites.rows[0],
        // A page that could not read it shows no invite, as with none open.
        referral: referral.outcome === 'rows' ? referral.rows[0] : undefined,
        membership: membership.rows[0],
        programme: before.name === 'ready' ? laterProgramme(before.programme, shown) : shown,
        pictures: (pictures.outcome === 'rows' ? pictures.rows[0]?.pictures : undefined) ?? {},
        terms: terms.outcome === 'rows' ? (terms.rows[0]?.terms ?? null) : null,
        images: new Map(images.outcome === 'rows' ? images.rows.flatMap((row) => (row.image === null ? [] : [[row.offerId, publicMediaUrl(groupId, 'crm', 'offer-image', row.image)] as const])) : []),
        identity: invites.rows[0]?.identity ?? rows[0]?.identity ?? null,
      }));
    } catch (error) {
      // Said as the page's own "could not load"; an error that is not a missing answer is reported too.
      noteFailure(error);
      setLoad({ name: 'failed' });
    }
  }, [groupId, pass, onSignedOut, onBrand]);

  useEffect(() => {
    const source = query.get('s');
    const claim = claimOf(query);
    const enter = async () => {
      const utm = utmOf(query);
      const offer = voucherOf(query);
      const body = claim ?? (source !== null && SOURCE_TAG_PATTERN.test(source) ? { source, ...(utm !== null && { utm }), ...(offer !== null && { offer }) } : null);
      if (body === null) return;
      // Read by any refusal: one a newer cloud added while this tab stayed open has no words here.
      const said: Readonly<Record<string, string | undefined>> = 'draw' in body ? { ...t.member.enterRefused, ...t.member.drawRefused } : t.member.enterRefused;
      try {
        const outcome = await command(groupId, 'crm', 'enter-campaign', body, newCommandId(), { pass });
        switch (outcome.outcome) {
          case 'accepted':
            setEntered({ tone: 'info', text: t.member.entered });
            return;
          case 'refused':
            if (outcome.refusal === 'unknown campaign') return;
            setEntered({
              tone: outcome.refusal === 'already entered' ? 'info' : 'error',
              text: outcome.refusal === 'already entered' && 'card' in body ? t.member.cardLimit : (said[outcome.refusal] ?? sayFailure(outcome)),
              ...(outcome.refusal === 'already entered' && 'offer' in body && { scanned: { source: body.source, offer: body.offer } }),
            });
            return;
          case 'rate limited':
            setEntered({ tone: 'error', text: t.member.enterRateLimited });
            return;
          // The pass moved to another phone: the read that follows sends the member to sign in, which says so.
          case 'unauthenticated':
            return;
          default:
            setEntered({ tone: 'error', text: sayFailure(outcome) });
        }
      } catch (failure) {
        setEntered({ tone: 'error', text: sayFailure(failure) });
      }
    };
    const code = cashbackCodeOf(location.hash);
    const collect = async () => {
      if (code === null) return;
      const collected = await collectCashback(groupId, code, pass);
      if (collected.ends) forgetCashbackCode();
      setCollected(collected);
    };
    void enter().then(collect).then(read);
  }, [groupId, pass, query, read]);

  useEffect(() => {
    const readProgramme = () => {
      if (document.hidden) return;
      crm.show(groupId, 'programme').then(
        (answer) => {
          if (answer.outcome !== 'rows') return;
          const [programme] = answer.rows;
          if (programme === undefined) return;
          setLoad((before) => {
            if (before.name !== 'ready') return before;
            const later = laterProgramme(before.programme, { ...before.programme, live: programme.live, ladders: programme.ladders });
            return later === before.programme ? before : { ...before, programme: later };
          });
        },
        () => undefined,
      );
    };
    const timer = setInterval(readProgramme, PROGRAMME_POLL_MS);
    document.addEventListener('visibilitychange', readProgramme);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', readProgramme);
    };
  }, [groupId]);

  useEffect(() => {
    if (load.name !== 'ready') return;
    for (const voucher of load.vouchers) {
      if (voucher.status === 'usable' && voucher.viewedAt === null) void command(groupId, 'crm', 'view-voucher', { voucherId: voucher.voucherId }, newCommandId(), as).catch(() => undefined);
    }
  }, [load, groupId]);

  const standing = useMemo(() => (load.name === 'ready' && load.membership !== undefined ? standingViews(groupId, load.programme, load.pictures, load.terms, load.membership, format) : null), [load, groupId, format]);
  useEffect(() => {
    if (standing !== null) rememberStanding(groupId, { tierName: standing.tier.name, badgeUrl: standing.tier.badgeUrl, cashbackIconUrl: standing.cashback.iconUrl, infoIconUrl: standing.cashback.info?.iconUrl ?? null, infoShown: standing.cashback.info !== null });
  }, [standing, groupId]);

  const usable = load.name === 'ready' ? load.vouchers.filter((v) => v.status === 'usable') : [];
  const images = load.name === 'ready' ? load.images : new Map<string, string>();
  const ended = load.name === 'ready' ? load.vouchers.filter((v) => v.status !== 'usable') : [];

  const brandName = props.face?.name ?? null;
  const referral = load.name === 'ready' ? openOn(load.referral, format.today()) : null;
  const memberName = load.name === 'ready' ? (load.identity?.name ?? null) : null;
  const title = memberName ?? t.member.title;
  const scanned = entered?.scanned;
  const scannedNotHeld = scanned !== undefined && load.name === 'ready' && !load.vouchers.some((voucher) => voucher.offer.offerId === scanned.offer && voucher.why.kind === 'entered' && voucher.why.source === scanned.source);
  const welcomeTitle = welcome === 'joined' ? t.member.welcomeJoined(brandName) : welcome === 'back' ? t.member.welcomeBack : null;
  return (
    <Screen kind="guest" title={title} hero={<MemberHero face={props.face} photoUrl={props.headerPhotoUrl} title={title} name={memberName} greeting={t.member.greeting[partOfDay(format)]} focus />}>
      <MemberStanding
        title={t.member.standingTitle}
        face={props.face}
        {...(standing ?? (remembered === null ? { tier: null, cashback: null } : waitingViews(remembered)))}
        qr={{
          value: pass,
          label: t.member.qrLabel,
          testId: 'member-qr',
          scan: t.member.qrScan,
          ...(load.name === 'ready' && load.membership?.memberNumber != null && { number: { label: t.member.memberNumber, value: String(load.membership.memberNumber) } }),
          ...(load.name === 'ready' && load.invite !== undefined && { code: { label: t.member.referralCode, value: load.invite.inviteCode } }),
        }}
      />
      {welcomeTitle !== null && <Toast text={welcomeTitle} />}
      {entered !== undefined && (entered.scanned === undefined || load.name === 'ready') && <Notice tone={entered.tone}>{scannedNotHeld ? t.member.campaignTaken : entered.text}</Notice>}
      {collected?.kind === 'said' && <Notice tone={collected.tone}>{collected.text}</Notice>}
      {collected?.kind === 'added' && load.name === 'ready' && <Notice tone="success">{t.member.cashback.added(format.balance(collected.cashbackSen), nameOfTier(load.programme, collected.tierId))}</Notice>}
      {campaignTaken && <Notice tone="info">{t.member.campaignTaken}</Notice>}
      {withheld.map((reason) => (
        <Notice key={reason} tone="error">
          {t.member.withheld[reason]}
        </Notice>
      ))}
      <Section look="plain" title={t.member.vouchersTitle} aside={load.name === 'ready' && usable.length > 0 && <Chip tone="ok">{t.member.ready(usable.length, format.count)}</Chip>}>
        {load.name === 'loading' && <Loading label={t.member.loading} />}
        {load.name === 'failed' && (
          <Notice
            tone="error"
            action={
              <Button type="button" variant="secondary" onClick={() => void read()}>
                {t.members.retry}
              </Button>
            }
          >
            {t.member.loadFailed}
          </Notice>
        )}
        {load.name === 'ready' && usable.length === 0 && <Text tone="muted">{t.member.noVouchers}</Text>}
        {usable.map((voucher) => (
          <Ticket key={voucher.voucherId} voucher={voucher} format={format} image={images.get(voucher.offer.offerId)} />
        ))}
        {ended.length > 0 && (
          <Disclosure summary={t.member.endedTitle(ended.length)}>
            {ended.map((voucher) => (
              <Ticket key={voucher.voucherId} voucher={voucher} format={format} image={images.get(voucher.offer.offerId)} />
            ))}
          </Disclosure>
        )}
      </Section>
      {load.name === 'ready' && load.invite !== undefined && referral !== null && <Invite groupId={groupId} invite={load.invite} referral={referral} face={brandName} brand={props.brand} art={load.pictures.inviteArt === undefined ? null : publicMediaUrl(groupId, 'crm', 'tier-badge', load.pictures.inviteArt)} />}
      <Section look="plain" title={t.member.more}>
        <ListCard label={t.member.more}>
          <ListRow icon="store" iconUrl={load.name === 'ready' ? (load.pictures.storeIcon === undefined ? undefined : publicMediaUrl(groupId, 'crm', 'tier-badge', load.pictures.storeIcon)) : load.name === 'failed' ? undefined : null} title={t.member.storeRow} soon />
        </ListCard>
      </Section>
      <Row justify="center">
        <Text tone="caption">
          {t.member.notYou}{' '}
          <InlineAction
            onClick={() => {
              onSignedOut(false);
            }}
          >
            {t.member.signOut}
          </InlineAction>
        </Text>
      </Row>
    </Screen>
  );
}

/** The part of the day where the group is, by its market's clock: what the band greets the member with. */
function partOfDay(format: MarketFormat): keyof typeof t.member.greeting {
  const hour = Number(format.time(new Date()).slice(0, 2)) % 24;
  return hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening';
}

const PROGRAMME_POLL_MS = 3_000;

function nameOfTier(programme: ProgrammeShown, tierId: string): string | null {
  const tier = programme.live?.tiers.find((each) => each.tierId === tierId);
  return tier === undefined ? null : tierNameIn(tier.name, locale());
}

/** The meal the tiers sheet's example prices, in whole units of the currency (RM40). */
const EXAMPLE_MEAL_UNITS = 40;

function standingViews(groupId: string, programme: ProgrammeShown, pictures: PicturesRow['pictures'], terms: CashbackTermsSet | null, held: MembershipRow, format: MarketFormat): Standing {
  const standing = standingNow(programme, held);
  const picture = (id: string | null | undefined) => (id == null ? null : publicMediaUrl(groupId, 'crm', 'tier-badge', id));
  const shown = cashbackTermsIn(terms, locale());
  return {
    tier: { label: t.member.tierLabel, name: standing.tier === null ? '' : tierNameIn(standing.tier.name, locale()), badgeUrl: picture(pictures.mascot ?? standing.tier?.badge) },
    cashback: {
      label: t.member.cashbackLabel,
      amount: format.balance(standing.cashbackSen),
      iconUrl: picture(pictures.cashbackIcon),
      info:
        shown === null
          ? null
          : {
              label: t.member.cashbackInfoLabel,
              iconUrl: picture(pictures.infoIcon),
              sheet: { kind: 'terms', terms: { title: t.member.cashbackTermsTitle, lines: shown.summary.map(boldRuns), more: { label: t.member.cashbackFullTerms, href: publicPath(routes.cashbackTerms, { groupId }, { lang: locale() }) }, closeLabel: strings.shell.close } },
            },
    },
  };
}

/**
 * The tiers as the cashback's info button showed them before the group's
 * cashback terms took its place (Joel, 2026-11-11, option A): each tier's
 * badge, name, the spend that reaches it and its rate, the member's own
 * marked, how it works, and an example at their tier. Kept, with the tiers'
 * words and rates, for when a way back to it is chosen; nothing opens it now.
 */
export function tiersSheet(groupId: string, programme: ProgrammeShown, held: MembershipRow, format: MarketFormat): CashbackSheet {
  const standing = standingNow(programme, held);
  const picture = (id: string | null | undefined) => (id == null ? null : publicMediaUrl(groupId, 'crm', 'tier-badge', id));
  const meal = EXAMPLE_MEAL_UNITS * 10 ** format.facts.currency.minorUnits;
  const own = standing.tier;
  const example = own === null || rateOf(own) === 0 || programme.live === null ? null : t.member.tiersExample(format.money(meal), tierNameIn(own.name, locale()), format.money(cashbackSen(meal, rateOf(own), programme.live.rounding)));
  return {
    kind: 'tiers',
    tiers: {
      title: t.member.tiersTitle,
      lead: t.member.tiersLead,
      tiers: (programme.live?.tiers ?? programme.former).map((tier, rank) => ({
        name: tierNameIn(tier.name, locale()),
        badgeUrl: picture(tier.badge),
        reach: tier.fromSpendSen === 0 ? t.member.tierFree : t.member.tierReach(format.money(tier.fromSpendSen)),
        current: rank === standing.rank,
        rate: rateOf(tier) === 0 ? null : { value: `${ratePercent(rateOf(tier))}%`, label: t.member.tierRateLabel },
      })),
      currentLabel: t.member.tierYou,
      how: { title: t.member.tiersHowTitle, lines: t.member.tiersHow },
      example,
      closeLabel: strings.shell.close,
    },
  };
}

/** The card while the standing is read again: the tier's name and the pictures as this phone last drew them, every label in the language in use, no amount and no info text until they are read. */
function waitingViews(remembered: Remembered): Standing {
  return {
    tier: { label: t.member.tierLabel, name: remembered.tierName, badgeUrl: remembered.badgeUrl },
    cashback: { label: t.member.cashbackLabel, amount: null, iconUrl: remembered.cashbackIconUrl, info: remembered.infoShown ? { label: t.member.cashbackInfoLabel, sheet: null, iconUrl: remembered.infoIconUrl } : null },
  };
}

/** The card's two halves as the kit draws them. */
interface Standing {
  readonly tier: TierView;
  readonly cashback: CashbackView;
}

/** A voucher as a row: what it gives, when it is good until, its days and rules on one line, and where it came from (its campaign, or the invite it thanks for); its offer's picture on the tile, when it has one. */
function Ticket({ voucher, format, image }: { readonly voucher: VoucherRow; readonly format: MarketFormat; readonly image: string | undefined }) {
  const { value, unit } = valueOf(voucher.terms, format);
  const [days, ...dates] = whenOf(voucher, format);
  const source = voucher.why.kind === 'referral' ? t.member.fromReferral : voucher.why.kind === 'referred' ? t.member.fromReferred : voucher.campaignName;
  return (
    <TicketRow
      testId="voucher"
      label={`${voucher.campaignName}: ${value} ${unit}`}
      title={summaryOf(voucher.terms, format)}
      when={[...dates, ...(voucher.revisedAt === null ? [] : [t.member.termsUpdated(format.date(voucher.revisedAt))])].join(' · ')}
      rules={[days, ...rulesOf(voucher.terms, format)].join(' · ')}
      source={[source, ...(source === voucher.campaignName ? [] : [voucher.campaignName]), t.member.voucherReference(voucher.reference)].join(' · ')}
      tone={voucher.terms.benefit.kind === 'amount off' || voucher.terms.benefit.kind === 'percent off' ? 'off' : 'free'}
      {...(voucher.status !== 'usable' && { ended: t.voucher.status[voucher.status] })}
      {...(image !== undefined && { image })}
      {...(voucher.terms.conditions !== undefined && voucher.terms.conditions.length > 0 && { details: { summary: t.voucher.conditions, lines: voucher.terms.conditions } })}
    />
  );
}

/**
 * The phone's share sheet when the browser has one: the member picks WhatsApp, then a chat, and the message is filled in.
 * Text only, the link inside it: some apps drop the text when a url comes with it. Closing the sheet (AbortError) does nothing.
 * With no share sheet, or one that fails, WhatsApp itself: on a touch screen its app by its own address (iOS keeps a wa.me
 * tap in the browser, and the app it opens loses the message), elsewhere wa.me in a new tab.
 */
async function shareOnWhatsApp(text: string): Promise<void> {
  if ('share' in navigator) {
    try {
      await navigator.share({ text });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  const encoded = encodeURIComponent(text);
  if (window.matchMedia('(pointer: coarse)').matches) window.location.href = `whatsapp://send?text=${encoded}`;
  else window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noreferrer');
}

function Invite({ groupId, invite, referral, face, brand, art }: { readonly groupId: string; readonly invite: InviteRow; readonly referral: Referral; readonly face: string | null; readonly brand: string | null; readonly art: string | null }) {
  const rewardsYou = referral.to !== 'invitee';
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const link = publicLink(routes.join, { groupId }, { r: invite.inviteCode, ...(brand !== null && { brand }) });
  const message = t.member.inviteMessage(link, invite.inviteCode, face);
  const copy = (what: 'link' | 'code', text: string) => {
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(what);
      },
      () => undefined,
    );
  };
  return (
    <InviteCard
      title={t.member.inviteHeadline}
      lead={t.member.inviteBlurb(face, referral)}
      action={t.member.inviteTitle}
      count={t.member.inviteCount(invite.friendsJoined, rewardsYou ? invite.rewards : null)}
      countTestId="invite-count"
      {...(art !== null && { art: { url: art, title: t.member.inviteArtHeadline } })}
      panel={{
        title: t.member.inviteTitle,
        children: (
          <>
            <Text tone="muted">{t.member.inviteLead(rewardsYou)}</Text>
            <Row gap="tight">
              <Text inline tone="muted">
                {t.member.inviteCodeLabel}
              </Text>
              <Text inline tone="figures">
                <Token testId="invite-code">{invite.inviteCode}</Token>
              </Text>
            </Row>
            <Button
              type="button"
              wide
              onClick={() => {
                void shareOnWhatsApp(message);
              }}
            >
              {t.member.inviteWhatsApp}
            </Button>
            <Button
              type="button"
              variant="secondary"
              wide
              onClick={() => {
                copy('link', link);
              }}
            >
              {copied === 'link' ? t.members.shareCopied : t.member.inviteCopy}
            </Button>
            <Button
              type="button"
              variant="secondary"
              wide
              onClick={() => {
                copy('code', invite.inviteCode);
              }}
            >
              {copied === 'code' ? t.member.inviteCodeCopied : t.member.inviteCopyCode}
            </Button>
          </>
        ),
      }}
    />
  );
}

// --- sign in ---------------------------------------------------------------------

type SignInStep =
  | { readonly name: 'phone' }
  | {
      readonly name: 'code';
      readonly phone: ParsedPhone;
      readonly challengeId: string;
      /** When the latest code was asked for: the resend button counts down from it. */
      readonly sentAt: number;
    }
  | { readonly name: 'not a member' }
  | { readonly name: 'erased' };

/** `market` is null until the faces are read: the phone field waits for it, so a number is never read in the wrong market. */
function SignIn(props: { readonly groupId: string; readonly face: Face | null; readonly market: MarketFacts | null; readonly replaced: boolean; readonly onSignedIn: (pass: string) => void }) {
  const [step, setStep] = useState<SignInStep>({ name: 'phone' });
  const [phoneInput, setPhoneInput] = useState('');
  const [country, setCountry] = useState<string | null>(null);
  const bar = <BrandBar face={props.face} sub={t.join.brandSub} />;
  switch (step.name) {
    case 'phone':
      return (
        <Screen kind="guest" title={t.member.signInTitle} lead={t.member.signInLead} bar={bar}>
          {props.replaced && <Notice tone="warning">{t.member.replaced}</Notice>}
          {props.market !== null && (
            <PhoneStep
              market={props.market}
              groupId={props.groupId}
              source={SIGN_IN_SOURCE}
              phoneInput={phoneInput}
              onPhoneInput={setPhoneInput}
              country={country}
              onCountry={setCountry}
              onSent={(phone, challengeId) => {
                setStep({
                  name: 'code',
                  phone,
                  challengeId,
                  sentAt: Date.now(),
                });
              }}
            />
          )}
        </Screen>
      );
    case 'code':
      return (
        <Screen
          kind="guest"
          title={t.join.codeTitle}
          lead={
            <>
              <WithToken text={t.join.codeSentTo(step.phone.display)} keep={step.phone.display} />{' '}
              <InlineAction
                onClick={() => {
                  setStep({ name: 'phone' });
                }}
              >
                {t.join.changeNumber}
              </InlineAction>
            </>
          }
          bar={bar}
        >
          <CodeStep
            groupId={props.groupId}
            market={props.market ?? marketOf(undefined)}
            step={step}
            onResent={(challengeId) => {
              setStep({ ...step, challengeId, sentAt: Date.now() });
            }}
            onNotMember={() => {
              setStep({ name: 'not a member' });
            }}
            onErased={() => {
              setStep({ name: 'erased' });
            }}
            onSignedIn={props.onSignedIn}
          />
        </Screen>
      );
    case 'not a member':
      return (
        <Screen kind="guest" title={t.member.notMemberTitle} lead={t.member.notMemberBody} focusTitle bar={bar}>
          <ButtonLink wide href={publicPath(routes.join, { groupId: props.groupId })}>
            {t.member.joinNow}
          </ButtonLink>
        </Screen>
      );
    case 'erased':
      return (
        <Screen kind="guest" title={t.join.erasedTitle} lead={t.join.erasedBody} focusTitle bar={bar}>
          {null}
        </Screen>
      );
  }
}

type SignInRefusal = (typeof crmFeature)['commands']['sign in member']['refuses'][number];

function CodeStep(props: {
  readonly groupId: string;
  readonly market: MarketFacts;
  readonly step: Extract<SignInStep, { name: 'code' }>;
  readonly onResent: (challengeId: string) => void;
  readonly onNotMember: () => void;
  readonly onErased: () => void;
  readonly onSignedIn: (pass: string) => void;
}) {
  const { step } = props;
  const start = useStartSignUp(props.groupId, SIGN_IN_SOURCE, props.market);
  const [code, setCode] = useState('');
  const [error, setError] = useState<Problem>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const pass = useRef(newSecret());
  const pending = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const wait = useResendWait(props.groupId, step.challengeId, step.sentAt);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const answerRefusal = (refusal: SignInRefusal) => {
    switch (refusal) {
      case 'not a member':
        props.onNotMember();
        return;
      case 'member erased':
        props.onErased();
        return;
      case 'code expired':
        setProblem(t.join.codeExpired);
        return;
      case 'too many attempts':
        setProblem(t.join.tooManyAttempts);
        setLocked(true);
        return;
      case 'no code sent':
        setProblem(t.join.noCodeSent);
        return;
      case 'challenge used':
      case 'unknown challenge':
        setProblem(t.join.challengeGone);
        return;
    }
    refusal satisfies never;
    // A refusal a newer cloud added while this tab stayed open.
    setProblem(sayFailure({ outcome: 'refused', refusal }));
  };

  const answer = (outcome: WireOutcome) => {
    switch (outcome.outcome) {
      case 'accepted': {
        if (outcome.events.some((e) => e.kind === 'member pass issued')) {
          props.onSignedIn(pass.current);
          return;
        }
        const rejected = outcome.events.find((e) => e.kind === 'sign-up code rejected')?.payload as { attempt?: number } | undefined;
        setError(fieldProblem(t.join.codeWrong(DEFAULT_CRM_SETTINGS.maxAttempts - (rejected?.attempt ?? DEFAULT_CRM_SETTINGS.maxAttempts))));
        setCode('');
        input.current?.focus();
        return;
      }
      case 'refused':
        answerRefusal(outcome.refusal as SignInRefusal);
        return;
      case 'invalid':
        setError(fieldProblem(t.join.codeInvalid));
        return;
      case 'rate limited':
        setProblem(`${strings.common.rateLimited(outcome.retryAfterSeconds)} ${strings.common.rateLimitedHint}`);
        return;
      default:
        setProblem(sayFailure(outcome));
    }
  };

  const submit = async () => {
    if (busy) return;
    setProblem(undefined);
    if (!/^\d{6}$/.test(code)) {
      setError(fieldProblem(t.join.codeInvalid));
      input.current?.focus();
      return;
    }
    setError(undefined);
    pending.current ??= newCommandId();
    setBusy(true);
    try {
      answer(await command(props.groupId, 'crm', 'sign-in-member', { challengeId: step.challengeId, code, pass: pass.current }, pending.current));
      pending.current = null;
    } catch (failure) {
      // No answer, or an answer that broke while it was read: said, never left in silence (the kit's sayFailure).
      setProblem(sayFailure(failure));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setProblem(undefined);
    const again = await start(step.phone);
    if ('challengeId' in again) {
      setCode('');
      props.onResent(again.challengeId);
    } else if (again.waitSeconds !== undefined) wait.holdFor(again.waitSeconds);
    else {
      setProblem(again.message);
      setLocked(again.action === 'locked');
    }
  };

  return (
    <Section>
      <Form onSubmit={() => void submit()} submit={t.member.signIn} busy={busy} busyLabel={t.member.signingIn} failure={problem}>
        <CodeField
          ref={input}
          code={code}
          error={error}
          onCode={setCode}
          wait={wait}
          resending={false}
          locked={locked}
          onResend={() => void resend()}
        />
      </Form>
    </Section>
  );
}
