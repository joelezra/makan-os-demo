import { useEffect, useState } from 'react';
import { Form, Notice, Row, Screen, Section, SelectField, Table, Unanswered, command, currentStaff, newCommandId, reader, sayNoAnswer, toSignIn, type PageProps, type SignedIn } from '@makan/command-center/kit';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { DEFAULT_FAILED_PAYMENT_LIMIT, DEFAULT_RECEIPT_PRINTING, FAILED_PAYMENT_LIMITS, RECEIPT_PRINTINGS, type ReceiptPrinting, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('bill-and-receipt');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);
const LIMITS = Array.from({ length: FAILED_PAYMENT_LIMITS.most - FAILED_PAYMENT_LIMITS.least + 1 }, (_, at) => FAILED_PAYMENT_LIMITS.least + at);

interface OutletLimit {
  readonly outletId: string;
  readonly name: string;
  readonly limit: number;
  readonly printing: ReceiptPrinting;
}

async function outletLimits(groupId: string): Promise<readonly OutletLimit[] | null> {
  const [outlets, limits, printings] = await Promise.all([organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }), reads.show(groupId, 'failed-payment-limits'), reads.show(groupId, 'receipt-printing')]);
  if (outlets.outcome !== 'rows' || limits.outcome !== 'rows' || printings.outcome !== 'rows') return null;
  const set = new Map(limits.rows.map((row) => [row.outletId, row.limit]));
  const printing = new Map(printings.rows.map((row) => [row.outletId, row.printing]));
  return outlets.rows.map((outlet) => ({ outletId: outlet.outletId, name: outlet.name, limit: set.get(outlet.outletId) ?? DEFAULT_FAILED_PAYMENT_LIMIT, printing: printing.get(outlet.outletId) ?? DEFAULT_RECEIPT_PRINTING }));
}

function ReceiptPrintingForm({ groupId, outlets, saved: reload }: { readonly groupId: string; readonly outlets: readonly OutletLimit[]; readonly saved: (outletId: string) => Promise<void> }) {
  const words = t.settings.receipts;
  const [outletId, setOutletId] = useState(outlets[0]?.outletId ?? '');
  const [printing, setPrinting] = useState<ReceiptPrinting>(outlets[0]?.printing ?? DEFAULT_RECEIPT_PRINTING);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);
  const submit = async () => {
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const outcome = await command(groupId, 'bill-and-receipt', 'set-receipt-printing', { outletId, printing }, newCommandId());
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (outcome.outcome !== 'accepted') {
        setFailure(outcome.outcome === 'refused' && outcome.refusal === 'unknown outlet' ? t.settings.unknownOutlet : t.settings.failed);
        return;
      }
      setSaved(true);
      await reload(outletId);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.settings.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={words.change} lead={words.help}>
      {saved && <Notice tone="info">{words.saved}</Notice>}
      <Form onSubmit={() => void submit()} submit={t.settings.save} busy={busy} busyLabel={t.settings.saving} failure={failure}>
        <Row fill>
          <SelectField
            label={t.settings.outlet}
            value={outletId}
            onChange={(event) => {
              const id = event.target.value;
              setOutletId(id);
              setSaved(false);
              const row = outlets.find((outlet) => outlet.outletId === id);
              if (row !== undefined) setPrinting(row.printing);
            }}
          >
            {outlets.map((outlet) => (
              <option key={outlet.outletId} value={outlet.outletId}>
                {outlet.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={words.printing}
            value={printing}
            onChange={(event) => {
              const picked = RECEIPT_PRINTINGS.find((one) => one === event.target.value);
              if (picked !== undefined) setPrinting(picked);
              setSaved(false);
            }}
          >
            {RECEIPT_PRINTINGS.map((one) => (
              <option key={one} value={one}>
                {words.choice[one]}
              </option>
            ))}
          </SelectField>
        </Row>
      </Form>
    </Section>
  );
}

/** `/payments/settings` (routes.paymentSettings): how many failed payments end an order at each outlet (payments T4), set per outlet by `set failed payment limit`, and when its kiosks print receipts (`set receipt printing`). */
export default function PaymentSettingsPage({ groupId }: PageProps<typeof routes.paymentSettings>) {
  const words = t.settings;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [outlets, setOutlets] = useState<readonly OutletLimit[] | null>();
  const [outletId, setOutletId] = useState('');
  const [limit, setLimit] = useState(String(DEFAULT_FAILED_PAYMENT_LIMIT));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const load = (keep?: string) =>
    outletLimits(groupId).then(
      (rows) => {
        setOutlets(rows);
        const picked = rows?.find((row) => row.outletId === keep) ?? rows?.[0];
        if (picked !== undefined) {
          setOutletId(picked.outletId);
          setLimit(String(picked.limit));
        }
      },
      () => {
        setOutlets(null);
      },
    );

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load();
  }, [groupId]);

  const submit = async () => {
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const outcome = await command(groupId, 'bill-and-receipt', 'set-failed-payment-limit', { outletId, limit: Number(limit) }, newCommandId());
      if (outcome.outcome === 'unauthenticated' || outcome.outcome === 'not allowed') {
        toSignIn();
        return;
      }
      if (outcome.outcome === 'refused') {
        setFailure(outcome.refusal === 'unknown outlet' ? words.unknownOutlet : words.failed);
        return;
      }
      if (outcome.outcome !== 'accepted') {
        setFailure(words.failed);
        return;
      }
      setSaved(true);
      await load(outletId);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : words.failed);
    } finally {
      setBusy(false);
    }
  };

  const pick = (id: string) => {
    setOutletId(id);
    setSaved(false);
    const row = outlets?.find((outlet) => outlet.outletId === id);
    if (row !== undefined) setLimit(String(row.limit));
  };

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {outlets === null && <Notice tone="error">{words.loadFailed}</Notice>}
      {outlets !== undefined && outlets !== null && outlets.length > 0 && (
        <>
          <Table
            rows={outlets}
            keyOf={(row) => row.outletId}
            rowTestId="payment-setting"
            columns={[
              { label: words.columns.outlet, cell: (row) => ({ text: row.name }) },
              { label: words.columns.limit, cell: (row) => ({ text: words.tries(row.limit), tone: 'figures' }) },
              { label: words.receipts.column, cell: (row) => ({ text: words.receipts.choice[row.printing] }) },
            ]}
          />
          <Section title={words.change} lead={words.limitHelp}>
            {saved && <Notice tone="info">{words.saved}</Notice>}
            <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
              <Row fill>
                <SelectField
                  label={words.outlet}
                  value={outletId}
                  onChange={(event) => {
                    pick(event.target.value);
                  }}
                >
                  {outlets.map((outlet) => (
                    <option key={outlet.outletId} value={outlet.outletId}>
                      {outlet.name}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label={words.limit}
                  value={limit}
                  onChange={(event) => {
                    setLimit(event.target.value);
                    setSaved(false);
                  }}
                >
                  {LIMITS.map((count) => (
                    <option key={count} value={String(count)}>
                      {words.tries(count)}
                    </option>
                  ))}
                </SelectField>
              </Row>
            </Form>
          </Section>
          <ReceiptPrintingForm groupId={groupId} outlets={outlets} saved={load} />
        </>
      )}
    </Screen>
  );
}
