import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId } from '@makan/contracts';
import { buildCloud, type Cloud } from '../src/main.ts';
import type { PasswordCost } from '../src/auth/staff-accounts.ts';
import { registry } from './fixture-feature.ts';
import { endStaffKind, signedIn, type SignedInAccount } from './testing.ts';

/**
 * A staff member signs in with the right password, and their stored hash is
 * below the cost this cloud hashes at (PASSWORD_COST was raised since it was
 * written): sign-in hashes the password again at this cloud's cost and stores
 * it, so PASSWORD_COST can rise without a reset (OWASP: upgrade the work
 * factor at the next successful sign-in). Same password, so no session ends
 * and no reset is logged. A re-hash never lowers a part of the stored cost.
 * A real cloud's cost and floor are equal today, so the raise is built here
 * at test costs: a store written by a cloud at one cost, then opened by the
 * cloud under test at another, as a deploy that changed the cost would.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** scrypt as the test steers it: a call `hold` names waits until the test runs it, one `fail` names fails; every other one runs. */
const hashing = vi.hoisted(() => ({
  hold: undefined as ((password: string, N: number) => boolean) | undefined,
  fail: undefined as ((password: string, N: number) => boolean) | undefined,
  held: [] as (() => void)[],
}));
const SCRYPT_FAILED = 'scrypt could not allocate its memory';
vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  const scrypt = (password: string, salt: Buffer, keyLength: number, options: { readonly N: number }, callback: (error: Error | null, key: Buffer) => void) => {
    const run = () => {
      crypto.scrypt(password, salt, keyLength, options, callback);
    };
    if (hashing.fail?.(password, options.N) === true)
      setImmediate(() => {
        callback(new Error(SCRYPT_FAILED), Buffer.alloc(0));
      });
    else if (hashing.hold?.(password, options.N) === true) hashing.held.push(run);
    else run();
  };
  return { ...crypto, default: { ...crypto, scrypt }, scrypt };
});

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c5202');
const EMAIL = 'owner@ngj.example';
const OTHER_EMAIL = 'second-owner@ngj.example';
const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a different long password';
const STORED_AT: PasswordCost = { N: 2 ** 10, r: 8, p: 1 };
const RAISED_TO: PasswordCost = { N: 2 ** 11, r: 8, p: 1 };
const identityKeySecret = new TextEncoder().encode('sign-in-rehash-secret');
const clock = () => Instant.parse('2026-12-07T10:00:00.000Z');

let dataDir: string | undefined;
let opened: Cloud | undefined;
afterEach(async () => {
  hashing.hold = undefined;
  hashing.fail = undefined;
  for (const run of hashing.held.splice(0)) run();
  vi.restoreAllMocks();
  await opened?.close();
  opened = undefined;
  if (dataDir !== undefined) rmSync(dataDir, { recursive: true, force: true });
  dataDir = undefined;
});

const signIn = async (cloud: Cloud, password: string, email = EMAIL): Promise<Response> => cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'content-type': 'application/json' } });
const stored = async (cloud: Cloud) => {
  const account = await cloud.store.staff.byEmail(EMAIL);
  if (account === null) throw new Error('the store holds no account');
  return { hash: account.passwordHash, cost: account.passwordHash.split('$').slice(1, 4).join('$'), generation: account.generation };
};

/**
 * The owner (and with `second`, another owner the first added), added and
 * signed in on a first device by a cloud at `storedAt`, then the cloud under
 * test over the same store at `cloudAt`.
 */
async function raised(options: { readonly storedAt?: PasswordCost; readonly cloudAt?: PasswordCost; readonly second?: boolean } = {}): Promise<{ readonly cloud: Cloud; readonly firstDevice: SignedInAccount; readonly before: Awaited<ReturnType<typeof stored>> }> {
  const dir = (dataDir = mkdtempSync(join(tmpdir(), 'makan-rehash-')));
  const writer = await buildCloud({ registry, identityKeySecret, dataDir: dir, clock, passwordCost: options.storedAt ?? STORED_AT });
  let firstDevice: SignedInAccount;
  try {
    firstDevice = await signedIn(writer, { email: EMAIL, password: PASSWORD, groupId, role: 'owner' });
    if (options.second === true) {
      const added = await writer.staff.add({ email: OTHER_EMAIL, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: firstDevice.actor });
      if (added.outcome !== 'added') throw new Error(`the second owner was answered ${JSON.stringify(added)}`);
    }
  } finally {
    await writer.close();
  }
  const cloud = (opened = await buildCloud({ registry, identityKeySecret, dataDir: dir, clock, passwordCost: options.cloudAt ?? RAISED_TO }));
  return { cloud, firstDevice, before: await stored(cloud) };
}

