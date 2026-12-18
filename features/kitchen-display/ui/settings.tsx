import { useEffect, useRef, useState } from 'react';
import { Checkbox, Disclosure, FieldGrid, Form, Loading, Notice, NumberField as NumberInput, ProblemSummary, SelectField, SettingsSection, TextField, fieldProblem, newCommandId, rowsOf, sayNoAnswer, Unanswered, type PageProps } from '@makan/command-center/kit';
import { ORDERING_SITE } from '../../ordering-site/domain/values.ts';
import { CLOCK_FORMATS, DEFAULT_KITCHEN_SETTINGS, KDS_LANGUAGES, KDS_TEXT_SIZES, KDS_THEMES, type routes } from '../domain/values.ts';
import { BOUNDS, KitchenPage, issue, rows, wholeNumber, type At } from './kitchen.tsx';
import { kitchenIssuer, orderingSite, orderingSiteIssuer } from './reads.ts';
import { t } from './strings.ts';

/** The kitchen settings' number fields, by the section that shows them; the ones few kitchens change are folded under Fine-tune. */
const SECTIONS = {
  targets: ['dineInTargetMinutes', 'takeawayTargetMinutes'],
  colours: ['warnMinutes', 'overdueMinutes'],
  rush: ['pressurePercent', 'criticalPercent', 'pressureMinOpenOrders'],
  screen: ['readyStripMinutes', 'paperAfterSeconds'],
  fineTune: ['easedPercent', 'criticalEasedPercent', 'pressureHoldMinutes', 'lateGraceMinutes', 'restoredCutoffMinutes'],
} as const;
type NumberField = (typeof SECTIONS)[keyof typeof SECTIONS][number];
const NUMBER_FIELDS: readonly NumberField[] = Object.values(SECTIONS).flat();
const unitNamedBy = (field: NumberField): string => (field.endsWith('Percent') ? t.settings.units.percent : field.endsWith('Seconds') ? t.settings.units.seconds : field.endsWith('Orders') ? t.settings.units.orders : t.settings.units.minutes);
const CHOICES = ['chime', 'kitchenPrinter', 'language', 'clock', 'theme', 'textSize'] as const;

/** The kitchen settings as `set kitchen settings` takes them: every field given (K22a). */
type Settings = Record<NumberField, number> & {
  readonly chime: boolean;
  readonly kitchenPrinter: boolean;
  readonly language: (typeof KDS_LANGUAGES)[number];
  readonly clock: (typeof CLOCK_FORMATS)[number];
  readonly theme: (typeof KDS_THEMES)[number];
  readonly textSize: (typeof KDS_TEXT_SIZES)[number];
};

/** The settings form as typed: each number as its text, so a half-typed field is kept as it is. */
type Draft = Record<NumberField, string> & Pick<Settings, (typeof CHOICES)[number]>;

const draftOf = (settings: Settings): Draft => ({
  ...(Object.fromEntries(NUMBER_FIELDS.map((field) => [field, String(settings[field])])) as Record<NumberField, string>),
  chime: settings.chime,
  kitchenPrinter: settings.kitchenPrinter,
  language: settings.language,
  clock: settings.clock,
  theme: settings.theme,
  textSize: settings.textSize,
});

/** Whether the form holds anything the outlet has not saved: a number is the same when it reads the same ("08" is 8). */
const differs = (draft: Draft, saved: Draft): boolean => NUMBER_FIELDS.some((field) => draft[field].trim() !== saved[field] && Number(draft[field].trim()) !== Number(saved[field])) || CHOICES.some((field) => draft[field] !== saved[field]);

/** Which field a refusal of `set kitchen settings` is about. */
const REFUSAL_FIELD: Readonly<Record<string, NumberField>> = {
  'overdue not after warn': 'overdueMinutes',
  'eased not below pressure': 'easedPercent',
  'critical not above pressure': 'criticalPercent',
  'critical eased not below critical': 'criticalEasedPercent',
};

