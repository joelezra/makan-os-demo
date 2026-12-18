import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, ChoiceField, Chip, DetailSheet, Form, Notice, RecordTable, Row, Section, SelectField, SheetBody, Stack, Text, TextField, Unanswered, canIssue, command, fieldProblem, newCommandId, rowsOf, sayNoAnswer, toSignIn, SignedOut, type MarketFormat, type Problem, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { AutomaticOfferRow, OfferUseRow } from '../domain/index.ts';
import { AUTOMATIC_OFFER_BOUNDS, DINING_MODES, OFFER_COMBINING, WEEKDAYS } from '../domain/values.ts';
import { ta } from './automatic-strings.ts';
import { wholeOf } from './offer.ts';
import { crm, organisation, menu } from './reads.ts';
import { SavedBefore, savedBefore } from './saved-before.ts';
import { t } from './strings.ts';
import { daysOf, summaryOf } from './vouchers.tsx';

/**
 * The automatic offers on the Vouchers page (design 3.13, "Where it is
 * configured"): the catalogue's offers given with no voucher, each with its
 * conditions, reward, limits, priority and control group, published with
 * `publish offer` (given automatically) and stopped with `archive offer`;
 * how often each was used (`offer-use`); and the combining rule (`set
 * combining rule`). Nothing ships: the list is empty until the owner adds one.
 */

type DiningMode = (typeof DINING_MODES)[number];
type Weekday = (typeof WEEKDAYS)[number];
type Rule = (typeof OFFER_COMBINING)[number];
type Terms = AutomaticOfferRow['terms'];
type Benefit = Extract<Terms['reward'], { kind: 'flat' }>['benefit'];
type MenuItem = ShownRow<typeof menuFeature, typeof MENU.menuItems>;

const onSale = (item: MenuItem) => item.active && item.price !== null;

interface Outlet {
  readonly outletId: string;
  readonly name: string;
}

const BENEFITS = ['amount off', 'percent off', 'free item'] as const;
type BenefitKind = (typeof BENEFITS)[number];

interface BenefitDraft {
  readonly kind: BenefitKind;
  readonly value: string;
  readonly cap: string;
  readonly itemId: string;
}

interface StepDraft extends BenefitDraft {
  readonly key: number;
  readonly atLeast: string;
}

interface Draft {
  readonly name: string;
  readonly outlets: readonly string[];
  readonly modes: readonly DiningMode[];
  readonly weekdays: readonly Weekday[];
  readonly hoursFrom: string;
  readonly hoursUntil: string;
  readonly audience: 'anyone' | 'members';
  readonly minSpend: string;
  readonly rewardKind: 'flat' | 'group steps';
  readonly flat: BenefitDraft;
  readonly steps: readonly StepDraft[];
  readonly usesPerMember: string;
  readonly priority: string;
  readonly stackable: boolean;
  readonly validFrom: string;
  readonly validUntil: string;
  readonly control: 'none' | 'members' | 'days';
  readonly controlPercent: string;
}

type Problems = Partial<Record<'name' | 'value' | 'cap' | 'item' | 'steps' | 'minSpend' | 'usesPerMember' | 'priority' | 'hours' | 'validUntil' | 'controlPercent', Problem>>;

/** An amount as staff would type it: "5", "2.5". */
const typed = (format: MarketFormat, minor: number) => String(minor / 10 ** format.facts.currency.minorUnits);

const emptyBenefit: BenefitDraft = { kind: 'percent off', value: '', cap: '', itemId: '' };
const emptyStep = (key: number): StepDraft => ({ ...emptyBenefit, key, atLeast: '' });

function emptyDraft(today: string): Draft {
  return { name: '', outlets: [], modes: [], weekdays: [...WEEKDAYS], hoursFrom: '', hoursUntil: '', audience: 'anyone', minSpend: '', rewardKind: 'flat', flat: emptyBenefit, steps: [emptyStep(0)], usesPerMember: '', priority: '0', stackable: false, validFrom: today, validUntil: '', control: 'none', controlPercent: '' };
}

