import { defineChecks, kindsOf, payloadOf } from '@makan/cli/kit';
import type { z } from 'zod';
import { feature as crm, type AutomaticTerms } from '../domain/index.ts';
import { OFFER_COMBINING } from '../domain/values.ts';

const capture = { kind: 'system', process: 'capture paid orders' } as const;
const lunchPickup: z.input<typeof AutomaticTerms> = {
  conditions: [
    { kind: 'dining modes', modes: ['pickup'] },
    { kind: 'window', window: { weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: { from: '11:00', until: '14:00' } } },
    { kind: 'audience', audience: { kind: 'members' } },
  ],
  reward: { kind: 'group steps', steps: [{ atLeast: 3, reward: { kind: 'percent off', percent: 10, capSen: null } }, { atLeast: 5, reward: { kind: 'percent off', percent: 15, capSen: null } }] },
  limits: { usesPerMember: 1, usesInAll: null, budgetSen: null },
  priority: 10,
  stackable: false,
  validity: { from: '2026-01-01', until: null },
  control: { kind: 'members', percent: 10 },
};
const rm5 = { benefit: { kind: 'amount off', sen: 500 }, window: null, minSpendSen: null, foodOnly: true, validity: { kind: 'days', days: 7 }, startsOn: null, orderTypes: ['dine in'] } as const;
const OUTLET = '0192a1b2-0000-7000-8000-00000000a0c1';

export const automaticOfferChecks = defineChecks(crm, (check) => [
  check('an automatic offer: published and revised with no voucher, kept apart from the voucher catalogue and from campaigns, its uses counted once per bill and per member when payments are captured, the same use told twice once, counted after it is archived', { writes: true }, async (t) => {
    const published = await t.run('publish offer', { name: 'Check members lunch pickup', given: { kind: 'automatically', terms: lunchPickup } });
    t.expect(kindsOf(published)).toEqual(['automatic offer published']);
    const offerId = String(payloadOf(published, 'automatic offer published')['offerId']);
    const revised = await t.run('publish offer', { offerId, name: 'Check members lunch pickup', given: { kind: 'automatically', terms: { ...lunchPickup, priority: 20 } } });
    t.expect(payloadOf(revised, 'automatic offer published')).toMatchObject({ offerId, revision: 2, terms: { priority: 20 } });
    t.expect((await t.show('automatic-offers', { offerId }))[0]).toMatchObject({ offerId, revision: 2, archivedAt: null, terms: { limits: { usesPerMember: 1 }, control: { kind: 'members', percent: 10 } } });
    const [publicRow] = await t.show('automatic-offers-public', { offerId });
    const shown = Object.keys(publicRow?.['terms'] ?? {});
    t.expect(['limits', 'control', 'reward'].map((field) => shown.includes(field))).toEqual([false, false, true]);
    t.expect(await t.show('offers', { offerId })).toEqual([]);
    t.expect(await t.run('publish offer', { offerId, name: 'Check members lunch pickup', terms: rm5 })).toBeRefused('offer given automatically');
    const campaign = { name: 'Check automatic', distribution: { kind: 'by link', source: `check-a${t.freshPhone().slice(-8)}` }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } as const;
    t.expect(await t.run('set campaign', { offerIds: [offerId], campaign })).toBeRefused('offer given automatically');

    const member = '0192a1b2-0000-7000-8000-00000000d0c1';
    const bill = (n: number) => `0192a1b2-0000-7000-8000-${t.freshPhone().slice(-8)}bb0${String(n)}`;
    const used = (billId: string, sen: number, members: { memberId: string; sen: number }[], revision = 2) => t.run('record offer use', { offerId, revision, billId, outletId: OUTLET, sen, members }, capture);
    const first = bill(1);
    t.expect(kindsOf(await used(first, 595, [{ memberId: member, sen: 300 }]))).toEqual(['offer use recorded']);
    t.expect(kindsOf(await used(bill(2), 400, []))).toEqual(['offer use recorded']);
    t.expect(kindsOf(await used(first, 595, [{ memberId: member, sen: 300 }]))).toEqual([]);
    t.expect((await t.show('offer-use', { offerId }))[0]).toMatchObject({ offerId, uses: 2, sen: 995 });
    t.expect(await t.show('offer-use-by-member', { offerId, memberId: member })).toEqual([{ offerId, memberId: member, uses: 1, sen: 300 }]);
    t.expect((await t.show('offer-use-by-bill', { offerId })).map((row) => Number(row['sen'])).sort((a, b) => a - b)).toEqual([400, 595]);
    t.expect(await used(bill(3), 1, [], 3)).toBeRefused('unknown offer');

    t.expect(kindsOf(await t.run('archive offer', { offerId }))).toEqual(['offer archived']);
    t.expect((await t.show('automatic-offers', { offerId }))[0]?.['archivedAt'] !== null).toBe(true);
    t.expect(await t.run('archive offer', { offerId })).toBeRefused('offer archived');
    t.expect(kindsOf(await used(bill(4), 100, [{ memberId: member, sen: 100 }]))).toEqual(['offer use recorded']);
    t.expect((await t.show('offer-use', { offerId }))[0]).toMatchObject({ uses: 3 });
    t.expect((await t.show('offer-use-by-member', { offerId, memberId: member }))[0]).toMatchObject({ uses: 2, sen: 400 });
  }),

  check('the combining rule: the owner sets it for the whole business, the public row follows, and the rule in force is put back', { writes: true }, async (t) => {
    const shown = (await t.show('combining-rule'))[0]?.['rule'];
    const before = OFFER_COMBINING.find((rule) => rule === shown) ?? OFFER_COMBINING[0];
    for (const rule of OFFER_COMBINING) {
      t.expect(kindsOf(await t.run('set combining rule', { rule }))).toEqual(['crm settings changed']);
      t.expect((await t.show('combining-rule'))[0]).toEqual({ rule });
    }
    await t.run('set combining rule', { rule: before });
    t.expect((await t.show('combining-rule'))[0]).toEqual({ rule: before });
  }),
]);
