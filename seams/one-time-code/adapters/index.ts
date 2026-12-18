import { z } from 'zod';
import { defineAdapters, realAdapter } from '@makan/contracts';
import { oneTimeCode } from '../port/index.ts';
import { ISMS_TOTAL_TIMEOUT_MS, ismsGateway } from './isms.ts';
import { genericJsonGateway, smsGatewayAdapter } from './sms-gateway.ts';
import { stagingAdapter } from './staging.ts';

/**
 * The real adapters of the one-time code seam, by the name an operator picks
 * with ONE_TIME_CODE (seamVariable). packages/cloud composes this part (its
 * generated src/seams.gen.ts); each adapter reads its own settings, so the
 * cloud's composition root names no SMS variable.
 *
 * `isms` sends through iSMS (Mobiweb), the Malaysian gateway chosen for
 * Kampong Mala (isms.ts); `sms` is the generic JSON gateway. Separate names
 * rather than one `sms` with a vendor switch: each vendor reads different
 * settings (iSMS has fixed hosts and a username and password, no URL, key or
 * sender id), and an adapter's settings are one schema.
 *
 * `isms` runs only in production, so a live labelled anything else fails at
 * boot. `staging` sends nothing and answers code 123456 (staging.ts), for a
 * staging cloud; production refuses it.
 *
 * WhatsApp (an authentication template through the Cloud API) is built once
 * NGJ's Meta Business verification and template approval land; then it is a
 * second entry here and `crm-settings.channel` switches to it.
 */
/** The message around the code, with `{code}` where it goes. NGJ approves the wording. */
const SmsTemplate = z.string().refine((template) => template.includes('{code}'), 'SMS_TEMPLATE must contain {code}, where the code goes');

const SmsEnv = z.object({
  SMS_GATEWAY_URL: z.url({ error: 'SMS_GATEWAY_URL must be a URL' }),
  SMS_GATEWAY_API_KEY: z.string().min(1),
  SMS_SENDER_ID: z.string().min(1),
  SMS_TEMPLATE: SmsTemplate,
});

/**
 * iSMS's settings. The credentials come from Secret Manager through the
 * service's environment; nothing logs or echoes them. The template carries no
 * brand: iSMS puts the "RM0 KampongMala: " prefix the account holds in front of
 * every message, so a template starting with RM0 would send it twice.
 */
const IsmsEnv = z.object({
  ISMS_USERNAME: z.string().min(1),
  ISMS_PASSWORD: z.string().min(1),
  SMS_TEMPLATE: SmsTemplate.refine((template) => !/^\s*rm0/i.test(template), 'SMS_TEMPLATE must not start with "RM0": iSMS adds the "RM0 <brand>: " prefix itself').refine(
    (template) => /^[\x20-\x7e]*$/.test(template),
    'SMS_TEMPLATE must be plain ASCII: iSMS sends it as type 1 text',
  ),
  /**
   * The cloud's own bound on a process reaction (packages/cloud/src/main.ts, default 5000), read here only to refuse
   * one that would cut an iSMS send short: past it the dispatcher records `timed out` while the SMS still lands, with
   * a code whose hash was never stored. One second of room for hashing and recording after the send.
   */
  REACT_TIMEOUT_MS: z.coerce
    .number()
    .default(5_000)
    .refine(
      (ms) => ms >= ISMS_TOTAL_TIMEOUT_MS + 1_000,
      `iSMS gives one send up to ${String(ISMS_TOTAL_TIMEOUT_MS)} ms across its hosts, so REACT_TIMEOUT_MS must be at least ${String(ISMS_TOTAL_TIMEOUT_MS + 1_000)} (set ${String(ISMS_TOTAL_TIMEOUT_MS + 1_000)}): the dispatcher would record timed out while the code still lands`,
    ),
});

export const adapters = defineAdapters(oneTimeCode, {
  sms: realAdapter({
    env: SmsEnv,
    build: (env) =>
      smsGatewayAdapter({
        template: (code) => env.SMS_TEMPLATE.replaceAll('{code}', code),
        vendor: genericJsonGateway({ endpoint: new URL(env.SMS_GATEWAY_URL), apiKey: env.SMS_GATEWAY_API_KEY, senderId: env.SMS_SENDER_ID }),
      }),
  }),
  isms: realAdapter({
    env: IsmsEnv,
    runsIn: { environments: ['production'], because: 'it sends a real SMS to a real phone' },
    build: (env, { warn }) =>
      smsGatewayAdapter({ template: (code) => env.SMS_TEMPLATE.replaceAll('{code}', code), vendor: ismsGateway({ username: env.ISMS_USERNAME, password: env.ISMS_PASSWORD, warn }) }),
  }),
  staging: realAdapter({
    env: z.object({}),
    runsIn: { environments: ['local', 'test', 'staging'], because: 'it answers code 123456 to anyone' },
    build: () => stagingAdapter(),
  }),
});
