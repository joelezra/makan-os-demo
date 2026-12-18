import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  DonePanel,
  InfoCard,
  MenuItemTile,
  PickCard,
  SiteAction,
  SiteChoices,
  SiteFigures,
  SiteFrame,
  SiteGrid,
  SiteHeading,
  SiteHero,
  SiteNotice,
  SiteTabs,
  SiteTextField,
  SiteTopBar,
  SummaryCard,
  TotalBar,
  Unanswered,
  WeightMeter,
  locale,
  marketFormat,
  newCommandId,
  publicMediaUrl,
  reader,
  seamsOff,
  siteIssuer,
  type Issued,
  type MarketFormat,
  type PageProps,
  type SiteActionState,
  type SiteChoice,
  type SitePicture,
  type SummaryLine,
} from '@makan/command-center/kit/site';
import { marketOf } from '@makan/contracts/client';
import { STATED_PER_GRAMS } from '../../bill-and-receipt/domain/values.ts';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { DinerViewRow, PickupSlotRow, SettingsRow, feature } from '../domain/index.ts';
import { BOWLS_MOST, ONLINE_PAYMENT_SEAM, type routes } from '../domain/values.ts';
import { checkoutLinkOf, endDraft, lockedQuoteOf, returnFromCheckout, saveLines, stageOf, startDraft, startPayment, tapSoldOut, waitForStage, type OrderAnswer, type OrderCloud, type OrderCommand, type Problem, type Quote, type Stage } from './order-flow.ts';
import { PAY_FAMILIES, forgetHeld, keepHeld, readHeld, type HeldDraft, type PayFamily } from './session.ts';
import { pickupSlotsOf, takesPickup, type When } from './slots.ts';
import { t } from './site-strings.ts';
import {
  baseOf,
  draftPriceOf,
  emptyTray,
  fullnessOf,
  gramsOf,
  groupsOn,
  isDraftProblem,
  linesOf,
  minimumGrams,
  per50gOf,
  siteMenuOf,
  trayReady,
  withBowl,
  withChoice,
  withCount,
  withNewBowl,
  withoutBowl,
  withPortions,
  type BowlDraft,
  type SiteMenuRow,
  type SiteOptionGroup,
  type TrayDraft,
} from './tray.ts';

const orders = reader<typeof feature>('ordering-site');
const issuer = siteIssuer<typeof feature>('ordering-site');
const menus = reader<typeof menuFeature>(MENU.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

const DINER_KEY_FIELD = 'dinerKey';
const LOGO_SLOT = 'site-logo';
const ITEM_IMAGE_SLOT = 'item-image';
const ASAP = 'asap';
const SIDES_TAB = 'sides';
const BIG_BOWL = 3.5;
const PAUSE_MS = 1_500;
const TRIES = 40;

const NO_BOWL: BowlDraft = { bowlId: '', base: null, spice: null, fill: {}, choices: {} };

type Screen = 'start' | 'base' | 'tray' | 'check' | 'done';

interface Shop {
  readonly format: MarketFormat;
  readonly logo: SitePicture | null;
  readonly outlets: readonly SettingsRow[];
  readonly menuRow: SiteMenuRow | undefined;
  readonly onlinePaymentOff: boolean;
}

type Paid = Extract<Stage, { readonly kind: 'paid' }>;

const pause = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, PAUSE_MS);
  });

function rowsOrNone<Row>(answer: { readonly outcome: string; readonly rows?: readonly Row[] }): readonly Row[] {
  return answer.outcome === 'rows' ? (answer.rows ?? []) : [];
}

function answerOf<K extends OrderCommand>(answer: Issued<typeof feature, K>): OrderAnswer<K> {
  if (answer instanceof Unanswered) return { outcome: 'no answer' };
  switch (answer.outcome) {
    case 'accepted':
      return { outcome: 'accepted', events: answer.events, ...(answer.minted === undefined ? {} : { minted: answer.minted }) };
    case 'refused':
      return { outcome: 'refused', refusal: answer.refusal, detail: answer.detail };
    case 'rate limited':
      return { outcome: 'rate limited' };
    default:
      return { outcome: 'other' };
  }
}

