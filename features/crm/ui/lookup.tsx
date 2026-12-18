import { useState } from 'react';
import { Answer, Button, Form, Unanswered, sayNoAnswer, Row, Section, Stack, Text, TextField, fieldProblem, toSignIn, type MarketFormat, type Problem } from '@makan/command-center/kit';
import { memberNumberOf, parsePhoneInput } from '../domain/values.ts';
import { t } from './strings.ts';
import { VoucherCard } from './vouchers.tsx';
import { crm, type CrmRow } from './reads.ts';
import { WithdrawVoucher } from './revoke.tsx';

/**
 * Staff find one member by the phone they say, in any country code, or by
 * their member number: the `members` query by phone (the cloud matches it on
 * the identity key and answers the masked phone, never the full one) or by
 * number, then that member's vouchers, usable first. An outlet manager
 * (`byNumber` false) finds by phone only: member numbers run one after
 * another, so the cloud never answers a manager a read by number (G06).
 * The owner (`revokes`) also withdraws a usable voucher from its card.
 */

/** The `members` row of the member found, with the masked phone and name the cloud joins. */
type Found = CrmRow<'members'>;

type Answer = { readonly kind: 'none' } | { readonly kind: 'member'; readonly member: Found; readonly vouchers: readonly CrmRow<'vouchers'>[] };

/** `format` is the group's market's: a number typed without a country code is read in it, and dates are in its zone. */
export function FindMember({ groupId, format, byNumber = true, revokes }: { readonly groupId: string; readonly format: MarketFormat; readonly byNumber?: boolean; readonly revokes: boolean }) {
  const market = format.facts;
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<Problem>();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const find = async () => {
    const memberNumber = memberNumberOf(typed);
    const phone = memberNumber === null ? parsePhoneInput(typed, market.market) : null;
    setAnswer(null);
    if (memberNumber !== null && !byNumber) {
      setProblem(fieldProblem(t.lookup.numberByPhone));
      return;
    }
    if (memberNumber === null && phone === null) {
      setProblem(fieldProblem(byNumber ? t.lookup.phoneInvalid(market.phone) : t.lookup.phoneOnlyInvalid(market.phone)));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    try {
      const members = await crm.show(groupId, 'members', { ...(memberNumber === null ? { phone: phone?.e164 } : { memberNumber }), limit: 1 });
      if (members.outcome === 'unauthenticated' || members.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (members.outcome !== 'rows') throw new Error(members.outcome);
      const member = members.rows[0];
      if (member === undefined) {
        setAnswer({ kind: 'none' });
        return;
      }
      const vouchers = await crm.show(groupId, 'vouchers', { memberId: member.memberId, limit: 100 });
      const rows = vouchers.outcome === 'rows' ? vouchers.rows : [];
      setAnswer({ kind: 'member', member, vouchers: [...rows].sort((a, b) => Number(b.status === 'usable') - Number(a.status === 'usable')) });
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.lookup.failed);
    } finally {
      setBusy(false);
    }
  };

  const changed = (voucher: CrmRow<'vouchers'>) => {
    setAnswer((before) => (before?.kind === 'member' ? { ...before, vouchers: before.vouchers.map((held) => (held.voucherId === voucher.voucherId ? voucher : held)) } : before));
  };

  return (
    <Section title={t.lookup.title}>
      <Form
        onSubmit={() => void find()}
        submit={t.lookup.find}
        busy={busy}
        busyLabel={t.lookup.finding}
        failure={failure}
        also={
          answer !== null && (
            <Button
              type="button"
              variant="quiet"
              onClick={() => {
                setAnswer(null);
                setTyped('');
              }}
            >
              {t.lookup.clear}
            </Button>
          )
        }
      >
        <TextField
          label={byNumber ? t.lookup.phoneLabel : t.lookup.phoneOnlyLabel}
          hint={byNumber ? t.lookup.phoneHint(market.phone) : t.lookup.phoneOnlyHint(market.phone)}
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
      {answer?.kind === 'none' && (
        <Answer>
          <Text tone="muted">{t.lookup.notFound}</Text>
        </Answer>
      )}
      {answer?.kind === 'member' && (
        <Answer testId="found-member">
          <Row gap="tight">
            <Text inline tone="figures">
              {answer.member.identity?.phone ?? t.members.erased}
            </Text>
            <Text inline tone={answer.member.identity?.name == null ? 'muted' : 'body'}>
              {answer.member.identity?.name ?? t.lookup.noName}
            </Text>
          </Row>
          {answer.member.memberNumber !== null && (
            <Text tone="figures">
              {t.lookup.memberNumber(String(answer.member.memberNumber))}
            </Text>
          )}
          <Text tone="muted">{answer.member.erasedAt === null ? t.lookup.joined(format.date(answer.member.joinedAt), answer.member.source) : t.lookup.erased}</Text>
          <Section look="plain" title={t.lookup.vouchers}>
            {answer.vouchers.length === 0 ? (
              <Text tone="muted">{t.lookup.noVouchers}</Text>
            ) : (
              <Stack gap="tight">
                {answer.vouchers.map((voucher) => (
                  <VoucherCard key={voucher.voucherId} voucher={voucher} format={format} action={revokes && <WithdrawVoucher groupId={groupId} voucher={voucher} format={format} onChanged={changed} />} />
                ))}
              </Stack>
            )}
          </Section>
        </Answer>
      )}
    </Section>
  );
}
