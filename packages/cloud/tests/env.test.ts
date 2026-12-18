import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { GroupId, StaffId } from '@makan/contracts';
import { PASSWORD_COST } from '../src/auth/staff-accounts.ts';
import { buildCloud, fromProcessEnv, passwordCostOf } from '../src/main.ts';

/**
 * Tests here boot a fresh PGlite (WebAssembly Postgres plus migrations: 0.6 s
 * alone, several times that on a busy machine), so tests and hooks in this
 * file get 15 s, not 5 s and 10 s; a hang still goes red (vitest.config.ts).
 */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/** The composition root reads the environment once, here, and refuses a configuration it cannot run. */
const SECRET = 'a-secret-of-at-least-thirty-two-characters';
const SMS = { SMS_GATEWAY_URL: 'https://sms.example/v1', SMS_GATEWAY_API_KEY: 'k', SMS_SENDER_ID: 'NGJ', SMS_TEMPLATE: 'Your code is {code}' };
/** The staff dev token's group and staff id, set apart from the tests' fixture owner as STAFF_DEV_ID is on each real cloud. */
const DEV_GROUP = '0192d7a0-5e1a-7000-8000-000000057a6e';
const DEV_STAFF = '0192d7a0-5e1a-7000-8000-000000057a6f';
/** Live's iSMS settings as tools/deploy/deploy.sh sets them, the secrets made up. */
const ISMS = { ONE_TIME_CODE: 'isms', ISMS_USERNAME: 'km-user', ISMS_PASSWORD: 'km-password', SMS_TEMPLATE: 'Your OTP code is {code}.', REACT_TIMEOUT_MS: '16000' };
const CURLEC_KEYS = { CURLEC_KEY_ID: 'rzp_live_MadeUpKeyId0001', CURLEC_KEY_SECRET: 'made-up-curlec-key-secret', CURLEC_WEBHOOK_SECRET: 'made-up-curlec-webhook-secret' };
const CURLEC = { ONLINE_PAYMENT: 'curlec', ...CURLEC_KEYS };
const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));

