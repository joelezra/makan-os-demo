import { useRef, useState } from 'react';
import { Done, Form, Notice, Screen, TextField, Unanswered, fieldProblem, newCommandId, sayNoAnswer, sayRefusal, type PageProps, type Problem } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import { SIGN_UP_TOKEN_PARAM, crewPhoneOf, isPin, type routes } from '../domain/values.ts';
import { crewSends } from './reads.ts';
import { t } from './strings.ts';

type Field = 'signUpPin' | 'phone' | 'name' | 'pin' | 'pinAgain';
type Problems = Partial<Record<Field, Problem>>;

const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

/**
 * `/crew/join/:groupId?link=<token>` (routes.crewJoin): a new crew member
 * signs up on their phone through the link a manager sent, with the link's
 * PIN, their phone number, their name and a PIN of their own (`register crew
 * member`). The registration then waits on a manager of the outlet.
 */
export default function CrewJoinPage({ params: { groupId }, query }: PageProps<typeof routes.crewJoin>) {
  const words = t.join;
  const token = query.get(SIGN_UP_TOKEN_PARAM) ?? '';
  const example = marketOf(undefined).phone.example;
  const [typed, setTyped] = useState<Record<Field, string>>({ signUpPin: '', phone: '', name: '', pin: '', pinAgain: '' });
  const [problems, setProblems] = useState<Problems>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [done, setDone] = useState(false);
  const pending = useRef<string | null>(null);

  if (!TOKEN.test(token))
    return (
      <Screen kind="guest" title={words.title}>
        <Notice tone="error">{words.noLink}</Notice>
      </Screen>
    );

  if (done)
    return (
      <Screen kind="guest" title={words.doneTitle} focusTitle>
        <Done title={words.doneTitle} lines={[{ text: words.doneLead }]} />
      </Screen>
    );

  const set = (field: Field) => (event: { readonly target: { readonly value: string } }) => {
    setTyped((now) => ({ ...now, [field]: event.target.value }));
    setProblems((now) => ({ ...now, [field]: undefined }));
  };

  const submit = async () => {
    const phone = crewPhoneOf(typed.phone, undefined);
    const found: Problems = {
      ...(isPin(typed.signUpPin) ? {} : { signUpPin: fieldProblem(words.pinInvalid) }),
      ...(phone === null ? { phone: fieldProblem(words.phoneInvalid(example)) } : {}),
      ...(typed.name.trim() === '' ? { name: fieldProblem(words.nameEmpty) } : {}),
      ...(isPin(typed.pin) ? {} : { pin: fieldProblem(words.pinInvalid) }),
      ...(isPin(typed.pin) && typed.pinAgain !== typed.pin ? { pinAgain: fieldProblem(words.pinsDiffer) } : {}),
    };
    setProblems(found);
    setFailure(undefined);
    if (Object.keys(found).length > 0 || phone === null) return;
    pending.current ??= newCommandId();
    setBusy(true);
    const answer = await crewSends.issue(groupId, 'register crew member', { token, signUpPin: typed.signUpPin, phone, name: typed.name.trim(), pin: typed.pin }, pending.current);
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    pending.current = null;
    if (answer.outcome === 'accepted') {
      if (answer.events.some((event) => event.kind === 'crew sign-up pin rejected')) setProblems({ signUpPin: fieldProblem(words.wrongPin) });
      else setDone(true);
      return;
    }
    if (answer.outcome !== 'refused') {
      setFailure(words.failed);
      return;
    }
    switch (answer.refusal) {
      case 'unknown sign-up link':
      case 'sign-up link ended':
        setFailure(words.linkClosed);
        return;
      case 'pin locked':
        setFailure(words.pinLocked);
        return;
      case 'phone taken':
        setProblems({ phone: fieldProblem(words.phoneTaken) });
        return;
      case 'pin missing':
        setFailure(words.failed);
        return;
      default:
        setFailure(sayRefusal(answer.refusal));
    }
  };

  return (
    <Screen kind="guest" title={words.title} lead={words.lead}>
      <Form onSubmit={() => void submit()} submit={words.submit} busy={busy} busyLabel={words.submitting} failure={failure}>
        <TextField label={words.signUpPin} hint={words.signUpPinHint} error={problems.signUpPin} inputMode="numeric" autoComplete="one-time-code" width="short" value={typed.signUpPin} onChange={set('signUpPin')} />
        <TextField label={words.phone} hint={words.phoneHint(example)} error={problems.phone} type="tel" inputMode="tel" autoComplete="tel" value={typed.phone} onChange={set('phone')} />
        <TextField label={words.name} error={problems.name} autoComplete="name" value={typed.name} onChange={set('name')} />
        <TextField label={words.pin} hint={words.pinHint} error={problems.pin} type="password" inputMode="numeric" autoComplete="new-password" width="short" value={typed.pin} onChange={set('pin')} />
        <TextField label={words.pinAgain} error={problems.pinAgain} type="password" inputMode="numeric" autoComplete="new-password" width="short" value={typed.pinAgain} onChange={set('pinAgain')} />
      </Form>
    </Screen>
  );
}