function orderCloudOf(groupId: string): OrderCloud {
  return {
    issue: async (name, body, commandId, dinerKey) => answerOf(await issuer.issue(groupId, name, body, commandId, dinerKey === null ? {} : { bearer: { field: DINER_KEY_FIELD, code: dinerKey } })),
    dinerView: async (held): Promise<DinerViewRow | null> => {
      try {
        return rowsOrNone(await orders.show(groupId, 'diner-view', { dinerId: held.dinerId }))[0] ?? null;
      } catch {
        return null;
      }
    },
  };
}

async function loadShop(groupId: string): Promise<Shop> {
  const [market, slots, names, settings, menu, off] = await Promise.all([
    organisation.show(groupId, ORGANISATION.market),
    organisation.show(groupId, ORGANISATION.mediaSlots, { limit: 500 }),
    organisation.show(groupId, ORGANISATION.groupName),
    orders.show(groupId, 'ordering-site-settings', { limit: 500 }),
    menus.show(groupId, MENU.orderingSiteMenu),
    seamsOff().catch((): readonly string[] => []),
  ]);
  const logoId = rowsOrNone(slots).find((row) => row.feature === ORGANISATION.feature && row.slot === LOGO_SLOT)?.mediaId ?? null;
  const name = rowsOrNone(names)[0]?.name ?? '';
  return {
    format: marketFormat(marketOf(rowsOrNone(market)[0]?.market)),
    logo: logoId === null ? null : { src: publicMediaUrl(groupId, ORGANISATION.feature, LOGO_SLOT, logoId), alt: name },
    outlets: rowsOrNone(settings).filter(takesPickup),
    menuRow: rowsOrNone(menu)[0],
    onlinePaymentOff: off.includes(ONLINE_PAYMENT_SEAM),
  };
}

function sayProblem(problem: Problem, minimum: number): string {
  return problem === 'underMinimum' ? t.problem.underMinimum(minimum) : t.problem[problem];
}

const comingBack = (checkout: string): string => checkoutLinkOf(checkout, location);
const pictureOf = (src: string | null, alt: string): SitePicture | null => (src === null ? null : { src, alt });

