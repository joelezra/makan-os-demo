import { useEffect, useState } from 'react';
import { Form, LinesField, Notice, Screen, Text, Unanswered, canIssue, command, currentStaff, fieldProblem, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type PageProps, type Problem, type SignedIn } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { DEFAULT_REFUND_REASONS, REFUND_REASON_BOUNDS, sameReason, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('bill-and-receipt');

async function heldReasons(groupId: string): Promise<readonly string[] | null> {
  const answer = await reads.show(groupId, 'refund-reasons');
  if (answer.outcome !== 'rows') return null;
  return rowsOf(answer)[0]?.reasons ?? DEFAULT_REFUND_REASONS;
}

function twiceIn(reasons: readonly string[]): string | undefined {
  return reasons.find((reason, at) => reasons.slice(0, at).some((earlier) => sameReason(earlier, reason)));
}

/**
 * `/payments/refund-reasons` (routes.refundReasons): the refund reason list a
 * manager picks from when recording a refund. The owner keeps it with `set
 * refund reasons`, one reason a line; anyone else reads it. Until it is set
 * the default list the code declares holds.
 */
export default function RefundReasonsPage({ groupId }: PageProps<typeof routes.refundReasons>) {
  const words = t.refundReasons;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [held, setHeld] = useState<readonly string[] | null>();
  const [lines, setLines] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const load = () =>
    heldReasons(groupId).then(
      (reasons) => {
        setHeld(reasons);
        if (reasons !== null) setLines(reasons);
      },
      () => {
        setHeld(null);
      },
    );

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  const sets = canIssue(staff, 'bill-and-receipt', 'set-refund-reasons');

  const submit = async () => {
    const reasons = lines.map((line) => line.trim().replace(/\s+/g, ' ')).filter((line) => line !== '');
    if (reasons.length === 0) {
      setProblem(fieldProblem(words.needOne));
      return;
    }
    const twice = twiceIn(reasons);
    if (twice !== undefined) {
      setProblem(fieldProblem(words.namedTwice(twice)));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const answer = await command(groupId, 'bill-and-receipt', 'set-refund-reasons', { reasons }, newCommandId());
      if (answer.outcome === 'unauthenticated' || answer.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (answer.outcome !== 'accepted') {
        setFailure(words.failed);
        return;
      }
      setSaved(true);
      await load();
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {held === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {held !== undefined && held !== null && !sets && (
        <>
          <Text tone="muted">{words.onlyOwner}</Text>
          {held.map((reason) => (
            <Text key={reason}>{reason}</Text>
          ))}
        </>
      )}
      {held !== undefined && held !== null && sets && (
        <>
          {saved && <Notice tone="info">{words.saved}</Notice>}
          <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
            <LinesField
              legend={words.legend}
              hint={words.hint(String(REFUND_REASON_BOUNDS.most), String(REFUND_REASON_BOUNDS.mostChars))}
              error={problem}
              lines={lines}
              onLines={(next) => {
                setLines(next);
                setProblem(undefined);
                setSaved(false);
              }}
              max={REFUND_REASON_BOUNDS.most}
              maxLength={REFUND_REASON_BOUNDS.mostChars}
              words={words}
            />
          </Form>
        </>
      )}
    </Screen>
  );
}
