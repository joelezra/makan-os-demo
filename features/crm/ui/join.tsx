import { useEffect, useRef, useState } from 'react';
import { DAYS_IN_MONTH, type MarketFacts } from '@makan/contracts/client';
import {
  BrandBar,
  Button,
  ChoiceField,
  ExternalLink,
  FieldGroup,
  Form,
  InlineAction,
  Notice,
  sayFailure,
  Row,
  Screen,
  Section,
  Select,
  Stack,
  Text,
  TextField,
  WithToken,
  command,
  fieldProblem,
  locale,
  navigate,
  newCommandId,
  newSecret,
  strings,
  type PageProps,
  type Problem,
  type WireOutcome,
  publicPath,
} from '@makan/command-center/kit';
import type { feature as crm } from '../domain/index.ts';
import { DEFAULT_CRM_SETTINGS, GENDERS, INVITE_CODE_PATTERN, routes, SOURCE_TAG_PATTERN, type ParsedPhone } from '../domain/values.ts';
import { CAMPAIGN_TAKEN, cashbackCodeOf, cashbackFragment, claimOf, claimQuery, printedCardOf, voucherOf, type Claim } from './claim.ts';
import { controllerOf, faceFor, marketOfFaces, useFaces } from './face.ts';
import { keepPass, storedPass } from './pass.ts';
import { CodeField, PhoneStep, useResendWait, useStartSignUp, type FormProblem } from './sign-up.tsx';
import { t } from './strings.ts';
import { INVITE_SOURCE, INVITE_UTM, utmOf, utmParams, type Utm } from './utm.ts';

/**
 * `/join/:groupId?s=<source tag>` (routes.join): the public sign-up page, with
 * `&v=<offer>` from one voucher's QR of a campaign, `&d=<draw>` from a voucher
 * station or `&b=<print run>&c=<code>` from a printed card. A
 * `customer` actor, no session; state lives in the page only.
 *
 *   0. opened                  -> crm/open-join-page { source, draw? | printRun, card }, once per load:
 *                                 a printed card's scan, or a row in the command outcome log. Its answer is
 *                                 read for one case only: 'unknown group' (no one opened the link's group)
 *                                 puts "this link is not valid" in place of the form.
 *   1. phone                   -> crm/start-sign-up { phone, source, utm?, offer?, printRun?, card? }; keeps the challenge id.
 *                                 Members and strangers get the same answer here.
 *   2. code                    -> crm/verify-sign-up-code { challengeId, code, pass }, sent as the sixth digit lands.
 *                                 A wrong code stays here, with the tries left; "Change number" goes back to 1.
 *                                 A phone that is already a member is signed in with the same code
 *                                 (crm/sign-in-member) and goes to the member page, with the link's voucher;
 *                                 a number whose member was erased stays here ("cannot join again").
 *   3. details, consent        -> crm/join { challengeId, pass, name, gender, birthday, yearOfBirth, consent, language, invite? },
 *                                 with no code: the challenge was verified for this pass. A code that ran out
 *                                 meanwhile (its expiry plus 30 minutes) sends the person back to 2.
 *   4. done                    -> the member page, with the vouchers the join gave.
 *
 * A browser that holds a member pass skips all of it: the member page takes
 * the link's voucher with no code. The pass is made once per page load, sent
 * with the verify and again with the join or sign-in, and kept in this browser
 * only: it is what lets the details join with no code, so the challenge id
 * alone is no credential.
 *
 * Every field must be filled to join, and none is labelled required: name,
 * gender (female or male), the birthday as three selects (day, month and
 * year), and marketing consent per channel, each a yes or no with
 * neither picked at first, so "no" is a choice the person makes (PDPA). The
 * invite code is the one field that may stay empty, and it is not labelled
 * optional either. No email is asked. The language of the page is sent with
 * the join, asked nothing: the member's messages go out in it. The switch over refusals is
 * exhaustive over the refusals the manifest declares for `join`, so a new
 * refusal is a compile error here.
 */
type JoinRefusal = (typeof crm)['commands']['join']['refuses'][number];

/** What the page is built with before the group changes its crm settings (a customer reads no projection). A stale page is told so by `notice outdated`. */
const SETTINGS = DEFAULT_CRM_SETTINGS;
/** How many years back the year of birth offers. */
const YEARS_OFFERED = 100;

