import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { z } from 'zod';
import { Instant, OPS_PROCESS, StaffId, staffReadRule, type AccountRole, type AnyProjection, type RateLimit, type Actor, type AnyCommandKind, type GroupId, type OutletId, type StaffAccess, type StockLocationId, type StaffAccountCommands } from '@makan/contracts';
import { limiter } from '../limiter.ts';
import type { CommandRequest, Outcome } from '../runtime/group-runtime.ts';
import type { StaffAccountsAnswerRow, Store } from '../store/store.ts';
import type { SessionStore } from './actor.ts';

/**
 * Staff sign-in for the command center and the CLI: email and password, one
 * group per account (fnb-pos docs/spec/staff-roles.md section 3). The
 * credentials live in `staff_accounts`, a system table and never a feature
 * record; who an account is and what it may reach are the staff list's,
 * changed only by the staff commands. So every change here goes through the
 * runtime: adding an account writes its credentials and issues `add staff`
 * (taken back if refused), a new password issues `reset staff password`, and
 * a group is opened with `add first owner`. Sign-in reads the access the
 * staff list holds, on every session (R11). The browser holds a session
 * token in an httpOnly cookie (http/auth.ts); the database holds only its
 * SHA-256.
 *
 * Passwords: scrypt (node:crypto) at N=2^17, r=8, p=1 with a 16-byte salt,
 * stored as `scrypt$N$r$p$salt$hash` (base64url): each hash names its own
 * cost, so PASSWORD_COST can rise without a migration and older hashes still
 * verify. A staging or production cloud refuses a stored hash below
 * PASSWORD_FLOOR, the least any real cloud has written (`refuseBelow`); the
 * floor cannot rise with the cost until sign-in re-hashes. Sign-in with an
 * unknown email, or with a refused hash, still runs one scrypt, so the answer
 * time does not tell which emails exist.
 *
 * Each hash at PASSWORD_COST takes 128 MiB, so an instance runs HASHES_AT_ONCE of them at once
 * and lets HASHES_WAITING sign-ins wait; one more is answered busy. Sign-in
 * attempts are counted per email and address (ATTEMPTS_FROM_AN_ADDRESS,
 * cleared by signing in) and per email from every address
 * (ATTEMPTS_FOR_AN_ACCOUNT, misses only), which an email and address that
 * signed in within 30 days skip (SIGNED_IN_FROM): one address's misses never
 * hold back another account, nor the same account from another network;
 * guessing one account from many addresses is capped; and guessers who hold
 * an account never keep staff out where they signed in before.
 */
export interface StaffAccounts {
  /** An owner (`by`) adds an account of a role (R9): an owner, or an outlet manager of the outlets named. Every caller names the role (CLD-03). */
  add(input: { readonly email: string; readonly password: string; readonly groupId: GroupId; readonly role: AccountRole; readonly outletIds: readonly OutletId[]; readonly stockLocationIds?: readonly StockLocationId[]; readonly by: Actor }): Promise<AddStaffOutcome>;
  /** Our ops open a group with its first owner, once: refused `group has an owner` after (R13). */
  addFirstOwner(input: { readonly email: string; readonly password: string; readonly groupId: GroupId }): Promise<AddStaffOutcome>;
  /**
   * An owner (`by`) gives an account of `groupId` a new password, at add's
   * rules; every session of the account ends (R11). An email that is not
   * staff of the group, in another group or nowhere, gets the same refusal,
   * after the same one scrypt.
   */
  setPassword(input: { readonly email: string; readonly password: string; readonly groupId: GroupId; readonly by: Actor }): Promise<SetStaffPasswordOutcome>;
  /** A session for the right email and password of an account the staff list holds, or null; held back when the email has run out of attempts, from `address` (the client's, as the rate limits key it) or from every address, or the hashes are busy. The token is shown once; only its hash is kept. */
  signIn(email: string, password: string, address: string): Promise<StaffSession | HeldBack | null>;
  signOut(token: string): Promise<void>;
  /** The staff of a live session, for the session cookie (`authenticate`). */
  readonly sessions: SessionStore;
  /** Who a live session is and what it reaches now, for the command center's "signed in as". */
  whoIs(token: string): Promise<SignedInStaff | null>;
  /** Every account of `groupId`, ended ones too, for staff (`by`) of that group who list the staff list in full: an owner and an operations manager. Each email comes revealed from the store, the exit, for that one answer. */
  list(input: { readonly groupId: GroupId; readonly by: Actor }): Promise<ListStaffOutcome>;
}

