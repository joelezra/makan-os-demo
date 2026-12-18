import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonLink, Chip, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SheetBody, Text, TextField, Toast, Unanswered, fieldProblem, issuer, marketFormat, navigate, newCommandId, publicPath, reader, sayFailure, sayNoAnswer, useShown, type AsSupplier, type PageProps, type Problem, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { orderNumberOf, routes } from '../domain/values.ts';
import { forgetPass, storedPass } from './pass.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('procurement');
const sends = issuer<typeof feature>('procurement');

type OrderRow = ShownRow<typeof feature, 'supplier-purchase-orders'>;
type OrderLine = OrderRow['lines'][number];
type OrderState = OrderRow['state'];

const defaultMarketFormat = marketFormat();

const STATE_TONE = { raised: 'muted', sent: 'warn', 'change proposed': 'brand', confirmed: 'ok', withdrawn: 'muted', closed: 'muted' } as const satisfies Record<OrderState, string>;

const UNIT_SUPPLIERS_TYPE = { gram: { label: 'kg', per: 1000 }, millilitre: { label: 'L', per: 1000 }, piece: { label: 'pcs', per: 1 } } as const satisfies Record<OrderLine['baseUnit'], { readonly label: string; readonly per: number }>;

const quantityOf = (line: Pick<OrderLine, 'baseUnit' | 'baseUnits'>) => `${defaultMarketFormat.count(line.baseUnits / UNIT_SUPPLIERS_TYPE[line.baseUnit].per)} ${UNIT_SUPPLIERS_TYPE[line.baseUnit].label}`;
const typedQuantityOf = (line: Pick<OrderLine, 'baseUnit' | 'baseUnits'>) => String(line.baseUnits / UNIT_SUPPLIERS_TYPE[line.baseUnit].per);
const money = (sen: number | null) => (sen === null ? t.orders.hidden : defaultMarketFormat.money(sen));

/** `/supplier/:groupId` (routes.supplierOrders): the signed-in contact's own supplier's purchase orders; with no pass on this browser, the sign-in page. */
export default function SupplierOrdersPage({ params: { groupId } }: PageProps<typeof routes.supplierOrders>) {
  const [pass, setPass] = useState(() => storedPass(groupId));

  useEffect(() => {
    document.title = t.portal;
    if (pass === null) navigate(publicPath(routes.supplierSignIn, { groupId }), { replace: true });
  }, [pass, groupId]);

  if (pass === null)
    return (
      <Screen kind="guest" title={t.portal}>
        <Loading label={t.loading} />
      </Screen>
    );
  return (
    <Orders
      groupId={groupId}
      pass={pass}
      onSignOut={() => {
        forgetPass(groupId);
        setPass(null);
      }}
    />
  );
}