describe('fromProcessEnv', () => {
  it('defaults: PGlite in ./.data, the emulator adapter, port 8080, a 3 s poll', () => {
    const parsed = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET });
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    expect(parsed.server).toEqual({ port: 8080, pollMs: 3000, shutdownMs: 8000 });
    expect(parsed.config).toMatchObject({ dataDir: './.data', adapters: { 'one-time code': 'emulator' }, reactTimeoutMs: 5000 });
    expect(parsed.config.databaseUrl).toBeUndefined();
    expect(new TextDecoder().decode(parsed.config.identityKeySecret)).toBe(SECRET);
  });

  it('DATABASE_URL picks Postgres; PGLITE_DIR=memory keeps PGlite in memory', () => {
    const pg = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, DATABASE_URL: 'postgres://u:p@db:5432/makan' });
    expect(pg.ok && pg.config.databaseUrl).toBe('postgres://u:p@db:5432/makan');
    const memory = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, PGLITE_DIR: 'memory' });
    expect(memory.ok && memory.config.dataDir).toBeUndefined();
  });

  it('connection caps: 7 work and 2 lock connections by default; DB_POOL_MAX and DB_LOCK_CONNECTIONS set them', () => {
    const defaults = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET });
    expect(defaults.ok && defaults.config.connectionLimits).toEqual({ pool: 7, locks: 2 });
    const set = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, DB_POOL_MAX: '12', DB_LOCK_CONNECTIONS: '3' });
    expect(set.ok && set.config.connectionLimits).toEqual({ pool: 12, locks: 3 });
    expect(fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, DB_POOL_MAX: '0' }).ok).toBe(false);
  });

  it('time limits: a statement 15 s, a lock wait 10 s and an idle transaction 30 s by default; the three DB_*_TIMEOUT_MS set them, and 0 turns one off', () => {
    const defaults = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET });
    expect(defaults.ok && defaults.config.timeLimits).toEqual({ statementMs: 15_000, lockMs: 10_000, idleInTransactionMs: 30_000 });
    const set = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, DB_STATEMENT_TIMEOUT_MS: '0', DB_LOCK_TIMEOUT_MS: '2500', DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: '0' });
    expect(set.ok && set.config.timeLimits).toEqual({ statementMs: 0, lockMs: 2500, idleInTransactionMs: 0 });
    expect(fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, DB_LOCK_TIMEOUT_MS: '-1' }).ok).toBe(false);
  });

  it('secure cookies and no trusted proxy by default; COOKIE_SECURE, TRUST_PROXY_HOPS and STATIC_DIR set them', () => {
    const defaults = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, STATIC_DIR: 'none' });
    expect(defaults.ok && defaults.config).toMatchObject({ secureCookies: true, trustProxyHops: 0 });
    expect(defaults.ok && defaults.config.staticDir).toBeUndefined();
    const set = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, COOKIE_SECURE: 'false', TRUST_PROXY_HOPS: '1', STATIC_DIR: '/srv/command-center' });
    expect(set.ok && set.config).toMatchObject({ secureCookies: false, trustProxyHops: 1, staticDir: '/srv/command-center' });
    expect(fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, COOKIE_SECURE: 'no' })).toEqual({ ok: false, problems: ['COOKIE_SECURE is true or false'] });
    const trusted = fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, TRUST_PROXY_HOPS: '1', TRUSTED_PROXY_ADDRESSES: '35.244.149.130, 2001:db8::1' });
    expect(trusted.ok && trusted.config.trustedProxyAddresses).toEqual(['35.244.149.130', '2001:db8::1']);
    expect(defaults.ok && defaults.config.trustedProxyAddresses).toBeUndefined();
    expect(fromProcessEnv({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, TRUSTED_PROXY_ADDRESSES: '35.244.149.130' })).toEqual({ ok: false, problems: [expect.stringContaining('TRUSTED_PROXY_ADDRESSES needs TRUST_PROXY_HOPS')] });
  });

  it('refuses a missing or short secret, an SMS adapter without its gateway settings, WhatsApp, and a half-configured staff dev token', () => {
    const problems = (env: Record<string, string>) => {
      const parsed = fromProcessEnv(env);
      return parsed.ok ? [] : parsed.problems;
    };
    expect(problems({ MAKAN_ENV: 'local' })).toEqual([expect.stringContaining('IDENTITY_KEY_SECRET')]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: 'short' })).toEqual([expect.stringContaining('at least 32')]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, ONE_TIME_CODE: 'sms', SMS_GATEWAY_URL: 'https://sms.example/v1' })).toEqual([
      expect.stringContaining('SMS_GATEWAY_API_KEY, SMS_SENDER_ID, SMS_TEMPLATE'),
    ]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, ONE_TIME_CODE: 'sms', SMS_GATEWAY_URL: 'https://sms.example/v1', SMS_GATEWAY_API_KEY: 'k', SMS_SENDER_ID: 'NGJ', SMS_TEMPLATE: 'no placeholder' })).toEqual([
      expect.stringContaining('{code}'),
    ]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, ONE_TIME_CODE: 'whatsapp' })).toEqual(["ONE_TIME_CODE=whatsapp: the one-time code seam has no 'whatsapp' adapter; ONE_TIME_CODE is emulator or sms or isms or staging"]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, STAFF_DEV_TOKEN: 'a-long-enough-dev-token' })).toEqual([expect.stringContaining('STAFF_DEV_GROUP'), expect.stringContaining('STAFF_DEV_ID')]);
    expect(problems({ MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, STAFF_DEV_TOKEN: 'a-long-enough-dev-token', STAFF_DEV_GROUP: DEV_GROUP })).toEqual([
      'STAFF_DEV_TOKEN needs STAFF_DEV_ID, the staff id the token acts as',
    ]);
  });

  it('a complete SMS and staff dev token configuration', () => {
    const parsed = fromProcessEnv({
      MAKAN_ENV: 'staging',
      IDENTITY_KEY_SECRET: SECRET,
      ONE_TIME_CODE: 'sms',
      SMS_GATEWAY_URL: 'https://sms.example/v1',
      SMS_GATEWAY_API_KEY: 'k',
      SMS_SENDER_ID: 'NGJ',
      SMS_TEMPLATE: 'Your code is {code}',
      STAFF_DEV_TOKEN: 'a-long-enough-dev-token',
      STAFF_DEV_GROUP: DEV_GROUP,
      STAFF_DEV_ID: DEV_STAFF,
      PORT: '9090',
      ...CURLEC,
    });
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    expect(parsed.config.adapters).toEqual({ 'one-time code': 'sms', personalise: 'rules', 'issue tracker': 'off', 'media store': 'disk', 'landlord endpoint': 'off', 'online payment': 'curlec', ledger: 'import-file', 'outbound message': 'off' });
    expect(parsed.config.staffDevToken).toEqual({ token: 'a-long-enough-dev-token', groupId: DEV_GROUP, staffId: DEV_STAFF });
    expect(parsed.server.port).toBe(9090);
    expect(parsed.config.environment).toBe('staging');
  });
});

