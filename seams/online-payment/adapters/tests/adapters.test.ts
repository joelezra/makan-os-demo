import { describe, expect, it } from 'vitest';
import { adapters } from '../index.ts';

/** The settings the Curlec adapter reads: what an operator sets, and the words when one is missing or wrong. */
const CURLEC = { MAKAN_ENV: 'staging', CURLEC_KEY_ID: 'rzp_test_FixtureKey01', CURLEC_KEY_SECRET: 'fixture-key-secret', CURLEC_WEBHOOK_SECRET: 'fixture-webhook-secret' };
const curlec = (env: Record<string, string | undefined>) => adapters.real['curlec']?.fromEnv(env);

describe('online payment adapters', () => {
  it('curlec builds from its three variables, test or live by the key id', () => {
    expect(curlec(CURLEC)).toMatchObject({ ok: true, adapter: { mode: 'test' } });
    expect(curlec({ ...CURLEC, CURLEC_KEY_ID: 'rzp_live_FixtureKey01' })).toMatchObject({ ok: true, adapter: { mode: 'live' } });
  });

  it('names every variable it misses, and a key id that is not Curlec', () => {
    expect(curlec({ MAKAN_ENV: 'staging' })).toEqual({ ok: false, problems: ['needs CURLEC_KEY_ID, CURLEC_KEY_SECRET, CURLEC_WEBHOOK_SECRET'] });
    expect(curlec({ ...CURLEC, CURLEC_KEY_ID: 'pk_test_1' })).toEqual({ ok: false, problems: ['CURLEC_KEY_ID must be a Curlec key id, rzp_test_... or rzp_live_...'] });
  });

  it('production takes only a live key; local and test only a test key; staging either', () => {
    expect(curlec({ ...CURLEC, MAKAN_ENV: 'production' })).toEqual({ ok: false, problems: ['CURLEC_KEY_ID must be a live key (rzp_live_...) when MAKAN_ENV=production: a test key takes no money'] });
    for (const environment of ['local', 'test']) {
      expect(curlec({ ...CURLEC, MAKAN_ENV: environment, CURLEC_KEY_ID: 'rzp_live_FixtureKey01' })).toEqual({
        ok: false,
        problems: ['CURLEC_KEY_ID must be a test key (rzp_test_...) when MAKAN_ENV is local or test: a live key takes real money'],
      });
    }
    expect(curlec({ ...CURLEC, MAKAN_ENV: 'production', CURLEC_KEY_ID: 'rzp_live_FixtureKey01' })).toMatchObject({ ok: true });
  });

  it('refuses a REACT_TIMEOUT_MS that would cut a Curlec operation short', () => {
    expect(curlec({ ...CURLEC, REACT_TIMEOUT_MS: '3000' })).toEqual({ ok: false, problems: ['a Curlec operation takes up to 4000 ms, so REACT_TIMEOUT_MS must be at least 5000'] });
  });

  it('never echoes a secret in a problem', () => {
    const problems = JSON.stringify(curlec({ ...CURLEC, MAKAN_ENV: 'production', REACT_TIMEOUT_MS: '1' }));
    expect(problems).not.toContain('fixture-key-secret');
    expect(problems).not.toContain('fixture-webhook-secret');
  });
});