function Orders({ groupId, pass, onSignOut }: { readonly groupId: string; readonly pass: string; readonly onSignOut: () => void }) {
  const as = useMemo<AsSupplier>(() => ({ supplierPass: pass }), [pass]);
  const orders = useShown(reads, groupId, 'supplier-purchase-orders', {}, { as });
  const [openId, setOpenId] = useState<string | null>(null);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);
  const open = orders.rows.find((row) => row.purchaseOrderId === openId) ?? null;

  if (orders.state === 'signed out') {
    forgetPass(groupId);
    return (
      <Screen kind="guest" title={t.portal} lead={t.orders.signedOut}>
        <ButtonLink wide href={publicPath(routes.supplierSignIn, { groupId })}>
          {t.orders.signInAgain}
        </ButtonLink>
      </Screen>
    );
  }

  return (
    <Screen
      kind="guest"
      wide
      title={t.orders.title}
      lead={t.orders.lead}
      actions={
        <Button variant="secondary" onClick={onSignOut}>
          {t.orders.signOut}
        </Button>
      }
    >
      {orders.state === 'reading' && orders.rows.length === 0 && <Loading label={t.loading} />}
      {orders.state === 'failed' && (
        <Notice tone="error" action={<Button variant="secondary" onClick={orders.reread}>{t.retry}</Button>}>
          {t.loadFailed}
        </Notice>
      )}
      {orders.state === 'rows' && orders.rows.length === 0 && (
        <Section>
          <Text tone="muted">{t.orders.empty}</Text>
        </Section>
      )}
      {orders.rows.length > 0 && (
        <RecordTable
          rows={orders.rows}
          keyOf={(row) => row.purchaseOrderId}
          selected={openId}
          open={{
            label: (row) => t.orders.open(orderNumberOf(row.number, row.trading)),
            onOpen: (row) => {
              setOpenId(row.purchaseOrderId);
            },
          }}
          columns={[
            { label: t.orders.columns.number, cell: (row) => <Text inline tone="strong">{orderNumberOf(row.number, row.trading)}</Text> },
            { label: t.orders.columns.deliverTo, cell: (row) => row.deliverTo.name, wrap: true },
            { label: t.orders.columns.wantedBy, cell: (row) => defaultMarketFormat.day(row.wantedBy) },
            { label: t.orders.columns.state, cell: (row) => <Chip tone={STATE_TONE[row.state]}>{t.orders.states[row.state]}</Chip> },
            { label: t.orders.columns.total, cell: (row) => money(row.totalSen) },
          ]}
        />
      )}
      <DetailSheet
        open={open !== null}
        onClose={() => {
          setOpenId(null);
        }}
        title={open === null ? '' : orderNumberOf(open.number, open.trading)}
      >
        {open !== null && (
          <OrderSheet
            key={open.purchaseOrderId}
            groupId={groupId}
            as={as}
            order={open}
            onDone={(text) => {
              setOpenId(null);
              setSaid({ at: Date.now(), text });
            }}
          />
        )}
      </DetailSheet>
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

function OrderSheet({ groupId, as, order, onDone }: { readonly groupId: string; readonly as: AsSupplier; readonly order: OrderRow; readonly onDone: (text: string) => void }) {
  const number = orderNumberOf(order.number, order.trading);
  return (
    <>
      {order.state === 'change proposed' && (
        <SheetBody>
          <Notice tone="info">{t.order.waiting}</Notice>
        </SheetBody>
      )}
      {order.state === 'sent' && order.reason !== null && (
        <SheetBody>
          <Notice tone="warning">{t.order.turnedDown(order.reason)}</Notice>
        </SheetBody>
      )}
      {(order.state === 'withdrawn' || order.state === 'closed') && order.reason !== null && (
        <SheetBody>
          <Notice tone="info">{t.order.stopped(order.reason)}</Notice>
        </SheetBody>
      )}
      <DetailSection title={t.order.details}>
        <DetailFacts
          items={[
            { label: t.order.deliverTo, value: `${order.deliverTo.name}, ${order.deliverTo.address}`, whole: true },
            { label: t.order.wantedBy, value: defaultMarketFormat.day(order.wantedBy) },
            ...(order.sentAt === null ? [] : [{ label: t.order.sent, value: defaultMarketFormat.date(order.sentAt) }]),
            { label: t.order.total, value: money(order.totalSen) },
          ]}
        />
      </DetailSection>
      <DetailSection title={t.order.lines}>
        <RecordTable
          rows={order.lines}
          keyOf={(line) => String(line.lineNumber)}
          columns={[
            { label: t.order.columns.code, cell: (line) => line.code },
            { label: t.order.columns.item, cell: (line) => line.name },
            { label: t.order.columns.quantity, cell: (line) => quantityOf(line) },
            { label: t.order.columns.price, cell: (line) => money(line.costSen) },
          ]}
        />
      </DetailSection>
      {order.state === 'sent' && <Answer groupId={groupId} as={as} order={order} number={number} onDone={onDone} />}
    </>
  );
}

type Answered = { readonly kind: 'done' } | { readonly kind: 'failed'; readonly text: string };

const ANSWER_REREADS = ['supplier-purchase-orders'] as const;

async function answered(issued: ReturnType<typeof sends.issue>): Promise<Answered> {
  const answered = await issued;
  if (answered instanceof Unanswered) return { kind: 'failed', text: sayNoAnswer(answered) };
  if (answered.outcome === 'accepted') return { kind: 'done' };
  if (answered.outcome === 'refused') return { kind: 'failed', text: t.order.refused[answered.refusal] ?? sayFailure(answered) };
  return { kind: 'failed', text: sayFailure(answered) };
}

function Answer({ groupId, as, order, number, onDone }: { readonly groupId: string; readonly as: AsSupplier; readonly order: OrderRow; readonly number: string; readonly onDone: (text: string) => void }) {
  const [proposing, setProposing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const pending = useRef<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setFailure(undefined);
    pending.current ??= newCommandId();
    const done = await answered(sends.issue(groupId, 'confirm purchase order', { purchaseOrderId: order.purchaseOrderId }, pending.current, { as, rereads: ANSWER_REREADS }));
    setBusy(false);
    pending.current = null;
    if (done.kind === 'done') onDone(t.order.confirmed(number));
    else setFailure(done.text);
  };

  return (
    <DetailSection title={proposing ? t.order.propose : t.order.answer}>
      {proposing ? (
        <Propose
          groupId={groupId}
          as={as}
          order={order}
          onDone={() => {
            onDone(t.order.proposed(number));
          }}
        />
      ) : (
        <>
          <Text tone="muted">{t.order.answerLead}</Text>
          <Row gap="tight">
            <Button busy={busy} busyLabel={t.order.confirming} onClick={() => void confirm()}>
              {t.order.confirm}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setProposing(true);
              }}
            >
              {t.order.propose}
            </Button>
          </Row>
          {failure !== undefined && <Notice tone="error">{failure}</Notice>}
        </>
      )}
    </DetailSection>
  );
}