describe('the staff dev token never runs on live (audit CLD-02)', () => {
  const TOKEN = { STAFF_DEV_TOKEN: 'a-long-enough-dev-token', STAFF_DEV_GROUP: DEV_GROUP, STAFF_DEV_ID: DEV_STAFF };
  const problems = (env: Record<string, string>) => {
    const parsed = fromProcessEnv(env);
    return parsed.ok ? [] : parsed.problems;
  };
  const PRODUCTION = 'STAFF_DEV_TOKEN is refused with MAKAN_ENV=production: staff sign in with their own accounts';

  it('MAKAN_ENV=production alone refuses it, whatever sends the codes', () => {
    expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'production', ...SMS, ONE_TIME_CODE: 'sms', ...CURLEC, ...TOKEN })).toEqual([PRODUCTION]);
  });

  it('staging with ONE_TIME_CODE=staging, and local, keep it: the CLI drives those clouds with it', () => {
    expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'staging', ONE_TIME_CODE: 'staging', ...CURLEC, ...TOKEN })).toEqual([]);
    expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'local', ...TOKEN })).toEqual([]);
  });

  it('buildCloud refuses it on production too, so no caller past fromProcessEnv can boot one', async () => {
    const staffDevToken = { token: TOKEN.STAFF_DEV_TOKEN, groupId: GroupId.parse(DEV_GROUP), staffId: StaffId.parse(DEV_STAFF) };
    const identityKeySecret = new TextEncoder().encode(SECRET);
    await expect(buildCloud({ environment: 'production', identityKeySecret, staffDevToken, adapters: { 'one-time code': 'sms' } })).rejects.toThrow(PRODUCTION);
  });
});

