import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Facts, FieldGrid, Form, Loading, Notice, PictureField, RecordTable, Row, Screen, Section, SelectField, SheetBody, SignedOut, Stack, Text, TextField, Toast, Unanswered, askBeforeLeaving, canIssue, canList, command, currentStaff, fieldProblem, locale, newCommandId, publicMediaUrl, rowsOf, sayNoAnswer, toSignIn, uploadMedia, type MarketFormat, type PageProps, type SignedIn } from '@makan/command-center/kit';
import { MEDIA_SLOTS, PROGRAMME_BOUNDS, ROUNDINGS, rateOf, ratePercent, tierNameIn, type ProgrammeShown, type RoundingMode, type TierView, type routes } from '../domain/values.ts';
import { formatOf, useFaces } from './face.ts';
import { draftOf, draftProblem, earnsOn, emptyTier, formOf, membersByTier, moneyOf, movesOf, publishBody, tierOf, typedMoney, withTier, withoutTier, type Draft, type TierForm, type TierProblems } from './programme-draft.ts';
import { crm, type CrmRow } from './reads.ts';
import { programmeShown } from './standing-of.ts';
import { useStaffFrame } from './station.ts';
import { t } from './membership.strings.ts';


type RevisionRow = CrmRow<'programme-revisions'>;
type MemberRow = CrmRow<'membership'>;

interface Listed {
  readonly programme: ProgrammeShown;
  readonly publishedAt: string | null;
  readonly revisions: readonly RevisionRow[];
  readonly members: readonly MemberRow[] | null;
}

type View = { readonly kind: 'list' } | { readonly kind: 'edit'; readonly draft: Draft } | { readonly kind: 'review'; readonly draft: Draft };

const PAGE = 500;
const EXAMPLE_UNITS = 40;
const BADGE = MEDIA_SLOTS['tier-badge'];

const nameOf = (tier: TierView) => tierNameIn(tier.name, locale());
const exampleSen = (format: MarketFormat) => EXAMPLE_UNITS * 10 ** format.facts.currency.minorUnits;
const reachOf = (tier: TierView, format: MarketFormat) => (tier.fromSpendSen === 0 ? t.fromJoining : format.money(tier.fromSpendSen));
const givesOf = (tier: TierView) => (rateOf(tier) === 0 ? t.givesNothing : t.givesCashback(ratePercent(rateOf(tier))));

async function allMembers(groupId: string): Promise<readonly MemberRow[]> {
  const read: MemberRow[] = [];
  for (;;) {
    const page = rowsOf(await crm.show(groupId, 'membership', { limit: PAGE, after: read.at(-1)?.memberId }));
    read.push(...page);
    if (page.length < PAGE) return read;
  }
}