/** `/kitchen/settings` (routes.settings): an outlet's kitchen settings, every field saved together with `set kitchen settings`. */
export default function SettingsPage({ groupId }: PageProps<typeof routes.settings>) {
  return (
    <KitchenPage groupId={groupId} here="settings" configures title={t.settings.title} lead={t.settings.lead}>
      {(at) => (
        <>
          {orderingSiteIssuer.canIssue(at.staff, ORDERING_SITE.setDeliveryTarget) ? <DeliveryTargetForm at={at} /> : null}
          {kitchenIssuer.canIssue(at.staff, 'set kitchen settings') ? <SettingsForm at={at} /> : <Notice tone="info">{t.settings.othersSet}</Notice>}
        </>
      )}
    </KitchenPage>
  );
}

function SettingsForm({ at }: { readonly at: At }) {
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [failed, setFailed] = useState(false);
  const [problems, setProblems] = useState<Partial<Record<NumberField, string>>>({});
  const [fineTune, setFineTune] = useState(false);
  const [state, setState] = useState<{ readonly kind: 'idle' | 'busy' | 'saved' | 'unchanged' } | { readonly kind: 'failed'; readonly words: string }>({ kind: 'idle' });

  useEffect(() => {
    rows(at.groupId, 'kitchen-settings').then(
      (read) => {
        // An outlet that never saved its settings runs the defaults.
        const loaded = draftOf(read.find((row) => row.outletId === at.outlet.outletId) ?? DEFAULT_KITCHEN_SETTINGS);
        setSaved(loaded);
        setDraft(loaded);
      },
      () => {
        setFailed(true);
      },
    );
  }, [at.groupId, at.outlet.outletId]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (draft === null || saved === null) return <Loading label={t.common.loading} />;

  const edit = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setState({ kind: 'idle' });
  };

  const save = async () => {
    const found: Partial<Record<NumberField, string>> = {};
    const numbers: Partial<Record<NumberField, number>> = {};
    for (const field of NUMBER_FIELDS) {
      const [min, max] = BOUNDS[field];
      const read = wholeNumber(draft[field], min, max);
      if ('problem' in read) found[field] = read.problem;
      else numbers[field] = read.value;
    }
    setProblems(found);
    if (Object.keys(found).length > 0) {
      if (SECTIONS.fineTune.some((field) => field in found)) setFineTune(true);
      return;
    }
    const settings: Settings = { ...(numbers as Record<NumberField, number>), chime: draft.chime, kitchenPrinter: draft.kitchenPrinter, language: draft.language, clock: draft.clock, theme: draft.theme, textSize: draft.textSize };
    setState({ kind: 'busy' });
    const issued = await issue(at.groupId, 'set-kitchen-settings', { outletId: at.outlet.outletId, settings });
    if (issued.kind === 'done' || (issued.kind === 'refused' && issued.refusal === 'settings unchanged')) {
      setSaved(draftOf(settings));
      setDraft(draftOf(settings));
      setState({ kind: issued.kind === 'done' ? 'saved' : 'unchanged' });
    } else {
      const field = issued.kind === 'refused' ? REFUSAL_FIELD[issued.refusal] : undefined;
      if (field !== undefined) {
        setProblems({ [field]: issued.words });
        if ((SECTIONS.fineTune as readonly NumberField[]).includes(field)) setFineTune(true);
      }
      setState({ kind: 'failed', words: issued.words });
    }
  };

  const numberField = (field: NumberField) => (
    <NumberInput
      key={field}
      label={t.settings.fields[field].label}
      hint={t.settings.fields[field].hint}
      unit={unitNamedBy(field)}
      min={BOUNDS[field][0]}
      max={BOUNDS[field][1]}
      value={draft[field]}
      error={problems[field] === undefined ? undefined : fieldProblem(problems[field])}
      testId={`kitchen-${field}`}
      onChange={(typed) => {
        edit({ [field]: typed });
      }}
    />
  );
  const summary = NUMBER_FIELDS.flatMap((field) => {
    const message = problems[field];
    return message === undefined ? [] : [{ label: t.settings.fields[field].label, message }];
  });

  const changed = differs(draft, saved);
  const bar = changed ? { note: t.settings.unsaved, tone: 'changed' as const } : state.kind === 'saved' ? { note: t.common.saved, tone: 'done' as const } : state.kind === 'unchanged' ? { note: t.settings.unchanged, tone: 'done' as const } : {};

  return (
    <>
      <ProblemSummary problems={summary} />
      <Form label={t.settings.title} onSubmit={() => void save()} submit={t.common.save} busy={state.kind === 'busy'} busyLabel={t.common.saving} failure={state.kind === 'failed' ? state.words : undefined} bar={bar}>
      <SettingsSection title={t.settings.targets.title} lead={t.settings.targets.lead} testId="kitchen-targets">
        <FieldGrid>{SECTIONS.targets.map(numberField)}</FieldGrid>
      </SettingsSection>
      <SettingsSection title={t.settings.colours.title} lead={t.settings.colours.lead} testId="kitchen-colours">
        <FieldGrid>{SECTIONS.colours.map(numberField)}</FieldGrid>
      </SettingsSection>
      <SettingsSection title={t.settings.rush.title} lead={t.settings.rush.lead} testId="kitchen-rush">
        <FieldGrid>{SECTIONS.rush.map(numberField)}</FieldGrid>
      </SettingsSection>
      <SettingsSection title={t.settings.screen.title} lead={t.settings.screen.lead} testId="kitchen-screen">
        <Checkbox
          label={t.settings.chime}
          checked={draft.chime}
          onChange={(event) => {
            edit({ chime: event.target.checked });
          }}
        />
        <Checkbox
          label={t.settings.kitchenPrinter}
          hint={t.settings.kitchenPrinterHint}
          checked={draft.kitchenPrinter}
          onChange={(event) => {
            edit({ kitchenPrinter: event.target.checked });
          }}
        />
        <FieldGrid>
          <SelectField
            width="choice"
            label={t.settings.language}
            value={draft.language}
            onChange={(event) => {
              edit({ language: KDS_LANGUAGES.find((language) => language === event.target.value) ?? draft.language });
            }}
          >
            {KDS_LANGUAGES.map((language) => (
              <option key={language} value={language}>
                {t.settings.languages[language]}
              </option>
            ))}
          </SelectField>
          <SelectField
            width="choice"
            label={t.settings.clock}
            value={draft.clock}
            onChange={(event) => {
              edit({ clock: CLOCK_FORMATS.find((clock) => clock === event.target.value) ?? draft.clock });
            }}
          >
            {CLOCK_FORMATS.map((clock) => (
              <option key={clock} value={clock}>
                {t.settings.clocks[clock]}
              </option>
            ))}
          </SelectField>
          <SelectField
            width="choice"
            label={t.settings.theme}
            value={draft.theme}
            onChange={(event) => {
              edit({ theme: KDS_THEMES.find((theme) => theme === event.target.value) ?? draft.theme });
            }}
          >
            {KDS_THEMES.map((theme) => (
              <option key={theme} value={theme}>
                {t.settings.themes[theme]}
              </option>
            ))}
          </SelectField>
          <SelectField
            width="choice"
            label={t.settings.textSize}
            value={draft.textSize}
            onChange={(event) => {
              edit({ textSize: KDS_TEXT_SIZES.find((size) => size === event.target.value) ?? draft.textSize });
            }}
          >
            {KDS_TEXT_SIZES.map((size) => (
              <option key={size} value={size}>
                {t.settings.textSizes[size]}
              </option>
            ))}
          </SelectField>
        </FieldGrid>
        <FieldGrid>{SECTIONS.screen.map(numberField)}</FieldGrid>
      </SettingsSection>
      <SettingsSection title={t.settings.fineTune.title} lead={t.settings.fineTune.lead} testId="kitchen-fine-tune">
        <Disclosure summary={t.settings.fineTune.show} open={fineTune} onOpenChange={setFineTune}>
          <FieldGrid>{SECTIONS.fineTune.map(numberField)}</FieldGrid>
        </Disclosure>
      </SettingsSection>
      </Form>
    </>
  );
}