describe('MAKAN_ENV: the emulator (code 123456, the /__emulator routes) never reaches staging or production', () => {
  const problems = (env: Record<string, string>) => {
    const parsed = fromProcessEnv(env);
    return parsed.ok ? [] : parsed.problems;
  };

  it('is required, and one of local, test, staging, production', () => {
    expect(problems({ IDENTITY_KEY_SECRET: SECRET })).toEqual(['MAKAN_ENV is required: local, test, staging or production']);
    expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'prod' })).toEqual(['MAKAN_ENV is required: local, test, staging or production']);
  });

  it('local and test may run the emulator adapter', () => {
    for (const MAKAN_ENV of ['local', 'test']) {
      const parsed = fromProcessEnv({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'emulator' });
      expect(parsed.ok && parsed.config).toMatchObject({ environment: MAKAN_ENV, adapters: { 'one-time code': 'emulator' } });
    }
  });

  it('staging and production refuse ONE_TIME_CODE=emulator, set or defaulted, and say why', () => {
    // Each environment is offered only the real adapters it may run: isms is production's, staging (code 123456) never production's.
    for (const [MAKAN_ENV, offered] of [['staging', 'sms or staging'], ['production', 'sms or isms']] as const) {
      const refusal = `ONE_TIME_CODE=emulator is refused when MAKAN_ENV=${MAKAN_ENV}: an emulator adapter fakes the outside world and mounts the /__emulator test routes; set ONE_TIME_CODE to ${offered}`;
      expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'emulator', ...CURLEC })).toEqual([refusal]);
      expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ...CURLEC })).toEqual([refusal]);
      expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'sms', ...SMS, ONLINE_PAYMENT: 'emulator' })).toEqual([
        `ONLINE_PAYMENT=emulator is refused when MAKAN_ENV=${MAKAN_ENV}: an emulator adapter fakes the outside world and mounts the /__emulator test routes; set ONLINE_PAYMENT to curlec or off`,
      ]);
      const paymentsUnset = fromProcessEnv({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'sms', ...SMS });
      expect(paymentsUnset.ok && paymentsUnset.config.adapters?.['online payment']).toBe('off');
      expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'sms', ...SMS, ...CURLEC, PERSONALISE: 'emulator' })).toEqual([
        `PERSONALISE=emulator is refused when MAKAN_ENV=${MAKAN_ENV}: an emulator adapter fakes the outside world and mounts the /__emulator test routes; set PERSONALISE to rules`,
      ]);
      const unset = fromProcessEnv({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'sms', ...SMS, ...CURLEC });
      expect(unset.ok && unset.config.adapters).toEqual({ 'one-time code': 'sms', personalise: 'rules', 'issue tracker': 'off', 'media store': 'disk', 'landlord endpoint': 'off', 'online payment': 'curlec', ledger: 'import-file', 'outbound message': 'off' });
    }
  });

  it('ONE_TIME_CODE=staging (code 123456, no /__emulator route) runs in local, test and staging and is refused in production', () => {
    for (const MAKAN_ENV of ['local', 'test', 'staging']) {
      const parsed = fromProcessEnv({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ONE_TIME_CODE: 'staging', ...(MAKAN_ENV === 'staging' ? CURLEC : {}) });
      expect(parsed.ok && parsed.config.adapters?.['one-time code']).toBe('staging');
    }
    expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'production', ONE_TIME_CODE: 'staging', ...CURLEC })).toEqual([
      'ONE_TIME_CODE=staging is refused when MAKAN_ENV=production: it answers code 123456 to anyone; only local, test or staging may run it',
    ]);
  });

  it('ONE_TIME_CODE=isms (real SMS to real phones) runs only in production, so a live labelled anything else fails at boot', () => {
    const live = fromProcessEnv({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV: 'production', ...ISMS, ...CURLEC });
    expect(live.ok && live.config.adapters?.['one-time code']).toBe('isms');
    for (const MAKAN_ENV of ['local', 'test', 'staging']) {
      expect(problems({ IDENTITY_KEY_SECRET: SECRET, MAKAN_ENV, ...ISMS, ...(MAKAN_ENV === 'staging' ? CURLEC : {}) })).toEqual([
        `ONE_TIME_CODE=isms is refused when MAKAN_ENV=${MAKAN_ENV}: it sends a real SMS to a real phone; only production may run it`,
      ]);
    }
  });

  it('buildCloud refuses ONE_TIME_CODE=isms outside production too', async () => {
    const { ONE_TIME_CODE, ...adapterEnv } = ISMS;
    await expect(buildCloud({ environment: 'staging', adapters: { 'one-time code': ONE_TIME_CODE, 'online payment': 'curlec' }, adapterEnv: { ...adapterEnv, ...CURLEC_KEYS, MAKAN_ENV: 'staging' }, identityKeySecret: new TextEncoder().encode(SECRET) })).rejects.toThrow(
      'ONE_TIME_CODE=isms is refused when MAKAN_ENV=staging',
    );
  });

  it('buildCloud refuses the emulator adapter for staging and production too, so no /__emulator route is mounted there', async () => {
    for (const environment of ['staging', 'production'] as const) {
      await expect(buildCloud({ environment, identityKeySecret: new TextEncoder().encode(SECRET) })).rejects.toThrow(
        `ONE_TIME_CODE=emulator is refused when MAKAN_ENV=${environment}`,
      );
    }
    const cloud = await buildCloud({ identityKeySecret: new TextEncoder().encode(SECRET) });
    expect((await cloud.app.request('/__emulator/one-time-code/arm', { method: 'POST', body: JSON.stringify({ scenario: 'delivered' }) })).status).toBe(200);
    await cloud.close();
  });

  it('a seam whose adapter needs no settings (personalise: rules) runs it in production when nothing names one, so no deploy step can forget it', async () => {
    const cloud = await buildCloud({ environment: 'production', adapters: { 'one-time code': 'sms', 'online payment': 'curlec' }, adapterEnv: { ...SMS, ...CURLEC_KEYS, MAKAN_ENV: 'production' }, identityKeySecret: new TextEncoder().encode(SECRET) });
    expect(cloud.emulators).toBeUndefined();
    expect(cloud.dispatcher.adapters.get('personalise')).toBeDefined();
    await cloud.close();
  });

  it('buildCloud refuses an adapter choice for a seam the registry does not declare, and a real adapter without its settings', async () => {
    await expect(buildCloud({ adapters: { printer: 'emulator' }, identityKeySecret: new TextEncoder().encode(SECRET) })).rejects.toThrow("adapters: 'printer' is not a seam the registry declares");
    await expect(buildCloud({ adapters: { 'one-time code': 'sms' }, identityKeySecret: new TextEncoder().encode(SECRET) })).rejects.toThrow('ONE_TIME_CODE=sms needs SMS_GATEWAY_URL, SMS_GATEWAY_API_KEY, SMS_SENDER_ID, SMS_TEMPLATE');
  });

  it('makan-cloud started with MAKAN_ENV=production and the emulator exits 2 with the reason, before listening', () => {
    const run = spawnSync(process.execPath, [MAIN], {
      env: { PATH: process.env['PATH'], MAKAN_ENV: 'production', ONE_TIME_CODE: 'emulator', IDENTITY_KEY_SECRET: SECRET, PGLITE_DIR: 'memory' },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('makan-cloud: ONE_TIME_CODE=emulator is refused when MAKAN_ENV=production');
    expect(run.stdout).not.toContain('makan-cloud on http');
  });
});

