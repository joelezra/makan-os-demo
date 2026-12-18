import { useEffect, useState } from 'react';
import { Checkbox, Form, Loading, Notice, Screen, Section, TextField, ToSignIn, Unanswered, fieldProblem, issuer, marketFormat, newCommandId, reader, sayFailure, sayNoAnswer, toSignIn, useShown, useStaffSession, type MarketFormat, type PageProps, type Problem } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { ANSWER_REMINDER_HOURS, DEFAULT_ORDER_SETTINGS, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('procurement');
const sends = issuer<typeof feature>('procurement');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

interface Typed {
  readonly signOffAbove: string;
  readonly pricesShown: boolean;
  readonly reminderHours: string;
}

type Field = 'signOffAbove' | 'reminderHours';

/** `/purchasing/settings` (routes.orderSettings): the group's order settings (procurement.md 4.2, 4.6, 6), each the business's to set (J02); the defaults until first set. */
export default function OrderSettingsPage({ groupId }: PageProps<typeof routes.orderSettings>) {
  const words = t.settings;
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const settings = useShown(reads, groupId, 'purchase-order-settings');
  const market = useShown(organisation, groupId, ORGANISATION.market);
  const format: MarketFormat = marketFormat(marketOf(market.rows[0]?.market));
  const inForce = settings.rows[0] ?? DEFAULT_ORDER_SETTINGS;
  const [typed, setTyped] = useState<Typed | null>(null);
  const [problems, setProblems] = useState<Partial<Record<Field, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.state === 'rows' && typed === null)
      setTyped({ signOffAbove: inForce.signOffAboveSen === null ? '' : String(inForce.signOffAboveSen / 100), pricesShown: inForce.pricesShownToSupplier, reminderHours: inForce.answerReminderHours === null ? '' : String(inForce.answerReminderHours) });
  }, [settings.state, typed, inForce]);

  if (settings.state === 'signed out') return <Screen kind="office" configures title={words.title} staff={{ groupId, who: staff }}><ToSignIn /></Screen>;

  const submit = async (now: Typed) => {
    const found: Partial<Record<Field, Problem>> = {};
    const signOffAboveSen = now.signOffAbove.trim() === '' ? null : format.parseMoney(now.signOffAbove);
    if (now.signOffAbove.trim() !== '' && signOffAboveSen === null) found.signOffAbove = fieldProblem(words.badAmount);
    const hours = now.reminderHours.trim() === '' ? null : Number(now.reminderHours.trim());
    if (hours !== null && (!Number.isInteger(hours) || hours < ANSWER_REMINDER_HOURS.least || hours > ANSWER_REMINDER_HOURS.most)) found.reminderHours = fieldProblem(words.badHours(ANSWER_REMINDER_HOURS.least, ANSWER_REMINDER_HOURS.most));
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    const answer = await sends.issue(groupId, 'set purchase order settings', { signOffAboveSen, pricesShownToSupplier: now.pricesShown, answerReminderHours: hours }, newCommandId(), { rereads: ['purchase-order-settings'] });
    setBusy(false);
    if (answer instanceof Unanswered) setFailure(sayNoAnswer(answer));
    else if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setSaved(true);
    else if (answer.outcome === 'not allowed') setFailure(words.notAllowed);
    else setFailure(sayFailure(answer));
  };

  const mayChange = sends.canIssue(staff, 'set purchase order settings');

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {settings.state === 'failed' && <Notice tone="error">{words.loadFailed}</Notice>}
      {typed === null ? (
        settings.state !== 'failed' && <Loading label={t.loading} />
      ) : (
        <Section>
          {saved && <Notice tone="info">{words.saved}</Notice>}
          {!mayChange && <Notice tone="info">{words.notAllowed}</Notice>}
          <Form onSubmit={() => void submit(typed)} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
            <TextField
              label={words.signOffAbove(format.facts.currency.symbol)}
              hint={words.signOffHint}
              optionalLabel={words.none}
              width="short"
              inputMode="decimal"
              disabled={!mayChange}
              value={typed.signOffAbove}
              error={problems.signOffAbove}
              onChange={(event) => {
                setTyped({ ...typed, signOffAbove: event.currentTarget.value });
              }}
            />
            <Checkbox
              label={words.pricesShown}
              hint={words.pricesShownHint}
              disabled={!mayChange}
              checked={typed.pricesShown}
              onChange={(event) => {
                setTyped({ ...typed, pricesShown: event.currentTarget.checked });
              }}
            />
            <TextField
              label={words.reminderHours}
              hint={words.reminderHint}
              optionalLabel={words.none}
              width="short"
              inputMode="numeric"
              disabled={!mayChange}
              value={typed.reminderHours}
              error={problems.reminderHours}
              onChange={(event) => {
                setTyped({ ...typed, reminderHours: event.currentTarget.value });
              }}
            />
          </Form>
        </Section>
      )}
    </Screen>
  );
}
