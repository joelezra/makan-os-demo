import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import { BrandSet, OutletSet, SetBrand, SetOutlet, feature as organisation } from '../../organisation/domain/index.ts';
import { anUnattendedStation } from '../../organisation/checks/index.ts';
import { feature as crm } from '../domain/index.ts';
import { freshTierId, underProgramme, type RulesSent, type TierSent } from './programme.ts';
import { challengeOf, codeFor, profile, settingsInForce } from './sign-up.check.ts';

const customer = { kind: 'customer' } as const;

/**
 * A kiosk bill's rewards, collected after payment (journey crm.cashback-claim).
 * The codes are the check's own, minted by the target and read from the
 * answer that made them, so it mints only bills of its own. It publishes its
 * own rates for its length, and puts the ones before back.
 */
export const cashbackChecks = defineChecks(crm, (check) => [
  check("a kiosk bill offers every tier's cashback behind one code, frozen at its programme's version; a member collects their tier's once and its spend can reach a higher tier, a test outlet's bill adds none, and staff, a guest or a cashier station cannot send either command", { writes: true }, async (t) => {
    const tag = t.freshPhone().replace(/\D/g, '').slice(-8);
    const live = `check-cashback-0000000000000-${tag}-1`;
    const test = `check-cashback-0000000000000-${tag}-2`;
    await anUnattendedStation(t.alongside(organisation), live);
    const brandId = String(payloadOf(await t.alongside(organisation).run(SetBrand.kind, { name: 'Check brand' }), BrandSet.kind)['brandId']);
    const testOutlet = String(payloadOf(await t.alongside(organisation).run(SetOutlet.kind, { brandId, name: 'Check test outlet', reportingHour: 4, trading: 'test' }), OutletSet.kind)['outletId']);
    await anUnattendedStation(t.alongside(organisation), test, testOutlet);
    const bill = (n: number) => `01a20000-0000-7000-8000-${tag.padStart(11, '0')}${String(n)}`;
    const offer = (n: number, paidSen: number, station: string) => t.run('offer bill rewards', { billId: bill(n), receiptNumber: `U1-20261129-000${String(n)}`, paidSen }, { station, actor: customer });
    const codeOf = (answer: Awaited<ReturnType<typeof offer>>) => (answer.outcome === 'accepted' ? answer.minted?.[0] : undefined) ?? '';
    const collect = (code: string, pass: string) => t.run('collect bill rewards', { code } as never, { pass });
    const added = freshTierId(t);
    const rulesOf = (base: TierSent): RulesSent => ({
      rounding: 'up',
      collectHours: 24,
      capPerBillSen: null,
      tiers: [{ ...base, gives: [{ kind: 'cashback', rateBp: 50 }] }, { tierId: added, name: { en: 'Check tier' }, fromSpendSen: 1500, gives: [{ kind: 'cashback', rateBp: 150 }] }],
    });

    await underProgramme(t, rulesOf, async (revision) => {
      const paid = await offer(1, 1540, live);
      t.expect(payloadOf(paid, 'bill rewards offered')).toMatchObject({ billId: bill(1), paidSen: 1540, revision, rounding: 'up', promisedSen: 8, amounts: [{ rateBp: 50, cashbackSen: 8 }, { tierId: added, rateBp: 150, cashbackSen: 24 }], test: false });
      const code = codeOf(paid);
      t.expect(/^[0-9A-HJKMNP-TV-Z]{10}$/.test(code)).toBe(true);
      t.expect(await offer(1, 1540, live)).toBeRefused('already offered');
      t.expect(await offer(2, 0, live)).toBeRefused('nothing to earn');
      t.expect((await t.run('offer bill rewards', { billId: bill(3), receiptNumber: 'U1-20261129-0003', paidSen: 1540 })).outcome).toBe('not allowed');

      const { noticeVersion } = await settingsInForce(t);
      const join = async (pass: string) => {
        const phone = t.freshPhone();
        const challengeId = challengeOf(await t.run('start sign-up', { phone, source: 'kiosk-cashback' }, customer));
        const joined = await t.run('join', { ...profile, challengeId, code: (await codeFor(t, phone)).code, consent: { noticeVersion, channels: { whatsapp: false, sms: true } }, pass }, customer);
        return String(payloadOf(joined, 'member joined')['memberId']);
      };
      const aina = `pass-cashback-a-${tag}-0000000000000000000`;
      const ben = `pass-cashback-b-${tag}-0000000000000000000`;
      const ainaId = await join(aina);
      await join(ben);
      const collected = await collect(code, aina);
      t.expect(kindsOf(collected)).toEqual(['bill rewards collected', 'cashback earned', 'member tier changed']);
      t.expect(payloadOf(collected, 'cashback earned')).toMatchObject({ billId: bill(1), memberId: ainaId, cashbackSen: 8, rateBp: 50, rounding: 'up', revision });
      t.expect(payloadOf(collected, 'member tier changed')).toMatchObject({ memberId: ainaId, to: added, reason: 'reached' });
      t.expect(kindsOf(await collect(code, aina))).toEqual([]);
      t.expect(await collect(code, ben)).toBeRefused('already collected');
      t.expect((await t.show('membership', {}, { pass: aina }))[0]).toMatchObject({ cashbackSen: 8, spendSen: 1540, tier: { tierId: added, revision } });
      t.expect((await t.show('bill-reward-offers', { billId: bill(1) }))[0]).toMatchObject({ collected: { memberId: ainaId, cashbackSen: 8 } });
      t.expect(payloadOf(await collect(codeOf(await offer(5, 4000, live)), aina), 'cashback earned')).toMatchObject({ tierId: added, cashbackSen: 60 });
      t.expect(await collect('ZZZZZZZZZZ', ben)).toBeRefused('unknown reward code');
      t.expect((await t.run('collect bill rewards', { code } as never, customer)).outcome).toBe('not allowed');

      const atTest = await offer(4, 2000, test);
      t.expect(payloadOf(atTest, 'bill rewards offered')).toMatchObject({ test: true });
      t.expect(kindsOf(await collect(codeOf(atTest), ben))).toEqual(['bill rewards collected']);
      t.expect((await t.show('membership', {}, { pass: ben }))[0]).toMatchObject({ cashbackSen: 0, spendSen: 0 });
    });
  }),
]);