/** The days of a month in a year: 29 February only in a leap year. */
const daysIn = (month: number, year: number): number =>
  month === 2 && !(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 28 : (DAYS_IN_MONTH[month - 1] ?? 0);

type Gender = (typeof GENDERS)[number];
/** A marketing channel's answer: none until the person picks one. */
type Answer = 'yes' | 'no' | '';
const ANSWERS = ['yes', 'no'] as const;

/** The source tag when the link carries none or an invalid one. */
const DEFAULT_SOURCE = 'direct';

type Step =
  | { readonly name: 'phone' }
  | {
      readonly name: 'code';
      readonly phone: ParsedPhone;
      readonly challengeId: string;
      /** When the latest code was asked for: the resend button counts down from it. */
      readonly sentAt: number;
      /** Why the details page sent the person back here, said at the top of the code page. */
      readonly note?: FormProblem;
    }
  | { readonly name: 'details'; readonly phone: ParsedPhone; readonly challengeId: string }
  | { readonly name: 'erased' }
  | { readonly name: 'unknown group' };

/** On to the member page, saying how the visitor got there and which campaign vouchers were withheld, and why. */
function toMemberPage(groupId: string, welcome: 'joined' | 'back', outcome: WireOutcome, brand: string | null, claim: Claim | null) {
  const reasons = outcome.outcome === 'accepted' ? outcome.events.filter((e) => e.kind === 'voucher withheld').map((e) => String((e.payload as { reason?: unknown }).reason)) : [];
  // Through a link, not a draw or a card, only a campaign of one voucher per member withholds as already entered.
  const withheld = reasons.map((reason) => (claim === null && reason === 'already entered' ? CAMPAIGN_TAKEN : reason));
  navigate(
    publicPath(
      routes.member,
      { groupId },
      {
        welcome,
        ...(withheld.length > 0 && { withheld: withheld.join(',') }),
        ...(brand !== null && { brand }),
      },
    ) + cashbackFragment(),
    { replace: true },
  );
}

export default function JoinPage({ params: { groupId }, query }: PageProps<typeof routes.join>) {
  const source = query.get('s');
  const code = query.get('r');
  const invite = code !== null && INVITE_CODE_PATTERN.test(code) ? code : null;
  // A member's short invite link names only `r`: it counts as their long link did (utm.ts).
  const shortInvite = source === null && invite !== null;
  const tag = source !== null && SOURCE_TAG_PATTERN.test(source) ? source : shortInvite ? INVITE_SOURCE : DEFAULT_SOURCE;
  const claim = claimOf(query);
  const utm = utmOf(query) ?? (shortInvite ? INVITE_UTM : null);
  const offer = voucherOf(query);
  const faces = useFaces(groupId);
  const brand = query.get('brand');
  const face = faceFor(faces, brand);
  const known = storedPass(groupId) !== null;
  const [cashback] = useState(() => cashbackCodeOf(location.hash) !== null);
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phoneInput, setPhoneInput] = useState('');
  const [country, setCountry] = useState<string | null>(null);
  /** The browser's member pass to be: the code page verifies the challenge for it, and the join or sign-in keeps it. */
  const pass = useRef(newSecret());

  const linkInvalid = step.name === 'unknown group';
  useEffect(() => {
    document.title = linkInvalid ? t.join.linkInvalidTitle : t.join.tabTitle(face?.name ?? null);
  }, [face, linkInvalid]);

  // The open is recorded once per page load, before anything else happens on it (R-018): a printed card's scan is the first moment makan-os can know of it.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    command(groupId, 'crm', 'open-join-page', { source: tag, ...(claim !== null && 'draw' in claim ? { draw: claim.draw } : printedCardOf(claim)) }, newCommandId()).then(
      (outcome) => {
        if (outcome.outcome === 'unknown group') setStep({ name: 'unknown group' });
      },
      () => undefined,
    );
  }, [groupId, tag, claim]);

  useEffect(() => {
    if (known)
      navigate(
        publicPath(
          routes.member,
          { groupId },
          {
            ...(claim !== null ? claimQuery(claim) : tag === DEFAULT_SOURCE ? {} : { s: tag, ...(offer !== null && { v: offer }) }),
            ...(utm !== null && utmParams(utm)),
            ...(brand !== null && { brand }),
          },
        ) + cashbackFragment(),
        { replace: true },
      );
  }, [groupId, known, tag, claim, brand, utm, offer]);

  if (known) return null;

  const head =
    step.name === 'code'
      ? {
          title: t.join.codeTitle,
          lead: (
            <>
              <WithToken text={t.join.codeSentTo(step.phone.display)} keep={step.phone.display} />{' '}
              <InlineAction
                onClick={() => {
                  setStep({ name: 'phone' });
                }}
              >
                {t.join.changeNumber}
              </InlineAction>
            </>
          ),
        }
      : step.name === 'details'
        ? { title: t.join.detailsTitle, lead: <WithToken text={t.join.detailsLead(step.phone.display)} keep={step.phone.display} /> }
        : step.name === 'erased'
        ? { title: t.join.erasedTitle, lead: t.join.erasedBody }
        : step.name === 'unknown group'
          ? { title: t.join.linkInvalidTitle, lead: t.join.linkInvalidBody }
          : cashback
            ? { title: t.join.cashbackTitle, lead: t.join.cashbackLead }
            : { title: t.join.title, lead: t.join.lead };

  return (
    <Screen kind="guest" title={head.title} lead={head.lead} focusTitle={step.name === 'erased' || step.name === 'unknown group'} bar={<BrandBar face={face} sub={t.join.brandSub} />}>
      {step.name === 'phone' && faces !== null && (
        <PhoneStep
          market={faces.market}
          groupId={groupId}
          source={tag}
          utm={utm}
          offer={offer}
          card={printedCardOf(claim)}
          phoneInput={phoneInput}
          onPhoneInput={setPhoneInput}
          country={country}
          onCountry={setCountry}
          onSent={(phone, challengeId) => {
            setStep({
              name: 'code',
              phone,
              challengeId,
              sentAt: Date.now(),
            });
          }}
        />
      )}
      {step.name === 'code' && (
        <CodeStep
          key={step.challengeId}
          market={marketOfFaces(faces)}
          brand={brand}
          groupId={groupId}
          source={tag}
          utm={utm}
          offer={offer}
          claim={claim}
          pass={pass.current}
          step={step}
          onResent={(challengeId) => {
            setStep({ name: 'code', phone: step.phone, challengeId, sentAt: Date.now() });
          }}
          onVerified={() => {
            setStep({ name: 'details', phone: step.phone, challengeId: step.challengeId });
          }}
          onRestart={() => {
            setStep({ name: 'phone' });
          }}
          onDone={setStep}
        />
      )}
      {step.name === 'details' && (
        <DetailsStep
          brand={brand}
          controller={controllerOf(faces)}
          groupId={groupId}
          invite={invite}
          claim={claim}
          pass={pass.current}
          step={step}
          onCodeAgain={(note) => {
            // The wait is over: the code page offers a new code at once.
            setStep({ name: 'code', phone: step.phone, challengeId: step.challengeId, sentAt: 0, note });
          }}
          onRestart={() => {
            setStep({ name: 'phone' });
          }}
          onDone={setStep}
        />
      )}
    </Screen>
  );
}

