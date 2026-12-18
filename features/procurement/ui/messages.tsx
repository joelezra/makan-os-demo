import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Chip, Form, Loading, Notice, RecordTable, Screen, Section, Text, ToSignIn, Unanswered, issuer, marketFormat, newCommandId, reader, sayFailure, sayNoAnswer, toSignIn, useShown, useStaffSession, type MarketFormat, type PageProps } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { ACT_ON_MESSAGES, DEFAULT_NOTICE_SETTINGS, SUPPLIER_MESSAGES, orderNumberOf, type routes } from '../domain/values.ts';
import { noticeResult, t } from './strings.ts';

const reads = reader<typeof feature>('procurement');
const sends = issuer<typeof feature>('procurement');
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type Message = (typeof SUPPLIER_MESSAGES)[number];

type Channels = { readonly email: boolean; readonly whatsapp?: boolean };

type Settings = Readonly<Record<Message, Channels>>;

const offersWhatsApp = (message: Message): boolean => (ACT_ON_MESSAGES as readonly Message[]).includes(message);

/** `/purchasing/messages` (routes.supplierNotices): how each message to a supplier's contacts goes, the business's to set (J02), and every message sent or not, with the contact's name and never their email or number. */
export default function SupplierMessagesPage({ groupId }: PageProps<typeof routes.supplierNotices>) {
  const words = t.messages;
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const settings = useShown(reads, groupId, 'supplier-notice-settings');
  const log = useShown(reads, groupId, 'supplier-notices');
  const orders = useShown(reads, groupId, 'purchase-orders');
  const market = useShown(organisation, groupId, ORGANISATION.market);
  const format: MarketFormat = marketFormat(marketOf(market.rows[0]?.market));
  const numbers = useMemo(() => new Map(orders.rows.map((order) => [order.purchaseOrderId, orderNumberOf(order.number)] as const)), [orders.rows]);
  const newestFirst = useMemo(() => [...log.rows].reverse(), [log.rows]);

  if (settings.state === 'signed out' || log.state === 'signed out') return <Screen kind="office" configures title={words.title} staff={{ groupId, who: staff }}><ToSignIn /></Screen>;

  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {settings.state === 'failed' ? (
        <Notice tone="error" action={<Button variant="secondary" onClick={settings.reread}>{t.retry}</Button>}>{words.settingsFailed}</Notice>
      ) : settings.state === 'reading' && settings.rows.length === 0 ? (
        <Loading label={t.loading} />
      ) : (
        <SettingsForm groupId={groupId} held={settings.rows[0] ?? DEFAULT_NOTICE_SETTINGS} mayChange={sends.canIssue(staff, 'set supplier notice settings')} />
      )}
      <Section title={words.logTitle} lead={words.logLead}>
        {log.state === 'reading' && log.rows.length === 0 && <Loading label={t.loading} />}
        {log.state === 'failed' && <Notice tone="error" action={<Button variant="secondary" onClick={log.reread}>{t.retry}</Button>}>{words.logFailed}</Notice>}
        {log.state === 'rows' && log.rows.length === 0 && <Text tone="muted">{words.empty}</Text>}
        {log.rows.length > 0 && (
          <RecordTable
            rows={newestFirst}
            keyOf={(row) => row.messageEventId}
            columns={[
              { label: words.columns.when, cell: (row) => format.dateTime(row.at) },
              { label: words.columns.order, cell: (row) => numbers.get(row.purchaseOrderId) ?? words.unknownOrder },
              { label: words.columns.message, cell: (row) => words.names[row.message], wrap: true },
              { label: words.columns.to, cell: (row) => (row.supplierContactId === null ? words.noOne : (row.identity?.name ?? words.erased)), wrap: true },
              { label: words.columns.channel, cell: (row) => (row.channel === null ? words.noChannel : words.channels[row.channel]) },
              { label: words.columns.result, cell: (row) => <Chip tone={noticeResult(row).sent ? 'ok' : 'warn'}>{noticeResult(row).words}</Chip>, wrap: true },
            ]}
          />
        )}
      </Section>
    </Screen>
  );
}

function SettingsForm({ groupId, held, mayChange }: { readonly groupId: string; readonly held: Settings; readonly mayChange: boolean }) {
  const words = t.messages;
  const [typed, setTyped] = useState<Settings>(held);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setTyped(held);
  }, [held]);

  const turn = (message: Message, channel: 'email' | 'whatsapp', on: boolean) => {
    setSaved(false);
    setTyped({ ...typed, [message]: { ...typed[message], [channel]: on } });
  };

  const submit = async () => {
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    const body = {
      'new order': { email: typed['new order'].email, whatsapp: typed['new order'].whatsapp ?? false },
      'order changed': { email: typed['order changed'].email, whatsapp: typed['order changed'].whatsapp ?? false },
      'change answered': { email: typed['change answered'].email },
      reminder: { email: typed.reminder.email, whatsapp: typed.reminder.whatsapp ?? false },
      'invoice disputed': { email: typed['invoice disputed'].email, whatsapp: typed['invoice disputed'].whatsapp ?? false },
      'invoice signed off': { email: typed['invoice signed off'].email },
    };
    const answer = await sends.issue(groupId, 'set supplier notice settings', body, newCommandId(), { rereads: ['supplier-notice-settings'] });
    setBusy(false);
    if (answer instanceof Unanswered) setFailure(sayNoAnswer(answer));
    else if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setSaved(true);
    else if (answer.outcome === 'not allowed') setFailure(words.notAllowed);
    else setFailure(sayFailure(answer));
  };

  return (
    <Section title={words.settingsTitle} lead={words.settingsLead}>
      {saved && <Notice tone="info">{words.saved}</Notice>}
      {!mayChange && <Notice tone="info">{words.notAllowed}</Notice>}
      <Form onSubmit={() => void submit()} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure}>
        {SUPPLIER_MESSAGES.map((message) => (
          <Section key={message} look="inset" title={words.names[message]} lead={words.when[message]}>
            <Checkbox
              label={words.byEmail(words.names[message])}
              disabled={!mayChange}
              checked={typed[message].email}
              onChange={(event) => {
                turn(message, 'email', event.currentTarget.checked);
              }}
            />
            {offersWhatsApp(message) && (
              <Checkbox
                label={words.byWhatsApp(words.names[message])}
                disabled={!mayChange}
                checked={typed[message].whatsapp ?? false}
                onChange={(event) => {
                  turn(message, 'whatsapp', event.currentTarget.checked);
                }}
              />
            )}
          </Section>
        ))}
        <Text tone="muted">{words.whatsAppNote}</Text>
      </Form>
    </Section>
  );
}
