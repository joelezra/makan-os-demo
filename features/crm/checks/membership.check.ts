import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { feature as crm } from '../domain/index.ts';
import { FIRST_MEMBER_NUMBER } from '../domain/values.ts';
import { freshTierId, programmeInForce, type TierSent } from './programme.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } as const;
const PICTURE = '01a10000-0000-7000-8000-0000000c4ec5.jpg';
const BADGE_MINI = '01a10000-0000-7000-8000-0000000b0001.png';
const BADGE_BABY = '01a10000-0000-7000-8000-0000000b0002.webp';
const INFO = '01a10000-0000-7000-8000-0000000b0003.png';

export const membershipChecks = defineChecks(crm, (check) => [
  check("publish programme publishes the next version of the tiers and rules, which the public programme and the past versions show; a stale one, a rate that falls, a removed tier with nowhere for its members and an id used before are refused and change nothing; tiers that do not start at 0 or do not rise are invalid", { writes: true }, async (t) => {
    const before = await programmeInForce(t);
    const added = freshTierId(t);
    const tiers = before.rules.tiers;
    const top = tiers.at(-1);
    const base = tiers[0]?.tierId ?? '';
    const own: TierSent = { tierId: added, name: { en: 'Check tier' }, fromSpendSen: (top?.fromSpendSen ?? 0) + 100, gives: [{ kind: 'cashback', rateBp: 10_000 }] };
    const rules = { ...before.rules, tiers: [...tiers, own] };
    const revised = await t.run('publish programme', { expected: before.revision, programme: rules });
    t.expect(payloadOf(revised, 'programme published')).toMatchObject({ programme: { ...rules, revision: before.revision + 1 }, previous: before.revision, moved: [] });
    try {
      t.expect((await t.show('programme'))[0]).toMatchObject({ live: { ...rules, revision: before.revision + 1 } });
      t.expect((await t.show('programme-revisions', { limit: 1 }))[0]).toMatchObject({ revision: before.revision + 1, programme: rules });
      t.expect(await t.run('publish programme', { expected: before.revision, programme: rules })).toBeRefused('newer revision published');
      const expected = before.revision + 1;
      t.expect(await t.run('publish programme', { expected, programme: { ...rules, tiers: [...tiers.map((tier) => ({ ...tier, gives: [{ kind: 'cashback' as const, rateBp: 100 }] })), { ...own, gives: [] }] } })).toBeRefused('rate falls at a higher tier');
      t.expect(await t.run('publish programme', { expected, programme: { ...rules, tiers } })).toBeRefused("no tier for the removed tier's members");
      t.expect((await t.run('publish programme', { expected, programme: { ...rules, tiers: [{ ...own, fromSpendSen: 100 }] } })).outcome).toBe('invalid');
      t.expect((await t.run('publish programme', { expected, programme: { ...rules, tiers: [...tiers, { ...own, fromSpendSen: 0 }] } })).outcome).toBe('invalid');
      t.expect((await t.run('publish programme', { expected, programme: { ...rules, tiers: [...tiers, { ...own, gives: [{ kind: 'cashback', rateBp: 0.5 }] }] } })).outcome).toBe('invalid');
      t.expect((await t.show('programme'))[0]).toMatchObject({ live: { revision: expected } });
    } finally {
      await t.run('publish programme', { expected: before.revision + 1, programme: before.rules, moves: [{ from: added, to: base }] });
    }
    t.expect(await t.run('publish programme', { expected: before.revision + 2, programme: rules })).toBeRefused('tier id taken');
  }),

  check('former-tiers reads on any target: the tiers of the points rules a group set before its first programme, or none', { writes: false }, async (t) => {
    const rows = (await t.show('former-tiers')) as readonly { readonly tiers: readonly unknown[] | null }[];
    t.expect(rows.every((row) => row.tiers === null || row.tiers.length > 0)).toBe(true);
  }),

  check("set membership pictures sets the member page's pictures; one left out keeps the one in force, null takes it off; the public pictures show them, and the group's other settings stay", { writes: true }, async (t) => {
    const before = await settingsInForce(t);
    const [held] = (await t.show('membership-pictures')) as readonly { readonly pictures?: Readonly<Record<string, string | undefined>> }[];
    const restore = Object.fromEntries((['cashbackIcon', 'infoIcon', 'mascot', 'storeIcon', 'inviteArt'] as const).map((key) => [key, held?.pictures?.[key] ?? null]));
    try {
      const given = { cashbackIcon: BADGE_MINI, infoIcon: INFO, mascot: BADGE_BABY, storeIcon: INFO, inviteArt: BADGE_MINI };
      t.expect(kindsOf(await t.run('set membership pictures', { pictures: given }))).toEqual(['crm settings changed']);
      t.expect((await t.show('membership-pictures'))[0]).toEqual({ pictures: given });
      await t.run('set membership pictures', { pictures: { mascot: null } });
      const { mascot, ...left } = given;
      t.expect(mascot).toBe(BADGE_BABY);
      t.expect((await t.show('membership-pictures'))[0]).toEqual({ pictures: left });
      t.expect((await t.show('crm-settings'))[0]).toMatchObject({ settings: { channel: before.channel, noticeVersion: before.noticeVersion, voucherConditions: before.voucherConditions } });
      t.expect((await t.run('set membership pictures', { pictures: { mascot: 'https://example.com/bear.png' } })).outcome).toBe('invalid');
    } finally {
      await t.run('set membership pictures', { pictures: restore });
    }
  }),

  check("set offer image puts a picture on an offer and keeps its revision; the public offer images show it, null takes it off; an unknown or archived offer is refused", { writes: true }, async (t) => {
    const offerId = String(payloadOf(await t.run('publish offer', { name: 'Check picture', terms: rm5 }), 'offer published')['offerId']);
    t.expect(payloadOf(await t.run('set offer image', { offerId, image: PICTURE }), 'offer image set')).toEqual({ offerId, image: PICTURE });
    t.expect((await t.show('offers', { offerId }))[0]).toMatchObject({ revision: 1, image: PICTURE });
    t.expect((await t.show('offer-images', { limit: 500 })).find((row) => row['offerId'] === offerId)).toEqual({ offerId, image: PICTURE });
    await t.run('set offer image', { offerId, image: null });
    t.expect((await t.show('offers', { offerId }))[0]).toMatchObject({ image: null });
    t.expect(await t.run('set offer image', { offerId: '01a10000-0000-7000-8000-00000000dead', image: PICTURE })).toBeRefused('unknown offer');
    await t.run('archive offer', { offerId });
    t.expect(await t.run('set offer image', { offerId, image: PICTURE })).toBeRefused('offer archived');
  }),

  check('membership: members who join one after the other get the next member numbers; each reads their own row with their pass, holding no cashback and nothing toward a tier; staff find a member by their number, and the backfill leaves a numbered member alone', { writes: true }, async (t) => {
    const { noticeVersion } = await settingsInForce(t);
    const join = async () => {
      const phone = t.freshPhone();
      const pass = { pass: `pass-membership-${phone.replace(/\D/g, '')}-00000000000` };
      const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'poster-a' }, customer));
      const joined = payloadOf(await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: false } }, pass: pass.pass }, customer), 'member joined');
      return { memberId: String(joined['memberId']), memberNumber: Number(joined['memberNumber']), pass };
    };
    const first = await join();
    const second = await join();
    t.expect(first.memberNumber >= FIRST_MEMBER_NUMBER).toBe(true);
    t.expect(second.memberNumber).toBe(first.memberNumber + 1);
    for (const { memberId, memberNumber, pass } of [first, second]) {
      const mine = await t.show('membership', {}, pass);
      t.expect(mine.length).toBe(1);
      t.expect(mine[0]).toMatchObject({ memberId, memberNumber, cashbackSen: 0, spendSen: 0, tier: null });
    }
    t.expect(await t.show('members', { memberNumber: second.memberNumber })).toMatchObject([{ memberId: second.memberId, memberNumber: second.memberNumber }]);
    // The backfill numbers only members who joined before numbers: these are refused.
    t.expect(await t.run('number member', { memberId: second.memberId })).toBeRefused('already numbered');
    t.expect(await t.run('number member', { memberId: '01a10000-0000-7000-8000-00000000dead' })).toBeRefused('not a member');
  }),
]);