function benefitDraftOf(benefit: Benefit, format: MarketFormat): BenefitDraft {
  switch (benefit.kind) {
    case 'amount off':
      return { ...emptyBenefit, kind: benefit.kind, value: typed(format, benefit.sen) };
    case 'percent off':
      return { ...emptyBenefit, kind: benefit.kind, value: String(benefit.percent), cap: benefit.capSen === null ? '' : typed(format, benefit.capSen) };
    case 'free item':
      return { ...emptyBenefit, kind: benefit.kind, itemId: benefit.itemId };
  }
}

/** The form as an offer's current revision holds it. */
function draftOf(row: AutomaticOfferRow, format: MarketFormat): Draft {
  const { terms } = row;
  const draft = emptyDraft(terms.validity.from);
  const steps = terms.reward.kind === 'group steps' ? terms.reward.steps.map((step, key) => ({ ...benefitDraftOf(step.reward, format), key, atLeast: String(step.atLeast) })) : draft.steps;
  let next: Draft = {
    ...draft,
    name: row.name,
    rewardKind: terms.reward.kind,
    flat: terms.reward.kind === 'flat' ? benefitDraftOf(terms.reward.benefit, format) : emptyBenefit,
    steps,
    usesPerMember: terms.limits.usesPerMember === null ? '' : String(terms.limits.usesPerMember),
    priority: String(terms.priority),
    stackable: terms.stackable,
    validUntil: terms.validity.until ?? '',
    control: terms.control?.kind ?? 'none',
    controlPercent: terms.control === null ? '' : String(terms.control.percent),
  };
  for (const condition of terms.conditions) {
    switch (condition.kind) {
      case 'at outlets':
        next = { ...next, outlets: condition.outletIds };
        break;
      case 'dining modes':
        next = { ...next, modes: condition.modes };
        break;
      case 'window':
        next = { ...next, weekdays: condition.window.weekdays, hoursFrom: condition.window.hours?.from ?? '', hoursUntil: condition.window.hours?.until ?? '' };
        break;
      case 'audience':
        next = { ...next, audience: condition.audience.kind === 'anyone' ? 'anyone' : 'members' };
        break;
      case 'minimum spend':
        next = { ...next, minSpend: typed(format, condition.sen) };
        break;
    }
  }
  return next;
}

