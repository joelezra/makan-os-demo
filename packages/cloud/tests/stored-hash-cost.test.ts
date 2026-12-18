import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, StaffId, type Actor, type Environment } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { buildCloud, type Cloud } from '../src/main.ts';
import { hashPassword, type PasswordCost } from '../src/auth/staff-accounts.ts';
import { registry } from './fixture-feature.ts';

/**
 * A stored password hash names its own scrypt cost. A staging or production
 * cloud hashes at full cost and refuses to hash at less (passwordCostOf), so
 * a hash in its store below the least any real cloud has written was put
 * there by something else: a test cloud pointed at the wrong database, a
 * hand-made row. It signs no one in there (the staff member sees a wrong
 * password) and is reported, without the password or the hash. A local or
 * test cloud, whose own cost is cheap, still verifies it. The store is shared
 * the way a real one would be: written by a test cloud, then opened by the
 * cloud under test. Only the cases where the environment is under test open a
 * full-cost cloud; the rest run on a cheap test cloud.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-0000000c5201');
const TOKEN = 'dev-token-0123456789abcdef';
const EMAIL = 'cashier@ngj.example';
const PASSWORD = 'correct horse battery staple';
const CHEAP = { N: 2 ** 10, r: 8, p: 1 };
const owner: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const identityKeySecret = new TextEncoder().encode('stored-hash-cost-secret');
const clock = () => Instant.parse('2026-12-07T10:00:00.000Z');

let dataDir: string | undefined;
let opened: Cloud | undefined;
afterEach(async () => {
  await opened?.close();
  opened = undefined;
  if (dataDir !== undefined) rmSync(dataDir, { recursive: true, force: true });
  dataDir = undefined;
});

const signIn = (cloud: Cloud, password: string, email = EMAIL) => cloud.app.request('/api/auth/sign-in', { method: 'POST', body: JSON.stringify({ email, password }), headers: { 'content-type': 'application/json' } });
/** The answer's status and body: JSON when it is, else its text (a crash's 500 is plain text). */
const answerOf = async (response: Response) => {
  const text = await response.text();
  return { status: response.status, body: response.headers.get('content-type')?.startsWith('application/json') === true ? (JSON.parse(text) as unknown) : text };
};

/** An account in a store: its staff id and the hash stored for it. */
interface Stored {
  readonly staffId: string;
  readonly stored: string;
}

/**
 * A new store at `dir` holding one staff account per email, each with its
 * password hashed by a test cloud at CHEAP, or with the stored string given
 * for it.
 */
async function storeWith(dir: string, accounts: Readonly<Record<string, string | undefined>>): Promise<Readonly<Record<string, Stored>>> {
  const writer = await buildCloud({ registry, identityKeySecret, dataDir: dir, clock, staffDevToken: { token: TOKEN, staffId: FIXTURE_OWNER, groupId }, passwordCost: CHEAP });
  try {
    const held: Record<string, Stored> = {};
    for (const [email, passwordHash] of Object.entries(accounts)) {
      const added = await writer.staff.add({ email, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: owner });
      if (added.outcome !== 'added') throw new Error(`the account was answered ${JSON.stringify(added)}`);
      if (passwordHash !== undefined) {
        const reset = writer.registry.staffAccounts()?.commands.resetPassword;
        if (reset === undefined) throw new Error('the fixture registry has no reset command');
        const outcome = await writer.runtime.execute(groupId, owner, { kind: reset.kind, body: { staffId: added.staffId }, credentials: { staffId: added.staffId, passwordHash } });
        if (outcome.outcome !== 'accepted') throw new Error(`the reset was answered ${JSON.stringify(outcome)}`);
      }
      const stored = (await writer.store.staff.byEmail(email))?.passwordHash;
      if (stored === undefined) throw new Error('the account has no stored hash');
      held[email] = { staffId: added.staffId, stored };
    }
    return held;
  } finally {
    await writer.close();
  }
}

/** A store, removed after the test, holding the one account EMAIL with the hash `passwordHash` (CHEAP when undefined). */
async function storeWithAccount(passwordHash?: string): Promise<Stored & { readonly dir: string }> {
  const dir = (dataDir = mkdtempSync(join(tmpdir(), 'makan-hash-cost-')));
  const account = (await storeWith(dir, { [EMAIL]: passwordHash }))[EMAIL];
  if (account === undefined) throw new Error('the store holds no account');
  return { dir, ...account };
}

/** The cloud under test, over the store at `dir`; it hashes at PASSWORD_COST unless `passwordCost` names another. */
const open = async (dir: string, environment: Environment, passwordCost?: PasswordCost) => (opened = await buildCloud({ registry, identityKeySecret, dataDir: dir, clock, environment, ...(passwordCost !== undefined && { passwordCost }) }));

