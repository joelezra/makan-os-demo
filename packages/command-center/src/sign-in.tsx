import { useEffect, useRef, useState } from 'react';
import { Form, Unanswered, sayNoAnswer, Screen, Section, StaffBar, TextField, afterSignIn, navigate, signIn, strings } from './kit/index.ts';

export function SignInPage({ staffHome }: { readonly staffHome: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const emailInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    emailInput.current?.focus();
  }, []);

  const submit = async () => {
    if (email.trim() === '' || password === '') {
      setProblem(strings.staff.signInMissing);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const answer = await signIn(email, password);
      if (answer.ok) {
        navigate(afterSignIn() ?? staffHome, { replace: true });
        return;
      }
      setPassword('');
      if (answer.reason === 'wrong') setProblem(strings.staff.signInFailed);
      // The cloud answers busy with Retry-After 1 and spent tries (an account's or an address's) with the rest of their window; the 429 carries no other reason.
      else setProblem(answer.retryAfterSeconds <= 1 ? strings.staff.signInBusy : strings.staff.signInHeld(Math.ceil(answer.retryAfterSeconds / 60)));
    } catch (error) {
      if (!(error instanceof Unanswered)) throw error;
      setProblem(sayNoAnswer(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="office" title={strings.staff.signInTitle} bar={<StaffBar />}>
      <Section>
        <Form onSubmit={() => void submit()} submit={strings.staff.signIn} busy={busy} busyLabel={strings.staff.signingIn} failure={problem}>
          <TextField
            ref={emailInput}
            label={strings.staff.emailLabel}
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            name="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
          <TextField
            label={strings.staff.passwordLabel}
            type="password"
            autoComplete="current-password"
            name="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </Form>
      </Section>
    </Screen>
  );
}