/** A benefit as typed, read; a problem on the field that is wrong otherwise. */
function benefitOf(draft: BenefitDraft, format: MarketFormat, items: readonly MenuItem[]): { readonly benefit: Benefit } | { readonly problems: Problems } {
  const amountInvalid = t.eventQr.invalid.amount(format.facts.currency.symbol);
  switch (draft.kind) {
    case 'amount off': {
      const sen = format.parseMoney(draft.value);
      return sen === null || sen < 1 ? { problems: { value: fieldProblem(amountInvalid) } } : { benefit: { kind: 'amount off', sen } };
    }
    case 'percent off': {
      const percent = wholeOf(draft.value);
      const capSen = draft.cap.trim() === '' ? null : format.parseMoney(draft.cap);
      if (percent === null || percent > 100) return { problems: { value: fieldProblem(t.eventQr.invalid.percent) } };
      if (capSen === null && draft.cap.trim() !== '') return { problems: { cap: fieldProblem(amountInvalid) } };
      return { benefit: { kind: 'percent off', percent, capSen } };
    }
    case 'free item':
      if (draft.itemId === '') return { problems: { item: fieldProblem(ta.invalid.item) } };
      if (!items.some((item) => item.itemId === draft.itemId && onSale(item))) return { problems: { item: fieldProblem(ta.invalid.offMenu) } };
      return { benefit: { kind: 'free item', itemId: draft.itemId as Extract<Benefit, { kind: 'free item' }>['itemId'] } };
  }
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The terms `publish offer` takes for the form, or the problems to show; what the form does not show (a segment audience, the limits in all) is kept from the revision it edits. */
function termsOf(draft: Draft, format: MarketFormat, items: readonly MenuItem[], editing: Terms | null): { readonly terms: unknown } | { readonly problems: Problems } {
  const problems: Problems = {};
  if (draft.name.trim() === '') problems.name = fieldProblem(ta.invalid.name);
  const minSpendSen = draft.minSpend.trim() === '' ? null : format.parseMoney(draft.minSpend);
  if (draft.minSpend.trim() !== '' && (minSpendSen === null || minSpendSen < 1)) problems.minSpend = fieldProblem(t.eventQr.invalid.amount(format.facts.currency.symbol));
  const hours = draft.hoursFrom === '' && draft.hoursUntil === '' ? null : { from: draft.hoursFrom, until: draft.hoursUntil };
  if (hours !== null && (hours.from === '' || hours.until === '' || minutesOf(hours.until) <= minutesOf(hours.from))) problems.hours = fieldProblem(ta.invalid.hours);
  const priority = draft.priority.trim() === '0' ? 0 : wholeOf(draft.priority);
  if (priority === null || priority > AUTOMATIC_OFFER_BOUNDS.priority) problems.priority = fieldProblem(ta.invalid.whole);
  const usesPerMember = draft.audience === 'members' && draft.usesPerMember.trim() !== '' ? wholeOf(draft.usesPerMember) : null;
  if (draft.audience === 'members' && draft.usesPerMember.trim() !== '' && usesPerMember === null) problems.usesPerMember = fieldProblem(ta.invalid.whole);
  if (draft.validUntil !== '' && draft.validUntil < draft.validFrom) problems.validUntil = fieldProblem(ta.invalid.until);
  const control = draft.control === 'none' ? null : { kind: draft.control, percent: wholeOf(draft.controlPercent) };
  if (control !== null && (control.percent === null || control.percent > AUTOMATIC_OFFER_BOUNDS.controlPercent)) problems.controlPercent = fieldProblem(ta.invalid.percent);

  let reward: unknown;
  if (draft.rewardKind === 'flat') {
    const read = benefitOf(draft.flat, format, items);
    if ('problems' in read) Object.assign(problems, read.problems);
    else reward = { kind: 'flat', benefit: read.benefit };
  } else {
    const steps = draft.steps.map((step) => ({ atLeast: wholeOf(step.atLeast), read: benefitOf(step, format, items) }));
    const ascending = steps.every((step, i) => step.atLeast !== null && step.atLeast >= AUTOMATIC_OFFER_BOUNDS.stepFrom && step.atLeast <= AUTOMATIC_OFFER_BOUNDS.stepUntil && (i === 0 || step.atLeast > (steps[i - 1]?.atLeast ?? 0)));
    const unread = steps.find((step) => 'problems' in step.read);
    if (!ascending) problems.steps = fieldProblem(ta.invalid.steps);
    else if (unread !== undefined && 'problems' in unread.read) problems.steps = Object.values(unread.read.problems)[0] ?? fieldProblem(ta.invalid.steps);
    else reward = { kind: 'group steps', steps: steps.map((step) => ({ atLeast: step.atLeast, reward: 'benefit' in step.read ? step.read.benefit : null })) };
  }
  if (Object.keys(problems).length > 0) return { problems };
  const audience = editing?.conditions.find((c) => c.kind === 'audience')?.audience;
  const conditions = [
    ...(draft.outlets.length > 0 ? [{ kind: 'at outlets', outletIds: draft.outlets }] : []),
    ...(draft.modes.length > 0 ? [{ kind: 'dining modes', modes: draft.modes }] : []),
    ...(draft.weekdays.length < WEEKDAYS.length || hours !== null ? [{ kind: 'window', window: { weekdays: WEEKDAYS.filter((day) => draft.weekdays.includes(day)), hours } }] : []),
    ...(draft.audience === 'members' ? [{ kind: 'audience', audience: audience?.kind === 'segment' ? audience : { kind: 'members' } }] : []),
    ...(minSpendSen === null ? [] : [{ kind: 'minimum spend', sen: minSpendSen }]),
  ];
  return {
    terms: {
      conditions,
      reward,
      limits: { usesPerMember, usesInAll: editing?.limits.usesInAll ?? null, budgetSen: editing?.limits.budgetSen ?? null },
      priority,
      stackable: draft.stackable,
      validity: { from: draft.validFrom, until: draft.validUntil === '' ? null : draft.validUntil },
      control,
    },
  };
}

/** The one plain line the editor previews (design 3.13): where, how, when, for whom, from what spend. */
function appliesOf(terms: Pick<Terms, 'conditions'>, outlets: readonly Outlet[], segments: ReadonlyMap<string, string>, format: MarketFormat): string {
  const named = (ids: readonly string[]) => ids.map((id) => outlets.find((outlet) => outlet.outletId === id)?.name ?? id);
  const outletsIn = terms.conditions.find((c) => c.kind === 'at outlets');
  const modes = terms.conditions.find((c) => c.kind === 'dining modes');
  const window = terms.conditions.find((c) => c.kind === 'window');
  const audience = terms.conditions.find((c) => c.kind === 'audience');
  const minimum = terms.conditions.find((c) => c.kind === 'minimum spend');
  const [only] = outlets;
  const forWhom = audience === undefined || audience.audience.kind === 'anyone' ? ta.audiences.anyone.toLowerCase() : audience.audience.kind === 'members' ? ta.audiences.members.toLowerCase() : ta.inSegment(segments.get(audience.audience.segmentId) ?? ta.audiences.members);
  const where = outletsIn !== undefined ? ta.at(named(outletsIn.outletIds)) : outlets.length === 1 && only !== undefined ? ta.at([only.name]) : ta.everyOutlet;
  return ta.applies([
    `${modes === undefined ? ta.anyMode : modes.modes.map((mode) => ta.mode[mode].toLowerCase()).join(', ')} ${where}`,
    window === undefined ? ta.anyTime : `${daysOf(window.window.weekdays)}${window.window.hours === null ? '' : ` ${window.window.hours.from}–${window.window.hours.until}`}`,
    forWhom,
    ...(minimum === undefined ? [] : [ta.fromSpend(format.money(minimum.sen))]),
  ]);
}

/** What an offer gives, in words: one reward, or each group step. */
function rewardOf(terms: Pick<Terms, 'reward'>, items: readonly MenuItem[], format: MarketFormat): string {
  const one = (benefit: Benefit) => (benefit.kind === 'free item' ? ta.freeItem(items.find((item) => (item.itemId as string) === benefit.itemId)?.name ?? ta.item) : summaryOf({ benefit }, format));
  return terms.reward.kind === 'flat' ? one(terms.reward.benefit) : terms.reward.steps.map((step) => ta.step(step.atLeast, one(step.reward))).join(' · ');
}

/** How often an offer was used and what it took off in all: "0" until its first use. */
const usedOf = (use: OfferUseRow | undefined, format: MarketFormat) => (use === undefined || use.uses === 0 ? format.count(0) : ta.uses(format.count(use.uses), format.money(use.sen)));

interface Loaded {
  readonly offers: readonly AutomaticOfferRow[];
  readonly use: ReadonlyMap<string, OfferUseRow>;
  readonly rule: Rule;
  readonly outlets: readonly Outlet[];
  readonly items: readonly MenuItem[];
  readonly segments: ReadonlyMap<string, string>;
}

export function AutomaticOffers({ groupId, format, staff }: { readonly groupId: string; readonly format: MarketFormat; readonly staff: SignedIn | null }) {
  const [showStopped, setShowStopped] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<'new' | AutomaticOfferRow | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [offers, use, rule, outlets, items, segments] = await Promise.all([
        crm.show(groupId, 'automatic-offers', { limit: 500 }).then((o) => rowsOf(o)),
        crm.show(groupId, 'offer-use', { limit: 500 }).then((o) => rowsOf(o)),
        crm.show(groupId, 'combining-rule').then((o) => rowsOf(o)),
        organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then((o) => rowsOf(o)),
        menu.show(groupId, MENU.menuItems).then((o) => rowsOf(o)),
        crm.show(groupId, 'segments', { limit: 500 }).then((o) => rowsOf(o)),
      ]);
      setLoaded({
        offers: [...offers].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
        use: new Map(use.map((row) => [row.offerId, row])),
        rule: rule[0]?.rule ?? OFFER_COMBINING[0],
        outlets: outlets.map(({ outletId, name }) => ({ outletId, name })),
        items,
        segments: new Map(segments.map((row) => [row.segmentId, row.name])),
      });
      setFailed(false);
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailed(true);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const mayPublish = canIssue(staff, 'crm', 'publish-offer');
  const stopped = loaded?.offers.filter((offer) => offer.archivedAt !== null).length ?? 0;
  const listed = loaded?.offers.filter((offer) => showStopped || offer.archivedAt === null) ?? [];
  const c = ta.columns;

  return (
    <>
      <Section
        title={ta.title}
        lead={ta.lead}
        testId="automatic-offers"
        {...(mayPublish && {
          aside: (
            <Button
              variant="secondary"
              icon="plus"
              onClick={() => {
                setSheet('new');
                setOpen(true);
              }}
            >
              {ta.add}
            </Button>
          ),
        })}
      >
        {failed && <Notice tone="error">{t.catalogue.loadFailed}</Notice>}
        {loaded !== null && listed.length === 0 && <Text tone="muted">{stopped > 0 ? ta.allStopped : ta.none}</Text>}
        {stopped > 0 && (
          <Checkbox
            label={ta.showStopped(format.count(stopped))}
            checked={showStopped}
            onChange={(event) => {
              setShowStopped(event.target.checked);
            }}
          />
        )}
        {loaded !== null && listed.length > 0 && (
          <RecordTable
            rows={listed}
            keyOf={(offer) => offer.offerId}
            selected={open && sheet !== null && sheet !== 'new' ? sheet.offerId : null}
            {...(mayPublish && {
              open: {
                label: (offer: AutomaticOfferRow) => ta.edit(offer.name),
                onOpen: (offer: AutomaticOfferRow) => {
                  if (offer.archivedAt !== null) return;
                  setSheet(offer);
                  setOpen(true);
                },
              },
            })}
            columns={[
              {
                label: c.offer,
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
                    <Text tone="caption">{rewardOf(offer.terms, loaded.items, format)}</Text>
                    <Text tone="caption">{appliesOf(offer.terms, loaded.outlets, loaded.segments, format)}</Text>
                  </Stack>
                ),
              },
              {
                label: c.uses,
                cell: (offer) => (
                  <Text inline tone="figures">
                    {usedOf(loaded.use.get(offer.offerId), format)}
                  </Text>
                ),
              },
              { label: c.status, cell: (offer) => (offer.archivedAt === null ? <Chip tone="ok">{ta.active}</Chip> : <Chip tone="muted">{ta.archived}</Chip>) },
            ]}
          />
        )}
      </Section>
      {loaded !== null && <CombiningRule groupId={groupId} format={format} rule={loaded.rule} staff={staff} onSaved={() => void load()} />}
      <DetailSheet
        open={open && loaded !== null}
        onClose={() => {
          setOpen(false);
        }}
        title={sheet === 'new' ? ta.newTitle : ta.editTitle}
      >
        {loaded !== null && sheet !== null && (
          <AutomaticOfferForm
            key={sheet === 'new' ? 'new' : `${sheet.offerId}@${String(sheet.revision)}`}
            groupId={groupId}
            format={format}
            editing={sheet === 'new' ? null : sheet}
            outlets={loaded.outlets}
            segments={loaded.segments}
            items={loaded.items}
            rule={loaded.rule}
            onSaved={() => {
              setOpen(false);
              void load();
            }}
          />
        )}
      </DetailSheet>
    </>
  );
}