export default function MembershipPage({ groupId }: PageProps<typeof routes.membership>) {
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [listed, setListed] = useState<Listed | null>(null);
  const [failure, setFailure] = useState<string>();
  const [view, setView] = useState<View>({ kind: 'list' });
  const [published, setPublished] = useState<string>();
  const faces = useFaces(groupId);
  const format = formatOf(faces);

  const load = useCallback(async () => {
    setFailure(undefined);
    try {
      const who = await currentStaff();
      if (who === null) throw new SignedOut();
      const [programme, former, revisions, members] = await Promise.all([crm.show(groupId, 'programme').then(rowsOf), crm.show(groupId, 'former-tiers').then(rowsOf), crm.show(groupId, 'programme-revisions', { limit: PAGE }).then(rowsOf), canList(who, 'crm', 'membership') ? allMembers(groupId) : null]);
      setStaff(who);
      setListed({ programme: programmeShown(programme[0], former[0]), publishedAt: programme[0]?.publishedAt ?? null, revisions, members });
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.loadFailed);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const editing = view.kind !== 'list';
  useEffect(() => (editing ? askBeforeLeaving(t.leave) : undefined), [editing]);

  const toList = () => {
    setView({ kind: 'list' });
    void load();
  };
  const frame = useStaffFrame(groupId, staff, toList);
  const live = listed?.programme.live ?? null;
  const edit = () => {
    setPublished(undefined);
    if (listed !== null) setView({ kind: 'edit', draft: draftOf(listed.programme, newCommandId, t.firstTier) });
  };

  return (
    <Screen
      kind="office"
      wide={view.kind === 'list'}
      title={view.kind === 'list' ? t.title : view.kind === 'edit' ? t.editTitle : t.reviewTitle}
      {...(view.kind === 'list' && live !== null && listed?.publishedAt != null && { lead: t.version(live.revision, format.dateTime(listed.publishedAt)) })}
      {...(view.kind === 'edit' && { crumb: { label: t.title, onBack: toList } })}
      {...(view.kind === 'review' && { crumb: { label: t.editTitle, onBack: () => { setView({ kind: 'edit', draft: view.draft }); } } })}
      staff={frame}
      actions={
        view.kind === 'list' && listed !== null && canIssue(staff, 'crm', 'publish-programme') ? (
          <Button type="button" onClick={edit}>
            {live === null ? t.setUp : t.edit}
          </Button>
        ) : undefined
      }
    >
      {failure !== undefined && (
        <Notice tone="error" action={<Button variant="secondary" onClick={() => void load()}>{t.retry}</Button>}>
          {failure}
        </Notice>
      )}
      {listed === null && failure === undefined && <Loading label={t.loading} />}
      {published !== undefined && <Toast text={published} />}
      {listed !== null && view.kind === 'list' && <InForce listed={listed} format={format} />}
      {listed !== null && view.kind === 'edit' && (
        <EditProgramme
          groupId={groupId}
          listed={listed}
          draft={view.draft}
          format={format}
          onChange={(draft) => {
            setView({ kind: 'edit', draft });
          }}
          onReview={(draft) => {
            setView({ kind: 'review', draft });
          }}
        />
      )}
      {listed !== null && view.kind === 'review' && (
        <Review
          groupId={groupId}
          listed={listed}
          draft={view.draft}
          format={format}
          onPublished={(revision) => {
            setPublished(t.published(revision));
            toList();
          }}
          onStartAgain={toList}
        />
      )}
    </Screen>
  );
}

function InForce({ listed, format }: { readonly listed: Listed; readonly format: MarketFormat }) {
  const { programme, revisions, members } = listed;
  const live = programme.live;
  const tiers = live?.tiers ?? programme.former;
  const counts = members === null ? null : membersByTier(programme, members);
  return (
    <Stack gap="loose">
      {live === null && <Notice tone="warning">{t.notSetUp}</Notice>}
      {tiers.length > 0 && <TierTable tiers={tiers} rules={live} format={format} counts={counts} />}
      {live !== null && (
        <Section title={t.rules}>
          <Facts items={rulesFacts(live, format)} />
        </Section>
      )}
      {revisions.length > 0 && <History revisions={revisions} format={format} />}
    </Stack>
  );
}

type Rules = Pick<Draft, 'rounding' | 'collectHours' | 'capPerBillSen'>;

const rulesFacts = (rules: Rules, format: MarketFormat) => [
  { label: t.rounding, value: t.roundings[rules.rounding] },
  { label: t.collectHours, value: t.hours(rules.collectHours) },
  { label: t.capPerBill, value: rules.capPerBillSen === null ? t.noLimit : format.balance(rules.capPerBillSen) },
];

function TierTable({ tiers, rules, format, counts, open }: { readonly tiers: readonly TierView[]; readonly rules: Rules | null; readonly format: MarketFormat; readonly counts: ReadonlyMap<string, number> | null; readonly open?: (tier: TierView) => void }) {
  return (
    <RecordTable
      rows={tiers}
      keyOf={(tier) => tier.tierId}
      {...(open !== undefined && { open: { label: (tier: TierView) => t.editTier(nameOf(tier)), onOpen: open } })}
      columns={[
        { label: t.columns.tier, cell: nameOf },
        { label: t.columns.reach, cell: (tier) => reachOf(tier, format) },
        { label: t.columns.gives, cell: givesOf },
        ...(rules === null ? [] : [{ label: t.columns.example(format.money(exampleSen(format))), cell: (tier: TierView) => format.balance(earnsOn(exampleSen(format), tier, rules)) }]),
        ...(counts === null ? [] : [{ label: t.columns.members, cell: (tier: TierView) => format.count(counts.get(tier.tierId) ?? 0) }]),
      ]}
    />
  );
}

function History({ revisions, format }: { readonly revisions: readonly RevisionRow[]; readonly format: MarketFormat }) {
  const [opened, setOpened] = useState<RevisionRow | null>(null);
  return (
    <Section look="plain" title={t.history}>
      <RecordTable
        rows={revisions}
        keyOf={(row) => String(row.revision)}
        open={{ label: (row) => t.versionName(row.revision), onOpen: setOpened }}
        columns={[
          { label: t.columns.version, cell: (row) => t.versionName(row.revision) },
          { label: t.columns.published, cell: (row) => format.dateTime(row.publishedAt) },
          { label: t.columns.tiers, cell: (row) => t.listed(row.programme.tiers.map((tier) => `${nameOf(tier)} ${rateOf(tier) === 0 ? t.noRate : `${ratePercent(rateOf(tier))}%`}`)), wrap: true },
        ]}
      />
      <DetailSheet
        open={opened !== null}
        onClose={() => {
          setOpened(null);
        }}
        title={opened === null ? '' : t.versionName(opened.revision)}
      >
        {opened !== null && (
          <>
            <DetailSection title={t.tiers}>
              <Facts items={opened.programme.tiers.map((tier) => ({ label: t.both(nameOf(tier), reachOf(tier, format)), value: givesOf(tier) }))} />
            </DetailSection>
            <DetailSection title={t.rules}>
              <DetailFacts items={[{ label: t.columns.published, value: format.dateTime(opened.publishedAt) }, ...rulesFacts(opened.programme, format)]} />
            </DetailSection>
          </>
        )}
      </DetailSheet>
    </Section>
  );
}

function EditProgramme({ groupId, listed, draft, format, onChange, onReview }: { readonly groupId: string; readonly listed: Listed; readonly draft: Draft; readonly format: MarketFormat; readonly onChange: (draft: Draft) => void; readonly onReview: (draft: Draft) => void }) {
  const { minorUnits, symbol } = format.facts.currency;
  const [opened, setOpened] = useState<{ readonly tier: TierView | null; readonly tierId: string } | null>(null);
  const [hours, setHours] = useState(String(draft.collectHours));
  const [cap, setCap] = useState(draft.capPerBillSen === null ? '' : typedMoney(draft.capPerBillSen, minorUnits));
  const [problems, setProblems] = useState<{ readonly hours?: string; readonly cap?: string }>({});
  const problem = draftProblem(draft);

  const review = () => {
    const collectHours = /^\d{1,3}$/.test(hours.trim()) ? Number(hours.trim()) : 0;
    const capPerBillSen = cap.trim() === '' ? null : (moneyOf(cap, minorUnits) ?? 0);
    const found = {
      ...((collectHours < PROGRAMME_BOUNDS.collectHours.min || collectHours > PROGRAMME_BOUNDS.collectHours.max) && { hours: t.hoursInvalid(PROGRAMME_BOUNDS.collectHours.max) }),
      ...(capPerBillSen !== null && (capPerBillSen < PROGRAMME_BOUNDS.capPerBillSen.min || capPerBillSen > PROGRAMME_BOUNDS.capPerBillSen.max) && { cap: t.amountInvalid(symbol) }),
    };
    setProblems(found);
    if (Object.keys(found).length === 0 && problem === null) onReview({ ...draft, collectHours, capPerBillSen });
  };

  return (
    <Stack gap="loose">
      <Section
        look="plain"
        title={t.tiers}
        aside={
          <Button
            type="button"
            variant="secondary"
            icon="plus"
            onClick={() => {
              setOpened({ tier: null, tierId: newCommandId() });
            }}
          >
            {t.addTier}
          </Button>
        }
      >
        <TierTable
          tiers={draft.tiers}
          rules={draft}
          format={format}
          counts={null}
          open={(tier) => {
            setOpened({ tier, tierId: tier.tierId });
          }}
        />
        {problem !== null && <Notice tone="error">{t.problem[problem](format.money(0), format.money(PROGRAMME_BOUNDS.spendSen.max))}</Notice>}
      </Section>
      <Section title={t.rules}>
        <FieldGrid>
          <SelectField
            label={t.rounding}
            hint={t.roundingHint(format.money(exampleSen(format)))}
            value={draft.rounding}
            onChange={(event) => {
              onChange({ ...draft, rounding: event.target.value as RoundingMode });
            }}
          >
            {ROUNDINGS.map((mode) => (
              <option key={mode} value={mode}>
                {t.roundings[mode]}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t.collectHours}
            hint={t.collectHoursHint}
            width="short"
            inputMode="numeric"
            value={hours}
            error={problems.hours === undefined ? undefined : fieldProblem(problems.hours)}
            onChange={(event) => {
              setHours(event.target.value);
            }}
          />
          <TextField
            label={t.capPerBillField(symbol)}
            optionalLabel={t.optional}
            hint={t.capPerBillHint}
            width="short"
            inputMode="decimal"
            value={cap}
            error={problems.cap === undefined ? undefined : fieldProblem(problems.cap)}
            onChange={(event) => {
              setCap(event.target.value);
            }}
          />
        </FieldGrid>
      </Section>
      <Row>
        <Button type="button" onClick={review}>
          {t.review}
        </Button>
      </Row>
      <DetailSheet
        open={opened !== null}
        onClose={() => {
          setOpened(null);
        }}
        title={opened?.tier == null ? t.addTier : t.editTier(nameOf(opened.tier))}
      >
        {opened !== null && (
          <SheetBody>
            <EditTier
              key={opened.tierId}
              groupId={groupId}
              listed={listed}
              draft={draft}
              tierId={opened.tierId}
              tier={opened.tier}
              format={format}
              onDone={(next) => {
                onChange(next);
                setOpened(null);
              }}
            />
          </SheetBody>
        )}
      </DetailSheet>
    </Stack>
  );
}

function EditTier({ groupId, listed, draft, tierId, tier, format, onDone }: { readonly groupId: string; readonly listed: Listed; readonly draft: Draft; readonly tierId: string; readonly tier: TierView | null; readonly format: MarketFormat; readonly onDone: (draft: Draft) => void }) {
  const { minorUnits, symbol } = format.facts.currency;
  const [form, setForm] = useState<TierForm>(tier === null ? emptyTier : formOf(tier, minorUnits));
  const [problems, setProblems] = useState<TierProblems>({});
  const others = draft.tiers.filter((other) => other.tierId !== tierId);
  const read = tierOf(form, tierId, others, minorUnits);
  const field = (key: Exclude<keyof TierForm, 'badge'>) => ({
    value: form[key],
    error: problems[key] === undefined ? undefined : fieldProblem(t.tierProblem[problems[key]](symbol)),
    onChange: (event: { readonly target: { readonly value: string } }) => {
      setForm({ ...form, [key]: event.target.value });
    },
  });
  return (
    <Stack gap="loose">
      <Form
        submit={t.saveTier}
        onSubmit={() => {
          if ('problems' in read) setProblems(read.problems);
          else onDone(withTier(draft, read.tier));
        }}
      >
        <TextField label={t.nameEn} maxLength={PROGRAMME_BOUNDS.tierName} {...field('en')} />
        <TextField label={t.nameMs} optionalLabel={t.optional} maxLength={PROGRAMME_BOUNDS.tierName} {...field('ms')} />
        <TextField label={t.nameZh} optionalLabel={t.optional} maxLength={PROGRAMME_BOUNDS.tierName} {...field('zh')} />
        <TierBadge
          groupId={groupId}
          badge={form.badge}
          onSet={(badge) => {
            setForm((before) => ({ ...before, badge }));
          }}
        />
        <TextField label={t.reachField(symbol)} hint={t.reachHint(format.money(0))} width="short" inputMode="decimal" {...field('spend')} />
        <TextField label={t.rateField} optionalLabel={t.optional} hint={t.rateHint} width="short" inputMode="decimal" {...field('rate')} />
        {'tier' in read && <Text tone="muted">{rateOf(read.tier) === 0 ? t.earnsNothing : t.earns(format.money(exampleSen(format)), format.balance(earnsOn(exampleSen(format), read.tier, draft)))}</Text>}
      </Form>
      {tier !== null && others.length > 0 && <RemoveTier listed={listed} draft={draft} tier={tier} others={others} format={format} onDone={onDone} />}
    </Stack>
  );
}

function RemoveTier({ listed, draft, tier, others, format, onDone }: { readonly listed: Listed; readonly draft: Draft; readonly tier: TierView; readonly others: readonly TierView[]; readonly format: MarketFormat; readonly onDone: (draft: Draft) => void }) {
  const live = listed.programme.live;
  const held = live?.tiers.some((each) => each.tierId === tier.tierId) === true;
  const members = listed.members === null ? 0 : (membersByTier(listed.programme, listed.members).get(tier.tierId) ?? 0);
  const below = others.filter((other) => other.fromSpendSen < tier.fromSpendSen).at(-1) ?? others[0];
  const [to, setTo] = useState(below?.tierId ?? '');
  return (
    <Section look="inset" title={t.removeTitle} {...(held && { lead: t.removeLead(members, format.count) })}>
      {held && (
        <SelectField
          label={t.removeTo}
          value={to}
          onChange={(event) => {
            setTo(event.target.value);
          }}
        >
          {others.map((other) => (
            <option key={other.tierId} value={other.tierId}>
              {nameOf(other)}
            </option>
          ))}
        </SelectField>
      )}
      <Row justify="start">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            onDone(withoutTier(draft, tier.tierId, to, live));
          }}
        >
          {t.remove}
        </Button>
      </Row>
    </Section>
  );
}

function TierBadge({ groupId, badge, onSet }: { readonly groupId: string; readonly badge: string | null; readonly onSet: (badge: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const pick = async (file: File) => {
    if (!(BADGE.types as readonly string[]).includes(file.type)) {
      setProblem(t.badgeWrongType);
      return;
    }
    if (file.size > BADGE.maxBytes) {
      setProblem(t.badgeTooBig);
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const uploaded = await uploadMedia(groupId, 'crm', 'tier-badge', file);
      if (uploaded.ok) onSet(uploaded.mediaId);
      else if (uploaded.status === 401 || uploaded.status === 403) toSignIn();
      else setProblem(uploaded.status === 413 ? t.badgeTooBig : uploaded.status === 415 ? t.badgeWrongType : t.badgeFailed);
    } catch (error) {
      setProblem(error instanceof Unanswered ? sayNoAnswer(error) : t.badgeFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <PictureField
      label={t.badge}
      hint={t.badgeHint}
      src={badge === null ? null : publicMediaUrl(groupId, 'crm', 'tier-badge', badge)}
      accept={BADGE.types}
      pickLabel={badge === null ? t.badgePick : t.badgeChange}
      removeLabel={t.badgeRemove}
      busy={busy}
      busyLabel={t.badgeUploading}
      {...(problem !== undefined && { error: problem })}
      onPick={(file) => void pick(file)}
      onRemove={() => {
        onSet(null);
      }}
    />
  );
}

function Review({ groupId, listed, draft, format, onPublished, onStartAgain }: { readonly groupId: string; readonly listed: Listed; readonly draft: Draft; readonly format: MarketFormat; readonly onPublished: (revision: number) => void; readonly onStartAgain: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [moved, setMoved] = useState(false);
  const [commandId] = useState(newCommandId);
  const live = listed.programme.live;
  const example = exampleSen(format);
  const moves = movesOf(listed.programme, draft, listed.members ?? [], new Date().toISOString());
  const says = (tier: TierView | undefined, rules: Rules | null) => (tier === undefined || rules === null ? t.notThere : t.both(reachOf(tier, format), rateOf(tier) === 0 ? t.givesNothing : t.earns(format.money(example), format.balance(earnsOn(example, tier, rules)))));
  const rows = [...draft.tiers, ...(live?.tiers.filter((tier) => draft.tiers.every((each) => each.tierId !== tier.tierId)) ?? [])].map((tier) => {
    const before = live?.tiers.find((each) => each.tierId === tier.tierId);
    const after = draft.tiers.find((each) => each.tierId === tier.tierId);
    const renamed = before !== undefined && after !== undefined && nameOf(before) !== nameOf(after);
    return { tier, name: renamed ? t.renamed(nameOf(before), nameOf(after)) : nameOf(tier), before: says(before, live), after: says(after, draft), status: after === undefined ? 'removed' as const : before === undefined ? 'added' as const : renamed || says(before, live) !== says(after, draft) ? 'changed' as const : 'same' as const };
  });
  const promised = draft.tiers[0] === undefined ? 0 : earnsOn(example, draft.tiers[0], draft);
  const anyRate = draft.tiers.some((tier) => rateOf(tier) > 0);
  const kiosk = !anyRate ? t.kioskNone : promised === 0 ? t.kioskMember : t.kioskSays(format.balance(promised));

  const publish = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const outcome = await command(groupId, 'crm', 'publish-programme', publishBody(draft), commandId);
      if (outcome.outcome === 'accepted') {
        onPublished(draft.from + 1);
        return;
      }
      if (outcome.outcome === 'unauthenticated') toSignIn();
      else if (outcome.outcome === 'refused' && outcome.refusal === 'newer revision published') setMoved(true);
      else setFailure(t.publishFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.publishFailed);
    }
    setBusy(false);
  };

  return (
    <Stack gap="loose">
      <RecordTable
        rows={rows}
        keyOf={(row) => row.tier.tierId}
        columns={[
          { label: t.columns.tier, cell: (row) => row.name },
          { label: t.columns.change, cell: (row) => (row.status === 'same' ? t.same : <Chip tone={row.status === 'removed' ? 'warn' : 'ok'}>{t.status[row.status]}</Chip>) },
          { label: t.columns.before, cell: (row) => row.before, wrap: true },
          { label: t.columns.after, cell: (row) => row.after, wrap: true },
        ]}
      />
      <Section title={t.whatChanges}>
        <Facts
          items={[
            { label: t.kioskLabel(format.money(example)), value: kiosk },
            ...moves.map((move) => ({ label: t.moves(nameOf(move.from), nameOf(move.to)), value: t.members(move.members, format.count) })),
            ...(moves.length === 0 ? [{ label: t.movesLabel, value: t.movesNone }] : []),
            ...rulesFacts(draft, format),
          ]}
        />
        <Text tone="muted">{t.publishLead}</Text>
      </Section>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {moved && (
        <Notice tone="warning" action={<Button variant="secondary" onClick={onStartAgain}>{t.startAgain}</Button>}>
          {t.revisionMoved}
        </Notice>
      )}
      <Row>
        <Button type="button" busy={busy} busyLabel={t.publishing} disabled={moved} onClick={() => void publish()}>
          {t.publish}
        </Button>
      </Row>
    </Stack>
  );
}
