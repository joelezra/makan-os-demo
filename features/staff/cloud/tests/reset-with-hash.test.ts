import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId, cliName, type AnyCommandKind } from '@makan/contracts';
import { buildCloud, type Cloud } from '@makan/cloud';
import { signedIn } from '@makan/cloud/testing';
import { AddStaff, ResetStaffPassword } from '../../domain/index.ts';

/**
 * A password reset comes only with its new password's hash (G60): sign-in
 * issues it with the hash, and the runtime writes both in one transaction.
 * A reset from the command route carries none, so the runtime answers an
 * error and logs nothing; a hash sent beside another command, or for another
 * account than the reset's, rolls that command back.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c5101');
const NEWCOMER = StaffId.parse('0192a1b2-0000-7000-8000-0000000c5102');
const OLD_PASSWORD = 'correct horse battery staple';
let cloud: Cloud | undefined;

afterEach(async () => {
  await cloud?.close();
  cloud = undefined;
});

const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });

/** The command's route, `<feature>/<cli name>`, as the command center posts to it. */
const routeOf = (c: Cloud, command: AnyCommandKind) => {
  const found = c.registry.commandKind(command.kind);
  if (found === undefined) throw new Error(`the registry has no command '${command.kind}'`);
  return `${found.feature.name}/${cliName(command.kind)}`;
};

async function boot() {
  const c = (cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode('reset-with-hash-secret'), passwordCost: { N: 2 ** 10, r: 8, p: 1 }, clock: () => Instant.parse('2026-11-12T14:00:00.000Z') }));
  const owner = await signedIn(c, { email: 'owner@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner' });
  const staff = await signedIn(c, { email: 'staff@ngj.example', password: OLD_PASSWORD, groupId, role: 'owner', by: owner.actor });
  const state = async () => ({
    ownerSession: (await c.app.request('/api/auth/session', { headers: owner.headers })).status,
    staffSession: (await c.app.request('/api/auth/session', { headers: staff.headers })).status,
    staffOldPassword: (await c.app.request('/api/auth/sign-in', json({ email: 'staff@ngj.example', password: OLD_PASSWORD }))).status,
    newcomer: await c.runtime.staffAccess(groupId, NEWCOMER),
  });
  return { c, owner, staff, state };
}

describe('a password reset comes only with its hash', () => {
  it('the command route cannot log a reset without a hash: it answers an error and logs nothing, so the old password and its session live on', async () => {
    const { c, owner, staff, state } = await boot();

    const reset = await c.app.request(`/api/g/${groupId}/${routeOf(c, ResetStaffPassword)}`, json({ staffId: staff.staffId }, owner.headers));
    expect({ reset: reset.status, ...(await state()) }).toEqual({ reset: 500, ownerSession: 200, staffSession: 200, staffOldPassword: 200, newcomer: null });
  });

  it('a hash sent with another command, or for another account than the reset, rolls the command back', async () => {
    const { c, owner, staff, state } = await boot();
    const credentials = { staffId: staff.staffId, passwordHash: 'scrypt$1024$8$1$not-a-real-salt$not-a-real-hash' };

    await expect(c.runtime.execute(groupId, owner.actor, { kind: AddStaff.kind, body: { staffId: NEWCOMER, role: 'owner' }, credentials })).rejects.toThrow();
    await expect(c.runtime.execute(groupId, owner.actor, { kind: ResetStaffPassword.kind, body: { staffId: owner.staffId }, credentials })).rejects.toThrow();
    expect(await state()).toEqual({ ownerSession: 200, staffSession: 200, staffOldPassword: 200, newcomer: null });
  });
});