// --- step 2: the code -------------------------------------------------------

type VerifyRefusal = (typeof crm)['commands']['verify sign-up code']['refuses'][number];

function CodeStep(props: {
  readonly groupId: string;
  /** The market the phone was read in: what a resend's error names. */
  readonly market: MarketFacts;
  readonly source: string;
  readonly utm: Utm | null;
  /** The voucher a voucher's own QR names, or null. */
  readonly offer: string | null;
  readonly claim: Claim | null;
  /** The brand the person came through, carried on to the member page. */
  readonly brand: string | null;
  readonly pass: string;
  readonly step: Extract<Step, { name: 'code' }>;
  readonly onResent: (challengeId: string) => void;
  readonly onVerified: () => void;
  readonly onRestart: () => void;
  readonly onDone: (step: Step) => void;
}) {
  const { step } = props;
  const start = useStartSignUp(props.groupId, props.source, props.market, props.utm, props.offer, printedCardOf(props.claim));
  const [code, setCode] = useState('');
  const [error, setError] = useState<Problem>();
  const [problem, setProblem] = useState<FormProblem | undefined>(step.note);
  /** A resend's answer, shown under the boxes: the new code sent, or why none was. */
  const [resendNote, setResendNote] = useState<{ readonly tone: 'info' | 'error'; readonly text: string }>();
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  /** The verify in flight, by its code: a retry after a dropped connection reuses its command id, another code gets a new one. */
  const pending = useRef<{ readonly code: string; readonly id: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const wait = useResendWait(props.groupId, step.challengeId, step.sentAt);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const resend = async () => {
    if (resending) return;
    setResending(true);
    setProblem(undefined);
    setResendNote(undefined);
    try {
      const answer = await start(step.phone);
      if ('challengeId' in answer) {
        setCode('');
        setError(undefined);
        props.onResent(answer.challengeId);
        setResendNote({ tone: 'info', text: t.join.resent });
        input.current?.focus();
      } else if (answer.waitSeconds !== undefined) {
        wait.holdFor(answer.waitSeconds);
      } else if (answer.action === 'locked') {
        setProblem(answer);
      } else {
        setResendNote({ tone: 'error', text: answer.message });
      }
    } finally {
      setResending(false);
    }
  };

  /** A phone that is already a member: signed in with the code the verify left unused. */
  const signIn = async (typed: string) => {
    try {
      const outcome = await command(props.groupId, 'crm', 'sign-in-member', { challengeId: step.challengeId, code: typed, pass: props.pass, ...props.claim }, newCommandId());
      if (outcome.outcome === 'accepted' && outcome.events.some((e) => e.kind === 'member pass issued')) {
        keepPass(props.groupId, props.pass);
        toMemberPage(props.groupId, 'back', outcome, props.brand, props.claim);
        return;
      }
      if (outcome.outcome === 'refused' && outcome.refusal === 'code expired') setProblem({ message: t.join.codeExpired, action: 'resend' });
      else setProblem({ message: sayFailure(outcome), action: 'restart' });
    } catch (failure) {
      setProblem({ message: sayFailure(failure) });
    }
    setBusy(false);
  };

  const verify = async (typed: string) => {
    if (busy) return;
    setProblem(undefined);
    setResendNote(undefined);
    if (!/^\d{6}$/.test(typed)) {
      setError(fieldProblem(t.join.codeInvalid));
      input.current?.focus();
      return;
    }
    if (pending.current?.code !== typed) pending.current = { code: typed, id: newCommandId() };
    setBusy(true);
    try {
      const outcome = await command(props.groupId, 'crm', 'verify-sign-up-code', { challengeId: step.challengeId, code: typed, pass: props.pass }, pending.current.id);
      pending.current = null;
      const verified = outcome.outcome === 'accepted' ? (outcome.events.find((e) => e.kind === 'sign-up code verified')?.payload as { member?: unknown } | undefined) : undefined;
      if (verified !== undefined) {
        if (verified.member === true) {
          await signIn(typed);
          return;
        }
        props.onVerified();
        return;
      }
      setBusy(false);
      answer(outcome);
    } catch (failure) {
      // No answer, or an answer that broke while it was read: said, never left in silence (the kit's sayFailure).
      setBusy(false);
      setProblem({ message: sayFailure(failure) });
    }
  };

  const answer = (outcome: WireOutcome) => {
    switch (outcome.outcome) {
      case 'accepted': {
        const rejected = outcome.events.find((e) => e.kind === 'sign-up code rejected')?.payload as { attempt?: number } | undefined;
        setError(fieldProblem(t.join.codeWrong(SETTINGS.maxAttempts - (rejected?.attempt ?? SETTINGS.maxAttempts))));
        setCode('');
        input.current?.focus();
        return;
      }
      case 'refused':
        answerRefusal(outcome.refusal as VerifyRefusal);
        return;
      case 'invalid':
        setError(fieldProblem(t.join.codeInvalid));
        return;
      case 'rate limited':
        setProblem({ message: `${strings.common.rateLimited(outcome.retryAfterSeconds)} ${strings.common.rateLimitedHint}` });
        return;
      default:
        setProblem({ message: sayFailure(outcome) });
    }
  };

  const answerRefusal = (refusal: VerifyRefusal) => {
    switch (refusal) {
      case 'member erased':
        props.onDone({ name: 'erased' });
        return;
      case 'code expired':
        setProblem({ message: t.join.codeExpired, action: 'resend' });
        return;
      case 'too many attempts':
        setProblem({ message: t.join.tooManyAttempts, action: 'locked' });
        return;
      case 'no code sent':
        setProblem({ message: t.join.noCodeSent, action: 'resend' });
        return;
      case 'challenge used':
      case 'unknown challenge':
        setProblem({ message: t.join.challengeGone, action: 'restart' });
        return;
    }
    refusal satisfies never;
    // A refusal a newer cloud added while this tab stayed open.
    setProblem({ message: sayFailure({ outcome: 'refused', refusal }), action: 'restart' });
  };

  const problemAction = (action: FormProblem['action']) => {
    switch (action) {
      case 'resend':
        return (
          <Button type="button" variant="secondary" busy={resending} onClick={() => void resend()}>
            {t.join.resend}
          </Button>
        );
      case 'restart':
        return (
          <Button type="button" variant="secondary" onClick={props.onRestart}>
            {t.join.startAgain}
          </Button>
        );
      case 'reload':
      case 'locked':
      case undefined:
        return undefined;
    }
  };

  return (
    <Section>
      <Form onSubmit={() => void verify(code)} submit={t.join.verify} busy={busy} busyLabel={t.join.verifying}>
        {problem !== undefined && (
          <Notice tone="error" action={problemAction(problem.action)}>
            {problem.message}
          </Notice>
        )}
        <CodeField
          ref={input}
          code={code}
          error={error}
          onCode={setCode}
          onComplete={(typed) => void verify(typed)}
          wait={wait}
          resending={resending}
          onResend={() => void resend()}
          locked={problem?.action === 'locked'}
        />
        {resendNote !== undefined && !(wait.failed && resendNote.tone === 'info') && <Notice tone={resendNote.tone}>{resendNote.text}</Notice>}
      </Form>
    </Section>
  );
}

// --- step 3: details, consent -------------------------------------------------

/** The fields a join can find a problem with, each shown under its own field. */
type Field = 'name' | 'gender' | 'birthday' | 'invite' | 'whatsapp' | 'sms';

function DetailsStep(props: {
  readonly groupId: string;
  readonly invite: string | null;
  readonly claim: Claim | null;
  /** The brand the person came through, carried on to the member page. */
  readonly brand: string | null;
  /** Who keeps the data the notice is about: the group. */
  readonly controller: string;
  /** The pass the code page verified the challenge for: the join sends it in place of the code, and keeps it. */
  readonly pass: string;
  readonly step: Extract<Step, { name: 'details' }>;
  /** Back to the code page, saying why: the code ran out or was never verified for this pass. */
  readonly onCodeAgain: (note: FormProblem) => void;
  readonly onRestart: () => void;
  readonly onDone: (step: Step) => void;
}) {
  const { step } = props;
  const [name, setName] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [year, setYear] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [whatsapp, setWhatsapp] = useState<Answer>('');
  const [sms, setSms] = useState<Answer>('');
  /** The invite code the link carried, until the join finds nobody holds it: then it is typed in the field, to fix. */
  const [linkedInvite, setLinkedInvite] = useState(props.invite);
  const [inviteTyped, setInviteTyped] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, Problem | undefined>>>({});
  const [problem, setProblem] = useState<FormProblem>();
  const [busy, setBusy] = useState(false);
  const pendingJoin = useRef<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const daySelect = useRef<HTMLSelectElement>(null);
  const inviteInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInput.current?.focus();
  }, []);

  useEffect(() => {
    if (errors.invite !== undefined) inviteInput.current?.focus();
  }, [errors.invite]);

  const submit = async () => {
    if (busy) return;
    setProblem(undefined);
    const found: Partial<Record<Field, Problem>> = {};
    const typedInvite = inviteTyped.trim().toUpperCase().replace(/[\s-]/g, '');
    if (typedInvite !== '' && !INVITE_CODE_PATTERN.test(typedInvite)) found.invite = fieldProblem(t.join.inviteInvalid);
    if (name.trim() === '') found.name = fieldProblem(t.join.nameRequired);
    if (gender === '') found.gender = fieldProblem(t.join.genderRequired);
    if (day === '' || month === '' || year === '') found.birthday = fieldProblem(t.join.birthdayIncomplete);
    else if (Number(day) > daysIn(Number(month), Number(year))) found.birthday = fieldProblem(t.join.birthdayNoSuchDate);
    if (whatsapp === '') found.whatsapp = fieldProblem(t.join.marketingRequired);
    if (sms === '') found.sms = fieldProblem(t.join.marketingRequired);
    setErrors(found);
    if (found.name !== undefined) {
      nameInput.current?.focus();
      return;
    }
    if (found.gender !== undefined) return;
    if (found.birthday !== undefined) {
      daySelect.current?.focus();
      return;
    }
    if (Object.keys(found).length > 0) return;
    const invite = linkedInvite ?? (typedInvite === '' ? null : typedInvite);

    const body = {
      challengeId: step.challengeId,
      name: name.trim(),
      gender,
      birthday: { day: Number(day), month: Number(month) },
      yearOfBirth: Number(year),
      consent: {
        noticeVersion: SETTINGS.noticeVersion,
        channels: { whatsapp: whatsapp === 'yes', sms: sms === 'yes' },
      },
      language: locale(),
      pass: props.pass,
      ...(invite !== null && { invite }),
      ...props.claim,
    };
    pendingJoin.current ??= newCommandId();
    setBusy(true);
    try {
      const outcome = await command(props.groupId, 'crm', 'join', body, pendingJoin.current);
      pendingJoin.current = null;
      setBusy(false);
      answerJoin(outcome);
    } catch (error) {
      // No answer, or an answer that broke while it was read: said, never left in silence (the kit's sayFailure).
      setBusy(false);
      setProblem({ message: sayFailure(error) });
    }
  };

  const answerJoin = (outcome: WireOutcome) => {
    switch (outcome.outcome) {
      case 'accepted': {
        if (outcome.events.some((e) => e.kind === 'member joined')) {
          keepPass(props.groupId, props.pass);
          toMemberPage(props.groupId, 'joined', outcome, props.brand, props.claim);
          return;
        }
        setProblem({ message: sayFailure(outcome), action: 'restart' });
        return;
      }
      case 'refused':
        answerRefusal(outcome.refusal as JoinRefusal);
        return;
      case 'invalid': {
        const paths = new Set(outcome.issues.map((issue) => issue.path.split('.')[0]));
        if (paths.has('name')) {
          setErrors({ name: fieldProblem(strings.common.unexpected) });
          nameInput.current?.focus();
        } else if (paths.has('birthday')) setErrors({ birthday: fieldProblem(t.join.birthdayNoSuchDate) });
        else setProblem({ message: sayFailure(outcome) });
        return;
      }
      case 'rate limited':
        setProblem({
          message: `${strings.common.rateLimited(outcome.retryAfterSeconds)} ${strings.common.rateLimitedHint}`,
        });
        return;
      default:
        setProblem({ message: sayFailure(outcome) });
    }
  };

  const answerRefusal = (refusal: JoinRefusal) => {
    switch (refusal) {
      case 'member erased':
        props.onDone({ name: 'erased' });
        return;
      case 'unknown invite code':
        if (linkedInvite !== null) {
          setInviteTyped(linkedInvite);
          setLinkedInvite(null);
        }
        setErrors({ invite: fieldProblem(t.join.inviteUnknown) });
        return;
      // The code ran out while the details were typed: a new one, then the details again.
      case 'code expired':
      case 'no code sent':
        props.onCodeAgain({ message: t.join.codeExpired, action: 'resend' });
        return;
      case 'too many attempts':
        props.onCodeAgain({ message: t.join.tooManyAttempts, action: 'locked' });
        return;
      // Joined by someone else in the meantime, or not verified for this pass: the code again, which signs a member in.
      case 'code not verified':
      case 'already a member':
        props.onCodeAgain({ message: t.join.codeNotVerified });
        return;
      case 'notice outdated':
        setProblem({ message: t.join.noticeOutdated, action: 'reload' });
        return;
      case 'challenge used':
      case 'unknown challenge':
        setProblem({ message: t.join.challengeGone, action: 'restart' });
        return;
    }
    refusal satisfies never;
    // A refusal a newer cloud added while this tab stayed open: the page loaded again is the newer one.
    setProblem({ message: sayFailure({ outcome: 'refused', refusal }), action: 'reload' });
  };

  const problemAction = (action: FormProblem['action']) => {
    switch (action) {
      case 'restart':
        return (
          <Button type="button" variant="secondary" onClick={props.onRestart}>
            {t.join.startAgain}
          </Button>
        );
      case 'reload':
        return (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              location.reload();
            }}
          >
            {t.join.reload}
          </Button>
        );
      case 'resend':
      case 'locked':
      case undefined:
        return undefined;
    }
  };

  return (
    <Section>
      <Form onSubmit={() => void submit()} submit={t.join.submit} busy={busy} busyLabel={t.join.submitting}>
        <Section look="plain" title={t.join.detailsHeading}>
          <TextField
            ref={nameInput}
            label={t.join.nameLabel}
            error={errors.name}
            required
            type="text"
            autoComplete="given-name"
            maxLength={80}
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <ChoiceField
            legend={t.join.genderLabel}
            look="chips"
            error={errors.gender}
            options={GENDERS.map((value) => ({ value, label: t.join.genders[value] }))}
            value={gender}
            onValue={setGender}
          />
          <FieldGroup legend={t.join.birthdayLabel} error={errors.birthday}>
            {(invalid) => (
              <Row gap="tight">
                <Select
                  ref={daySelect}
                  label={t.join.day}
                  name="birthday-day"
                  value={day}
                  aria-invalid={invalid || undefined}
                  onChange={(event) => {
                    setDay(event.target.value);
                  }}
                >
                  <option value="">{t.join.day}</option>
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i + 1} value={String(i + 1)}>
                      {String(i + 1)}
                    </option>
                  ))}
                </Select>
                <Select
                  label={t.join.month}
                  grow={1.2}
                  name="birthday-month"
                  value={month}
                  aria-invalid={invalid || undefined}
                  onChange={(event) => {
                    setMonth(event.target.value);
                  }}
                >
                  <option value="">{t.join.month}</option>
                  {t.join.monthsShort.map((label, i) => (
                    <option key={label} value={String(i + 1)}>
                      {label}
                    </option>
                  ))}
                </Select>
                <Select
                  label={t.join.year}
                  grow={1.1}
                  name="year-of-birth"
                  value={year}
                  aria-invalid={invalid || undefined}
                  onChange={(event) => {
                    setYear(event.target.value);
                  }}
                >
                  <option value="">{t.join.year}</option>
                  {Array.from({ length: YEARS_OFFERED }, (_, i) => String(new Date().getFullYear() - i)).map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </Row>
            )}
          </FieldGroup>
          {linkedInvite === null && (
            <TextField
              ref={inviteInput}
              label={t.join.inviteLabel}
              hint={t.join.inviteHint}
              error={errors.invite}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              name="invite"
              value={inviteTyped}
              onChange={(event) => {
                setInviteTyped(event.target.value.toUpperCase());
                setErrors({ ...errors, invite: undefined });
              }}
            />
          )}
        </Section>

        <Section look="inset" title={t.join.noticeHeading}>
          <Stack gap="tight">
            {t.join.notice(props.controller).map((paragraph) => (
              <Text key={paragraph} tone="muted">
                {paragraph}
              </Text>
            ))}
            <Text>
              <ExternalLink href={publicPath(routes.privacy, { groupId: props.groupId }, { lang: locale() })}>{t.join.noticeFull}</ExternalLink>
            </Text>
          </Stack>
        </Section>

        <Section look="plain" title={t.join.marketingHeading} lead={t.join.marketingLead(props.controller)}>
          <ChoiceField
            legend={t.join.marketingWhatsApp}
            look="chips"
            error={errors.whatsapp}
            options={ANSWERS.map((value) => ({ value, label: t.join.marketingAnswers[value] }))}
            value={whatsapp}
            onValue={setWhatsapp}
          />
          <ChoiceField
            legend={t.join.marketingSms}
            look="chips"
            error={errors.sms}
            options={ANSWERS.map((value) => ({ value, label: t.join.marketingAnswers[value] }))}
            value={sms}
            onValue={setSms}
          />
        </Section>

        {problem !== undefined && (
          <Notice tone="error" action={problemAction(problem.action)}>
            {problem.message}
          </Notice>
        )}
        <Text tone="caption">{t.join.agreement}</Text>
      </Form>
    </Section>
  );
}
