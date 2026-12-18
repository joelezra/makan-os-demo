import { useEffect, useState } from 'react';
import { BrandBar, Button, Notice, NumberedList, RichText, Screen, Section, Stack, Text, locale, type PageProps } from '@makan/command-center/kit';
import { boldRuns, cashbackTermsIn, type CashbackTermsSet, type routes } from '../domain/values.ts';
import { formatOf, useFaces } from './face.ts';
import { t } from './strings.ts';
import { crm } from './reads.ts';

/**
 * The group's cashback terms in full: the title, the numbered points with
 * their bold runs, the closing line and the date they were last updated, in
 * the page's language when the group set it, else in English. Public, with
 * a link of its own, so a receipt, a poster or a message can point here as
 * well as the cashback (i) on the member card.
 */
export default function CashbackTermsPage({ params: { groupId } }: PageProps<typeof routes.cashbackTerms>) {
  const faces = useFaces(groupId);
  const format = formatOf(faces);
  const [terms, setTerms] = useState<CashbackTermsSet | null | 'failed' | undefined>(undefined);

  useEffect(() => {
    void crm.show(groupId, 'cashback-terms').then(
      (outcome) => {
        setTerms(outcome.outcome === 'rows' ? (outcome.rows[0]?.terms ?? null) : 'failed');
      },
      () => {
        setTerms('failed');
      },
    );
  }, [groupId]);

  const bar = <BrandBar face={faces?.group ?? null} sub={t.join.brandSub} />;
  if (terms === 'failed')
    return (
      <Screen kind="guest" title={t.cashbackTerms.title} bar={bar}>
        <Notice
          tone="error"
          action={
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                location.reload();
              }}
            >
              {t.join.reload}
            </Button>
          }
        >
          {t.cashbackTerms.failed}
        </Notice>
      </Screen>
    );
  const shown = terms === undefined ? undefined : cashbackTermsIn(terms, locale());
  if (shown === undefined)
    return (
      <Screen kind="guest" title={t.cashbackTerms.title} bar={bar}>
        {null}
      </Screen>
    );
  if (shown === null)
    return (
      <Screen kind="guest" title={t.cashbackTerms.title} bar={bar}>
        <Text tone="muted">{t.cashbackTerms.none}</Text>
      </Screen>
    );
  return (
    <Screen kind="guest" title={shown.title} balanceTitle lead={t.cashbackTerms.updatedOn(format.day(shown.updatedOn))} bar={bar}>
      <Section look="plain">
        <Stack>
          <NumberedList items={shown.points.map((point, at) => <RichText key={at} line={boldRuns(point)} />)} />
          {shown.closing !== undefined && (
            <Text pretty>
              <RichText line={boldRuns(shown.closing)} />
            </Text>
          )}
        </Stack>
      </Section>
    </Screen>
  );
}
