import type { CrewMemberId } from '@makan/contracts';
import { defineChecks } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const noLink = '0192a1b2-0000-7000-8000-00000000c0de';
const hash = 'ab'.repeat(32);
const crew = { kind: 'crew', crewMemberId: '0192a1b2-0000-7000-8000-00000000c1e0' as CrewMemberId } as const;

/**
 * They run on any target, so they touch no real outlet or person: every
 * command is refused for a link, an outlet or a crew member the group does
 * not have, and the lists show. A crew member is never admitted to a
 * manager's command (A1). The recipes prove the journeys on an outlet of
 * their own.
 */
export const crewChecks = defineChecks(feature, (check) => [
  check('crew commands at a link, an outlet or a crew member the group does not have are refused, and the lists show', { writes: true }, async (t) => {
    t.expect(await t.run('add crew sign-up link', { linkId: noLink, outletId: nowhere, tokenHash: hash, pin: '000000', days: 7 })).toMatchObject({ outcome: 'refused', refusal: 'unknown outlet' });
    t.expect(await t.run('end crew sign-up link', { linkId: noLink, outletId: nowhere })).toMatchObject({ outcome: 'refused', refusal: 'unknown sign-up link' });
    t.expect(await t.run('register crew member', { token: 'no-such-link-token-000000000000000000', signUpPin: '000000', phone: '+60123450299', name: 'Nobody', pin: '000000' }, { kind: 'customer' })).toMatchObject({ outcome: 'refused', refusal: 'unknown sign-up link' });
    const unknown = { outcome: 'refused', refusal: 'unknown crew member' };
    t.expect(await t.run('admit crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere })).toMatchObject(unknown);
    t.expect(await t.run('decline crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere })).toMatchObject(unknown);
    t.expect(await t.run('end crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere })).toMatchObject(unknown);
    t.expect(await t.run('unlock crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere })).toMatchObject(unknown);
    t.expect(await t.run('sign in crew member', { phone: '+60123450299', pin: '000000', pass: 'no-such-pass-000000000000000000000000' }, { kind: 'customer' })).toMatchObject({ outcome: 'accepted', events: [] });
    t.expect(Array.isArray(await t.show('crew-sign-up-links'))).toBe(true);
    t.expect(Array.isArray(await t.show('crew-members'))).toBe(true);
    t.expect(Array.isArray(await t.show('crew-colleagues'))).toBe(true);
  }),
  check("a crew member is not allowed a manager's crew commands", { writes: true }, async (t) => {
    t.expect((await t.run('add crew sign-up link', { linkId: noLink, outletId: nowhere, tokenHash: hash, pin: '000000', days: 7 }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('admit crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('end crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere }, crew)).outcome).toBe('not allowed');
    t.expect((await t.run('unlock crew member', { crewMemberId: crew.crewMemberId, outletId: nowhere }, crew)).outcome).toBe('not allowed');
  }),
]);