function BenefitFields({ draft, onDraft, items, format, problems }: { readonly draft: BenefitDraft; readonly onDraft: (next: BenefitDraft) => void; readonly items: readonly MenuItem[]; readonly format: MarketFormat; readonly problems: Problems }) {
  const q = t.eventQr;
  const currency = format.facts.currency.symbol;
  const choices = items.filter((item) => onSale(item) || item.itemId === draft.itemId);
  return (
    <>
      <ChoiceField
        legend={q.benefitKind}
        look="chips"
        options={BENEFITS.map((kind) => ({ value: kind, label: q.benefits(currency)[kind] }))}
        value={draft.kind}
        onValue={(kind) => {
          onDraft({ ...emptyBenefit, kind });
        }}
      />
      {draft.kind === 'free item' ? (
        choices.length === 0 ? (
          <Text tone="muted">{ta.noItems}</Text>
        ) : (
          <SelectField
            label={ta.item}
            error={problems.item}
            value={draft.itemId}
            onChange={(event) => {
              onDraft({ ...draft, itemId: event.target.value });
            }}
          >
            {draft.itemId === '' && (
              <option value="" disabled>
                {ta.itemPick}
              </option>
            )}
            {choices.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {onSale(item) ? item.name : ta.offMenu(item.name)}
              </option>
            ))}
          </SelectField>
        )
      ) : (
        <Row fill>
          <TextField
            label={draft.kind === 'amount off' ? q.amount(currency) : q.percent}
            error={problems.value}
            inputMode="decimal"
            value={draft.value}
            onChange={(event) => {
              onDraft({ ...draft, value: event.target.value });
            }}
          />
          {draft.kind === 'percent off' && (
            <TextField
              label={q.percentCap(currency)}
              optionalLabel={q.optional}
              error={problems.cap}
              inputMode="decimal"
              value={draft.cap}
              onChange={(event) => {
                onDraft({ ...draft, cap: event.target.value });
              }}
            />
          )}
        </Row>
      )}
    </>
  );
}