/** What process.stderr received while `run` ran; with `throwOn`, a write holding it throws instead. */
async function stderrOf<T>(run: () => Promise<T>, throwOn?: string): Promise<{ readonly result: T; readonly written: string }> {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    if (throwOn !== undefined && String(chunk).includes(throwOn)) throw new Error('stderr is closed');
    lines.push(String(chunk));
    return true;
  });
  try {
    return { result: await run(), written: lines.join('') };
  } finally {
    spy.mockRestore();
  }
}

describe('a sign-in whose stored hash is below the cost this cloud hashes at', () => {
  it('stores the password hashed at this cloud\'s cost, at the same credential generation', async () => {
    const { cloud, before } = await raised();
    expect(before).toMatchObject({ cost: '1024$8$1', generation: 0 });

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect(await stored(cloud)).toMatchObject({ cost: '2048$8$1', generation: 0 });
    expect((await signIn(cloud, PASSWORD)).status).toBe(200);
  });

  it('sessions stay open after a re-hash: the first device, signed in before, is still signed in', async () => {
    const { cloud, firstDevice } = await raised();

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect((await stored(cloud)).cost).toBe('2048$8$1');
    expect((await cloud.app.request('/api/auth/session', { headers: firstDevice.headers })).status).toBe(200);
  });

  it('a second sign-in does not hash twice: the stored string stays as the first wrote it', async () => {
    const { cloud } = await raised();
    expect((await signIn(cloud, PASSWORD)).status).toBe(200);
    const first = await stored(cloud);
    expect(first.cost).toBe('2048$8$1');

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect(await stored(cloud)).toEqual(first);
  });

  it('a wrong password leaves the stored string byte for byte', async () => {
    const { cloud, before } = await raised();

    expect((await signIn(cloud, NEW_PASSWORD)).status).toBe(401);

    expect(await stored(cloud)).toEqual(before);
  });

  it('a reset in between wins: a reset that lands while the re-hash is hashed keeps its own hash, and the new password signs in', async () => {
    const { cloud, firstDevice } = await raised();
    hashing.hold = (password, N) => password === PASSWORD && N === RAISED_TO.N;
    const signingIn = signIn(cloud, PASSWORD);
    await expect.poll(() => hashing.held.length).toBe(1);
    hashing.hold = undefined;

    const reset = await cloud.staff.setPassword({ email: EMAIL, password: NEW_PASSWORD, groupId, by: firstDevice.actor });
    expect(reset.outcome).toBe('password set');
    const afterReset = await stored(cloud);
    for (const run of hashing.held.splice(0)) run();

    expect((await signingIn).status).toBe(200);
    expect(await stored(cloud)).toEqual(afterReset);
    expect(afterReset.generation).toBe(1);
    expect((await signIn(cloud, NEW_PASSWORD)).status).toBe(200);
    expect((await signIn(cloud, PASSWORD)).status).toBe(401);
  });

  it('a store error in the re-hash still signs the person in, and is reported with its cause, without the password or the hash', async () => {
    const { cloud, before } = await raised();
    let to = '';
    vi.spyOn(cloud.store.staff, 'rehash').mockImplementationOnce((change) => {
      to = change.to;
      return Promise.reject(new Error(`connection lost: update ${change.from} -> ${change.to} for password ${PASSWORD}`));
    });

    const { result, written } = await stderrOf(async () => signIn(cloud, PASSWORD));

    expect(result.status).toBe(200);
    expect(await stored(cloud)).toEqual(before);
    expect(to).toMatch(/^scrypt\$/);
    expect(written).toContain('re-hash failed: connection lost: update [hash] -> [hash] for password [password]');
    expect(written).not.toContain(PASSWORD);
    for (const part of [before.hash.split('$')[4], before.hash.split('$')[5], to.split('$')[4], to.split('$')[5]]) expect(written).not.toContain(part);
  });

  it('a re-hash whose hashing fails still signs the person in, leaves the stored string, and reports the cause', async () => {
    const { cloud, before } = await raised();
    hashing.fail = (password, N) => password === PASSWORD && N === RAISED_TO.N;

    const { result, written } = await stderrOf(async () => signIn(cloud, PASSWORD));

    expect(result.status).toBe(200);
    expect(await stored(cloud)).toEqual(before);
    expect(written).toContain(`re-hash failed: ${SCRYPT_FAILED}`);
    expect(written).not.toContain(PASSWORD);
  });

  it('a failed re-hash whose report cannot be written still signs the person in', async () => {
    const { cloud, before } = await raised();
    hashing.fail = (password, N) => password === PASSWORD && N === RAISED_TO.N;

    const { result } = await stderrOf(async () => (await signIn(cloud, PASSWORD)).status, 're-hash failed');

    expect(result).toBe(200);
    expect(await stored(cloud)).toEqual(before);
  });

  it('a full hashing queue skips the re-hash and still signs the person in; the next sign-in re-hashes', async () => {
    const { cloud, before } = await raised();
    // The owner's sign-in waits at its session, past the password check, while sign-ins of unknown emails fill the hashing queue.
    let letSessionOpen = (): void => undefined;
    const sessionGate = new Promise<void>((resolve) => {
      letSessionOpen = resolve;
    });
    const openSession = cloud.store.staff.openSession.bind(cloud.store.staff);
    const opening = vi.spyOn(cloud.store.staff, 'openSession').mockImplementation(async (session) => {
      await sessionGate;
      return openSession(session);
    });
    let answered: number | undefined;
    const owner = signIn(cloud, PASSWORD).then((response) => (answered = response.status));
    await expect.poll(() => opening.mock.calls.length).toBe(1);

    hashing.hold = (password) => password.startsWith('filler');
    const fillers: Promise<Response>[] = [];
    const filler = () => {
      const response = signIn(cloud, `filler ${String(fillers.length)}`, `filler-${String(fillers.length)}@ngj.example`);
      fillers.push(response);
      return response;
    };
    const quickly = (response: Promise<Response>) => Promise.race([response.then(({ status }) => status), new Promise<'waiting'>((resolve) => {
        setTimeout(() => {
          resolve('waiting');
        }, 100);
      }),
    ]);
    await expect.poll(async () => quickly(filler()), { timeout: 10_000 }).toBe(429);

    letSessionOpen();
    await expect.poll(() => answered, { timeout: 3_000 }).toBe(200);
    expect(await stored(cloud)).toEqual(before);

    hashing.hold = undefined;
    for (const run of hashing.held.splice(0)) run();
    await Promise.all([owner, ...fillers]);
    expect((await signIn(cloud, PASSWORD)).status).toBe(200);
    expect(await stored(cloud)).toMatchObject({ cost: '2048$8$1', generation: 0 });
  });
});

