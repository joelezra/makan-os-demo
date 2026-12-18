import { useEffect, useState } from 'react';
import { Button, Checkbox, Form, Notice, Row, Screen, Section, SelectField, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type PageProps, type Problem } from '@makan/command-center/kit';
import { AMOUNT_SEN, BAD_REVIEW_STARS, MEASURES, MONTHLY_CAP_SEN, MOST_RULES, TARGET_PERCENT, type Measure, type routes } from '../domain/values.ts';
import { format, incentives, incentivesSends, useOffice } from './reads.ts';
import { t } from './strings.ts';

interface RuleLine {
  readonly ruleId: string;
  readonly name: string;
  readonly measure: Measure;
  readonly target: string;
  readonly amount: string;
  readonly outletIds: readonly string[];
}

const NAME_LENGTH = 40;

const senOf = (text: string, range: { readonly min: number; readonly max: number }): number | null => {
  if (!/^\d+(\.\d{1,2})?$/.test(text.trim())) return null;
  const sen = Math.round(Number(text.trim()) * 100);
  return sen >= range.min && sen <= range.max ? sen : null;
};

const ringgitOf = (sen: number): string => (sen / 100).toFixed(2);

const blankRule = (): RuleLine => ({ ruleId: newCommandId(), name: '', measure: 'department on time', target: String(TARGET_PERCENT.default), amount: ringgitOf(AMOUNT_SEN.default), outletIds: [] });

const starsChoices = Array.from({ length: BAD_REVIEW_STARS.max - BAD_REVIEW_STARS.min + 1 }, (_unused, at) => BAD_REVIEW_STARS.min + at);

/**
 * `/incentives/rules` (routes.incentiveRules): the group's incentive rules,
 * each with its measure, target, what it earns and its outlets, the monthly
 * cap per crew member, the stars below which a Google review is bad and
 * whether a month's totals wait for a sign-off (J02, A8, A11).
 */