function AutomaticOfferForm({ groupId, format, editing, outlets, segments, items, rule, onSaved }: { readonly groupId: string; readonly format: MarketFormat; readonly editing: AutomaticOfferRow | null; readonly outlets: readonly Outlet[]; readonly segments: ReadonlyMap<string, string>; readonly items: readonly MenuItem[]; readonly rule: Rule; readonly onSaved: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => (editing === null ? emptyDraft(format.today()) : draftOf(editing, format)));
  const [problems, setProblems] = useState<Problems>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** This save's command id, so a retry after a dropped answer publishes nothing twice. */
  const pending = useRef<string | null>(null);
  const q = t.eventQr;
  const currency = format.facts.currency.symbol;
  const set = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
  };
  const read = termsOf(draft, format, items, editing?.terms ?? null);
  const preview = 'terms' in read ? appliesOf(read.terms as Pick<Terms, 'conditions'>, outlets, segments, format) : null;

  const submit = async () => {
    if (busy) return;
    setProblems('problems' in read ? read.problems : {});
    if ('problems' in read) return;
    pending.current ??= newCommandId();
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = await command(groupId, 'crm', 'publish-offer', { ...(editing !== null && { offerId: editing.offerId }), name: draft.name.trim(), given: { kind: 'automatically', terms: read.terms } }, pending.current);
      if (savedBefore(answer)) throw new SavedBefore();
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') throw new SignedOut();
      if (answer.outcome === 'refused' && (answer.refusal === 'unknown item' || answer.refusal === 'unknown outlet' || answer.refusal === 'unknown segment')) {
        pending.current = null;
        setFailure(ta.refused[answer.refusal]);
        return;
      }
      if (answer.outcome !== 'accepted') throw new Error(answer.outcome);
      pending.current = null;
      onSaved();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else if (error instanceof SavedBefore) {
        pending.current = null;
        setFailure(t.eventQr.alreadySaved);
      } else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : ta.failed);
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (editing === null || busy) return;
    setBusy(true);
    try {
      const answer = await command(groupId, 'crm', 'archive-offer', { offerId: editing.offerId }, newCommandId());
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') throw new SignedOut();
      if (answer.outcome !== 'accepted' && !(answer.outcome === 'refused' && answer.refusal === 'offer archived')) throw new Error(answer.outcome);
      onSaved();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : ta.failed);
    } finally {
      setBusy(false);
    }
  };

  const controls = draft.audience === 'members' ? (['none', 'members'] as const) : (['none', 'days'] as const);
  return (
    <SheetBody>
      {editing !== null && <Text tone="muted">{ta.editLead(editing.revision)}</Text>}
      <Form
        onSubmit={() => void submit()}
        submit={ta.save}
        busy={busy}
        busyLabel={ta.saving}
        failure={failure}
        {...(editing !== null && {
          also: (
            <Button type="button" variant="secondary" onClick={() => void archive()}>
              {ta.archive}
            </Button>
          ),
        })}
      >
        <TextField
          label={t.catalogue.name}
          hint={ta.nameHint}
          error={problems.name}
          maxLength={60}
          value={draft.name}
          onChange={(event) => {
            set({ name: event.target.value });
          }}
        />
        <ChoiceField
          legend={ta.reward}
          look="chips"
          options={(['flat', 'group steps'] as const).map((kind) => ({ value: kind, label: ta.rewards[kind] }))}
          value={draft.rewardKind}
          onValue={(rewardKind) => {
            set({ rewardKind });
          }}
        />
        {draft.rewardKind === 'flat' ? (
          <BenefitFields
            draft={draft.flat}
            onDraft={(flat) => {
              set({ flat });
            }}
            items={items}
            format={format}
            problems={problems}
          />
        ) : (
          <Stack>
            {problems.steps !== undefined && <Notice tone="error">{problems.steps.message}</Notice>}
            {draft.steps.map((step, index) => (
              <Section key={step.key} look="inset">
                <Row justify="between">
                  <Text tone="strong">{ta.stepTitle(index + 1)}</Text>
                  {draft.steps.length > 1 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        set({ steps: draft.steps.filter((one) => one.key !== step.key) });
                      }}
                    >
                      {ta.removeStep}
                    </Button>
                  )}
                </Row>
                <TextField
                  label={ta.stepFrom}
                  inputMode="numeric"
                  value={step.atLeast}
                  onChange={(event) => {
                    set({ steps: draft.steps.map((one) => (one.key === step.key ? { ...one, atLeast: event.target.value } : one)) });
                  }}
                />
                <BenefitFields
                  draft={step}
                  onDraft={(next) => {
                    set({ steps: draft.steps.map((one, at) => (at === index ? { ...one, ...next } : one)) });
                  }}
                  items={items}
                  format={format}
                  problems={{}}
                />
              </Section>
            ))}
            {draft.steps.length < AUTOMATIC_OFFER_BOUNDS.steps && (
              <Button
                type="button"
                variant="secondary"
                icon="plus"
                onClick={() => {
                  set({ steps: [...draft.steps, emptyStep(Math.max(...draft.steps.map((one) => one.key)) + 1)] });
                }}
              >
                {ta.addStep}
              </Button>
            )}
          </Stack>
        )}
        <ChoiceField
          legend={ta.modes}
          hint={ta.everyHint}
          look="chips"
          multiple
          options={DINING_MODES.map((mode) => ({ value: mode, label: ta.mode[mode] }))}
          value={draft.modes}
          onValue={(modes) => {
            set({ modes });
          }}
        />
        {outlets.length > 1 && (
          <ChoiceField
            legend={ta.outlets}
            hint={ta.everyHint}
            look="list"
            multiple
            options={outlets.map((outlet) => ({ value: outlet.outletId, label: outlet.name }))}
            value={draft.outlets}
            onValue={(picked) => {
              set({ outlets: picked });
            }}
          />
        )}
        <ChoiceField
          legend={ta.days}
          look="chips"
          multiple
          options={WEEKDAYS.map((day) => ({ value: day, label: t.voucher.day[day] }))}
          value={draft.weekdays}
          onValue={(weekdays) => {
            set({ weekdays: weekdays.length === 0 ? draft.weekdays : weekdays });
          }}
        />
        <Row fill>
          <TextField
            label={ta.hoursFrom}
            optionalLabel={q.optional}
            type="time"
            error={problems.hours}
            value={draft.hoursFrom}
            onChange={(event) => {
              set({ hoursFrom: event.target.value });
            }}
          />
          <TextField
            label={ta.hoursUntil}
            optionalLabel={q.optional}
            type="time"
            value={draft.hoursUntil}
            onChange={(event) => {
              set({ hoursUntil: event.target.value });
            }}
          />
        </Row>
        <ChoiceField
          legend={ta.audience}
          look="chips"
          options={(['anyone', 'members'] as const).map((audience) => ({ value: audience, label: ta.audiences[audience] }))}
          value={draft.audience}
          onValue={(audience) => {
            set({ audience, control: 'none', controlPercent: '', usesPerMember: audience === 'members' ? draft.usesPerMember : '' });
          }}
        />
        <TextField
          label={q.minSpend(currency)}
          optionalLabel={q.optional}
          error={problems.minSpend}
          inputMode="decimal"
          value={draft.minSpend}
          onChange={(event) => {
            set({ minSpend: event.target.value });
          }}
        />
        {draft.audience === 'members' && (
          <TextField
            label={ta.usesPerMember}
            optionalLabel={q.optional}
            error={problems.usesPerMember}
            inputMode="numeric"
            value={draft.usesPerMember}
            onChange={(event) => {
              set({ usesPerMember: event.target.value });
            }}
          />
        )}
        <TextField
          label={ta.priority}
          hint={ta.priorityHint}
          error={problems.priority}
          inputMode="numeric"
          value={draft.priority}
          onChange={(event) => {
            set({ priority: event.target.value });
          }}
        />
        {rule === 'best single' && (
          <Stack gap="tight">
            <Checkbox
              label={ta.stackable}
              checked={draft.stackable}
              onChange={(event) => {
                set({ stackable: event.target.checked });
              }}
            />
            <Text tone="caption">{ta.stackableHint}</Text>
          </Stack>
        )}
        <Row fill>
          <TextField
            label={ta.validFrom}
            type="date"
            value={draft.validFrom}
            onChange={(event) => {
              set({ validFrom: event.target.value });
            }}
          />
          <TextField
            label={ta.validUntil}
            optionalLabel={q.optional}
            type="date"
            error={problems.validUntil}
            value={draft.validUntil}
            onChange={(event) => {
              set({ validUntil: event.target.value });
            }}
          />
        </Row>
        <ChoiceField
          legend={ta.control}
          look="chips"
          options={controls.map((control) => ({ value: control, label: ta.controls[control] }))}
          value={draft.control}
          onValue={(control) => {
            set({ control });
          }}
        />
        {draft.control !== 'none' && (
          <TextField
            label={ta.controlPercent}
            hint={ta.controlHint[draft.control]}
            error={problems.controlPercent}
            inputMode="numeric"
            value={draft.controlPercent}
            onChange={(event) => {
              set({ controlPercent: event.target.value });
            }}
          />
        )}
        {preview !== null && <Text tone="caption">{preview}</Text>}
      </Form>
    </SheetBody>
  );
}