type ListStaffOutcome = { readonly outcome: 'listed'; readonly accounts: readonly StaffAccountsAnswerRow[] } | { readonly outcome: 'not allowed'; readonly actorKind: string };

type NotAccepted = Exclude<Outcome, { readonly outcome: 'accepted' }>;

export type AddStaffOutcome =
  | { readonly outcome: 'added'; readonly staffId: StaffId; readonly email: string; readonly groupId: GroupId; readonly role: AccountRole; readonly outletIds: readonly OutletId[] }
  | { readonly outcome: 'refused'; readonly refusal: 'email taken' }
  | NotAccepted;

export type SetStaffPasswordOutcome =
  | { readonly outcome: 'password set'; readonly staffId: StaffId; readonly email: string; readonly groupId: GroupId }
  | { readonly outcome: 'refused'; readonly refusal: 'no such staff account in this group' }
  | NotAccepted;

export interface SignedInStaff {
  readonly staffId: StaffId;
  readonly email: string;
  readonly groupId: GroupId;
  readonly access: StaffAccess;
}

interface StaffSession extends SignedInStaff {
  readonly token: string;
  readonly expiresAt: Instant;
}

/** A sign-in not tried: the email's attempts are spent for its window, or every hash place is taken (Retry-After 1). */
interface HeldBack {
  readonly outcome: 'rate limited';
  readonly retryAfterSeconds: number;
}

/**
 * Scrypts one instance runs at once: 2 x 128 MiB in a 1 GiB instance, and
 * two of libuv's four threads stay free for DNS, files and zlib. 16 more
 * sign-ins wait (about 4 s if a hash takes 0.5 s); past that one is answered
 * busy. A whole outlet's staff signing in at the start of a shift is far fewer.
 */
const HASHES_AT_ONCE = 2;
const HASHES_WAITING = 16;
/**
 * Sign-in attempts in 15 minutes, in the rate-limit store's windows
 * (`rate_limit_windows`, each key kept only as its HMAC). From one address,
 * 10 per email, cleared by signing in there: more than anyone mistypes.
 * From every address it has not signed in from, 50 misses per email, never
 * cleared (a sign-in with the right password gives its try back): an address
 * counts here only while it has tries left, so it takes five addresses to
 * hold an account from new addresses, and a guesser spread over many gets
 * 200 an hour.
 */
const ATTEMPTS_FROM_AN_ADDRESS: RateLimit = { max: 10, windowMs: 15 * 60_000 };
const ATTEMPTS_FOR_AN_ACCOUNT: RateLimit = { max: 50, windowMs: 15 * 60_000 };
const FROM_AN_ADDRESS = 'auth/sign-in attempts';
const FOR_AN_ACCOUNT = 'auth/sign-in attempts of an account';
/**
 * An email and address that signed in within 30 days (each sign-in there
 * starts its 30 days again). Its tries skip the count from every address and keep only their own 10, so
 * guessers elsewhere never keep staff out where they signed in before.
 */
const SIGNED_IN_FROM = 'auth/sign-in known address';
const KNOWN_FOR: RateLimit = { max: Number.MAX_SAFE_INTEGER, windowMs: 30 * 24 * 3_600_000 };

/** A session lasts one working day; then the command center asks for the password again. */
export const STAFF_SESSION_HOURS = 12;

/** Every environment but `local` (12 characters). */
const MIN_PASSWORD_LENGTH = 12;
/** MAKAN_ENV=local only, so `pnpm dev` can seed its demo login `makan-demo` (e2e/dev.ts). */
export const LOCAL_MIN_PASSWORD_LENGTH = 8;

function staffAccountInput(minPasswordLength: number) {
  return z.object({
    email: z.string().trim().toLowerCase().pipe(z.email({ error: 'an email address' })),
    password: z.string().min(minPasswordLength, `at least ${String(minPasswordLength)} characters`).max(256, 'at most 256 characters'),
  });
}

