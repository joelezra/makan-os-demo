import { useRef, useState } from 'react';
import { Button, Notice, Row, Screen, Stat, ToSignIn, Unanswered, issuer, newCommandId, reader, sayNoAnswer, sayRefusal, toSignIn, useShown, useStaffSession, type PageProps } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import type { routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('template');
const sends = issuer<typeof feature>('template');

/** `/template/tally` (routes.tally): the tally as staff see it, from the `template-tally` projection, and Add one for staff who may. */
export default function TallyPage({ groupId }: PageProps<typeof routes.tally>) {
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const tally = useShown(reads, groupId, 'template-tally');
  const [adding, setAdding] = useState<{ readonly busy: boolean; readonly failure?: string }>({ busy: false });
  const pending = useRef<string | null>(null);

  const add = async () => {
    pending.current ??= newCommandId();
    setAdding({ busy: true });
    const answer = await sends.issue(groupId, 'add to template tally', { step: 1 }, pending.current, { rereads: ['template-tally'] });
    if (answer instanceof Unanswered) {
      setAdding({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setAdding({ busy: false });
    else if (answer.outcome !== 'refused') setAdding({ busy: false, failure: t.tally.addFailed });
    else setAdding({ busy: false, failure: answer.refusal === 'tally full' ? t.tally.full : sayRefusal(answer.refusal) });
  };

  return (
    <Screen kind="office" title={t.tally.title} staff={{ groupId, who: staff }}>
      {tally.state === 'signed out' && <ToSignIn />}
      {tally.state === 'failed' && <Notice tone="error">{t.tally.loadFailed}</Notice>}
      {(tally.state === 'rows' || tally.rows.length > 0) && <Stat label={t.tally.total} value={String(tally.rows[0]?.total ?? 0)} />}
      {sends.canIssue(staff, 'add to template tally') && (
        <Row justify="start">
          <Button busy={adding.busy} busyLabel={t.tally.adding} onClick={() => void add()}>
            {t.tally.add}
          </Button>
        </Row>
      )}
      {adding.failure !== undefined && <Notice tone="error">{adding.failure}</Notice>}
    </Screen>
  );
}