describe('staff password cost', () => {
  it("production main.ts hashes at the full cost: no environment variable lowers it, and a production cloud refuses a cheaper one", () => {
    const env = { MAKAN_ENV: 'production', IDENTITY_KEY_SECRET: SECRET, DATABASE_URL: 'postgres://u:p@db:5432/makan', ONE_TIME_CODE: 'sms', ...SMS, ...CURLEC, PASSWORD_COST: '1024', SCRYPT_N: '1024' };
    const parsed = fromProcessEnv(env);
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    expect(parsed.config.passwordCost).toBeUndefined();
    expect(passwordCostOf(parsed.config)).toEqual({ N: 2 ** 17, r: 8, p: 1 });
    expect(PASSWORD_COST).toEqual({ N: 2 ** 17, r: 8, p: 1 });
    const cheap = { N: 2 ** 10, r: 8, p: 1 };
    for (const environment of ['staging', 'production'] as const) expect(() => passwordCostOf({ environment, passwordCost: cheap })).toThrow(`a ${environment} cloud hashes staff passwords at full cost`);
    expect(passwordCostOf({ environment: 'test', passwordCost: cheap })).toEqual(cheap);
    expect(passwordCostOf({ passwordCost: cheap })).toEqual(cheap);
  });
});

describe('boot log', () => {
  it('makan-cloud logs its database round trip once it listens: p50 and max over 20 one-row reads', async () => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, () => {
        const address = probe.address();
        probe.close(() => {
          resolve(typeof address === 'object' && address !== null ? address.port : 0);
        });
      });
    });
    const child = spawn(process.execPath, [MAIN], {
      env: { PATH: process.env['PATH'], MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: SECRET, PGLITE_DIR: 'memory', PORT: String(port), STATIC_DIR: 'none' },
    });
    try {
      const line = await new Promise<string>((resolve, reject) => {
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString();
          const found = /^makan-cloud: database round trip .*$/m.exec(out);
          if (found) resolve(found[0]);
        });
        child.on('exit', (code) => {
          reject(new Error(`exited ${String(code)} before the line: ${out}`));
        });
      });
      const [, p50, max] = /p50 ([\d.]+) ms, max ([\d.]+) ms over 20 reads$/.exec(line) ?? [];
      expect(Number(p50)).toBeGreaterThanOrEqual(0);
      expect(Number(max)).toBeGreaterThanOrEqual(Number(p50));
    } finally {
      child.kill();
    }
  });
});