/** The ordering site's order page (/order/:groupId): start, soup, tray, check and pay, and the pickup code. Each screen composes the site kit's parts. */
export default function OrderPage({ params, query }: PageProps<typeof routes.order>) {
  const { groupId } = params;
  const cloud = useMemo(() => orderCloudOf(groupId), [groupId]);
  const [shop, setShop] = useState<Shop | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [screen, setScreen] = useState<Screen>('start');
  const [held, setHeld] = useState<HeldDraft | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState<Paid | null>(null);
  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [onlinePaymentOff, setOnlinePaymentOff] = useState<'on' | 'off' | 'off when tapped'>('on');

  const [outletId, setOutletId] = useState<string | null>(null);
  const [when, setWhen] = useState<When>({ kind: 'asap' });
  const [name, setName] = useState('');
  const [taken, setTaken] = useState<readonly PickupSlotRow[]>([]);

  const [bowlId, setBowlId] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [cloudTotal, setCloudTotal] = useState<number | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);

  const keep = (next: HeldDraft) => {
    keepHeld(localStorage, next);
    setHeld(next);
  };

  const restart = (why: string | null) => {
    forgetHeld(localStorage, groupId);
    setHeld(null);
    setPaid(null);
    setResumeUrl(null);
    setCloudTotal(null);
    setQuote(null);
    setBowlId(null);
    setScreen('start');
    setProblem(why);
  };

  const settle = async (current: HeldDraft, returning: boolean) => {
    setBusy(true);
    setProblem(null);
    setResumeUrl(null);
    if (returning) await returnFromCheckout(cloud, current, newCommandId());
    const done = returning ? (stage: Stage) => ['paid', 'declined', 'online payment off', 'ended', 'building'].includes(stage.kind) : (stage: Stage) => ['checkout', 'script', 'declined', 'online payment off', 'paid', 'ended'].includes(stage.kind);
    const stage = await waitForStage(cloud, current, done, pause, TRIES);
    setBusy(false);
    switch (stage?.kind) {
      case 'checkout':
        if (returning) {
          setResumeUrl(stage.url);
          return;
        }
        setBusy(true);
        location.assign(comingBack(stage.url));
        return;
      case 'paid':
        setPaid(stage);
        setScreen('done');
        return;
      case 'ended':
        restart(t.problem.ended);
        return;
      case 'declined':
        setProblem(t.problem.declined);
        return;
      case 'online payment off':
        setOnlinePaymentOff('off when tapped');
        return;
      case 'building':
        setScreen('check');
        return;
      case 'script':
        setProblem(t.problem.other);
        return;
      default:
        setProblem(t.problem.noAnswer);
    }
  };

  useEffect(() => {
    const open = { live: true };
    const gone = () => !open.live;
    loadShop(groupId).then(
      async (loaded) => {
        if (gone()) return;
        setShop(loaded);
        if (loaded.onlinePaymentOff) setOnlinePaymentOff((was) => (was === 'on' ? 'off' : was));
        const wanted = query.get('outlet');
        const first = loaded.outlets.find((row) => row.outletId === wanted) ?? (loaded.outlets.length === 1 ? loaded.outlets[0] : undefined);
        if (first !== undefined) setOutletId(first.outletId);
        const found = readHeld(localStorage, groupId);
        if (found === null) return;
        const view = await cloud.dinerView(found);
        if (gone()) return;
        setHeld(found);
        setBowlId(found.tray.bowls[0]?.bowlId ?? null);
        const stage = view === null ? ({ kind: 'building' } as const) : stageOf(view, found.paymentId);
        switch (stage.kind) {
          case 'building':
            setScreen(found.tray.bowls.some((bowl) => bowl.base !== null) ? 'tray' : 'base');
            return;
          case 'paid':
            setPaid(stage);
            setScreen('done');
            return;
          case 'ended':
            restart(null);
            return;
          default:
            setQuote(lockedQuoteOf(view));
            setScreen('check');
            await settle(found, true);
        }
      },
      () => {
        if (!gone()) setUnreachable(true);
      },
    );
    return () => {
      open.live = false;
    };
  }, [groupId]);

  useEffect(() => {
    if (outletId === null) return;
    let live = true;
    orders.show(groupId, 'pickup-slots', { outletId, limit: 500 }).then(
      (answer) => {
        if (live) setTaken(rowsOrNone(answer));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [groupId, outletId]);

  const menu = useMemo(() => siteMenuOf(shop?.menuRow, held?.outletId ?? outletId ?? '', locale(), (mediaId) => publicMediaUrl(groupId, MENU.feature, ITEM_IMAGE_SLOT, mediaId)), [shop, held?.outletId, outletId, groupId]);

  if (unreachable) return <SiteFrame title={t.start.kicker}>{<SiteNotice text={t.problem.noAnswer} />}</SiteFrame>;
  if (shop === null) return <SiteFrame title={t.start.kicker} tone="red" />;
  const { format } = shop;
  const minimum = minimumGrams(shop.outlets.find((row) => row.outletId === (held?.outletId ?? outletId)));
  const per50 = (senPer100g: number) => `${format.balance(per50gOf({ senPer100g }))}/${String(STATED_PER_GRAMS)}g`;
  const readyOf = (at: When) => (at.kind === 'asap' ? t.when.asap : t.when.at(format.time(at.slotStart)));
  const notice = problem === null ? null : <SiteNotice text={problem} />;

  if (screen === 'done' && paid !== null) {
    return (
      <SiteFrame title={t.done.code} tone="red" foot={<SiteAction tone="light" action={{ label: t.done.again, onClick: () => { restart(null); } }} />}>
        <DonePanel logo={shop.logo} title={t.done.title} codeLabel={t.done.code} code={paid.callNumber === null ? '' : t.done.callNumber(paid.callNumber)} lead={paid.readyAt === null ? t.done.readyAsap : t.done.ready(format.time(paid.readyAt))} />
      </SiteFrame>
    );
  }

  if (held === null || screen === 'start') {
    const settings = shop.outlets.find((row) => row.outletId === outletId)?.settings ?? null;
    const slots = settings?.pickupSlots == null ? [] : pickupSlotsOf(settings.pickupSlots, taken, new Date(), format.today(), format.startOf(format.today()).slice(19));
    const whenChoices: SiteChoice[] = [{ id: ASAP, label: t.start.asap, state: when.kind === 'asap' ? 'on' : 'off' }, ...slots.map((slot): SiteChoice => ({ id: slot.slotStart, label: slot.time, state: slot.full ? 'full' : when.kind === 'slot' && Date.parse(when.slotStart) === Date.parse(slot.slotStart) ? 'on' : 'off' }))];
    const firstBase = menu.bases[0];
    const ready = outletId !== null && name.trim().length > 0;
    const begin = async () => {
      if (outletId === null) return;
      setBusy(true);
      setProblem(null);
      const bowl = newCommandId();
      const step = await startDraft(cloud, { groupId, outletId, when, displayName: name.trim(), tray: emptyTray(bowl) }, newCommandId());
      setBusy(false);
      if (!step.ok) {
        setProblem(sayProblem(step.problem, minimum));
        return;
      }
      keep(step.value);
      setBowlId(bowl);
      setScreen('base');
    };
    const action: SiteActionState = busy ? { waiting: t.start.begin } : ready ? { label: t.start.begin, onClick: () => void begin() } : { blocked: t.start.begin };
    return (
      <SiteFrame title={t.start.kicker} top={<SiteHero kicker={t.start.kicker} title={t.start.title} lead={t.start.lead} logo={shop.logo} />} foot={shop.outlets.length === 0 ? undefined : <SiteAction action={action} />}>
        {shop.outlets.length === 0 ? (
          <SiteNotice tone="note" text={t.start.closed} />
        ) : (
          <>
            {shop.outlets.length > 1 && <SiteChoices label={t.start.outlet} columns={2} tone="ink" choices={shop.outlets.map((row, at) => ({ id: row.outletId, label: t.start.outletNumbered(at + 1), state: row.outletId === outletId ? 'on' : 'off' }))} onPick={setOutletId} />}
            <SiteHeading title={t.start.readyBy} aside={t.start.pickupAt} />
            <SiteChoices label={t.start.readyBy} columns={3} choices={whenChoices} onPick={(id) => { setWhen(id === ASAP ? { kind: 'asap' } : ({ kind: 'slot', slotStart: id } as When)); }} />
            {settings?.pickupSlots != null && slots.length === 0 && <SiteNotice tone="note" text={t.start.noSlots} />}
            {firstBase !== undefined && <InfoCard text={t.start.tray(per50(firstBase.senPer100g), minimum)} />}
            <SiteTextField label={t.start.name} value={name} onChange={setName} placeholder={t.start.namePlaceholder} maxLength={40} autoComplete="given-name" />
            {notice}
          </>
        )}
      </SiteFrame>
    );
  }

  const { tray } = held;
  const bowl: BowlDraft = tray.bowls.find((one) => one.bowlId === bowlId) ?? tray.bowls[0] ?? NO_BOWL;
  const base = baseOf(menu, bowl);
  const spice = menu.spices.find((one) => one.listingId === bowl.spice);
  const priced = draftPriceOf(menu, tray);
  const total = isDraftProblem(priced) ? null : priced.total;
  const ready = readyOf(held.when);

  const change = (next: TrayDraft) => {
    setProblem(null);
    setCloudTotal(null);
    setQuote(null);
    keep({ ...held, tray: next });
  };
  const noteSoldOut = (itemId: string) => {
    setProblem(t.tray.soldOutNoted);
    void tapSoldOut(cloud, held, itemId, newCommandId());
  };
  const failed = (why: Problem) => {
    if (why === 'ended') restart(t.problem.ended);
    else setProblem(sayProblem(why, minimum));
  };

  if (screen === 'base') {
    const leave = async () => {
      setBusy(true);
      await endDraft(cloud, held, newCommandId());
      setBusy(false);
      restart(null);
    };
    const pick = (listingId: string) => {
      const picked = menu.bases.find((one) => one.listingId === listingId);
      if (picked === undefined) return;
      if (picked.soldOut) {
        noteSoldOut(picked.itemId);
        return;
      }
      change(withBowl(tray, bowl.bowlId, { base: listingId, spice: picked.spicy ? (bowl.spice ?? menu.spices[0]?.listingId ?? null) : null, ...(listingId !== bowl.base && { choices: {} }) }));
    };
    return (
      <SiteFrame
        title={t.base.title}
        top={<SiteTopBar step={t.base.step(ready)} backLabel={t.base.back} onBack={busy ? undefined : () => void leave()} logo={shop.logo} />}
        foot={<SiteAction action={base === undefined ? { blocked: t.base.pickFirst } : { label: t.base.next, onClick: () => { setScreen('tray'); } }} />}
      >
        <SiteHeading level="page" title={t.base.title} lead={t.base.lead} />
        {menu.bases.map((one) => (
          <PickCard key={one.listingId} title={one.name} note={one.fixedAmount > 0 ? `${t.base.perFifty(per50(one.senPer100g))} · ${t.base.fixed(format.money(one.fixedAmount))}` : t.base.perFifty(per50(one.senPer100g))} picture={pictureOf(one.image, one.name)} picked={one.listingId === bowl.base} soldOutLabel={one.soldOut ? t.tray.soldOut : null} onPick={() => { pick(one.listingId); }} />
        ))}
        {base?.spicy === true && menu.spices.length > 0 && (
          <>
            <SiteHeading title={t.base.spiceTitle} />
            <SiteChoices label={t.base.spiceTitle} columns={3} choices={menu.spices.map((one) => ({ id: one.listingId, label: one.name, state: one.listingId === bowl.spice ? 'on' : 'off', marks: one.chillies }))} onPick={(id) => { change(withBowl(tray, bowl.bowlId, { spice: id })); }} />
          </>
        )}
        <OptionGroups groups={groupsOn(menu, bowl).filter((group) => group.onlyWith === null)} bowl={bowl} money={format.money} onChoose={(group, optionId, count) => { change(withChoice(tray, bowl.bowlId, group, optionId, count)); }} />
        {notice}
      </SiteFrame>
    );
  }

  const bowlLines = (one: BowlDraft): readonly SummaryLine[] => [
    ...menu.tabs.flatMap((group) =>
      group.ingredients.flatMap((ingredient) => {
        const count = one.fill[ingredient.listingId] ?? 0;
        return count === 0 ? [] : [{ key: ingredient.listingId, name: ingredient.name, picture: pictureOf(ingredient.image, ingredient.name), detail: t.tray.scoops(count, count * ingredient.gramsEach) }];
      }),
    ),
    ...groupsOn(menu, one).flatMap((group) =>
      group.options.flatMap((option) => {
        const count = one.choices[option.optionId] ?? 0;
        return count === 0 ? [] : [{ key: option.optionId, name: t.base.times(option.name, count), detail: group.name, amount: option.price > 0 ? format.money(option.price * count) : t.base.free }];
      }),
    ),
  ];
  const sideLines: readonly SummaryLine[] = menu.counted.flatMap((one) => {
    const count = tray.counted[one.listingId]?.count ?? 0;
    return count === 0 ? [] : [{ key: one.listingId, name: one.name, picture: pictureOf(one.image, one.name), detail: `${format.count(count)} × ${format.money(one.unitPrice)}`, amount: format.money(count * one.unitPrice) }];
  });

  if (screen === 'tray') {
    const grams = gramsOf(menu, bowl);
    const fullness = fullnessOf(grams, minimum);
    const hint = fullness.kind === 'start' ? t.tray.start(minimum) : fullness.kind === 'short' ? t.tray.short(fullness.missing) : fullness.kind === 'enough' ? t.tray.enough : t.tray.big;
    const tabs = [...menu.tabs.map((group) => ({ id: group.id, label: group.label ?? t.tray.otherTab })), ...(menu.counted.length > 0 ? [{ id: SIDES_TAB, label: t.tray.sidesTab }] : [])];
    const current = tabs.find((one) => one.id === tab)?.id ?? tabs[0]?.id ?? SIDES_TAB;
    const shown = menu.tabs.find((group) => group.id === current);
    const checkout = async () => {
      setBusy(true);
      setProblem(null);
      const step = await saveLines(cloud, held, tray, linesOf(menu, tray), newCommandId);
      setBusy(false);
      if (!step.ok) {
        failed(step.problem);
        return;
      }
      keep(step.value.held);
      setQuote(step.value.quote);
      setScreen('check');
    };
    const action: SiteActionState = busy ? { waiting: t.tray.saving } : total === null ? { blocked: t.problem.soldOut } : trayReady(menu, tray, minimum) ? { label: t.tray.checkout, onClick: () => void checkout() } : { blocked: t.tray.fillTo(minimum) };
    return (
      <SiteFrame
        title={t.tray.title}
        top={<SiteTopBar step={t.tray.step(base?.name ?? '', spice === undefined ? t.tray.notSpicy : t.tray.spice(spice.name))} title={t.tray.title} backLabel={t.tray.back} onBack={() => { setScreen('base'); }} logo={shop.logo} />}
        foot={<TotalBar label={t.tray.total} amount={total === null ? '' : format.money(total)} action={action} />}
      >
        {tray.bowls.length > 1 && <SiteChoices label={t.tray.title} columns={3} tone="ink" choices={tray.bowls.map((one, at) => ({ id: one.bowlId, label: t.tray.bowlNumbered(at + 1), state: one.bowlId === bowl.bowlId ? 'on' : 'off' }))} onPick={setBowlId} />}
        <SiteFigures value={format.count(grams)} unit="g" label={base === undefined ? '' : t.tray.bowl(per50(base.senPer100g))} amount={isDraftProblem(priced) ? '' : format.money(priced.bowls[bowl.bowlId] ?? 0)} />
        <WeightMeter label={t.tray.grams(grams)} value={grams} mark={minimum} most={Math.round(minimum * BIG_BOWL)} hint={hint} />
        <SiteTabs label={t.tray.title} tabs={tabs} current={current} onPick={setTab} />
        <SiteGrid>
          {shown === undefined
            ? menu.counted.map((one) => {
                const count = tray.counted[one.listingId]?.count ?? 0;
                return (
                  <MenuItemTile
                    key={one.listingId}
                    name={one.name}
                    detail={t.tray.each(format.money(one.unitPrice))}
                    picture={pictureOf(one.image, one.name)}
                    count={count}
                    countText={format.count(count)}
                    addText={t.tray.add(one.name)}
                    labels={{ add: t.tray.add(one.name), more: t.tray.more(one.name), less: t.tray.less(one.name) }}
                    soldOutLabel={one.soldOut ? t.tray.soldOut : null}
                    onMore={() => { change(withCount(tray, one.listingId, 1, newCommandId())); }}
                    onLess={() => { change(withCount(tray, one.listingId, -1, newCommandId())); }}
                    onSoldOut={() => { noteSoldOut(one.itemId); }}
                  />
                );
              })
            : shown.ingredients.map((one) => {
                const count = bowl.fill[one.listingId] ?? 0;
                return (
                  <MenuItemTile
                    key={one.listingId}
                    name={one.name}
                    detail={one.per === 'piece' ? t.tray.piece : (one.label ?? t.tray.scoop(one.gramsEach))}
                    picture={pictureOf(one.image, one.name)}
                    look="photo"
                    count={count}
                    countText={t.tray.scoops(count, count * one.gramsEach)}
                    addText={t.tray.dropIn}
                    labels={{ add: t.tray.add(one.name), more: t.tray.more(one.name), less: t.tray.less(one.name) }}
                    soldOutLabel={one.soldOut ? t.tray.soldOut : null}
                    onMore={() => { change(withPortions(tray, bowl.bowlId, one.listingId, 1)); }}
                    onLess={() => { change(withPortions(tray, bowl.bowlId, one.listingId, -1)); }}
                    onSoldOut={() => { noteSoldOut(one.itemId); }}
                  />
                );
              })}
        </SiteGrid>
        <OptionGroups groups={groupsOn(menu, bowl).filter((group) => group.onlyWith !== null)} bowl={bowl} money={format.money} onChoose={(group, optionId, count) => { change(withChoice(tray, bowl.bowlId, group, optionId, count)); }} />
        {tray.bowls.length < BOWLS_MOST && (
          <SiteAction
            size="small"
            tone="quiet"
            arrow={false}
            action={{
              label: t.tray.addBowl,
              onClick: () => {
                const added = newCommandId();
                change(withNewBowl(tray, added));
                setBowlId(added);
              },
            }}
          />
        )}
        {tray.bowls.length > 1 && (
          <SiteAction
            size="small"
            tone="quiet"
            arrow={false}
            action={{
              label: t.tray.removeBowl,
              onClick: () => {
                change(withoutBowl(tray, bowl.bowlId));
                setBowlId(null);
              },
            }}
          />
        )}
        {notice}
      </SiteFrame>
    );
  }

  const family: PayFamily = held.family ?? PAY_FAMILIES[0];
  const due = cloudTotal ?? quote?.total ?? total;
  const offerLines: readonly SummaryLine[] = cloudTotal === null && quote !== null && quote.offers > 0 ? [{ key: 'offer-savings', name: t.check.offers, amount: `−${format.money(quote.offers)}` }] : [];
  const pay = async () => {
    if (due === null) return;
    setBusy(true);
    setProblem(null);
    const step = await startPayment(cloud, held, family, due, newCommandId());
    if (!step.ok) {
      setBusy(false);
      if (step.problem === 'totalChanged' && step.total !== undefined) setCloudTotal(step.total);
      failed(step.problem);
      return;
    }
    keep(step.value);
    await settle(step.value, false);
  };
  const payAction: SiteActionState = onlinePaymentOff !== 'on'
    ? { blocked: t.problem.onlinePaymentOff(onlinePaymentOff === 'off when tapped') }
    : busy
      ? { waiting: t.check.waiting }
      : resumeUrl !== null
        ? { label: t.check.pay(due === null ? '' : format.money(due)), onClick: () => { location.assign(comingBack(resumeUrl)); } }
        : due === null
          ? { blocked: t.problem.soldOut }
          : { label: t.check.pay(format.money(due)), onClick: () => void pay() };
  return (
    <SiteFrame
      title={t.check.title}
      top={<SiteTopBar step={t.check.step} backLabel={t.check.back} onBack={busy || held.paymentId !== null ? undefined : () => { setScreen('tray'); }} logo={shop.logo} />}
      foot={<TotalBar label={t.tray.total} amount={due === null ? '' : format.money(due)} action={payAction} />}
    >
      <SiteHeading level="page" title={t.check.title} />
      {tray.bowls.map((one, at) => {
        const oneBase = baseOf(menu, one);
        const oneSpice = menu.spices.find((level) => level.listingId === one.spice);
        return (
          <SummaryCard
            key={one.bowlId}
            head={{
              title: `${t.tray.bowlNumbered(at + 1)} · ${oneBase?.name ?? ''}`,
              detail: `${oneSpice === undefined ? t.tray.notSpicy : t.tray.spice(oneSpice.name)} · ${t.tray.grams(gramsOf(menu, one))}`,
              amount: isDraftProblem(priced) ? '' : format.money(priced.bowls[one.bowlId] ?? 0),
              picture: oneBase === undefined ? null : pictureOf(oneBase.image, oneBase.name),
            }}
            lines={bowlLines(one)}
          />
        );
      })}
      {sideLines.length > 0 && <SummaryCard lines={sideLines} />}
      {offerLines.length > 0 && <SummaryCard lines={offerLines} />}
      <InfoCard title={t.check.pickup(ready)} text={t.check.shelf} />
      <InfoCard title={t.check.name} text={held.displayName} />
      <SiteChoices label={t.check.payWith} columns={2} tone="ink" choices={PAY_FAMILIES.map((one) => ({ id: one, label: one === 'card' ? t.check.card : t.check.qr, state: one === family ? 'on' : 'off' }))} onPick={(id) => { keep({ ...held, family: PAY_FAMILIES.find((one) => one === id) ?? family }); }} />
      {cloudTotal !== null && problem === null && <SiteNotice tone="note" text={t.problem.totalChanged} />}
      {notice}
    </SiteFrame>
  );
}


function OptionGroups({ groups, bowl, money, onChoose }: { readonly groups: readonly SiteOptionGroup[]; readonly bowl: BowlDraft; readonly money: (minor: number) => string; readonly onChoose: (group: SiteOptionGroup, optionId: string, count: number) => void }) {
  const countOf = (optionId: string) => bowl.choices[optionId] ?? 0;
  const priceOf = (price: number) => (price > 0 ? t.base.plus(money(price)) : t.base.free);
  return groups.map((group) => (
    <Fragment key={group.optionGroupId}>
      <SiteHeading title={group.name} lead={group.mostOfOne > 1 ? t.base.upToEach(group.mostOfOne) : group.max === 1 ? t.base.pickOne : t.base.upTo(group.max)} />
      {group.mostOfOne > 1 ? (
        <SiteGrid>
          {group.options.map((option) => (
            <MenuItemTile
              key={option.optionId}
              name={option.name}
              detail={priceOf(option.price)}
              picture={null}
              count={countOf(option.optionId)}
              countText={String(countOf(option.optionId))}
              addText={t.tray.add(option.name)}
              labels={{ add: t.tray.add(option.name), more: t.tray.more(option.name), less: t.tray.less(option.name) }}
              onMore={() => { onChoose(group, option.optionId, countOf(option.optionId) + 1); }}
              onLess={() => { onChoose(group, option.optionId, countOf(option.optionId) - 1); }}
            />
          ))}
        </SiteGrid>
      ) : (
        <SiteChoices label={group.name} columns={2} choices={group.options.map((option) => ({ id: option.optionId, label: `${option.name} · ${priceOf(option.price)}`, state: countOf(option.optionId) > 0 ? 'on' : 'off' }))} onPick={(id) => { onChoose(group, id, countOf(id) > 0 ? 0 : 1); }} />
      )}
    </Fragment>
  ));
}
