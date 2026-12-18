import { useEffect, useRef, useState } from 'react';
import { Button, Form, Loading, Screen, TextField, Unanswered, fieldProblem, issuer, navigate, newCommandId, newSecret, publicPath, sayFailure, sayNoAnswer, type PageProps, type Problem } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { EMAIL_SHAPE, routes } from '../domain/values.ts';
import { keepPass } from './pass.ts';
import { t } from './strings.ts';

const sends = issuer<typeof feature>('procurement');


type View = { readonly name: 'email'; readonly linkFailed: boolean } | { readonly name: 'sent'; readonly email: string } | { readonly name: 'opening' };

/** `/supplier/:groupId/sign-in` (routes.supplierSignIn): the email form, or, opened from a sign-in link, the link spent for a pass kept on this browser. */
export default function SupplierSignInPage({ params: { groupId }, query }: PageProps<typeof routes.supplierSignIn>) {
  const challengeId = query.get('challenge');
  const token = query.get('token');
  const [view, setView] = useState<View>(challengeId !== null && token !== null ? { name: 'opening' } : { name: 'email', linkFailed: false });
  const opened = useRef(false);

  useEffect(() => {
    document.title = t.portal;
  }, []);

  useEffect(() => {
    if (challengeId === null || token === null || opened.current) return;
    opened.current = true;
    history.replaceState(history.state, '', location.pathname);
    const pass = newSecret();
    void (async () => {
      const answer = await sends.issue(groupId, 'sign in supplier', { challengeId, token, pass }, newCommandId());
      if (!(answer instanceof Unanswered) && answer.outcome === 'accepted') {
        keepPass(groupId, pass);
        navigate(publicPath(routes.supplierOrders, { groupId }), { replace: true });
        return;
      }
      setView({ name: 'email', linkFailed: true });
    })();
  }, [challengeId, token, groupId]);

  if (view.name === 'opening')
    return (
      <Screen kind="guest" title={t.signIn.opening}>
        <Loading label={t.signIn.opening} />
      </Screen>
    );
  if (view.name === 'sent')
    return (
      <Screen kind="guest" title={t.signIn.sentTitle} lead={t.signIn.sentLead(view.email)} focusTitle>
        <Button
          variant="secondary"
          onClick={() => {
            setView({ name: 'email', linkFailed: false });
          }}
        >
          {t.signIn.again}
        </Button>
      </Screen>
    );
  return (
    <Screen kind="guest" title={view.linkFailed ? t.signIn.linkFailedTitle : t.signIn.title} lead={view.linkFailed ? t.signIn.linkFailed : t.signIn.lead} focusTitle={view.linkFailed}>
      <EmailForm
        groupId={groupId}
        onSent={(email) => {
          setView({ name: 'sent', email });
        }}
      />
    </Screen>
  );
}

function EmailForm({ groupId, onSent }: { readonly groupId: string; readonly onSent: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);

  const submit = async () => {
    const typed = email.trim();
    if (!EMAIL_SHAPE.test(typed)) {
      setProblem(fieldProblem(t.signIn.badEmail));
      return;
    }
    setProblem(undefined);
    setFailure(undefined);
    setBusy(true);
    pending.current ??= newCommandId();
    const answer = await sends.issue(groupId, 'start supplier sign-in', { email: typed }, pending.current);
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    pending.current = null;
    if (answer.outcome === 'accepted') onSent(typed);
    else if (answer.outcome === 'rate limited') setFailure(t.signIn.rateLimited);
    else if (answer.outcome === 'invalid') setProblem(fieldProblem(t.signIn.badEmail));
    else setFailure(sayFailure(answer));
  };

  return (
    <Form onSubmit={() => void submit()} submit={t.signIn.send} busy={busy} busyLabel={t.signIn.sending} failure={failure}>
      <TextField
        label={t.signIn.email}
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        error={problem}
        onChange={(event) => {
          setEmail(event.currentTarget.value);
        }}
      />
    </Form>
  );
}
