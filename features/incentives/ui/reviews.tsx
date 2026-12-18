import { useState } from 'react';
import { Form, Notice, Row, Screen, Section, SelectField, Table, Text, TextField, ToSignIn, Unanswered, fieldProblem, newCommandId, sayNoAnswer, useShown, type PageProps, type Problem } from '@makan/command-center/kit';
import type { routes } from '../domain/values.ts';
import { format, incentives, incentivesSends, useOffice, type IncentivesRow } from './reads.ts';
import { t } from './strings.ts';

type ReviewLine = IncentivesRow<'google-reviews'>['reviews'][number] & { readonly outletId: string; readonly reviewedOn: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STARS = [1, 2, 3, 4, 5] as const;

/**
 * `/incentives/reviews` (routes.googleReviews): a manager enters a Google
 * review's stars for an outlet and the day it was left, and sees the reviews
 * already entered (A9).
 */
export default function GoogleReviewsPage({ groupId }: PageProps<typeof routes.googleReviews>) {
  const words = t.reviews;
  const { staff, outlets, outletName } = useOffice(groupId);
  const shown = useShown(incentives, groupId, 'google-reviews', { limit: 500 });
  const [picked, setPicked] = useState('');
  const outletId = picked === '' ? (outlets.rows[0]?.outletId ?? '') : picked;
  const [day, setDay] = useState(() => format.today());
  const [stars, setStars] = useState('5');
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [recorded, setRecorded] = useState(false);
  const [commandId, setCommandId] = useState(newCommandId);

  const lines: readonly ReviewLine[] = shown.rows
    .flatMap((row) => row.reviews.map((review) => ({ ...review, outletId: row.outletId, reviewedOn: row.reviewedOn })))
    .sort((a, b) => b.reviewedOn.localeCompare(a.reviewedOn) || b.at.localeCompare(a.at));

  const record = async () => {
    if (!DAY.test(day)) {
      setProblem(fieldProblem(words.dayMissing));
      return;
    }
    setBusy(true);
    setFailure(undefined);
    setRecorded(false);
    const answer = await incentivesSends.issue(groupId, 'record google review', { reviewId: commandId, outletId, reviewedOn: day, stars: Number(stars) }, commandId, { rereads: ['google-reviews'] });
    setBusy(false);
    if (answer instanceof Unanswered) {
      setFailure(sayNoAnswer(answer));
      return;
    }
    setCommandId(newCommandId());
    if (answer.outcome !== 'accepted') {
      setFailure(answer.outcome === 'refused' && answer.refusal === 'day not yet traded' ? words.notTraded : t.common.failed);
      return;
    }
    setRecorded(true);
    shown.reread();
  };

  return (
    <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {shown.state === 'signed out' && <ToSignIn />}
      {shown.state === 'failed' && <Notice tone="error">{t.common.loadFailed}</Notice>}
      {outlets.state === 'rows' && outlets.rows.length === 0 && <Notice tone="info">{t.common.noOutlets}</Notice>}
      {outletId !== '' && (
        <Form onSubmit={() => void record()} submit={words.record} busy={busy} busyLabel={t.common.saving} failure={failure}>
          <Row fill>
            <SelectField
              label={words.outlet}
              value={outletId}
              onChange={(event) => {
                setPicked(event.target.value);
              }}
            >
              {outlets.rows.map((outlet) => (
                <option key={outlet.outletId} value={outlet.outletId}>
                  {outlet.name}
                </option>
              ))}
            </SelectField>
            <TextField
              label={words.day}
              type="date"
              width="short"
              error={problem}
              value={day}
              onChange={(event) => {
                setDay(event.target.value);
                setProblem(undefined);
              }}
            />
            <SelectField
              label={words.stars}
              value={stars}
              onChange={(event) => {
                setStars(event.target.value);
              }}
            >
              {STARS.map((count) => (
                <option key={count} value={String(count)}>
                  {String(count)}
                </option>
              ))}
            </SelectField>
          </Row>
        </Form>
      )}
      {recorded && <Notice tone="info">{words.recorded}</Notice>}
      <Section title={words.recent} look="plain">
        {lines.length === 0 ? (
          <Text tone="muted">{words.none}</Text>
        ) : (
          <Table
            columns={[
              { label: words.day, cell: (line: ReviewLine) => ({ text: format.day(line.reviewedOn), tone: 'figures', nowrap: true }) },
              { label: words.outlet, cell: (line: ReviewLine) => ({ text: outletName(line.outletId) }) },
              { label: words.stars, cell: (line: ReviewLine) => ({ text: String(line.stars), tone: 'figures' }) },
              { label: words.by, cell: (line: ReviewLine) => ({ text: format.dateTime(line.at), tone: 'muted', nowrap: true }) },
            ]}
            rows={lines}
            keyOf={(line) => line.reviewId}
            rowTestId="google-review"
          />
        )}
      </Section>
    </Screen>
  );
}