function CombiningRule({ groupId, format, rule, staff, onSaved }: { readonly groupId: string; readonly format: MarketFormat; readonly rule: Rule; readonly staff: SignedIn | null; readonly onSaved: () => void }) {
  const [picked, setPicked] = useState<Rule>(rule);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ readonly tone: 'info' | 'error'; readonly text: string } | null>(null);
  const r = ta.rule;
  const maySet = canIssue(staff, 'crm', 'set-combining-rule');
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const answer = await command(groupId, 'crm', 'set-combining-rule', { rule: picked }, newCommandId());
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') throw new SignedOut();
      if (answer.outcome !== 'accepted') throw new Error(answer.outcome);
      setNote({ tone: 'info', text: r.saved });
      onSaved();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setNote({ tone: 'error', text: error instanceof Unanswered ? sayNoAnswer(error) : r.failed });
    } finally {
      setBusy(false);
    }
  };
  const options = OFFER_COMBINING.map((one) => ({ value: one, label: `${r.choice[one]}: ${r.worked[one](format.money)}` }));
  return (
    <Section title={r.title} lead={r.lead} testId="combining-rule">
      {note !== null && <Notice tone={note.tone}>{note.text}</Notice>}
      {maySet ? (
        <Form onSubmit={() => void save()} submit={r.save} busy={busy} busyLabel={r.saving} submitVariant="secondary">
          <ChoiceField legend={r.choose} look="list" options={options} value={picked} onValue={setPicked} />
        </Form>
      ) : (
        <Text>{options.find((one) => one.value === rule)?.label}</Text>
      )}
    </Section>
  );
}
