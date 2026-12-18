import { useRef, useState } from 'react';
import { Button, ChoiceField, Notice, Row, Stack, Unanswered, command, fieldProblem, newCommandId, sayNoAnswer, toSignIn, type MarketFormat, type Problem } from '@makan/command-center/kit';
import type { RevokeReason } from '../domain/index.ts';
import { crm, type CrmRow } from './reads.ts';
import { t } from './strings.ts';

const REASONS = ['issued in error', 'abuse', 'goodwill replaced'] as const satisfies readonly RevokeReason[];

type Step =
  | { readonly kind: 'idle' }
  | { readonly kind: 'asking'; readonly reason: RevokeReason | null; readonly busy: boolean; readonly problem?: Problem; readonly failure?: string }
  | { readonly kind: 'said'; readonly tone: 'info' | 'error'; readonly line: string };

/** Why a voucher can no longer be withdrawn, in the order the decider refuses: used, withdrawn, ended unused; null while it is usable. */
function endedLine(voucher: CrmRow<'vouchers'>, format: MarketFormat): string | null {
  const w = t.revokeVoucher;
  if (voucher.redeemed !== null) return w.used(format.date(voucher.redeemed.at));
  if (voucher.revoked !== null) return w.revoked;
  if (voucher.lapsedAt !== null) return w.lapsed;
  return null;
}

/**
 * The Withdraw voucher on a usable voucher card (`revoke voucher`, an
 * owner's or an operations manager's). It asks why and asks first, in
 * plain words, since a withdrawn voucher never comes back. It reads the
 * voucher again before sending, so a voucher used since the card was found is
 * never acted on, and after any answer, handing the fresh row to `onChanged`
 * so the card shows what the voucher is now.
 */
export function WithdrawVoucher({ groupId, voucher, format, onChanged }: { readonly groupId: string; readonly voucher: CrmRow<'vouchers'>; readonly format: MarketFormat; readonly onChanged: (voucher: CrmRow<'vouchers'>) => void }) {
  const w = t.revokeVoucher;
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const pending = useRef<string | null>(null);

  const now = async (): Promise<CrmRow<'vouchers'> | undefined> => {
    const shown = await crm.show(groupId, 'vouchers', { voucherId: voucher.voucherId, limit: 1 });
    return shown.outcome === 'rows' ? shown.rows[0] : undefined;
  };
  /** Shows the voucher as it is now and, when it has ended, says why it cannot be withdrawn; false when it is still usable. */
  const ended = (fresh: CrmRow<'vouchers'> | undefined): boolean => {
    if (fresh === undefined) return false;
    onChanged(fresh);
    const line = endedLine(fresh, format);
    if (line !== null) setStep({ kind: 'said', tone: 'info', line });
    return line !== null;
  };

  const withdraw = async (reason: RevokeReason | null) => {
    if (reason === null) {
      setStep({ kind: 'asking', reason, busy: false, problem: fieldProblem(w.pickReason) });
      return;
    }
    setStep({ kind: 'asking', reason, busy: true });
    try {
      if (ended(await now())) return;
      pending.current ??= newCommandId();
      const outcome = await command(groupId, 'crm', 'revoke-voucher', { voucherId: voucher.voucherId, reason }, pending.current);
      pending.current = null;
      if (outcome.outcome === 'unauthenticated') {
        toSignIn();
        return;
      }
      if (outcome.outcome === 'accepted') {
        onChanged((await now()) ?? { ...voucher, status: 'revoked' });
        setStep({ kind: 'idle' });
      } else if (outcome.outcome === 'not allowed') setStep({ kind: 'said', tone: 'error', line: w.notAllowed });
      else if (outcome.outcome === 'refused' && ended(await now())) return;
      else if (outcome.outcome === 'refused' && outcome.refusal === 'unknown voucher') setStep({ kind: 'said', tone: 'error', line: w.notFound });
      else setStep({ kind: 'asking', reason, busy: false, failure: w.failed });
    } catch (error) {
      setStep({ kind: 'asking', reason, busy: false, failure: error instanceof Unanswered ? sayNoAnswer(error) : w.failed });
    }
  };

  if (step.kind === 'said') return <Notice tone={step.tone}>{step.line}</Notice>;
  if (step.kind === 'idle' && voucher.status !== 'usable') return null;
  if (step.kind === 'idle')
    return (
      <Row justify="start">
        <Button
          variant="secondary"
          onClick={() => {
            setStep({ kind: 'asking', reason: null, busy: false });
          }}
        >
          {w.button}
        </Button>
      </Row>
    );
  return (
    <Stack gap="tight">
      <ChoiceField
        legend={w.why}
        look="list"
        error={step.problem}
        options={REASONS.map((value) => ({ value, label: w.reasons[value] }))}
        value={step.reason ?? ''}
        onValue={(reason) => {
          if (reason === '' || reason === step.reason) return;
          pending.current = null;
          setStep({ kind: 'asking', reason, busy: false });
        }}
      />
      <Notice
        tone="warning"
        action={
          <Row>
            <Button variant="danger" busy={step.busy} busyLabel={w.busy} onClick={() => void withdraw(step.reason)}>
              {w.yes}
            </Button>
            <Button
              variant="secondary"
              disabled={step.busy}
              onClick={() => {
                pending.current = null;
                setStep({ kind: 'idle' });
              }}
            >
              {w.keep}
            </Button>
          </Row>
        }
      >
        {w.ask}
      </Notice>
      {step.failure !== undefined && <Notice tone="error">{step.failure}</Notice>}
    </Stack>
  );
}
