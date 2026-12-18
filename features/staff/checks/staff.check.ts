import { defineChecks, kindsOf } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nobody = '0192a1b2-0000-7000-8000-0000000000bb';
const nowhere = '0192a1b2-0000-7000-8000-00000000dead';

/**
 * They run on any target and touch no real account: every command names an
 * account the group never added, or an outlet it does not have, so the
 * decider refuses each; the staff list shows.
 */
export const staffChecks = defineChecks(feature, (check) => [
  check("a command about an account the group never added, or an outlet it does not have, is refused, and the staff list shows", { writes: true }, async (t) => {
    t.expect(await t.run('add staff', { staffId: nobody, role: 'outlet-manager', outletIds: [nowhere] })).toBeRefused('unknown outlet');
    t.expect(await t.run('set staff role', { staffId: nobody, role: 'owner' })).toBeRefused('unknown account');
    t.expect(await t.run('set staff outlets', { staffId: nobody, outletIds: [nowhere] })).toBeRefused('unknown account');
    t.expect(await t.run('set staff stock locations', { staffId: nobody, stockLocationIds: [nowhere] })).toBeRefused('unknown account');
    t.expect(await t.run('reset staff password', { staffId: nobody })).toBeRefused('unknown account');
    t.expect(await t.run('end staff', { staffId: nobody })).toBeRefused('unknown account');
    t.expect(Array.isArray(await t.show('staff-list', {}))).toBe(true);
  }),
  check("our ops add a group's first owner only while it has none, and the migration carries an account from before staff roles over once; staff never issue either", { writes: true }, async (t) => {
    const ops = { kind: 'system', process: 'ops' } as const;
    const migration = { kind: 'system', process: 'migration' } as const;
    // A new account each run: the carry-over adds it, so a fixed id would be taken on a reused target.
    const carried = crypto.randomUUID();
    const owners = await t.show('staff-owners', {});
    t.expect(owners.length).toBe(1);
    t.expect(await t.run('add first owner', { staffId: nobody })).toMatchObject({ outcome: 'not allowed' });
    t.expect(await t.run('add first owner', { staffId: nobody }, ops)).toBeRefused('group has an owner');
    t.expect(await t.run('carry staff over', { staffId: carried, roleBefore: 'cashier' })).toMatchObject({ outcome: 'not allowed' });
    t.expect(kindsOf(await t.run('carry staff over', { staffId: carried, roleBefore: 'cashier' }, migration))).toEqual(['staff added', 'staff ended']);
    t.expect(await t.run('carry staff over', { staffId: carried, roleBefore: 'manager' }, migration)).toBeRefused('account exists');
    t.expect(await t.show('staff-owners', {})).toEqual(owners);
  }),
]);