function Propose({ groupId, as, order, onDone }: { readonly groupId: string; readonly as: AsSupplier; readonly order: OrderRow; readonly onDone: () => void }) {
  const [wantedBy, setWantedBy] = useState<string>(order.wantedBy);
  const [typed, setTyped] = useState<Readonly<Record<number, string>>>(() => Object.fromEntries(order.lines.map((line) => [line.lineNumber, typedQuantityOf(line)])));
  const [problems, setProblems] = useState<Readonly<Record<string, Problem>>>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);

  const submit = async () => {
    const found: Record<string, Problem> = {};
    if (wantedBy === '') found['day'] = fieldProblem(t.order.badDay);
    const lines = order.lines.flatMap((line) => {
      const value = Number((typed[line.lineNumber] ?? '').trim());
      if ((typed[line.lineNumber] ?? '').trim() === '' || !Number.isFinite(value) || value < 0) {
        found[String(line.lineNumber)] = fieldProblem(t.order.badQuantity);
        return [];
      }
      const baseUnits = Math.round(value * UNIT_SUPPLIERS_TYPE[line.baseUnit].per);
      return baseUnits === line.baseUnits ? [] : [{ lineNumber: line.lineNumber, baseUnits }];
    });
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    pending.current ??= newCommandId();
    const done = await answered(sends.issue(groupId, 'propose purchase order change', { purchaseOrderId: order.purchaseOrderId, wantedBy, lines }, pending.current, { as, rereads: ANSWER_REREADS }));
    setBusy(false);
    pending.current = null;
    if (done.kind === 'done') onDone();
    else setFailure(done.text);
  };

  return (
    <Form onSubmit={() => void submit()} submit={t.order.send} busy={busy} busyLabel={t.order.sending} failure={failure}>
      <Text tone="muted">{t.order.proposeLead}</Text>
      <TextField
        label={t.order.proposeDay}
        type="date"
        value={wantedBy}
        error={problems['day']}
        onChange={(event) => {
          setWantedBy(event.currentTarget.value);
        }}
      />
      {order.lines.map((line) => (
        <TextField
          key={line.lineNumber}
          label={t.order.proposeQuantity(line.name, UNIT_SUPPLIERS_TYPE[line.baseUnit].label)}
          inputMode="decimal"
          width="short"
          value={typed[line.lineNumber] ?? ''}
          error={problems[String(line.lineNumber)]}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setTyped((now) => ({ ...now, [line.lineNumber]: value }));
          }}
        />
      ))}
    </Form>
  );
}