/** What process.stderr received while `run` ran. */
async function stderrOf<T>(run: () => Promise<T>): Promise<{ readonly result: T; readonly written: string }> {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  });
  try {
    return { result: await run(), written: lines.join('') };
  } finally {
    spy.mockRestore();
  }
}

const WRONG = { status: 401, body: { refused: 'wrong email or password' } };

describe('a stored hash below the least a real cloud has written', () => {
  for (const environment of ['staging', 'production'] as const) {
    it(`signs no one in on a ${environment} cloud: the right password gets a wrong password's answer, and the line names the account and the costs, never the password or the hash, and the hash is never re-hashed`, async () => {
      const { dir, staffId, stored } = await storeWithAccount();
      const cloud = await open(dir, environment);

      const { result, written } = await stderrOf(async () => answerOf(await signIn(cloud, PASSWORD)));

      expect(result).toEqual(WRONG);
      expect(written).toContain(staffId);
      expect(written).toContain('N=1024 r=8 p=1');
      expect(written).toContain('N=131072 r=8 p=1');
      expect(written).not.toContain(PASSWORD);
      expect(written).not.toContain(stored.split('$')[4]);
      expect(written).not.toContain(stored.split('$')[5]);
      expect((await cloud.store.staff.byEmail(EMAIL))?.passwordHash).toBe(stored);
    });
  }

  // Higher N, lower r: below on r alone, so a floor that compared N alone would let it sign in.
  it('signs no one in on a production cloud when one part of the cost is below and another above: N=2^18 r=2 p=1', async () => {
    const { dir } = await storeWithAccount(await hashPassword(PASSWORD, { N: 2 ** 18, r: 2, p: 1 }));
    const cloud = await open(dir, 'production');

    const { result, written } = await stderrOf(async () => answerOf(await signIn(cloud, PASSWORD)));

    expect(result).toEqual(WRONG);
    expect(written).toContain('N=262144 r=2 p=1');
  });

  for (const environment of ['local', 'test'] as const) {
    it(`still signs in on a ${environment} cloud, whose own cost may be as cheap`, async () => {
      const { dir } = await storeWithAccount();
      const cloud = await open(dir, environment);

      expect((await signIn(cloud, PASSWORD)).status).toBe(200);
    });
  }
});

/**
 * The lowest cost any real cloud has written: N=2^17 r=8 p=1 since the first
 * scrypt commit (0684b930), PASSWORD_COST ever since. A floor above it would
 * refuse every account hashed at it, owners included; it rises only after
 * sign-in re-hashes at the current cost and every stored hash is at the new one.
 */
const LOWEST_COST_A_REAL_CLOUD_HAS_WRITTEN: PasswordCost = { N: 2 ** 17, r: 8, p: 1 };
/**
 * A raise above it, fixed rather than derived from PASSWORD_COST (derived, it
 * would overshoot MAX_MEM the day PASSWORD_COST is raised). Today it shows the
 * floor is not the hashing cost. Once PASSWORD_COST is raised above it,
 * passwordCostOf refuses it at boot, and the case at PASSWORD_COST below
 * carries the lockout guard.
 */
const RAISED: PasswordCost = { N: 2 ** 17, r: 8, p: 2 };

describe('raising the cost a production cloud hashes at', () => {
  // The lockout guard for any raise of PASSWORD_COST (N, r or p); today it runs at the lowest cost itself.
  it('still signs in, at PASSWORD_COST, an account hashed at the lowest cost a real cloud has written', async () => {
    const { dir } = await storeWithAccount(await hashPassword(PASSWORD, LOWEST_COST_A_REAL_CLOUD_HAS_WRITTEN));
    const cloud = await open(dir, 'production');

    const { result } = await stderrOf(async () => answerOf(await signIn(cloud, PASSWORD)));

    expect(result.status).toBe(200);
  });

  it('still signs in an account hashed at the lowest cost a real cloud has written, and signs in one added after the raise', async () => {
    const { dir, staffId } = await storeWithAccount(await hashPassword(PASSWORD, LOWEST_COST_A_REAL_CLOUD_HAS_WRITTEN));
    const cloud = await open(dir, 'production', RAISED);
    const later = 'added-later@ngj.example';
    const added = await cloud.staff.add({ email: later, password: PASSWORD, groupId, role: 'owner', outletIds: [], by: { kind: 'staff', staffId: StaffId.parse(staffId), role: 'owner' } });

    const { result } = await stderrOf(async () => ({ before: await answerOf(await signIn(cloud, PASSWORD)), after: await answerOf(await signIn(cloud, PASSWORD, later)) }));

    expect(added.outcome).toBe('added');
    expect(result.before.status).toBe(200);
    expect(result.after.status).toBe(200);
  });

  // 128 N r p bytes of work: 512 MiB at p=4, past the 256 MiB one scrypt may fill, so no sign-in could read its hashes back.
  it('refuses to build a cloud whose cost no sign-in could read back: N=2^17 r=8 p=4', async () => {
    const dir = (dataDir = mkdtempSync(join(tmpdir(), 'makan-hash-cost-')));

    await expect(open(dir, 'production', { N: 2 ** 17, r: 8, p: 4 })).rejects.toThrow('staff passwords cannot be hashed at N=131072 r=8 p=4');
  });
});

