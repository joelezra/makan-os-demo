import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { Button, Notice, Unanswered, sayNoAnswer, ProductName, TextField, currentStaff, signIn, signOut, strings as kit, type SignedIn } from '@makan/command-center/kit';
import type { Board } from '../src/contract.ts';
import { ManagersOnly, SignedOut, checkAgain, fetchBoard } from './api.ts';
import { Home } from './home.tsx';
import { JourneyPage } from './journey.tsx';
import { usePlace } from './place.ts';
import { strings } from './strings.ts';

const POLL_MS = 3000;

type Access = { readonly kind: 'loading' } | { readonly kind: 'signed out' } | { readonly kind: 'owners only'; readonly staff: SignedIn } | { readonly kind: 'in'; readonly staff: SignedIn };

const accessOf = (staff: SignedIn): Access => (staff.role === 'owner' ? { kind: 'in', staff } : { kind: 'owners only', staff });

export function App() {
  const [access, setAccess] = useState<Access>({ kind: 'loading' });

  useEffect(() => {
    document.title = `${strings.title} - ${kit.staff.product}`;
    currentStaff()
      .then((staff) => {
        setAccess(staff === null ? { kind: 'signed out' } : accessOf(staff));
      })
      .catch(() => {
        setAccess({ kind: 'signed out' });
      });
  }, []);

  const signedOut = useCallback(() => {
    setAccess({ kind: 'signed out' });
  }, []);
  const staff = access.kind === 'in' || access.kind === 'owners only' ? access.staff : null;
  return (
    <div className="showroom">
      <header className="staff-bar">
        <ProductName />
        {staff !== null && (
          <div className="staff-who">
            <span className="staff-email">{staff.email}</span>
            <Button
              variant="quiet"
              onClick={() => {
                void signOut().finally(signedOut);
              }}
            >
              {kit.staff.signOut}
            </Button>
          </div>
        )}
      </header>
      <main className="showroom-main">
        {access.kind === 'signed out' && (
          <>
            <Title />
            <SignIn
              onIn={(signedIn) => {
                setAccess(accessOf(signedIn));
              }}
            />
          </>
        )}
        {access.kind === 'owners only' && (
          <>
            <Title />
            <Notice tone="warning">{strings.ownersOnly}</Notice>
          </>
        )}
        {access.kind === 'in' && <Showroom onSignedOut={signedOut} />}
      </main>
    </div>
  );
}

function Title() {
  return (
    <>
      <h1 className="title">{strings.title}</h1>
      <p className="showroom-lead">{strings.lead}</p>
    </>
  );
}

function SignIn({ onIn }: { readonly onIn: (staff: SignedIn) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (email.trim() === '' || password === '') {
      setProblem(kit.staff.signInMissing);
      return;
    }
    setBusy(true);
    try {
      const answer = await signIn(email, password);
      if (answer.ok) {
        onIn(answer.staff);
        return;
      }
      setPassword('');
      setProblem(answer.reason === 'wrong' ? kit.staff.signInFailed : kit.common.rateLimited(answer.retryAfterSeconds));
    } catch (error) {
      if (!(error instanceof Unanswered)) throw error;
      setProblem(sayNoAnswer(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel showroom-sign-in" aria-labelledby="sign-in-title">
      <h2 id="sign-in-title" className="showroom-h2">
        {kit.staff.signInTitle}
      </h2>
      <form className="form" onSubmit={(event) => void submit(event)} noValidate>
        <TextField
          label={kit.staff.emailLabel}
          type="email"
          inputMode="email"
          autoComplete="username"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <TextField
          label={kit.staff.passwordLabel}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        {problem !== undefined && <Notice tone="error">{problem}</Notice>}
        <Button type="submit" className="button-block" busy={busy} busyLabel={kit.staff.signingIn}>
          {kit.staff.signIn}
        </Button>
      </form>
    </section>
  );
}

function Showroom({ onSignedOut }: { readonly onSignedOut: () => void }) {
  const place = usePlace();
  const since = place.query.get('since') ?? '';
  const [board, setBoard] = useState<Board>();
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    try {
      setBoard(await fetchBoard(since));
      setFailed(false);
    } catch (error) {
      if (error instanceof SignedOut || error instanceof ManagersOnly) onSignedOut();
      else setFailed(true);
    }
  }, [since, onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  const checking = (board?.checking.length ?? 0) > 0;
  const waiting = checking || board?.tracing === true;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [waiting, load]);

  if (board === undefined)
    return (
      <>
        <Title />
        {failed ? <Notice tone="error">{strings.offline}</Notice> : <p className="showroom-muted">{strings.loading}</p>}
      </>
    );

  if (place.journey !== undefined) return <JourneyPage board={board} id={place.journey} runId={place.query.get('run') ?? undefined} />;

  return (
    <>
      <Title />
      {failed && <Notice tone="error">{strings.offline}</Notice>}
      <Home
        board={board}
        checking={checking}
        asking={asking}
        since={since}
        onCheck={() => {
          setAsking(true);
          void checkAgain()
            .then(load)
            .catch(() => {
              setFailed(true);
            })
            .finally(() => {
              setAsking(false);
            });
        }}
      />
    </>
  );
}