export default function IncentiveRulesPage({ groupId }: PageProps<typeof routes.incentiveRules>) {
  const words = t.rules;
  const { staff, outlets } = useOffice(groupId);
  const shown = useShown(incentives, groupId, 'incentive-rules');
  const latest = shown.rows[0]?.versions.at(-1);
  const [rules, setRules] = useState<readonly RuleLine[]>([]);
  const [cap, setCap] = useState(ringgitOf(MONTHLY_CAP_SEN.default));
  const [stars, setStars] = useState(String(BAD_REVIEW_STARS.default));
  const [signOff, setSignOff] = useState(false);
  const [problem, setProblem] = useState<{ readonly rules?: string; readonly cap?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [commandId, setCommandId] = useState(newCommandId);

  useEffect(() => {
    if (latest === undefined) return;
    setRules(latest.rules.map((rule) => ({ ruleId: rule.ruleId, name: rule.name, measure: rule.measure, target: rule.targetPercent === null ? '' : String(rule.targetPercent), amount: ringgitOf(rule.amountSen), outletIds: rule.outletIds })));
    setCap(ringgitOf(latest.monthlyCapSen));
    setStars(String(latest.badReviewStars));
    setSignOff(latest.payoutSignOff);
  }, [latest]);

  const save = async () => {
    const parsed = rules.map((line) => {
      const targetPercent = line.measure === 'no bad review' ? null : Number(line.target);
      const targetFits = targetPercent === null || (/^\d+$/.test(line.target.trim()) && targetPercent >= TARGET_PERCENT.min && targetPercent <= TARGET_PERCENT.max);
      return { line, targetPercent, targetFits, amountSen: senOf(line.amount, AMOUNT_SEN) };
    });
    const names = rules.map((line) => line.name.trim().toLowerCase());
    const monthlyCapSen = senOf(cap, MONTHLY_CAP_SEN);
    const rulesProblem = names.some((name) => name === '')
      ? words.nameMissing
      : new Set(names).size !== names.length
        ? words.namedTwice
        : parsed.some((rule) => !rule.targetFits)
          ? words.targetInvalid
          : parsed.some((rule) => rule.amountSen === null)
            ? words.amountInvalid
            : undefined;
    setProblem({ ...(rulesProblem === undefined ? {} : { rules: rulesProblem }), ...(monthlyCapSen === null ? { cap: fieldProblem(words.capInvalid) } : {}) });
    if (rulesProblem !== undefined || monthlyCapSen === null) return;
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    const body = {
      rules: parsed.map(({ line, targetPercent, amountSen }) => ({ ruleId: line.ruleId, name: line.name.trim(), measure: line.measure, targetPercent, amountSen: amountSen ?? 0, outletIds: [...line.outletIds] })),
      monthlyCapSen,
      badReviewStars: Number(stars),
      payoutSignOff: signOff,
    };
    const answer = await incentivesSends.issue(groupId, 'set incentive rules', body, commandId, { rereads: ['incentive-rules'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    setCommandId(newCommandId());
    if (answer.outcome !== 'accepted') {
      setFailure(answer.outcome === 'refused' && answer.refusal === 'rule named twice' ? words.namedTwice : answer.outcome === 'refused' && answer.refusal === 'target does not fit the measure' ? words.targetInvalid : t.common.failed);
      return;
    }
    setSaved(true);
    shown.reread();
  };

  const setRule = (index: number, line: RuleLine) => {
    setRules(rules.map((old, at) => (at === index ? line : old)));
    setProblem({});
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {shown.state === 'signed out' && <ToSignIn />}
      {shown.state === 'failed' && <Notice tone="error">{t.common.loadFailed}</Notice>}
      {latest !== undefined && <Text tone="muted">{words.inForce(format.day(latest.from))}</Text>}
      <Form onSubmit={() => void save()} submit={words.save} busy={busy} busyLabel={t.common.saving} failure={failure}>
        {rules.map((line, index) => (
          <Section key={line.ruleId} title={line.name.trim() === '' ? words.rule : line.name} look="plain">
            <Row fill>
              <TextField
                label={words.name}
                maxLength={NAME_LENGTH}
                value={line.name}
                onChange={(event) => {
                  setRule(index, { ...line, name: event.target.value });
                }}
              />
              <SelectField
                label={words.measure}
                value={line.measure}
                onChange={(event) => {
                  const measure = MEASURES.find((each) => each === event.target.value) ?? line.measure;
                  setRule(index, { ...line, measure, target: measure === 'no bad review' ? '' : line.target === '' ? String(TARGET_PERCENT.default) : line.target });
                }}
              >
                {MEASURES.map((measure) => (
                  <option key={measure} value={measure}>
                    {t.measures[measure]}
                  </option>
                ))}
              </SelectField>
            </Row>
            <Row fill>
              {line.measure !== 'no bad review' ? (
                <TextField
                  label={words.target}
                  hint={words.targetHint(TARGET_PERCENT.min, TARGET_PERCENT.max)}
                  inputMode="numeric"
                  width="short"
                  value={line.target}
                  onChange={(event) => {
                    setRule(index, { ...line, target: event.target.value });
                  }}
                />
              ) : null}
              <TextField
                label={words.amount}
                hint={words.amountHint(format.money(AMOUNT_SEN.max))}
                inputMode="decimal"
                width="short"
                value={line.amount}
                onChange={(event) => {
                  setRule(index, { ...line, amount: event.target.value });
                }}
              />
            </Row>
            <Text tone="muted">{line.outletIds.length === 0 ? `${words.outlets}: ${words.everyOutlet}` : words.outlets}</Text>
            <Row>
              {outlets.rows.map((outlet) => (
                <Checkbox
                  key={outlet.outletId}
                  label={outlet.name}
                  checked={line.outletIds.includes(outlet.outletId)}
                  onChange={(event) => {
                    setRule(index, { ...line, outletIds: event.target.checked ? [...line.outletIds, outlet.outletId] : line.outletIds.filter((id) => id !== outlet.outletId) });
                  }}
                />
              ))}
            </Row>
            <Button
              variant="secondary"
              onClick={() => {
                setRules(rules.filter((_line, at) => at !== index));
                setProblem({});
              }}
            >
              {words.remove}
            </Button>
          </Section>
        ))}
        {problem.rules !== undefined && <Notice tone="error">{problem.rules}</Notice>}
        {rules.length < MOST_RULES && (
          <Button
            variant="secondary"
            onClick={() => {
              setRules([...rules, blankRule()]);
            }}
          >
            {words.add}
          </Button>
        )}
        <TextField
          label={words.cap}
          hint={words.capHint(format.money(MONTHLY_CAP_SEN.max))}
          error={problem.cap}
          inputMode="decimal"
          width="short"
          value={cap}
          onChange={(event) => {
            setCap(event.target.value);
            setProblem({});
          }}
        />
        <SelectField
          label={words.stars}
          hint={words.starsHint(BAD_REVIEW_STARS.min, BAD_REVIEW_STARS.max)}
          value={stars}
          onChange={(event) => {
            setStars(event.target.value);
          }}
        >
          {starsChoices.map((count) => (
            <option key={count} value={String(count)}>
              {String(count)}
            </option>
          ))}
        </SelectField>
        <Checkbox
          label={words.signOff}
          hint={words.signOffHint}
          checked={signOff}
          onChange={(event) => {
            setSignOff(event.target.checked);
          }}
        />
      </Form>
      {saved && <Notice tone="info">{words.saved}</Notice>}
    </Screen>
  );
}