/** A salt and a key of the lengths hashPassword writes (16 and 32 bytes), so the cost or the length named is the only thing wrong. */
const SALT = Buffer.alloc(16, 1).toString('base64url');
const KEY = Buffer.alloc(32, 2).toString('base64url');

/**
 * `scrypt$N$r$p$salt$key` spelled as given, the key a real scrypt of PASSWORD
 * at CHEAP over a salt of `saltBytes`, so a reader that let the spelling
 * through would sign the staff member in.
 */
function spelled({ n = '1024', r = '8', p = '1', saltBytes = 16, keyBytes = 32, after = '' } = {}): string {
  const salt = randomBytes(saltBytes);
  return `scrypt$${n}$${r}$${p}$${salt.toString('base64url')}$${scryptSync(PASSWORD, salt, keyBytes, CHEAP).toString('base64url')}${after}`;
}

describe('a stored hash this code could not have written', () => {
  const unreadable = {
    'an extra part': spelled({ after: '$extra' }),
    'a 15-byte salt': spelled({ saltBytes: 15 }),
    'a 31-byte key': spelled({ keyBytes: 31 }),
    'a cost spelled with a plus': spelled({ n: '+1024' }),
    'a cost spelled with a space': spelled({ n: ' 1024' }),
    'a cost spelled with a leading zero': spelled({ n: '01024' }),
    'an r of 0': `scrypt$1024$0$1$${SALT}$${KEY}`,
    'a p of 0': `scrypt$1024$8$0$${SALT}$${KEY}`,
    'a cost that is no number': `scrypt$not-a-number$8$1$${SALT}$${KEY}`,
    'an N scrypt refuses': `scrypt$1000$8$1$${SALT}$${KEY}`,
    'an N past the memory cap': `scrypt$${String(2 ** 40)}$8$1$${SALT}$${KEY}`,
    // OpenSSL needs 128 r (N + 2 + p) bytes: each of these is just past the 256 MiB cap.
    'an N one step past the cost a cloud writes': `scrypt$${String(2 ** 18)}$8$1$${SALT}$${KEY}`,
    'an r past the memory cap': `scrypt$${String(2 ** 17)}$16$1$${SALT}$${KEY}`,
    'a p past the memory cap': `scrypt$${String(2 ** 17)}$8$${String(2 ** 20)}$${SALT}$${KEY}`,
    // Under the memory cap, but 1024 whole scrypts at a real cloud's cost: minutes of one hash place.
    'a p that holds a hash place for minutes': `scrypt$${String(2 ** 17)}$8$1024$${SALT}$${KEY}`,
    // OpenSSL refuses an N at or past 2^(16 r).
    'an N too large for its r': `scrypt$${String(2 ** 16)}$1$1$${SALT}$${KEY}`,
    // One base64url letter is no byte: verified as it was, any password matched it.
    'an empty key': `scrypt$1024$8$1$${SALT}$a`,
    'another scheme': 'bcrypt$10$whatever',
  };
  // One account per case in one store, read by one cheap test cloud: the stored string is read the same on every cloud.
  const cases = Object.entries(unreadable).map(([name, passwordHash], at) => ({ name, passwordHash, email: `unreadable-${String(at)}@ngj.example` }));
  let shared: { readonly dir: string; readonly cloud: Cloud; readonly accounts: Readonly<Record<string, Stored>> } | undefined;
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'makan-hash-cost-'));
    const accounts = await storeWith(dir, Object.fromEntries(cases.map(({ email, passwordHash }) => [email, passwordHash])));
    shared = { dir, accounts, cloud: await buildCloud({ registry, identityKeySecret, dataDir: dir, clock, environment: 'test', passwordCost: CHEAP }) };
  });
  afterAll(async () => {
    await shared?.cloud.close();
    if (shared !== undefined) rmSync(shared.dir, { recursive: true, force: true });
  });

  for (const { name, email } of cases) {
    it(`is a failed sign-in, reported, never a crash: ${name}`, async () => {
      if (shared === undefined) throw new Error('the store was not opened');
      const { cloud, accounts } = shared;

      const { result, written } = await stderrOf(async () => answerOf(await signIn(cloud, PASSWORD, email)));

      expect(result).toEqual(WRONG);
      expect(written).toContain(`staff ${String(accounts[email]?.staffId)}'s stored password hash is not one this cloud writes`);
    });
  }
});
