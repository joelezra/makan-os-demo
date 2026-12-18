import { useState } from 'react';
import { Form, Notice, TextField, command, fieldProblem, newCommandId, toSignIn, type MarketFormat, type Problem } from '@makan/command-center/kit';
import { parsePhoneInput, phoneShown } from '../domain/values.ts';
import { t } from './strings.ts';

type Answer = { readonly kind: 'unlocked'; readonly phone: string; readonly at: string } | { readonly kind: 'not locked' };

/**
 * A manager unlocks a phone that can get no more sign-up codes today (`unlock
 * sign-up phone`): out of wrong guesses, or at its per-phone code limit. The
 * customer then asks for a new code at once. The cloud records the unlock
 * under the manager's name; the answer names the time it was recorded.
 */
export function UnlockPhone({ groupId, format }: { readonly groupId: string; readonly format: MarketFormat }) {
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    const phone = parsePhoneInput(typed, format.facts.market);
    setAnswer(null);
    setFailure(undefined);
    if (phone === null) {
      setProblem(fieldProblem(t.unlock.phoneInvalid(format.facts.phone)));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const outcome = await command(groupId, 'crm', 'unlock-sign-up-phone', { phone: phone.e164 }, newCommandId());
      if (outcome.outcome === 'unauthenticated') {
        toSignIn();
        return;
      }
      if (outcome.outcome === 'refused' && outcome.refusal === 'phone not locked') {
        setAnswer({ kind: 'not locked' });
        return;
      }
      if (outcome.outcome !== 'accepted') throw new Error(`unlock sign-up phone answered '${outcome.outcome}'`);
      setAnswer({ kind: 'unlocked', phone: phoneShown(phone.e164), at: outcome.events[0]?.eventTime ?? new Date().toISOString() });
      setTyped('');
    } catch {
      setFailure(t.unlock.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Form onSubmit={() => void unlock()} submit={t.unlock.submit} busy={busy} busyLabel={t.unlock.busy} failure={failure}>
        <TextField
          label={t.unlock.phoneLabel}
          error={problem}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
      </Form>
      {answer?.kind === 'unlocked' && <Notice tone="info">{t.unlock.done(answer.phone, format.time(answer.at))}</Notice>}
      {answer?.kind === 'not locked' && <Notice tone="info">{t.unlock.notLocked}</Notice>}
    </>
  );
}
