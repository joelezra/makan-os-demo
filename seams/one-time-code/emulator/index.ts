import { defineEmulator, type EmulatorControls, type Phone } from '@makan/contracts';
import { oneTimeCode, type ONE_TIME_CODE_SCENARIOS, type OneTimeCodeAdapter, type OneTimeCodeChannel, type OneTimeCodeDelivery } from '../port/index.ts';

type Scenario = (typeof ONE_TIME_CODE_SCENARIOS)[number];

interface SentCode {
  readonly to: Phone;
  readonly channel: OneTimeCodeChannel;
  readonly idempotencyKey: string;
  readonly code: string;
}

export interface OneTimeCodeEmulator extends OneTimeCodeAdapter, EmulatorControls<Scenario, SentCode> {
  /** The last code "sent" to a phone, for the Playwright journey and the CLI check to type back. */
  lastCodeFor(phone: Phone): string | undefined;
  /** What a later emulator needs to continue from here: plain JSON, for the CLI's `--state` directory. */
  state(): OneTimeCodeEmulatorState;
}

export interface OneTimeCodeEmulatorState {
  readonly scenario: Scenario;
  readonly sent: readonly SentCode[];
}

export interface OneTimeCodeEmulatorOptions {
  /** Continue from another emulator's `state()`. */
  readonly restored?: OneTimeCodeEmulatorState;
  /**
   * The code for the next send, given how many codes were sent before it. Only
   * for a test that needs distinct codes; every other caller gets EMULATOR_CODE.
   */
  readonly code?: (sentBefore: number) => string;
}

type Request = Parameters<OneTimeCodeAdapter['send']>[0];
type Script = (request: Request, nextCode: () => string) => OneTimeCodeDelivery;

/** The code the emulator sends, every time: what a tester types in a test or local environment. Never sent by a real adapter. */
export const EMULATOR_CODE = '123456';
const DELAY_MS = 2_000;

/** The emulator's script, one entry per scenario it can play. `arm` refuses any other name. */
const SCRIPTS: Readonly<Record<Scenario, { readonly script: Script; readonly delayMs: number }>> = {
  delivered: { script: (_request, nextCode) => ({ status: 'sent', code: nextCode() }), delayMs: 0 },
  'gateway-down': { script: () => ({ status: 'not delivered', reason: 'gateway down' }), delayMs: 0 },
  'number-rejected': { script: () => ({ status: 'not delivered', reason: 'number rejected' }), delayMs: 0 },
  delayed: { script: (_request, nextCode) => ({ status: 'sent', code: nextCode() }), delayMs: DELAY_MS },
};

/**
 * Scripted per scenario, deterministic: every code sent is EMULATOR_CODE
 * (123456), so a tester, a test and `pnpm dev` all type the same code, unless
 * `options.code` asks for others. `idempotencyKey` repeats return the same
 * answer (the real adapters that can dedupe behave the same; the ones that
 * cannot are documented as such).
 *
 *  delivered        -> { sent, code }
 *  gateway-down     -> { not delivered, 'gateway down' }
 *  number-rejected  -> { not delivered, 'number rejected' }
 *  delayed          -> resolves after 2 s with { sent, code }
 *
 * A scenario stays armed until the next `arm` or `reset`. `observed()` lists
 * the codes actually "sent"; a failed delivery or a deduped repeat sends none.
 *
 * `options.restored` continues from another emulator's `state()`: the armed
 * scenario, the codes sent (so the per-key answers, and the count a custom
 * `code` is given, carry on). A failed delivery's answer is not kept, so its
 * key is answered afresh.
 */
export function oneTimeCodeEmulator(options: OneTimeCodeEmulatorOptions = {}): OneTimeCodeEmulator {
  const { restored, code = () => EMULATOR_CODE } = options;
  let scenario: Scenario = restored?.scenario ?? 'delivered';
  let sent: SentCode[] = [...(restored?.sent ?? [])];
  let byKey = new Map<string, OneTimeCodeDelivery>(sent.map((s) => [s.idempotencyKey, { status: 'sent', code: s.code }]));

  const deliver = (request: Request): OneTimeCodeDelivery => {
    const seen = byKey.get(request.idempotencyKey);
    if (seen) return seen;
    const delivery = SCRIPTS[scenario].script(request, () => code(sent.length));
    if (delivery.status === 'sent') sent.push({ ...request, code: delivery.code });
    byKey.set(request.idempotencyKey, delivery);
    return delivery;
  };

  return {
    send(request) {
      // A scenario is read when the send is asked for, so re-arming during a delay does not change it.
      const { delayMs } = SCRIPTS[scenario];
      const delivery = deliver(request);
      if (delayMs === 0) return Promise.resolve(delivery);
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(delivery);
        }, delayMs);
      });
    },
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the one-time code emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...sent],
    lastCodeFor: (phone) => sent.findLast((s) => s.to === phone)?.code,
    state: () => ({ scenario, sent: [...sent] }),
    reset() {
      scenario = 'delivered';
      sent = [];
      byKey = new Map();
    },
  };
}

/** The part packages/emulators composes (its generated src/seams.gen.ts): the emulator set keys it by `oneTimeCode.name`. */
export const emulator = defineEmulator({
  seam: oneTimeCode,
  create: (restored?: OneTimeCodeEmulatorState) => oneTimeCodeEmulator(restored ? { restored } : {}),
  state: (emulator: OneTimeCodeEmulator) => emulator.state(),
  banner: `One-time code: ${EMULATOR_CODE} (local emulator, no SMS is sent)`,
});
