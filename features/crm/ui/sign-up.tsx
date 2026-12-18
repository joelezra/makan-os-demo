import { useEffect, useRef, useState, type RefObject } from 'react';
import { CodeBoxes, Form, PhoneField, Section, command, fieldProblem, newCommandId, noteFailure, sayFailure, strings, type Problem, type WireOutcome } from '@makan/command-center/kit';
import { MARKET_CODES, type MarketFacts } from '@makan/contracts/client';
import { DEFAULT_CRM_SETTINGS, dialCountries, parsePhoneInput, type ParsedPhone } from '../domain/values.ts';
import type { feature as crmFeature } from '../domain/index.ts';
import type { PrintedCard } from './claim.ts';
import { t } from './strings.ts';
import type { Utm } from './utm.ts';
import { crm } from './reads.ts';

export interface FormProblem {
  readonly message: string;
  /** `locked`: the phone's wrong tries for the day are spent, so no action is offered and the code's resend is hidden. */
  readonly action?: 'resend' | 'restart' | 'reload' | 'locked';
  /** On `resend too soon`: the cloud's real wait, which the resend button counts down instead of saying it. */
  readonly waitSeconds?: number;
}

/** start-sign-up, with the command id kept until an answer arrives (a retry after a dropped connection reuses it), the utm triple and the voucher (`offer`) of the link the page was opened by, and the printed card it was opened with. */
export function useStartSignUp(groupId: string, source: string, market: MarketFacts, utm: Utm | null = null, offer: string | null = null, card?: PrintedCard) {
  const pending = useRef<{ phone: string; id: string } | null>(null);
  return async (phone: ParsedPhone): Promise<{ readonly challengeId: string } | FormProblem> => {
    if (pending.current?.phone !== phone.e164) pending.current = { phone: phone.e164, id: newCommandId() };
    try {
      const outcome = await command(groupId, 'crm', 'start-sign-up', { phone: phone.e164, source, ...(utm !== null && { utm }), ...(offer !== null && { offer }), ...card }, pending.current.id);
      pending.current = null;
      return answer(outcome);
    } catch (error) {
      // No answer, or an answer that broke while it was read: said, never left in silence (the kit's sayFailure).
      return { message: sayFailure(error) };
    }
  };

  function answer(outcome: WireOutcome): { readonly challengeId: string } | FormProblem {
    switch (outcome.outcome) {
      case 'accepted': {
        const challengeId = (outcome.events[0]?.payload as { challengeId?: unknown } | undefined)?.challengeId;
        return typeof challengeId === 'string' ? { challengeId } : { message: sayFailure(outcome) };
      }
      case 'refused': {
        if (outcome.detail?.['wrongCodes'] === true) return { message: t.join.tooManyAttempts, action: 'locked' };
        const message = refusalMessage(outcome.refusal, outcome.detail?.['retryAfterSeconds']);
        const wait = outcome.detail?.['retryAfterSeconds'];
        return outcome.refusal === 'resend too soon' && typeof wait === 'number' ? { message, waitSeconds: Math.max(1, Math.ceil(wait)) } : { message };
      }
      case 'invalid':
        return {
          message: outcome.issues.some((issue) => issue.path === 'phone') ? t.join.phoneInvalid(market.phone.example) : sayFailure(outcome),
        };
      case 'rate limited':
        return {
          message: `${strings.common.rateLimited(outcome.retryAfterSeconds)} ${strings.common.rateLimitedHint}`,
        };
      case 'unknown group':
        return { message: t.join.linkInvalid };
      default:
        return { message: sayFailure(outcome) };
    }
  }
}

/** Every country a number can be of, read once: the picker's list. */
const COUNTRIES = dialCountries();

/**
 * The phone, on its own card: the country (the page's market until the
 * person picks another, the group's markets pinned on top), then the
 * national number. The screen around it says what the step is for.
 */
