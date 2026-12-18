import { describe, expect, it } from 'vitest';
import { storedEvent } from '@makan/contracts/testing';
import { CampaignRunAdvanced, MemberJoined, MemberNumbered, MemberReferred, ReferralQualified, SignUpCodeRequested, VoucherIssued } from '../events.ts';
import { memberRemoval } from '../index.ts';
import { c1, c2, groupId, k1, r1 } from './fixtures.ts';

const inviter = '0192a1b2-0000-7000-8000-00000000aa01';
const friend = '0192a1b2-0000-7000-8000-00000000aa02';
const terms = { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'no end' }, startsOn: null, orderTypes: ['dine in', 'takeaway'] };
const voucher = (n: number, memberId: string, why: object) =>
  storedEvent(VoucherIssued, { voucherId: `0192a1b2-0000-7000-8000-00000000ab0${String(n)}`, memberId, campaignId: k1, campaignName: 'Invite a friend', offer: { offerId: k1, revision: 1 }, terms, validFrom: null, expiresAt: null, why, personalisation: null, send: null, drawId: null, card: null }, { groupId, eventId: `0192a1b2-0000-7000-8000-0000000ee00${String(n)}`, at: '2026-10-23T10:00:00+08:00' });
let next = 0;
const at = (kind: Parameters<typeof storedEvent>[0], payload: object, when: string) => storedEvent(kind, payload, { groupId, eventId: `0192a1b2-0000-7000-8000-0000000ef${String((next += 1)).padStart(3, '0')}`, at: when });

const events = [
  at(SignUpCodeRequested, { challengeId: c1, source: 'poster-a', channel: 'sms', card: null }, '2026-10-20T10:00:00+08:00'),
  at(MemberJoined, { memberId: inviter, challengeId: c1, source: 'poster-a', nameGiven: true, birthdayGiven: true }, '2026-10-20T10:01:00+08:00'),
  at(SignUpCodeRequested, { challengeId: c2, source: 'poster-a', channel: 'sms', card: null }, '2026-10-23T10:00:00+08:00'),
  at(MemberJoined, { memberId: friend, challengeId: c2, memberNumber: 100001, source: 'poster-a', nameGiven: true, birthdayGiven: true }, '2026-10-23T10:01:00+08:00'),
  at(MemberReferred, { memberId: friend, inviterId: inviter }, '2026-10-23T10:01:00+08:00'),
  at(MemberNumbered, { memberId: inviter, memberNumber: 100002 }, '2026-10-24T10:00:00+08:00'),
  at(ReferralQualified, { inviterId: inviter, friendId: friend }, '2026-10-25T10:00:00+08:00'),
  voucher(1, inviter, { kind: 'referral', friendId: friend }),
  voucher(2, friend, { kind: 'referred', inviterId: inviter }),
  at(CampaignRunAdvanced, { runId: r1, after: inviter }, '2026-10-26T10:00:00+08:00'),
];

describe('memberRemoval.plan', () => {
  it('takes the inviter, their challenge and both sides of the link; keeps the friend and their voucher, listing what still names the inviter; warns that numbers come back', () => {
    const plan = memberRemoval.plan(events, { joinedBefore: '2026-10-22T00:00:00+08:00' as never, sources: [], memberIds: [] });
    expect(plan.members).toMatchObject([{ memberId: inviter, picked: 'joined before', memberNumber: 100002, vouchers: 1, friendsKept: [friend] }]);
    const kinds = events.filter((event) => plan.eventIds.includes(event.eventId)).map((event) => event.kind);
    expect(kinds).toEqual(['sign-up code requested', 'member joined', 'member referred', 'member numbered', 'referral qualified', 'voucher issued']);
    expect(plan.ids).toEqual([inviter, c1].sort());
    expect(plan.stillNaming.map((kept) => kept.kind)).toEqual(['voucher issued', 'campaign run advanced']);
    expect(plan.numbers).toEqual({ highestRemoved: 100002, highestKept: 100001 });
  });

  it('a source rule picks whenever they joined; nothing picked makes an empty plan with a stable checksum', () => {
    expect(memberRemoval.plan(events, { joinedBefore: '2026-10-01T00:00:00+08:00' as never, sources: ['poster-a'], memberIds: [] }).members.map((member) => member.picked)).toEqual(['source', 'source']);
    const none = memberRemoval.plan(events, { joinedBefore: '2026-10-01T00:00:00+08:00' as never, sources: [], memberIds: [] });
    expect(none).toMatchObject({ members: [], eventIds: [], ids: [] });
    expect(none.checksum).toBe(memberRemoval.plan(events, { joinedBefore: '2026-10-01T00:00:00+08:00' as never, sources: [], memberIds: [] }).checksum);
  });

  it('named members are picked by id and nothing else; an id no member holds is reported, not ignored', () => {
    const stray = '0192a1b2-0000-7000-8000-00000000aa09';
    const plan = memberRemoval.plan(events, { joinedBefore: null, sources: [], memberIds: [friend, stray] });
    expect(plan.members.map((member) => [member.memberId, member.picked])).toEqual([[friend, 'named']]);
    expect(plan.notFound).toEqual([stray]);
    expect(events.filter((event) => plan.eventIds.includes(event.eventId)).map((event) => event.kind)).toEqual(['sign-up code requested', 'member joined', 'member referred', 'referral qualified', 'voucher issued']);
  });
});
