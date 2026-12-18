import { useCallback, useEffect, useState } from 'react';
import { ActionList, ActionRow, Button, ChoiceField, Chip, DetailSheet, Form, Loading, Notice, SheetBody, TextAreaField, fieldProblem, type PageProps } from '@makan/command-center/kit';
import { ALERT_OUTCOMES, REASON_MOST, type routes } from '../domain/values.ts';
import { KitchenPage, issue, type At } from './kitchen.tsx';
import { itemNames, openAlerts, whyOf, type OpenAlert } from './kitchen-alerts.ts';
import { t } from './strings.ts';

type Outcome = (typeof ALERT_OUTCOMES)[number];

const READ_EVERY_MS = 15_000;

/** `/kitchen/alerts` (routes.alerts): the items the kitchen can't make (K31) at every outlet the staff member reads, each named by its outlet when the group has more than one; a manager closes each as swapped or refunded (`close kitchen alert`), and every kitchen screen clears it. Home's Kitchen lines link here. */
export default function AlertsPage({ groupId }: PageProps<typeof routes.alerts>) {
  return (
    <KitchenPage groupId={groupId} here="alerts" title={t.alerts.title} lead={t.alerts.lead} everyOutlet>
      {(at) => <Alerts at={at} />}
    </KitchenPage>
  );
}

interface Data {
  readonly alerts: readonly OpenAlert[];
  readonly names: ReadonlyMap<string, string>;
}

function Alerts({ at }: { readonly at: At }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [closing, setClosing] = useState<OpenAlert | null>(null);

  const load = useCallback(() => {
    Promise.all([openAlerts(at.groupId), itemNames(at.groupId)]).then(
      ([alerts, names]) => {
        setData({ alerts, names });
        setFailed(false);
      },
      () => {
        setFailed(true);
      },
    );
  }, [at]);

  useEffect(() => {
    load();
    const every = setInterval(load, READ_EVERY_MS);
    return () => {
      clearInterval(every);
    };
  }, [load]);

  if (data === null) return failed ? <Notice tone="error">{t.common.loadFailed}</Notice> : <Loading label={t.common.loading} />;
  const itemOf = (alert: OpenAlert) => data.names.get(alert.raised.item) ?? t.alerts.anItem;
  const outletNames = at.outlets.length > 1 ? new Map(at.outlets.map((row) => [row.outletId, row.name])) : new Map<string, string>();
  const lineOf = (alert: OpenAlert) => {
    const outlet = outletNames.get(alert.outletId);
    return outlet === undefined ? itemOf(alert) : t.home.atOutlet(outlet, itemOf(alert));
  };

  return (
    <>
      {failed && <Notice tone="error">{t.common.loadFailed}</Notice>}
      {data.alerts.length === 0 ? (
        <Notice tone="info">{t.alerts.empty}</Notice>
      ) : (
        <ActionList label={t.alerts.title}>
          {data.alerts.map((alert) => (
            <ActionRow
              key={`${alert.outletId} ${alert.ticketId} ${alert.unit.part} ${String(alert.unit.position)}`}
              title={t.orders.buzzer(alert.raised.callNumber, alert.online)}
              line={lineOf(alert)}
              chips={
                <>
                  <Chip tone="warn">{whyOf(alert.raised.why)}</Chip>
                  <Chip>{t.alerts.since(at.format.time(alert.raised.at))}</Chip>
                </>
              }
              action={
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={t.alerts.closeOf(alert.raised.callNumber, alert.online)}
                  onClick={() => {
                    setClosing(alert);
                  }}
                >
                  {t.alerts.close}
                </Button>
              }
            />
          ))}
        </ActionList>
      )}
      <DetailSheet
        open={closing !== null}
        onClose={() => {
          setClosing(null);
        }}
        title={closing === null ? '' : t.alerts.sheetTitle(closing.raised.callNumber, closing.online, itemOf(closing))}
      >
        {closing !== null && (
          <SheetBody>
            <CloseForm
              at={at}
              alert={closing}
              label={t.alerts.sheetTitle(closing.raised.callNumber, closing.online, itemOf(closing))}
              onDone={() => {
                setClosing(null);
                load();
              }}
            />
          </SheetBody>
        )}
      </DetailSheet>
    </>
  );
}

function CloseForm({ at, alert, label, onDone }: { readonly at: At; readonly alert: OpenAlert; readonly label: string; readonly onDone: () => void }) {
  const [outcome, setOutcome] = useState<Outcome>(ALERT_OUTCOMES[0]);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const noteNeeded = alert.raised.why.reason === 'other' && alert.raised.why.note === null;

  const save = async () => {
    const trimmed = note.trim();
    if ((noteNeeded && trimmed === '') || trimmed.length > REASON_MOST) {
      setProblem(trimmed === '' ? t.alerts.noteNeeded : t.refused['note too long']);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(at.groupId, 'close-kitchen-alert', { outletId: alert.outletId, ticketId: alert.ticketId, part: alert.unit.part, position: alert.unit.position, outcome, ...(trimmed !== '' && { note: trimmed }) });
    setBusy(false);
    if (issued.kind === 'done' || (issued.kind === 'refused' && issued.refusal === 'alert closed')) onDone();
    else if (issued.kind === 'refused' && issued.refusal.startsWith('note')) setProblem(issued.refusal === 'note required' ? t.alerts.noteNeeded : issued.words);
    else setFailure(issued.words);
  };

  return (
    <Form label={label} onSubmit={() => void save()} submit={t.alerts.submit} busy={busy} busyLabel={t.alerts.closing} failure={failure}>
      <ChoiceField
        legend={t.alerts.outcome}
        look="list"
        options={ALERT_OUTCOMES.map((value) => ({ value, label: t.alerts.outcomes[value] }))}
        value={outcome}
        onValue={(value) => {
          setOutcome(value);
        }}
      />
      <TextAreaField
        label={t.alerts.note}
        hint={t.alerts.noteHint}
        {...(!noteNeeded && { optionalLabel: t.alerts.optional })}
        value={note}
        maxLength={REASON_MOST}
        error={problem === undefined ? undefined : fieldProblem(problem)}
        onChange={(event) => {
          setNote(event.target.value);
          setProblem(undefined);
        }}
      />
    </Form>
  );
}
