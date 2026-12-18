import { CheckFailure, defineCrowd, payloadOf, type CrowdContext, type CrowdPerson } from '@makan/cli/kit';
import { oneTimeCode } from '../../../seams/one-time-code/port/index.ts';
import { feature } from '../domain/index.ts';
import { LANGUAGES } from '@makan/contracts/client';
import { DEFAULT_CRM_SETTINGS } from '../domain/values.ts';

/**
 * crm's crowds (`pos crm crowd <name>`): the launch night at the hoarding,
 * every person scanning their own printed card at the same moment from one
 * venue Wi-Fi.
 */
const SOURCE = 'crowd-test';
/** How long a person waits for the code to be recorded as sent before joining fails them: past a database restart (up to a minute) and the dispatcher's next poll. */
const CODE_WAIT_MS = 90_000;
const customer = { kind: 'customer' } as const;

interface PrintedCards {
  readonly printRunId: string;
  readonly codes: readonly string[];
}

const randomSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'.charAt(byte % 64)).join('');

const accepted = <T extends { outcome: string }>(step: string, answer: T): T => {
  if (answer.outcome !== 'accepted') throw new CheckFailure(`${step}: ${JSON.stringify(answer)}`);
  return answer;
};

export const cardSignUps = defineCrowd(feature, 'card-sign-ups', {
  intent: 'Every person scans their own printed card, asks for a code, and joins with it: each must end a member holding the card reward.',
  async setup(t: CrowdContext<typeof feature>, count): Promise<PrintedCards> {
    const offer = accepted(
      'publish offer',
      await t.run('publish offer', { name: 'Crowd test reward', terms: { benefit: { kind: 'free grams', grams: 100 }, window: null, minSpendSen: null, foodOnly: false, validity: { kind: 'days', days: 30 }, startsOn: null, orderTypes: ['dine in', 'takeaway'] } }),
    );
    const offerId = String(payloadOf(offer, 'offer published')['offerId']);
    const campaign = accepted(
      'set campaign',
      await t.run('set campaign', { offerIds: [offerId], campaign: { name: 'Crowd test cards', distribution: { kind: 'by card' }, entry: { from: '2026-01-01', until: null, window: null }, cap: null, budgetSen: null } }),
    );
    const campaignId = String(payloadOf(campaign, 'campaign set')['campaignId']);
    const printed = accepted('print cards', await t.run('print cards', { campaignId, prefix: 'CROWD-', digits: 5, ranges: [{ count, offerId }], secret: randomSecret() }));
    const payload = payloadOf(printed, 'cards printed') as { printRunId: string; cards: readonly { code: string }[] };
    return { printRunId: payload.printRunId, codes: payload.cards.map((card) => card.code) };
  },
  async person(t, cards, who) {
    const card = { printRun: cards.printRunId, card: cards.codes[who.index] ?? '' };
    await t.run('open join page', { source: SOURCE, ...card }, customer);
    const kinds = await signUp(t, who, card);
    if (!kinds.includes('card claimed')) throw new CheckFailure(`join: no card claimed (events ${kinds.join(', ')})`);
  },
});

export const signUps = defineCrowd(feature, 'sign-ups', {
  intent: 'Every person asks for a code and joins from the hoarding QR, with no card: run in waves (--at-once) it seeds a group with as many members as asked.',
  setup: () => Promise.resolve(null),
  async person(t, _none, who) {
    await signUp(t, who, {});
  },
});

/** A person asks for a code for their phone and joins with it once it is sent; answers the event kinds the join emitted. Profiles vary with the index, so filters have something to tell apart. */
async function signUp(t: CrowdContext<typeof feature>, who: CrowdPerson, card: { readonly printRun?: string; readonly card?: string }): Promise<readonly string[]> {
  const started = accepted('start sign-up', await t.run('start sign-up', { phone: who.phone, source: SOURCE, ...card }, customer));
  const challengeId = String(payloadOf(started, 'sign-up code requested')['challengeId']);
  const deadline = Date.now() + CODE_WAIT_MS;
  const code = who.code ?? (await observedCode(t, who.phone, deadline));
  const profile = { name: 'Crowd Test', gender: who.index % 2 === 0 ? 'female' : 'male', birthday: { day: (who.index % 28) + 1, month: (who.index % 12) + 1 }, yearOfBirth: 1960 + (who.index % 45), language: LANGUAGES[who.index % LANGUAGES.length] ?? 'en' } as const;
  let noticeVersion: string = DEFAULT_CRM_SETTINGS.noticeVersion;
  for (;;) {
    const joined = await t.run('join', { challengeId, code, ...profile, consent: { noticeVersion, channels: { whatsapp: who.index % 3 === 0, sms: false } }, ...card }, customer);
    if (joined.outcome === 'refused' && joined.refusal === 'no code sent' && Date.now() < deadline) {
      await t.wait(1_000);
      continue;
    }
    if (joined.outcome === 'refused' && joined.refusal === 'notice outdated' && typeof joined.detail?.['inForce'] === 'string' && noticeVersion !== joined.detail['inForce']) {
      noticeVersion = joined.detail['inForce'];
      continue;
    }
    if (joined.outcome !== 'accepted') throw new CheckFailure(`join: ${JSON.stringify(joined)}`);
    const kinds = joined.events.map((event) => event.kind);
    if (!kinds.includes('member joined')) throw new CheckFailure(`join: no member joined (events ${kinds.join(', ')})`);
    return kinds;
  }
}

/** The code the target's one-time-code emulator sent to `phone`, waiting for the dispatcher to send it; fails past `deadline`, as on a target whose codes cannot be observed. */
async function observedCode(t: CrowdContext<typeof feature>, phone: string, deadline: number): Promise<string> {
  for (;;) {
    const code = (await t.observe(oneTimeCode, phone) as { code?: string } | undefined)?.code;
    if (code !== undefined) return code;
    if (Date.now() >= deadline) throw new CheckFailure(`start sign-up: no code observed within ${String(CODE_WAIT_MS / 1000)}s; on a target whose codes cannot be observed, pass --code`);
    await t.wait(250);
  }
}