export function PhoneStep(props: {
  readonly groupId: string;
  readonly source: string;
  readonly utm?: Utm | null;
  readonly offer?: string | null;
  readonly phoneInput: string;
  readonly onPhoneInput: (value: string) => void;
  /** The country picked, or null for the market's own. */
  readonly country: string | null;
  readonly onCountry: (code: string) => void;
  readonly onSent: (phone: ParsedPhone, challengeId: string) => void;
  /** Where the page is: its country is the one a number is read in until another is picked. */
  readonly market: MarketFacts;
  /** The printed card the page was opened with: the code asked for is timed from its scan. */
  readonly card?: PrintedCard | undefined;
}) {
  const start = useStartSignUp(props.groupId, props.source, props.market, props.utm ?? null, props.offer ?? null, props.card);
  const [fieldError, setFieldError] = useState<Problem>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const country = props.country ?? props.market.phone.country;
  const example = country === props.market.phone.country ? props.market.phone.example : null;
  const pinned = [props.market.market, ...MARKET_CODES.filter((code) => code !== props.market.market)];

  const submit = async () => {
    if (busy) return;
    setProblem(undefined);
    const phone = parsePhoneInput(props.phoneInput, props.market.market, country);
    if (phone?.mobile !== true) {
      setFieldError(fieldProblem(t.join.phoneInvalid(example)));
      input.current?.focus();
      return;
    }
    setFieldError(undefined);
    setBusy(true);
    try {
      const answer = await start(phone);
      if ('challengeId' in answer) props.onSent(phone, answer.challengeId);
      else setProblem(answer.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <Form onSubmit={() => void submit()} submit={t.join.sendCode} busy={busy} busyLabel={t.join.sending} failure={problem}>
        <PhoneField
          ref={input}
          label={t.join.phoneLabel}
          hint={t.join.phoneHint(example)}
          error={fieldError}
          countries={COUNTRIES}
          pinned={pinned}
          country={country}
          onCountry={(code) => {
            props.onCountry(code);
            input.current?.focus();
          }}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          name="phone"
          value={props.phoneInput}
          onChange={(event) => {
            props.onPhoneInput(event.target.value);
          }}
        />
      </Form>
    </Section>
  );
}

/** The page cannot read the group's settings, so the button counts down crm's default; a press before the group's own wait is up is answered `resend too soon` with the seconds left, which `holdFor` counts down instead. */
const RESEND_AFTER_SECONDS = DEFAULT_CRM_SETTINGS.resendAfterSeconds;
/** How often the page asks whether its code reached the phone while it counts down. */
const DELIVERY_POLL_MS = 2_000;

export interface ResendWait {
  /** Seconds until the resend button works; 0 once it does. */
  readonly secondsLeft: number;
  /** The gateway could not send the code: the button works at once and the page says so. */
  readonly failed: boolean;
  /** Count down the cloud's real wait instead (a `resend too soon`). */
  readonly holdFor: (seconds: number) => void;
}

/**
 * The resend button's wait after the code asked for at `since` (Joel,
 * 2026-10-30: greyed, counting down 30 s, again after each resend). While it
 * counts, the page reads its own challenge's `code-delivery` every 2 s until
 * the code was sent or not delivered; on not delivered the wait ends at once,
 * since the cloud holds no phone after a failed send.
 */
export function useResendWait(groupId: string, challengeId: string, since: number): ResendWait {
  const [wait, setWait] = useState({ since, until: since + RESEND_AFTER_SECONDS * 1000, failed: false });
  const [now, setNow] = useState(since);
  // A new request restarts the count (React's way to reset state on a new prop, without an effect).
  if (wait.since !== since) {
    setWait({ since, until: since + RESEND_AFTER_SECONDS * 1000, failed: false });
    setNow(Date.now());
  }

  useEffect(() => {
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (at >= wait.until) clearInterval(timer);
    };
    const timer = setInterval(tick, 250);
    tick();
    return () => {
      clearInterval(timer);
    };
  }, [wait.until]);

  useEffect(() => {
    const run = { stopped: false };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      // A read after the count ends tells nothing: the button works by then.
      if (Date.now() >= since + RESEND_AFTER_SECONDS * 1000) return;
      try {
        const answer = await crm.show(groupId, 'code-delivery', { challengeId });
        const delivery = answer.outcome === 'rows' ? answer.rows[0]?.delivery : undefined;
        if (run.stopped || delivery === 'sent') return;
        if (delivery === 'not delivered') {
          setWait((current) => (current.since === since ? { ...current, until: Date.now(), failed: true } : current));
          return;
        }
      } catch (error) {
        // The poll stops; an error that is not a missing answer is reported.
        noteFailure(error);
        return;
      }
      timer = setTimeout(() => void read(), DELIVERY_POLL_MS);
    };
    timer = setTimeout(() => void read(), DELIVERY_POLL_MS / 2);
    return () => {
      run.stopped = true;
      clearTimeout(timer);
    };
  }, [groupId, challengeId, since]);

  return {
    secondsLeft: Math.max(0, Math.ceil((wait.until - now) / 1000)),
    failed: wait.failed,
    holdFor: (seconds) => {
      const at = Date.now();
      setNow(at);
      setWait((current) => ({ ...current, until: at + seconds * 1000, failed: false }));
    },
  };
}

/** The one-time code as six boxes, under the screen's lead that names the phone, with the resend right under them, greyed with its countdown. Only digits go in, six at most; `onComplete` is told the code as its last digit lands. */
export function CodeField({
  ref,
  code,
  error,
  onCode,
  onComplete,
  wait,
  resending,
  onResend,
  locked = false,
}: {
  readonly ref: RefObject<HTMLInputElement | null>;
  readonly code: string;
  readonly error: Problem | undefined;
  readonly onCode: (code: string) => void;
  readonly onComplete?: (code: string) => void;
  readonly wait: ResendWait;
  readonly resending: boolean;
  readonly onResend: () => void;
  /** The phone may have no new code today: the resend is not offered. */
  readonly locked?: boolean;
}) {
  return (
    <CodeBoxes
      ref={ref}
      label={t.join.codeLabel}
      error={error ?? (wait.failed ? fieldProblem(t.join.notDelivered) : undefined)}
      value={code}
      onValue={onCode}
      {...(onComplete !== undefined && { onComplete })}
      {...(!locked && { resend: { label: wait.secondsLeft > 0 ? t.join.resendIn(wait.secondsLeft) : t.join.resend, disabled: wait.secondsLeft > 0, busy: resending, onClick: onResend } })}
    />
  );
}

/**
 * What the page says for each refusal `start sign-up` declares: exhaustive,
 * so a new refusal is a compile error here. The two per-phone refusals say
 * the real wait from the answer's `retryAfterSeconds` (Joel, 2026-10-29:
 * never a flat lockout).
 */
function refusalMessage(refusal: string, retryAfterSeconds: unknown): string {
  const declared = refusal as (typeof crmFeature)['commands']['start sign-up']['refuses'][number];
  const seconds = typeof retryAfterSeconds === 'number' ? Math.max(1, Math.ceil(retryAfterSeconds)) : null;
  switch (declared) {
    case 'resend too soon':
      return t.join.resendIn(seconds ?? DEFAULT_CRM_SETTINGS.resendAfterSeconds);
    case 'too many codes':
      return t.join.tooManyCodes(seconds);
    case 'code budget spent':
      return t.join.codeBudgetSpent;
    case 'offer not in campaign':
      return t.join.voucherGone;
  }
  declared satisfies never;
  // A refusal a newer cloud added while this tab stayed open.
  return sayFailure({ outcome: 'refused', refusal });
}
