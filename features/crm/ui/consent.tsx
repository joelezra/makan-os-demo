import { useRef } from 'react';
import { Confirm, command, newCommandId, noteFailure, toSignIn, type Confirmed, type MarketFormat } from '@makan/command-center/kit';
import type { MemberRow } from './member-filters.ts';
import { t } from './strings.ts';

/** A marketing channel, as the members row keys its consent. */
export type Channel = keyof NonNullable<MemberRow['consent']>['channels'];

export const CHANNELS = ['whatsapp', 'sms'] as const satisfies readonly Channel[];

export const channelName = (channel: Channel): string => (channel === 'whatsapp' ? t.channels.whatsApp : t.channels.sms);

/** What a member's offers on one channel are now: yes, withdrawn on a date, or never given. */
export type ChannelConsent = { readonly kind: 'yes' } | { readonly kind: 'withdrawn'; readonly at: string } | { readonly kind: 'no' };

export function consentOf(member: MemberRow, channel: Channel): ChannelConsent {
  if (member.consent?.channels[channel] === true) return { kind: 'yes' };
  const at = member.consent?.withdrawnAt[channel];
  return at === undefined ? { kind: 'no' } : { kind: 'withdrawn', at };
}

/** A channel's consent in words: Yes, No, or Withdrawn on the date. */
export function consentWords(consent: ChannelConsent, format: MarketFormat): string {
  if (consent.kind === 'withdrawn') return t.members.withdrawnOn(format.date(consent.at));
  return consent.kind === 'yes' ? t.members.sheet.yes : t.members.sheet.no;
}

/**
 * The Withdraw for each channel the member said yes to (`withdraw
 * consent`, an owner's or an operations manager's). It asks first, in plain
 * words, since no command turns a channel on again after joining; the
 * channel then reads withdrawn from the members row, read again by
 * `onChanged`, and the confirm says what happened. An erased member has no
 * Withdraw, but a line said before the erasure showed stays.
 */
export function WithdrawConsent({ groupId, member, onChanged }: { readonly groupId: string; readonly member: MemberRow; readonly onChanged: () => Promise<void> }) {
  const w = t.members.withdraw;
  const pending = useRef<{ readonly channel: Channel; readonly commandId: string } | null>(null);
  const name = member.identity?.name ?? null;
  const acts = member.erasedAt === null ? CHANNELS.filter((channel) => consentOf(member, channel).kind === 'yes').map((channel) => ({ key: channel, label: w.button(channelName(channel)), ask: w.ask(channelName(channel), name), yes: w.yes(channelName(channel)) })) : [];

  const withdraw = async (channel: Channel): Promise<Confirmed> => {
    if (pending.current?.channel !== channel) pending.current = { channel, commandId: newCommandId() };
    const outcome = await command(groupId, 'crm', 'withdraw-consent', { memberId: member.memberId, channel }, pending.current.commandId);
    pending.current = null;
    if (outcome.outcome === 'unauthenticated') {
      toSignIn();
      return { leaving: true };
    }
    const refusal = outcome.outcome === 'refused' ? outcome.refusal : null;
    if (outcome.outcome === 'accepted' || refusal === 'not opted in' || refusal === 'member erased') await onChanged().catch(() => undefined);
    if (outcome.outcome === 'accepted') return { close: { tone: 'info', line: w.stopped(channelName(channel), name) } };
    if (refusal === 'not opted in') return { close: { tone: 'info', line: w.already(channelName(channel)) } };
    if (refusal === 'member erased') return { close: { tone: 'error', line: w.erased } };
    if (refusal === 'not a member') return { close: { tone: 'error', line: w.notFound } };
    if (outcome.outcome === 'not allowed') return { close: { tone: 'error', line: w.notAllowed } };
    noteFailure(outcome);
    return { stay: w.failed };
  };

  return <Confirm acts={acts} keep={w.keep} busy={w.busy} onConfirm={withdraw} />;
}