function DeliveryTargetForm({ at }: { readonly at: At }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [delivers, setDelivers] = useState(false);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<{ readonly kind: 'idle' | 'busy' | 'saved' | 'unchanged' } | { readonly kind: 'failed'; readonly words: string }>({ kind: 'idle' });
  const unanswered = useRef<{ readonly minutes: number; readonly commandId: string } | null>(null);

  useEffect(() => {
    orderingSite.show(at.groupId, ORDERING_SITE.settings, { outletId: at.outlet.outletId }).then(
      (shown) => {
        const row = rowsOf(shown).find((each) => each.outletId === at.outlet.outletId);
        const minutes = row?.deliveryTargetMinutes ?? null;
        const text = minutes === null ? '' : String(minutes);
        setDelivers(row?.settings?.delivery === true);
        setSaved(text);
        setTyped(text);
      },
      () => {
        setFailed(true);
      },
    );
  }, [at.groupId, at.outlet.outletId]);

  if (failed) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (saved === null) return <Loading label={t.common.loading} />;
  if (!delivers) return null;

  const save = async () => {
    if (typed.trim() === '' && saved === '') {
      setState({ kind: 'unchanged' });
      return;
    }
    const read = typed.trim() === '' ? { problem: t.settings.deliveryKept } : wholeNumber(typed, ...BOUNDS.deliveryTargetMinutes);
    if ('problem' in read) {
      setProblem(read.problem);
      return;
    }
    setProblem(undefined);
    if (saved !== '' && Number(saved) === read.value) {
      setState({ kind: 'unchanged' });
      return;
    }
    setState({ kind: 'busy' });
    const keyed = unanswered.current?.minutes === read.value ? unanswered.current : { minutes: read.value, commandId: newCommandId() };
    const answer = await orderingSiteIssuer.issue(at.groupId, ORDERING_SITE.setDeliveryTarget, { outletId: at.outlet.outletId, minutes: read.value }, keyed.commandId);
    unanswered.current = answer instanceof Unanswered ? keyed : null;
    if (answer instanceof Unanswered || answer.outcome !== 'accepted') {
      setState({ kind: 'failed', words: answer instanceof Unanswered ? sayNoAnswer(answer) : t.common.saveFailed });
      return;
    }
    setSaved(String(read.value));
    setTyped(String(read.value));
    setState({ kind: 'saved' });
  };

  const changed = typed.trim() === '' || saved === '' ? typed.trim() !== saved : Number(typed.trim()) !== Number(saved);
  const bar = changed ? { note: t.settings.unsaved, tone: 'changed' as const } : state.kind === 'saved' ? { note: t.common.saved, tone: 'done' as const } : state.kind === 'unchanged' ? { note: t.settings.unchanged, tone: 'done' as const } : {};

  return (
    <Form label={t.settings.delivery.title} onSubmit={() => void save()} submit={t.settings.delivery.save} busy={state.kind === 'busy'} busyLabel={t.common.saving} failure={state.kind === 'failed' ? state.words : undefined} bar={bar}>
      <SettingsSection title={t.settings.delivery.title} lead={t.settings.delivery.lead}>
        <FieldGrid>
          <TextField
            label={t.settings.fields.deliveryTargetMinutes.label}
            hint={t.settings.fields.deliveryTargetMinutes.hint}
            width="short"
            inputMode="numeric"
            value={typed}
            error={problem === undefined ? undefined : fieldProblem(problem)}
            onChange={(event) => {
              setTyped(event.target.value);
              setState({ kind: 'idle' });
            }}
          />
        </FieldGrid>
      </SettingsSection>
    </Form>
  );
}
