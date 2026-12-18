import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import type { StaffId } from '@makan/contracts';
import { feature as crm } from '../domain/index.ts';
import { challengeOf, codeFor, onJoining, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;
const noAccount = { kind: 'staff', staffId: '0192a1b2-0000-7000-8000-0000000ca5e1' as StaffId, role: 'cashier' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;

export const memberChecks = defineChecks(crm, (check) => [
  check('member pass: a member reads only their own vouchers with it, views one, enters a campaign behind a link once with no code, and a sign-in on another device replaces it; staff find the voucher by its reference and read its history, and an export of the given vouchers is recorded', { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const digits = phone.replace(/\D/g, '');
    const first = { pass: `pass-first-${digits}-0000000000000000` };
    const second = { pass: `pass-second-${digits}-000000000000000` };
    const { noticeVersion } = await settingsInForce(t);
    const consent = { noticeVersion, channels: { whatsapp: false, sms: true } };

    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const sent = await codeFor(t, phone);
    const joined = await onJoining(t, () => t.run('join', { ...profile, challengeId, code: sent.code, consent, pass: first.pass }, customer));
    t.expect(kindsOf(joined).includes('member pass issued')).toBe(true);
    const memberId = String(payloadOf(joined, 'member joined')['memberId']);
    const [member] = await t.show('members', { memberId });
    t.expect(typeof member?.['passIssuedAt']).toBe('string');

    const mine = await t.show('vouchers', {}, first);
    t.expect(mine.length > 0 && mine.every((row) => row['memberId'] === memberId)).toBe(true);
    const voucherId = String(mine[0]?.['voucherId']);
    t.expect(kindsOf(await t.run('view voucher', { voucherId }, first))).toEqual(['voucher viewed']);
    t.expect(kindsOf(await t.run('view voucher', { voucherId }, first))).toEqual([]);

    const voucherRef = String(mine[0]?.['reference']);
    t.expect(/^[0-9A-HJKMNP-TV-Z]{8}$/.test(voucherRef)).toBe(true);
    t.expect((await t.show('vouchers', { reference: voucherRef })).map((row) => row['voucherId'])).toEqual([voucherId]);
    t.expect((await t.show('voucher-history', { voucherId }))[0]).toMatchObject({ voucherId, steps: [{ kind: 'issued' }, { kind: 'viewed' }] });
    const exportId = '0192a1b2-0000-7000-8000-0000000e5b0c';
    t.expect(payloadOf(await t.run('export vouchers', { exportId, count: 1 }), 'vouchers exported')).toEqual({ exportId, count: 1 });
    t.expect((await t.run('export vouchers', { exportId, count: 1 }, noAccount)).outcome).toBe('not allowed');

    const source = `check-${digits.slice(-8)}`;
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check member offer', terms: rm5 }), 'offer published')['offerId']);
    const campaign = { name: 'Check member campaign', distribution: { kind: 'by link', source }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    const campaignId = String(payloadOf(await t.run('set campaign', { offerIds: [offerId], campaign }), 'campaign set')['campaignId']);
    const entered = await t.run('enter campaign', { source }, first);
    t.expect(payloadOf(entered, 'voucher issued')).toMatchObject({ memberId, campaignId, why: { kind: 'entered', source } });
    t.expect(await t.run('enter campaign', { source }, first)).toBeRefused('already entered');
    t.expect(await t.run('enter campaign', { source: 'no-such-campaign' }, first)).toBeRefused('unknown campaign');

    const again = challengeOf(await t.run('start sign-up', { phone, source }, customer));
    const { code } = await codeFor(t, phone, sent);
    t.expect(await t.run('join', { ...profile, challengeId: again, code, consent }, customer)).toBeRefused('already a member');
    t.expect(kindsOf(await t.run('sign in member', { challengeId: again, code, pass: second.pass }, customer))).toEqual(['member pass issued']);
    t.expect((await t.run('view voucher', { voucherId }, first)).outcome).toBe('unauthenticated');
    t.expect((await t.show('vouchers', { campaignId }, second))[0]).toMatchObject({ memberId, campaignId });

    await t.run('end campaign', { campaignId });
    await t.run('archive offer', { offerId });
  }),
  check("reveal member details: the owner reveals the members on screen, a filter's matches a page at a time and an export's members narrowed by its filter, each recorded with how many and which, never a value; an id that never joined is refused, an erased member's id is accepted (an outlet manager is not allowed: the staff feature's test of every owner-only command)", { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);
    const memberId = String(payloadOf(await t.run('join', { ...profile, challengeId, code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } } }, customer), 'member joined')['memberId']);

    t.expect(payloadOf(await t.run('reveal member details', { purpose: 'page', memberIds: [memberId] }), 'member details revealed')).toEqual({ purpose: 'page', memberIds: [memberId], count: 1 });
    t.expect(await t.run('reveal member details', { purpose: 'page', memberIds: [memberId, '0192a1b2-0000-7000-8000-00000000dead'] })).toBeRefused('not a member');

    // The check's profile (sign-up.check.ts): a man born in 1990 in July. Every page of one reveal id sums to its count, and holds him once.
    const filter = { gender: profile.gender, bornFrom: profile.yearOfBirth, bornUntil: profile.yearOfBirth, birthMonth: profile.birthday.month };
    const revealId = '0192a1b2-0000-7000-8000-0000000c4ec1';
    const served: string[] = [];
    let count = -1;
    for (let after: string | undefined; ; ) {
      const page = payloadOf(await t.run('reveal member details', { purpose: 'filter', filter, revealId, ...(after !== undefined && { after }) }), 'member details revealed');
      t.expect(page['revealId']).toBe(revealId);
      t.expect(page['filter']).toBe(undefined);
      count = Number(page['count']);
      const ids = page['memberIds'] as readonly string[];
      served.push(...ids);
      if (page['last'] === true) break;
      t.expect(ids.length > 0).toBe(true);
      after = ids.at(-1);
    }
    t.expect(served.length).toBe(count);
    t.expect(served.filter((id) => id === memberId).length).toBe(1);
    const none = payloadOf(await t.run('reveal member details', { purpose: 'filter', filter: { ...filter, gender: 'female' }, revealId }), 'member details revealed');
    t.expect((none['memberIds'] as readonly string[]).includes(memberId)).toBe(false);

    // An export names the members it lists; its filter narrows them on the server, and the page says which is last.
    // The page offers no "Not given" filter any more, but the command still takes noGender, so it is checked while it stays.
    t.expect(payloadOf(await t.run('reveal member details', { purpose: 'export', memberIds: [memberId], filter, revealId, last: false }), 'member details revealed')).toEqual({ purpose: 'export', memberIds: [memberId], count: 1, revealId, last: false });
    t.expect(payloadOf(await t.run('reveal member details', { purpose: 'export', memberIds: [memberId], filter: { gender: 'female' }, revealId }), 'member details revealed')).toEqual({ purpose: 'export', memberIds: [], count: 0, revealId, last: true });
    t.expect(payloadOf(await t.run('reveal member details', { purpose: 'export', memberIds: [memberId], filter: { noGender: true }, revealId }), 'member details revealed')).toEqual({ purpose: 'export', memberIds: [], count: 0, revealId, last: true });

    await t.run('erase member', { memberId });
    t.expect(payloadOf(await t.run('reveal member details', { purpose: 'page', memberIds: [memberId] }), 'member details revealed')).toEqual({ purpose: 'page', memberIds: [memberId], count: 1 });
    t.expect((payloadOf(await t.run('reveal member details', { purpose: 'filter', filter, revealId }), 'member details revealed')['memberIds'] as readonly string[]).includes(memberId)).toBe(false);
  }),
  check("reveal member phone: the owner's reveal records the member's id only, never the phone; an id that never joined is refused, and an erased member has no phone to show", { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);
    const memberId = String(payloadOf(await t.run('join', { ...profile, challengeId, code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } } }, customer), 'member joined')['memberId']);

    t.expect(payloadOf(await t.run('reveal member phone', { memberId }), 'member phone revealed')).toEqual({ memberId });
    t.expect(await t.run('reveal member phone', { memberId: '0192a1b2-0000-7000-8000-00000000dead' })).toBeRefused('not a member');
    await t.run('erase member', { memberId });
    t.expect(await t.run('reveal member phone', { memberId })).toBeRefused('member erased');
  }),
  check("export members: the owner's export records which members and how many under its export id, never a value nor the filter; its filter narrows it, and an id that never joined or an erased member is left out", { writes: true }, async (t) => {
    const phone = t.freshPhone();
    const { noticeVersion } = await settingsInForce(t);
    const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
    const { code } = await codeFor(t, phone);
    const memberId = String(payloadOf(await t.run('join', { ...profile, challengeId, code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } } }, customer), 'member joined')['memberId']);
    const exportId = '0192a1b2-0000-7000-8000-0000000e4b0c';
    const never = '0192a1b2-0000-7000-8000-00000000dead';

    t.expect(payloadOf(await t.run('export members', { memberIds: [memberId, never], exportId, last: false }), 'members exported')).toEqual({ memberIds: [memberId], count: 1, exportId, last: false });
    // The check's profile (sign-up.check.ts) is a man: a filter for women leaves him out, and the event says nothing of the filter.
    t.expect(payloadOf(await t.run('export members', { memberIds: [memberId], filter: { gender: 'female' }, exportId }), 'members exported')).toEqual({ memberIds: [], count: 0, exportId, last: true });
    await t.run('erase member', { memberId });
    t.expect(payloadOf(await t.run('export members', { memberIds: [memberId], exportId }), 'members exported')).toEqual({ memberIds: [], count: 0, exportId, last: true });
  }),
]);