/** scrypt's cost: N (CPU and memory), r (block size), p (parallelism). */
export interface PasswordCost {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

/**
 * The cost every real cloud hashes at. Only a test server passes a cheaper one, by name (CloudConfig.passwordCost).
 * A raise past twice today's work, or N to 2^18, needs MAX_MEM raised with it, or every cloud refuses to boot (staffAccounts' readableCost check).
 */
export const PASSWORD_COST: PasswordCost = { N: 2 ** 17, r: 8, p: 1 };
/**
 * The least cost a staging or production cloud verifies a stored hash at:
 * the lowest any real cloud has written (N=2^17 r=8 p=1 since the first
 * scrypt commit, 0684b930). It is its own constant so raising PASSWORD_COST
 * locks no one out. It rises only after sign-in re-hashes at the current cost
 * has shipped and every stored hash is at the new floor; before that, every
 * account still at the old cost could never sign in again, owners included.
 */
export const PASSWORD_FLOOR: PasswordCost = { N: 2 ** 17, r: 8, p: 1 };
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
/**
 * scrypt needs 128 * r * (N + 2 + p) bytes (OpenSSL's count); Node's default cap (32 MiB) is below that at N=2^17.
 * It also caps a hash's work (128 N r p) at twice PASSWORD_COST's today: raise it with any PASSWORD_COST past that, or no cloud boots.
 */
const MAX_MEM = 256 * 1024 * 1024;

function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password.normalize('NFKC'), salt, keyLength, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function newHash(password: string, cost: PasswordCost): Promise<StoredHash> {
  const salt = randomBytes(SALT_LENGTH);
  return { cost, salt, key: await scrypt(password, salt, KEY_LENGTH, { ...cost, maxmem: MAX_MEM }) };
}

export async function hashPassword(password: string, cost: PasswordCost): Promise<string> {
  const { salt, key } = await newHash(password, cost);
  return ['scrypt', cost.N, cost.r, cost.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** A stored hash as hashPassword writes it, `scrypt$N$r$p$salt$key`, read. */
export interface StoredHash {
  readonly cost: PasswordCost;
  readonly salt: Buffer;
  readonly key: Buffer;
}

const COST_PART = /^[1-9][0-9]{0,9}$/;
const BASE64URL_PART = /^[A-Za-z0-9_-]+$/;

/**
 * The stored string read, or null for one hashPassword could not have
 * written: another scheme, a part missing or malformed, a salt or key of
 * another length (an empty key would match any password), or a cost scrypt
 * refuses (N not a power of two, N at or past 2^(16 r), more memory than
 * MAX_MEM) or that costs more work than one scrypt filling MAX_MEM
 * (128 N r p bytes), twice the work of N=2^17 r=8 p=1. Verifying such a string would
 * throw, hold a hash place for minutes, or pass a cost no floor can compare.
 */
export function readHash(stored: string): StoredHash | null {
  const parts = stored.split('$');
  const [scheme, n, r, p, salt, key] = parts;
  if (parts.length !== 6 || scheme !== 'scrypt' || n === undefined || r === undefined || p === undefined || salt === undefined || key === undefined) return null;
  if (![n, r, p].every((part) => COST_PART.test(part)) || ![salt, key].every((part) => BASE64URL_PART.test(part))) return null;
  const read = { cost: { N: Number(n), r: Number(r), p: Number(p) }, salt: Buffer.from(salt, 'base64url'), key: Buffer.from(key, 'base64url') };
  if (read.salt.length !== SALT_LENGTH || read.key.length !== KEY_LENGTH || !readableCost(read.cost)) return null;
  return read;
}

/** A cost readHash reads back: each part as hashPassword spells it, one scrypt accepts, and no more work than one scrypt filling MAX_MEM. */
function readableCost(cost: PasswordCost): boolean {
  const { N, r, p } = cost;
  if (![N, r, p].every((part) => COST_PART.test(String(part)))) return false;
  if (N < 2 || (N & (N - 1)) !== 0 || N >= 2 ** (16 * r)) return false;
  return 128 * r * (N + 2 + p) <= MAX_MEM && 128 * N * r * p <= MAX_MEM;
}

/** A cost below `floor` in N, r or p. */
const below = (cost: PasswordCost, floor: PasswordCost) => cost.N < floor.N || cost.r < floor.r || cost.p < floor.p;
const costText = (cost: PasswordCost) => `N=${String(cost.N)} r=${String(cost.r)} p=${String(cost.p)}`;

export async function verifyPassword(stored: StoredHash, password: string): Promise<boolean> {
  return timingSafeEqual(await scrypt(password, stored.salt, KEY_LENGTH, { ...stored.cost, maxmem: MAX_MEM }), stored.key);
}

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

/** What the accounts module drives: the store's account rows and the runtime that issues the staff commands. */
export interface StaffAccountsDeps {
  readonly store: Pick<Store, 'staff' | 'groups' | 'rateLimits'>;
  readonly runtime: { execute(groupId: GroupId, actor: Actor, request: Pick<CommandRequest, 'kind' | 'body' | 'credentials'>): Promise<Outcome>; staffAccess(groupId: GroupId, staffId: StaffId): Promise<StaffAccess | null> };
  readonly clock: () => Instant;
  readonly minPasswordLength?: number;
  readonly passwordCost: PasswordCost;
  /**
   * A staging or production cloud's floor, PASSWORD_FLOOR: a stored hash
   * below it was written by no such cloud (passwordCostOf refuses a cheaper
   * cost there), so it signs no one in, and is reported. Undefined on a local
   * or test cloud, whose own cost may be as cheap.
   */
  readonly refuseBelow?: PasswordCost;
  /** Where a refused stored hash is reported, for the owner: the account and the costs, never the password or the hash. */
  readonly report: (problem: string) => void;
  /** The staff commands, from the registry's staff list (`registry.staffAccounts()`); a registry with none adds no account. */
  readonly commands: StaffAccountCommands | undefined;
  /** The staff list (`registry.staffAccounts()`): who may list accounts is who lists it in full. A registry with none lists no account. */
  readonly staffList: AnyProjection | undefined;
}

export function staffAccounts(deps: StaffAccountsDeps): StaffAccounts {
  if (!readableCost(deps.passwordCost)) throw new Error(`staff passwords cannot be hashed at ${costText(deps.passwordCost)}: no sign-in could read such a hash back (more work than one scrypt filling ${String(MAX_MEM / 2 ** 20)} MiB, or a cost scrypt refuses)`);
  const { store, runtime } = deps;
  const accountInput = staffAccountInput(deps.minPasswordLength ?? MIN_PASSWORD_LENGTH);
  const hashing = limiter(HASHES_AT_ONCE);
  const hash = (password: string) => hashing(() => hashPassword(password, deps.passwordCost));
  /** Verified against when the email is unknown or its stored hash is refused, at the accounts' own cost, so every answer costs one scrypt. */
  const decoy = hashing(() => newHash(randomBytes(16).toString('hex'), deps.passwordCost));
  /** The account's hash when this cloud may verify against it; null, reported, for one it could not have written or, on a cloud with a floor, one below it. */
  const usableHash = (account: { readonly staffId: StaffId; readonly passwordHash: string }): StoredHash | null => {
    const held = readHash(account.passwordHash);
    if (held === null) deps.report(`staff sign-in refused: staff ${account.staffId}'s stored password hash is not one this cloud writes`);
    else if (deps.refuseBelow !== undefined && below(held.cost, deps.refuseBelow)) deps.report(`staff sign-in refused: staff ${account.staffId}'s stored password hash is at ${costText(held.cost)}, below ${costText(deps.refuseBelow)}, the least a real cloud has written`);
    else return held;
    return null;
  };
  /**
   * A signed-in account's hash hashed again at this cloud's cost (OWASP: the
   * work factor rises at the next successful sign-in), so PASSWORD_COST can
   * rise without a reset. Only when this cloud's cost is at least the stored
   * one in each of N, r and p and above it in one: a re-hash never lowers a
   * part, so a hash above this cloud's cost in any part (a cheaper local
   * cloud over a real store, say) is left as it is. Run once the session is
   * open: the sign-in has succeeded, and whatever happens here leaves its
   * answer alone. Awaited, so the hash is written by the time the sign-in
   * answers; that costs one extra scrypt, once per account. A full queue
   * skips it (the next sign-in tries again); a failure is reported with its
   * cause, never the password or a hash; a reset since the read wins (the
   * store's compare-and-set).
   */
  const rehashed = async (account: { readonly staffId: StaffId; readonly generation: number; readonly passwordHash: string }, cost: PasswordCost, password: string): Promise<void> => {
    if (!below(cost, deps.passwordCost) || below(deps.passwordCost, cost) || hashing.waiting >= HASHES_WAITING) return;
    try {
      await store.staff.rehash({ staffId: account.staffId, generation: account.generation, from: account.passwordHash, to: await hash(password) });
    } catch (error) {
      const cause = (error instanceof Error ? error.message : String(error)).replaceAll(password, '[password]').replace(/scrypt\$[^\s'"]*/g, '[hash]');
      try {
        deps.report(`staff sign-in: staff ${account.staffId}'s stored password hash stays at ${costText(cost)}, below ${costText(deps.passwordCost)}: its re-hash failed: ${cause}`);
      } catch {
        // The session is open and the sign-in has succeeded: a report that cannot be written has nowhere else to go.
      }
    }
  };
  const issuesOf = (error: z.ZodError) => error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));

  /** A live session's account, as the staff list grants it now: none for an account it ended or never held. */
  const live = async (token: string): Promise<SignedInStaff | null> => {
    const session = await store.staff.sessionOf(sha256(token), deps.clock());
    if (session === null) return null;
    const access = await runtime.staffAccess(session.groupId, session.staffId);
    return access === null ? null : { ...session, access };
  };

  const accountGate = async (groupId: GroupId, by: Actor): Promise<NotAccepted | null> => {
    if (by.kind !== 'staff') return by.kind === 'system' ? null : { outcome: 'not allowed', actorKind: by.kind };
    const access = await runtime.staffAccess(groupId, by.staffId);
    if (access === null) return { outcome: 'not allowed', actorKind: by.kind };
    const admitted: readonly AccountRole[] = deps.commands?.add.staff.roles ?? ['owner'];
    return admitted.includes(access.role) ? null : { outcome: 'refused', refusal: 'owner only' };
  };

  const issue = async (groupId: GroupId, actor: Actor, command: AnyCommandKind | undefined, body: object, credentials?: CommandRequest['credentials']): Promise<Outcome> =>
    command === undefined ? { outcome: 'unknown command', kind: 'staff accounts' } : runtime.execute(groupId, actor, { kind: command.kind, body, ...(credentials !== undefined && { credentials }) });

  /** Credentials first, then the staff command; refused, the credentials are taken back before anyone signed in with them. */
  const added = async (email: string, password: string, groupId: GroupId, role: AccountRole, outletIds: readonly OutletId[], issue: (staffId: StaffId) => Promise<Outcome>): Promise<AddStaffOutcome> => {
    const staffId = StaffId.parse(randomUUID());
    const inserted = await store.staff.insert({ staffId, email, passwordHash: await hash(password), groupId, role, createdAt: deps.clock() });
    if (inserted === 'email taken') return { outcome: 'refused', refusal: 'email taken' };
    const outcome = await issue(staffId).catch(async (error: unknown) => {
      await store.staff.remove(staffId);
      throw error;
    });
    if (outcome.outcome === 'accepted') return { outcome: 'added', staffId, email, groupId, role, outletIds };
    await store.staff.remove(staffId);
    return outcome;
  };

  return {
    async add(account) {
      const parsed = accountInput.safeParse(account);
      if (!parsed.success) return { outcome: 'invalid', issues: issuesOf(parsed.error) };
      const turnedAway = await accountGate(account.groupId, account.by);
      if (turnedAway !== null) return turnedAway;
      const { groupId, role, outletIds, by } = account;
      const stockLocationIds = account.stockLocationIds ?? [];
      return added(parsed.data.email, parsed.data.password, groupId, role, outletIds, (staffId) => issue(groupId, by, deps.commands?.add, { staffId, role, outletIds, stockLocationIds }));
    },

    async addFirstOwner(account) {
      const parsed = accountInput.safeParse(account);
      if (!parsed.success) return { outcome: 'invalid', issues: issuesOf(parsed.error) };
      const { groupId } = account;
      // Opening a group is its first owner (R13, R-022): the group exists from here, and the command below is refused once it has an owner.
      await store.groups.open(groupId, deps.clock());
      return added(parsed.data.email, parsed.data.password, groupId, 'owner', [], (staffId) => issue(groupId, { kind: 'system', process: OPS_PROCESS }, deps.commands?.addFirstOwner, { staffId }));
    },

    async setPassword(account) {
      const parsed = accountInput.safeParse(account);
      if (!parsed.success) return { outcome: 'invalid', issues: issuesOf(parsed.error) };
      const turnedAway = await accountGate(account.groupId, account.by);
      if (turnedAway !== null) return turnedAway;
      const { email, password } = parsed.data;
      // Hashed before the lookup, so a miss costs the same scrypt as a hit.
      const passwordHash = await hash(password);
      const held = await store.staff.byEmail(email);
      if (held === null || held.groupId !== account.groupId) return { outcome: 'refused', refusal: 'no such staff account in this group' };
      // The reset is an event naming who made it; its transaction writes the new hash and ends the sessions (R11, G60), so the log never holds a reset the hash missed.
      const outcome = await issue(account.groupId, account.by, deps.commands?.resetPassword, { staffId: held.staffId }, { staffId: held.staffId, passwordHash });
      if (outcome.outcome !== 'accepted') return outcome;
      return { outcome: 'password set', staffId: held.staffId, email, groupId: account.groupId };
    },

    async signIn(email, password, address) {
      const normalised = email.trim().toLowerCase();
      const pair = `${normalised}\n${address}`;
      // The place in the queue is taken, with no await since the check, before any attempt is counted: a busy answer spends no tries, and the queue never grows past its cap.
      if (hashing.waiting >= HASHES_WAITING) return { outcome: 'rate limited', retryAfterSeconds: 1 };
      const checked = await hashing(async (): Promise<HeldBack | { readonly known: boolean; readonly account: Awaited<ReturnType<typeof store.staff.byEmail>>; readonly matched: StoredHash | null }> => {
        const known = (await store.rateLimits.hits(SIGNED_IN_FROM, pair, deps.clock())) > 0;
        const here = await store.rateLimits.hit(FROM_AN_ADDRESS, pair, ATTEMPTS_FROM_AN_ADDRESS, deps.clock());
        if (!here.ok) return { outcome: 'rate limited', retryAfterSeconds: here.retryAfterSeconds };
        if (!known) {
          const anywhere = await store.rateLimits.hit(FOR_AN_ACCOUNT, normalised, ATTEMPTS_FOR_AN_ACCOUNT, deps.clock());
          if (!anywhere.ok) return { outcome: 'rate limited', retryAfterSeconds: anywhere.retryAfterSeconds };
        }
        const account = await store.staff.byEmail(normalised);
        const held = account === null ? null : usableHash(account);
        // A refused hash is checked against the decoy instead, so its answer costs what a wrong password's does.
        const matches = await verifyPassword(held ?? (await decoy), password);
        return { known, account, matched: matches ? held : null };
      });
      if ('outcome' in checked) return checked;
      const { known, account, matched } = checked;
      if (account === null || matched === null) return null;
      // An account the staff list does not grant (ended, or one it never held) gets the answer a wrong password gets.
      const access = await runtime.staffAccess(account.groupId, account.staffId);
      if (access === null) return null;
      await store.rateLimits.clear(FROM_AN_ADDRESS, pair);
      if (!known) await store.rateLimits.giveBack(FOR_AN_ACCOUNT, normalised);
      const now = deps.clock();
      await store.rateLimits.clear(SIGNED_IN_FROM, pair);
      await store.rateLimits.hit(SIGNED_IN_FROM, pair, KNOWN_FOR, now);
      const token = randomBytes(32).toString('base64url');
      const expiresAt = Instant.parse(new Date(Date.parse(now) + STAFF_SESSION_HOURS * 3_600_000).toISOString());
      // A reset since the password was checked moved the generation on: this sign-in opens no session (G60).
      if (!(await store.staff.openSession({ tokenHash: sha256(token), staffId: account.staffId, generation: account.generation, expiresAt, now }))) return null;
      await rehashed(account, matched.cost, password);
      return { token, expiresAt, staffId: account.staffId, email: normalised, groupId: account.groupId, access };
    },

    async signOut(token) {
      await store.staff.endSession(sha256(token));
    },

    sessions: {
      staffFor: async (token) => {
        const staff = await live(token);
        return staff && { staffId: staff.staffId, groupId: staff.groupId, role: staff.access.role };
      },
    },

    whoIs: live,

    async list({ groupId, by }) {
      const access = by.kind === 'staff' ? await runtime.staffAccess(groupId, by.staffId) : null;
      if (access === null || deps.staffList === undefined || staffReadRule(access, deps.staffList.staffReads) !== 'all') return { outcome: 'not allowed', actorKind: by.kind };
      return { outcome: 'listed', accounts: await store.staff.staffAccountsAnswer(groupId) };
    },
  };
}