describe('fromProcessEnv: the bearer code secrets', () => {
  const identity = 'i'.repeat(40);
  const current = 'c'.repeat(40);
  const older = 'o'.repeat(40);
  const base = { MAKAN_ENV: 'local', IDENTITY_KEY_SECRET: identity };
  const keysOf = (env: Record<string, string>) => {
    const parsed = fromProcessEnv({ ...base, ...env });
    if (!parsed.ok) throw new Error(parsed.problems.join('; '));
    return parsed.config.cardCodeKeys;
  };
  const problemsOf = (env: Record<string, string>) => {
    const parsed = fromProcessEnv({ ...base, ...env });
    return parsed.ok ? [] : parsed.problems;
  };
  const text = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes));

  it('names none when CARD_CODE_KEY_SECRET is unset: the cloud starts, and mints no bearer code', () => {
    expect(keysOf({})).toBeUndefined();
  });

  it('keys new codes with CARD_CODE_KEY_SECRET as key 1, or as the id CARD_CODE_KEY_ID names', () => {
    const one = keysOf({ CARD_CODE_KEY_SECRET: current });
    expect(one?.mintWith).toBe(1);
    expect(text(one?.keys.get(1))).toBe(current);
    expect(keysOf({ CARD_CODE_KEY_SECRET: current, CARD_CODE_KEY_ID: '3' })?.mintWith).toBe(3);
  });

  it('keeps an older secret to read with, under its own id, beside the one that mints', () => {
    const keys = keysOf({ CARD_CODE_KEY_SECRET: current, CARD_CODE_KEY_ID: '2', CARD_CODE_KEY_SECRET_OLD_1: older });
    expect(keys?.mintWith).toBe(2);
    expect(text(keys?.keys.get(1))).toBe(older);
    expect(text(keys?.keys.get(2))).toBe(current);
    expect(keys?.keys.size).toBe(2);
  });

  it('refuses a short secret, an older secret with no current one, and an older secret under the current id', () => {
    expect(problemsOf({ CARD_CODE_KEY_SECRET: 'short' })).toEqual(['CARD_CODE_KEY_SECRET must be at least 32 characters']);
    expect(problemsOf({ CARD_CODE_KEY_SECRET_OLD_1: older })).toEqual(['CARD_CODE_KEY_SECRET_OLD_1 needs CARD_CODE_KEY_SECRET, the secret new codes are keyed with']);
    expect(problemsOf({ CARD_CODE_KEY_SECRET: current, CARD_CODE_KEY_SECRET_OLD_1: older })).toEqual(['CARD_CODE_KEY_SECRET_OLD_1 names key 1, which CARD_CODE_KEY_ID says is CARD_CODE_KEY_SECRET itself']);
    expect(problemsOf({ CARD_CODE_KEY_SECRET: current, CARD_CODE_KEY_ID: '2', CARD_CODE_KEY_SECRET_OLD_1: 'short' })).toEqual(['CARD_CODE_KEY_SECRET_OLD_1 must be at least 32 characters']);
  });
});
