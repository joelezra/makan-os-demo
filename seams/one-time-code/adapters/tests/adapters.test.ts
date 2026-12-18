import { describe, expect, it } from 'vitest';
import { Phone, personal } from '@makan/contracts';
import { adapters } from '../index.ts';

/** The settings each real adapter reads: what an operator sets, and the words when one is missing or wrong. */
const SMS = { SMS_GATEWAY_URL: 'https://sms.example/v1', SMS_GATEWAY_API_KEY: 'k', SMS_SENDER_ID: 'NGJ', SMS_TEMPLATE: 'Your code is {code}' };

describe('one-time code adapters', () => {
  it('sms builds from the four SMS_* variables', () => {
    expect(adapters.real['sms']?.fromEnv(SMS)).toMatchObject({ ok: true });
  });

  it('sms names every variable it misses, and a template without {code}', () => {
    expect(adapters.real['sms']?.fromEnv({ SMS_GATEWAY_URL: 'https://sms.example/v1' })).toEqual({ ok: false, problems: ['needs SMS_GATEWAY_API_KEY, SMS_SENDER_ID, SMS_TEMPLATE'] });
    expect(adapters.real['sms']?.fromEnv({ ...SMS, SMS_TEMPLATE: 'no placeholder' })).toEqual({ ok: false, problems: ['SMS_TEMPLATE must contain {code}, where the code goes'] });
    expect(adapters.real['sms']?.fromEnv({ ...SMS, SMS_GATEWAY_URL: 'not a url' })).toEqual({ ok: false, problems: ['SMS_GATEWAY_URL must be a URL'] });
  });
});

describe('the iSMS adapter settings', () => {
  const PASSWORD = 'pw-do-not-leak-7731';
  const ISMS = { ISMS_USERNAME: 'km-user', ISMS_PASSWORD: PASSWORD, SMS_TEMPLATE: 'Your OTP code is {code}. It expires in 10 minutes. Do not share this code with anyone.', REACT_TIMEOUT_MS: '16000' };
  const isms = (env: Record<string, string | undefined>) => adapters.real['isms']?.fromEnv(env);

  it('builds from ISMS_USERNAME, ISMS_PASSWORD and SMS_TEMPLATE', () => {
    expect(isms(ISMS)).toMatchObject({ ok: true });
  });

  it('refuses a REACT_TIMEOUT_MS, set or defaulted (5000), that would cut a send before its 15 s cap', () => {
    const refusal = { ok: false, problems: ['iSMS gives one send up to 15000 ms across its hosts, so REACT_TIMEOUT_MS must be at least 16000 (set 16000): the dispatcher would record timed out while the code still lands'] };
    expect(isms({ ...ISMS, REACT_TIMEOUT_MS: undefined })).toEqual(refusal);
    expect(isms({ ...ISMS, REACT_TIMEOUT_MS: '10000' })).toEqual(refusal);
    expect(isms({ ...ISMS, REACT_TIMEOUT_MS: '15999' })).toEqual(refusal);
    expect(isms({ ...ISMS, REACT_TIMEOUT_MS: '16000' })).toMatchObject({ ok: true });
  });

  it('names every variable it misses', () => {
    expect(isms({ REACT_TIMEOUT_MS: '16000' })).toEqual({ ok: false, problems: ['needs ISMS_USERNAME, ISMS_PASSWORD, SMS_TEMPLATE'] });
  });

  it('refuses a template that starts with the RM0 prefix iSMS adds itself, so it never doubles', () => {
    for (const SMS_TEMPLATE of ['RM0 KampongMala: Your OTP code is {code}.', '  rm0 Kampong Mala: {code}'])
      expect(isms({ ...ISMS, SMS_TEMPLATE })).toEqual({ ok: false, problems: ['SMS_TEMPLATE must not start with "RM0": iSMS adds the "RM0 <brand>: " prefix itself'] });
  });

  it('refuses a template without {code}, or with characters outside ASCII (iSMS type 1)', () => {
    expect(isms({ ...ISMS, SMS_TEMPLATE: 'no placeholder' })).toEqual({ ok: false, problems: ['SMS_TEMPLATE must contain {code}, where the code goes'] });
    expect(isms({ ...ISMS, SMS_TEMPLATE: 'Kod anda {code} – jangan kongsi' })).toEqual({ ok: false, problems: ['SMS_TEMPLATE must be plain ASCII: iSMS sends it as type 1 text'] });
  });

  it('never names the password in a problem', () => {
    for (const env of [{ ...ISMS, ISMS_USERNAME: '' }, { ...ISMS, SMS_TEMPLATE: 'RM0 {code}' }, { ...ISMS, ISMS_PASSWORD: '' }, { ISMS_PASSWORD: PASSWORD }])
      expect(JSON.stringify(isms(env))).not.toContain(PASSWORD);
  });
});

describe('the staging adapter', () => {
  it('sends nothing and answers code 123456 on every channel', async () => {
    const built = adapters.real['staging']?.fromEnv({});
    if (built?.ok !== true) throw new Error('staging did not build');
    await expect(built.adapter.send({ to: personal(Phone).parse('+60123456789'), channel: 'sms', idempotencyKey: 'a' })).resolves.toEqual({ status: 'sent', code: '123456' });
    await expect(built.adapter.send({ to: personal(Phone).parse('+6591234567'), channel: 'whatsapp', idempotencyKey: 'b' })).resolves.toEqual({ status: 'sent', code: '123456' });
  });
});
