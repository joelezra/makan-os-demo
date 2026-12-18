import { useRef, useState } from 'react';
import { Checkbox, Facts, FieldGrid, Form, Loading, Notice, Section, TextField, ToSignIn, Unanswered, fieldProblem, issuer, newCommandId, reader, sayNoAnswer, sayRefusal, toSignIn, useShown, type MarketFormat, type Problem, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { OutletPage, numberTyped, type AtOutlet } from './cc-outlet.tsx';
import { t } from './cc-strings.ts';

const FEATURE = 'ordering-site';
const SETTINGS = 'ordering-site-settings';
const reads = reader<typeof feature>(FEATURE);
const sends = issuer<typeof feature>(FEATURE);

type Saved = ShownRow<typeof feature, typeof SETTINGS>;
type Settings = NonNullable<Saved['settings']>;
type Money = NonNullable<Saved['money']>;

const NUMBERS = {
  payWindowMinutes: { min: 1, max: 60, empty: false },
  lateShareMinutes: { min: 1, max: 60, empty: false },
  cutOffMinutes: { min: 0, max: 240, empty: true },
  untouchedMinutes: { min: 30, max: 720, empty: true },
  slotMinutes: { min: 5, max: 120, empty: false },
  leadMinutes: { min: 0, max: 240, empty: false },
  ordersPerSlot: { min: 1, max: 500, empty: true },
} as const;
type NumberField = keyof typeof NUMBERS;
const WINDOW_FIELDS = ['payWindowMinutes', 'lateShareMinutes', 'cutOffMinutes', 'untouchedMinutes'] as const satisfies readonly NumberField[];
const SLOT_NUMBERS = ['slotMinutes', 'leadMinutes', 'ordersPerSlot'] as const satisfies readonly NumberField[];
type Switch = 'open' | 'pickup' | 'delivery' | 'groupOrders';
type TimeField = 'from' | 'until';

const AREA_MOST = 500;
const POSTCODE = /^[0-9A-Z]{3,10}$/;
const TIME_OF_DAY = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

type Draft = Record<Switch, boolean> & Record<NumberField | TimeField, string> & { readonly slots: boolean };

const text = (value: number | null | undefined): string => (value === null || value === undefined ? '' : String(value));

function draftOf(settings: Settings | null): Draft {
  const slots = settings?.pickupSlots ?? null;
  return {
    open: settings?.open ?? false,
    pickup: settings?.pickup ?? false,
    delivery: settings?.delivery ?? false,
    groupOrders: settings?.groupOrders ?? false,
    payWindowMinutes: text(settings?.payWindowMinutes),
    lateShareMinutes: text(settings?.lateShareMinutes),
    cutOffMinutes: text(settings?.cutOffMinutes),
    untouchedMinutes: text(settings?.untouchedMinutes),
    slots: slots !== null,
    from: slots?.from ?? '',
    until: slots?.until ?? '',
    slotMinutes: text(slots?.slotMinutes),
    leadMinutes: text(slots?.leadMinutes),
    ordersPerSlot: text(slots?.ordersPerSlot),
  };
}

type Problems = Partial<Record<NumberField | TimeField, string>>;

function settingsOf(draft: Draft) {
  const problems: Problems = {};
  const numbers: Partial<Record<NumberField, number | null>> = {};
  const fields: readonly NumberField[] = draft.slots ? [...WINDOW_FIELDS, ...SLOT_NUMBERS] : WINDOW_FIELDS;
  for (const field of fields) {
    const { min, max, empty } = NUMBERS[field];
    const read = numberTyped(draft[field], min, max, empty);
    if ('problem' in read) problems[field] = read.problem;
    else numbers[field] = read.value;
  }
  const from = draft.from.trim();
  const until = draft.until.trim();
  if (draft.slots) {
    if (!TIME_OF_DAY.test(from)) problems.from = t.settings.timeOfDay;
    if (!TIME_OF_DAY.test(until)) problems.until = t.settings.timeOfDay;
    else if (problems.from === undefined && from >= until) problems.until = t.settings.fromBeforeUntil;
  }
  if (Object.keys(problems).length > 0) return { problems } as const;
  const whole = (field: NumberField): number => numbers[field] ?? 0;
  const settings = {
    open: draft.open,
    pickup: draft.pickup,
    delivery: draft.delivery,
    groupOrders: draft.groupOrders,
    payWindowMinutes: whole('payWindowMinutes'),
    lateShareMinutes: whole('lateShareMinutes'),
    cutOffMinutes: numbers.cutOffMinutes ?? null,
    pickupSlots: draft.slots ? { from, until, slotMinutes: whole('slotMinutes'), leadMinutes: whole('leadMinutes'), ordersPerSlot: numbers.ordersPerSlot ?? null } : null,
    ...(typeof numbers.untouchedMinutes === 'number' ? { untouchedMinutes: numbers.untouchedMinutes } : {}),
  };
  return { settings } as const;
}

/** `/ordering-site/settings` (routes.orderingSiteSettings): an outlet's ordering site, saved as a whole with `set ordering site settings`, and its money, the owner's alone, with `set ordering site money settings`. */
export default function SettingsPage({ groupId }: { readonly groupId: string }) {
  return (
    <OutletPage groupId={groupId} configures title={t.settings.title} lead={t.settings.lead}>
      {(at) => <OutletSettings at={at} />}
    </OutletPage>
  );
}

function OutletSettings({ at }: { readonly at: AtOutlet }) {
  const shown = useShown(reads, at.groupId, SETTINGS, { outletId: at.outlet.outletId });
  const row = shown.rows.find((each) => each.outletId === at.outlet.outletId);
  if (shown.state === 'signed out') return <ToSignIn />;
  if (shown.state === 'failed' && shown.rows.length === 0) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (shown.state === 'reading' && shown.rows.length === 0) return <Loading label={t.common.loading} />;
  return (
    <>
      {row?.settings === null || row?.settings === undefined ? <Notice tone="info">{t.settings.notSetYet}</Notice> : null}
      <SiteForm at={at} saved={row?.settings ?? null} />
      <MoneyForm at={at} saved={row?.money ?? null} />
    </>
  );
}

function SiteForm({ at, saved }: { readonly at: AtOutlet; readonly saved: Settings | null }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved));
  const [problems, setProblems] = useState<Problems>({});
  const [state, setState] = useState<{ readonly busy: boolean; readonly saved?: boolean; readonly failure?: string }>({ busy: false });
  const pending = useRef<string | null>(null);
  const changes = sends.canIssue(at.staff, 'set ordering site settings');

  const edit = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setState({ busy: false });
    pending.current = null;
  };

  const save = async () => {
    const read = settingsOf(draft);
    if ('problems' in read) {
      setProblems(read.problems);
      return;
    }
    setProblems({});
    pending.current ??= newCommandId();
    setState({ busy: true });
    const answer = await sends.issue(at.groupId, 'set ordering site settings', { outletId: at.outlet.outletId, settings: read.settings }, pending.current, { rereads: [SETTINGS] });
    if (answer instanceof Unanswered) {
      setState({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setState({ busy: false, saved: true });
    else if (answer.outcome !== 'refused') setState({ busy: false, failure: t.settings.saveFailed });
    else if (answer.refusal === 'delivery not set up') setState({ busy: false, failure: t.settings.deliveryNotSetUp });
    else if (answer.refusal === 'unknown outlet') setState({ busy: false, failure: t.common.unknownOutlet });
    else setState({ busy: false, failure: sayRefusal(answer.refusal) });
  };

  const problemOf = (field: NumberField | TimeField): Problem | undefined => (problems[field] === undefined ? undefined : fieldProblem(problems[field]));

  const numberField = (field: NumberField) => (
    <TextField
      key={field}
      label={t.settings[field].label}
      hint={t.settings[field].hint}
      {...(NUMBERS[field].empty ? { optionalLabel: t.settings.optional } : {})}
      width="short"
      inputMode="numeric"
      disabled={!changes}
      value={draft[field]}
      error={problemOf(field)}
      onChange={(event) => {
        edit({ [field]: event.target.value });
      }}
    />
  );

  const timeField = (field: TimeField) => (
    <TextField
      key={field}
      label={t.settings[field].label}
      hint={t.settings[field].hint}
      width="short"
      inputMode="numeric"
      placeholder="00:00"
      disabled={!changes}
      value={draft[field]}
      error={problemOf(field)}
      onChange={(event) => {
        edit({ [field]: event.target.value });
      }}
    />
  );

  const switchOf = (field: Switch, hint?: string) => (
    <Checkbox
      key={field}
      label={t.settings[field]}
      hint={hint}
      disabled={!changes}
      checked={draft[field]}
      onChange={(event) => {
        edit({ [field]: event.target.checked });
      }}
    />
  );

  const sections = (
    <>
      <Section title={t.settings.site.title} lead={t.settings.site.lead}>
        {switchOf('open', t.settings.openHint)}
        {switchOf('pickup')}
        {switchOf('delivery', t.settings.deliveryHint)}
        {switchOf('groupOrders')}
      </Section>
      <Section title={t.settings.windows.title} lead={t.settings.windows.lead}>
        <FieldGrid>{WINDOW_FIELDS.map(numberField)}</FieldGrid>
      </Section>
      <Section title={t.settings.slots.title} lead={t.settings.slots.lead}>
        <Checkbox
          label={t.settings.slots.offer}
          hint={t.settings.slots.offerHint}
          disabled={!changes}
          checked={draft.slots}
          onChange={(event) => {
            edit({ slots: event.target.checked });
          }}
        />
        {draft.slots && (
          <>
            <FieldGrid>{(['from', 'until'] as const).map(timeField)}</FieldGrid>
            <FieldGrid>{SLOT_NUMBERS.map(numberField)}</FieldGrid>
          </>
        )}
      </Section>
    </>
  );

  if (!changes) return sections;
  return (
    <Form label={t.settings.title} onSubmit={() => void save()} submit={t.settings.save} busy={state.busy} busyLabel={t.settings.saving} failure={state.failure}>
      {state.saved === true && <Notice tone="info">{t.settings.saved}</Notice>}
      {sections}
    </Form>
  );
}

type MoneyField = 'deliveryFee' | 'deliveryMinimum' | 'minimumShare';
const MONEY_FIELDS = ['deliveryFee', 'deliveryMinimum', 'minimumShare'] as const satisfies readonly MoneyField[];
type MoneyDraft = Record<MoneyField | 'deliveryArea', string>;
type MoneyProblems = Partial<Record<MoneyField | 'deliveryArea', string>>;

const amountText = (sen: number | null | undefined): string => (sen === null || sen === undefined ? '' : (sen / 100).toFixed(2));

function moneyDraftOf(money: Money | null): MoneyDraft {
  return { deliveryFee: amountText(money?.deliveryFee), deliveryMinimum: amountText(money?.deliveryMinimum), minimumShare: amountText(money?.minimumShare), deliveryArea: (money?.deliveryArea ?? []).join(', ') };
}

function amountOf(typed: string, format: MarketFormat): { readonly sen: number | null } | { readonly problem: string } {
  const trimmed = typed.trim();
  if (trimmed === '') return { sen: null };
  if (/^0+(\.0+)?$/.test(trimmed)) return { sen: 0 };
  const sen = format.parseMoney(trimmed);
  return sen === null ? { problem: t.money.amount } : { sen };
}

function moneyOf(draft: MoneyDraft, format: MarketFormat) {
  const problems: MoneyProblems = {};
  const amounts: Partial<Record<MoneyField, number | null>> = {};
  for (const field of MONEY_FIELDS) {
    const read = amountOf(draft[field], format);
    if ('problem' in read) problems[field] = read.problem;
    else amounts[field] = read.sen;
  }
  const area = [...new Set(draft.deliveryArea.split(/[\s,]+/).filter((code) => code !== '').map((code) => code.toUpperCase()))];
  const bad = area.find((code) => !POSTCODE.test(code));
  if (bad !== undefined) problems.deliveryArea = t.money.postcodes(bad);
  else if (area.length > AREA_MOST) problems.deliveryArea = t.money.tooManyPostcodes(AREA_MOST);
  if (Object.keys(problems).length > 0) return { problems } as const;
  const money = { deliveryFee: amounts.deliveryFee ?? null, deliveryMinimum: amounts.deliveryMinimum ?? null, minimumShare: amounts.minimumShare ?? null, deliveryArea: area };
  return { money } as const;
}

function MoneyForm({ at, saved }: { readonly at: AtOutlet; readonly saved: Money | null }) {
  const [draft, setDraft] = useState<MoneyDraft>(() => moneyDraftOf(saved));
  const [problems, setProblems] = useState<MoneyProblems>({});
  const [state, setState] = useState<{ readonly busy: boolean; readonly saved?: boolean; readonly failure?: string }>({ busy: false });
  const pending = useRef<string | null>(null);
  const { format } = at;

  if (!sends.canIssue(at.staff, 'set ordering site money settings')) {
    const amount = (sen: number | null | undefined) => (sen === null || sen === undefined ? t.money.notSet : format.money(sen));
    const area = saved?.deliveryArea ?? [];
    return (
      <Section title={t.money.title} lead={t.money.ownerOnly}>
        <Facts
          items={[
            { label: t.money.deliveryFee.label, value: amount(saved?.deliveryFee) },
            { label: t.money.deliveryMinimum.label, value: amount(saved?.deliveryMinimum) },
            { label: t.money.deliveryArea.label, value: area.length === 0 ? t.money.notSet : t.money.postcodeCount(format.count(area.length)) },
            { label: t.money.minimumShare.label, value: amount(saved?.minimumShare) },
          ]}
        />
      </Section>
    );
  }

  const edit = (next: Partial<MoneyDraft>) => {
    setDraft({ ...draft, ...next });
    setState({ busy: false });
    pending.current = null;
  };

  const save = async () => {
    const read = moneyOf(draft, format);
    if ('problems' in read) {
      setProblems(read.problems);
      return;
    }
    setProblems({});
    pending.current ??= newCommandId();
    setState({ busy: true });
    const answer = await sends.issue(at.groupId, 'set ordering site money settings', { outletId: at.outlet.outletId, money: read.money }, pending.current, { rereads: [SETTINGS] });
    if (answer instanceof Unanswered) {
      setState({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setState({ busy: false, saved: true });
    else if (answer.outcome !== 'refused') setState({ busy: false, failure: t.money.saveFailed });
    else if (answer.refusal === 'unknown outlet') setState({ busy: false, failure: t.common.unknownOutlet });
    else setState({ busy: false, failure: sayRefusal(answer.refusal) });
  };

  const problemOf = (field: MoneyField | 'deliveryArea'): Problem | undefined => (problems[field] === undefined ? undefined : fieldProblem(problems[field]));

  return (
    <Section title={t.money.title} lead={t.money.lead}>
      <Form label={t.money.title} onSubmit={() => void save()} submit={t.money.save} busy={state.busy} busyLabel={t.settings.saving} failure={state.failure}>
        {state.saved === true && <Notice tone="info">{t.money.saved}</Notice>}
        <FieldGrid>
          {MONEY_FIELDS.map((field) => (
            <TextField
              key={field}
              label={t.money[field].label}
              hint={t.money[field].hint}
              optionalLabel={t.settings.optional}
              width="short"
              inputMode="decimal"
              value={draft[field]}
              error={problemOf(field)}
              onChange={(event) => {
                edit({ [field]: event.target.value });
              }}
            />
          ))}
        </FieldGrid>
        <TextField
          label={t.money.deliveryArea.label}
          hint={t.money.deliveryArea.hint}
          optionalLabel={t.settings.optional}
          autoComplete="off"
          value={draft.deliveryArea}
          error={problemOf('deliveryArea')}
          onChange={(event) => {
            edit({ deliveryArea: event.target.value });
          }}
        />
      </Form>
    </Section>
  );
}
