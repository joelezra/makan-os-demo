import { useEffect, useState } from 'react';
import { Form, Kpi, KpiRow, Notice, Screen, Section, TextField, Unanswered, canIssue, currentStaff, fieldProblem, marketFormat, sayNoAnswer, toSignIn, useFreshSend, type MarketFormat, type PageProps, type Problem, type SignedIn } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import { CODES_PER_DAY, DEFAULT_CRM_SETTINGS, type routes } from '../domain/values.ts';
import { t } from './strings.ts';
import type { MarketingChannel } from '../domain/index.ts';
import { crm, type CrmRow } from './reads.ts';

/**
 * The fields `change crm settings` requires, beside the budget it sets here. The command takes the whole settings for
 * them, so a page that sent anything but what is in force would undo another change (the code channel, the notice
 * version); the fields it leaves out (the per-phone limits, terms, points) stay as they are.
 */
interface Required {
  readonly channel: string;
  readonly codeTtlMinutes: number;
  readonly maxAttempts: number;
  readonly noticeVersion: string;
}

type Settings = CrmRow<'crm-settings'>['settings'];

/** The settings in force: the group's last change, else the defaults the decider answers before the first. */
const inForce = (rows: readonly CrmRow<'crm-settings'>[]): Required & { readonly channel: MarketingChannel; readonly maxCodesPerDay: number } => {
  const settings: Settings | undefined = rows[0]?.settings;
  return settings ?? DEFAULT_CRM_SETTINGS;
};

const requiredOf = ({ channel, codeTtlMinutes, maxAttempts, noticeVersion }: Required): Required => ({ channel, codeTtlMinutes, maxAttempts, noticeVersion });

interface Budget {
  readonly limit: number;
  readonly channel: MarketingChannel;
  readonly usedToday: number;
  readonly format: MarketFormat;
}

type Read = Budget | 'owner only' | 'failed' | undefined;

/** The budget in force, the channel codes go out on, and the codes tried today, by the group's market day; the code-budget row counts the day it holds, so a row of another day counts none. */
async function readBudget(groupId: string): Promise<Exclude<Read, undefined>> {
  const [settings, today] = await Promise.all([crm.show(groupId, 'crm-settings'), crm.show(groupId, 'code-budget')]);
  if (settings.outcome === 'unauthenticated' || today.outcome === 'unauthenticated') {
    toSignIn();
    return 'failed';
  }
  if (settings.outcome === 'not allowed' || today.outcome === 'not allowed') return 'owner only';
  if (settings.outcome !== 'rows' || today.outcome !== 'rows') return 'failed';
  const row = today.rows[0];
  const format = marketFormat(marketOf(row?.market));
  const { maxCodesPerDay, channel } = inForce(settings.rows);
  return { limit: maxCodesPerDay, channel, usedToday: row?.day === format.today() ? row.codes : 0, format };
}

/** What the owner typed, as a whole number of codes: spaces and the thousands commas a person types are dropped. */
function limitOf(typed: string, format: MarketFormat): { readonly limit: number } | { readonly problem: string } {
  const digits = typed.replace(/[\s,]/g, '');
  if (digits === '') return { problem: t.signUpSettings.empty };
  const limit = /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
  if (!Number.isSafeInteger(limit) || limit < CODES_PER_DAY.least || limit > CODES_PER_DAY.most) return { problem: t.signUpSettings.outOfRange(format.count(CODES_PER_DAY.least), format.count(CODES_PER_DAY.most)) };
  return { limit };
}

/** `/crm/sign-up-settings` (routes.signUpSettings): the owner sets the daily code budget, how many sign-up codes the group sends in a market day across every phone, through `change crm settings`. */
export default function SignUpSettingsPage({ groupId }: PageProps<typeof routes.signUpSettings>) {
  const words = t.signUpSettings;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [budget, setBudget] = useState<Read>();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState<number | null>(null);
  const change = useFreshSend(groupId, 'crm', 'change-crm-settings');

  const load = () =>
    readBudget(groupId).then(
      (read) => {
        setBudget(read);
        if (typeof read === 'object') setDraft(String(read.limit));
      },
      () => {
        setBudget('failed');
      },
    );

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  if (typeof budget !== 'object')
    return (
      <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
        {budget === 'failed' && <Notice tone="error">{words.loadFailed}</Notice>}
        {budget === 'owner only' && <Notice tone="info">{words.ownerOnly}</Notice>}
      </Screen>
    );
  const { format } = budget;
  const mayChange = staff === null || canIssue(staff, 'crm', 'change-crm-settings');

  const submit = async () => {
    const typed = limitOf(draft, format);
    if ('problem' in typed) {
      setProblem(fieldProblem(typed.problem));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    setSaved(null);
    try {
      const outcome = await change(
        () => crm.show(groupId, 'crm-settings'),
        (rows) => ({ send: { settings: { ...requiredOf(inForce(rows)), maxCodesPerDay: typed.limit } } }),
      );
      if (outcome.outcome === 'unauthenticated') {
        toSignIn();
        return;
      }
      if (outcome.outcome !== 'accepted') {
        setFailure(outcome.outcome === 'not allowed' ? words.ownerOnly : words.failed);
        return;
      }
      setSaved(typed.limit);
      await load();
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {budget.usedToday >= budget.limit && <Notice tone="warning">{t.members.codesPaused(format.count(budget.limit))}</Notice>}
      <KpiRow>
        <Kpi label={words.limit} value={format.count(budget.limit)} testId="code-budget-limit" />
        <Kpi label={words.usedToday} value={format.count(budget.usedToday)} note={words.usedTodayNote(format.time(format.startOf(format.today())))} testId="code-budget-sent" />
      </KpiRow>
      {mayChange ? (
        <Section title={words.change}>
          {saved !== null && <Notice tone="info">{words.saved(saved, format.count)}</Notice>}
          <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
            <TextField
              label={words.field}
              hint={words.hint(format.count(CODES_PER_DAY.least), format.count(CODES_PER_DAY.most), budget.channel)}
              error={problem}
              width="short"
              inputMode="numeric"
              autoComplete="off"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setProblem(undefined);
                setSaved(null);
              }}
            />
          </Form>
        </Section>
      ) : (
        <Notice tone="info">{words.ownerOnly}</Notice>
      )}
    </Screen>
  );
}