describe('a sign-in that leaves the stored hash alone: a re-hash never lowers a part of its cost, and only a signed-in account re-hashes', () => {
  it('a hash above this cloud\'s cost is left byte for byte', async () => {
    const { cloud, before } = await raised({ storedAt: RAISED_TO, cloudAt: STORED_AT });

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect(await stored(cloud)).toEqual(before);
  });

  it('a hash at a higher N and a lower r than this cloud\'s is left byte for byte', async () => {
    const { cloud, before } = await raised({ storedAt: { N: 2 ** 11, r: 8, p: 1 }, cloudAt: { N: 2 ** 10, r: 16, p: 1 } });

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect(await stored(cloud)).toEqual(before);
  });

  it('a hash at a lower N than this cloud\'s, with this cloud lower in p, is left byte for byte', async () => {
    const { cloud, before } = await raised({ storedAt: { N: 2 ** 10, r: 8, p: 2 }, cloudAt: { N: 2 ** 11, r: 8, p: 1 } });

    expect((await signIn(cloud, PASSWORD)).status).toBe(200);

    expect(await stored(cloud)).toEqual(before);
  });

  // The store reads an ended account as no account (byEmail), so its row cannot be read back here; the store's own refusal is the contract case 'writes nothing to an ended account'.
  it('an ended account with the right password is not re-hashed', async () => {
    const { cloud, firstDevice } = await raised({ second: true });
    const ended = await cloud.runtime.execute(groupId, firstDevice.actor, { kind: endStaffKind(cloud), body: { staffId: StaffId.parse((await cloud.store.staff.byEmail(OTHER_EMAIL))?.staffId) } });
    expect(ended.outcome).toBe('accepted');
    const rehash = vi.spyOn(cloud.store.staff, 'rehash');

    expect((await signIn(cloud, PASSWORD, OTHER_EMAIL)).status).toBe(401);

    expect(rehash).not.toHaveBeenCalled();
  });

  it('an unknown email, checked against the decoy, re-hashes nothing', async () => {
    const { cloud, before } = await raised();
    const rehash = vi.spyOn(cloud.store.staff, 'rehash');

    expect((await signIn(cloud, PASSWORD, 'nobody@ngj.example')).status).toBe(401);

    expect(rehash).not.toHaveBeenCalled();
    expect(await stored(cloud)).toEqual(before);
  });
});
