import { useRef, useState } from 'react';
import { Button, Lines, Loading, Notice, Table, ToSignIn, Unanswered, issuer, newCommandId, reader, sayNoAnswer, sayRefusal, toSignIn, useShown, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { OutletPage, type AtOutlet } from './cc-outlet.tsx';
import { t } from './cc-strings.ts';

const FEATURE = 'ordering-site';
const ORDERS = 'online-orders';
const reads = reader<typeof feature>(FEATURE);
const sends = issuer<typeof feature>(FEATURE);

const READ_EVERY_MS = 15_000;

type Order = ShownRow<typeof feature, typeof ORDERS>;
type Line = NonNullable<Order['lines']>[number];

/** `/ordering-site/orders` (routes.onlineOrders): today's paid online orders at an outlet, each with Collected for staff who may mark it (`mark online order collected`). */
export default function OrdersPage({ groupId }: { readonly groupId: string }) {
  return (
    <OutletPage groupId={groupId} title={t.orders.title} lead={t.orders.lead}>
      {(at) => <TodaysOrders at={at} />}
    </OutletPage>
  );
}

function lineWords(line: Line, children: readonly Line[]): string {
  const amount = line.quantity.kind === 'portions' ? ` (${t.orders.portions(line.quantity.fill.reduce((sum, part) => sum + part.portions, 0))})` : line.quantity.kind === 'count' && line.quantity.count > 1 ? ` ${t.orders.times(line.quantity.count)}` : '';
  const under = children.map((child) => (child.quantity.kind === 'count' && child.quantity.count > 1 ? `${child.name} ${t.orders.times(child.quantity.count)}` : child.name));
  return [`${line.name}${amount}`, ...under].join(' + ');
}

function TodaysOrders({ at }: { readonly at: AtOutlet }) {
  const shown = useShown(reads, at.groupId, ORDERS, { outletId: at.outlet.outletId }, { every: READ_EVERY_MS });
  const [collecting, setCollecting] = useState<{ readonly draftId: string | null; readonly failure?: string }>({ draftId: null });
  const pending = useRef<{ readonly draftId: string; readonly commandId: string } | null>(null);
  const { format } = at;
  const marks = sends.canIssue(at.staff, 'mark online order collected');
  const today = format.day(format.today());

  if (shown.state === 'signed out') return <ToSignIn />;
  if (shown.state === 'failed' && shown.rows.length === 0) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (shown.state === 'reading' && shown.rows.length === 0) return <Loading label={t.common.loading} />;

  const dueOf = (order: Order): string => order.due?.at ?? (order.when.kind === 'slot' ? order.when.slotStart : (order.placedAt ?? order.startedAt));
  const orders = shown.rows
    .filter((order) => order.outletId === at.outlet.outletId && (order.state === 'paid' || order.state === 'collected') && order.placedAt !== null && format.date(order.placedAt) === today)
    .sort((a, b) => Number(a.state === 'collected') - Number(b.state === 'collected') || Date.parse(dueOf(a)) - Date.parse(dueOf(b)));

  const collect = async (order: Order) => {
    if (pending.current?.draftId !== order.draftId) pending.current = { draftId: order.draftId, commandId: newCommandId() };
    setCollecting({ draftId: order.draftId });
    const answer = await sends.issue(at.groupId, 'mark online order collected', { outletId: at.outlet.outletId, draftId: order.draftId }, pending.current.commandId, { rereads: [ORDERS] });
    if (answer instanceof Unanswered) {
      setCollecting({ draftId: null, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') setCollecting({ draftId: null });
    else if (answer.outcome !== 'refused') setCollecting({ draftId: null, failure: t.orders.collectFailed });
    else if (answer.refusal === 'not paid yet') setCollecting({ draftId: null, failure: t.orders.notPaidYet });
    else if (answer.refusal === 'unknown online order') setCollecting({ draftId: null, failure: t.orders.unknownOrder });
    else setCollecting({ draftId: null, failure: sayRefusal(answer.refusal) });
  };

  const pickup = (order: Order): { readonly text: string; readonly note: string | undefined } => {
    const placed = order.placedAt === null ? undefined : t.orders.placedAt(format.time(order.placedAt));
    if (order.fulfilment === 'delivery') return { text: order.due === null ? t.orders.delivery : `${t.orders.delivery}, ${t.orders.readyAt(format.time(order.due.at))}`, note: placed };
    if (order.when.kind === 'slot') return { text: t.orders.slotAt(format.time(order.when.slotStart)), note: placed };
    return { text: order.due === null ? t.orders.asap : t.orders.readyAt(format.time(order.due.at)), note: placed };
  };

  const paid = (order: Order): string => {
    if (order.state === 'collected') return t.orders.collected;
    return order.payments.some((payment) => payment.state === 'held') ? t.orders.paidNotTaken : t.orders.paid;
  };

  return (
    <>
      {collecting.failure !== undefined && <Notice tone="error">{collecting.failure}</Notice>}
      {orders.length === 0 ? (
        <Notice tone="info">{t.orders.none}</Notice>
      ) : (
        <Table
          rows={orders}
          keyOf={(order) => order.draftId}
          rowTestId="online-order"
          columns={[
            { label: t.orders.columns.call, cell: (order) => ({ text: order.callNumber === null ? '' : t.orders.callNumber(order.callNumber.number), tone: 'figures' }) },
            {
              label: t.orders.columns.pickup,
              cell: (order) => {
                const { text, note } = pickup(order);
                return note === undefined ? { text } : { text, note };
              },
            },
            {
              label: t.orders.columns.lines,
              cell: (order) => {
                const lines = order.lines ?? [];
                const tops = lines.filter((line) => line.parentLineId === null);
                return { text: <Lines items={tops.map((line) => ({ key: line.lineId, text: lineWords(line, lines.filter((child) => child.parentLineId === line.lineId)) }))} /> };
              },
            },
            { label: t.orders.columns.paid, cell: (order) => ({ text: order.total === null ? paid(order) : `${paid(order)}, ${format.money(order.total)}` }) },
            ...(marks
              ? [
                  {
                    label: t.orders.columns.action,
                    cell: (order: Order) =>
                      order.state === 'collected'
                        ? { text: t.orders.collected, tone: 'muted' as const }
                        : {
                            text: (
                              <Button
                                type="button"
                                variant="secondary"
                                busy={collecting.draftId === order.draftId}
                                busyLabel={t.orders.collecting}
                                disabled={collecting.draftId !== null && collecting.draftId !== order.draftId}
                                aria-label={t.orders.collectOf(order.callNumber === null ? '' : t.orders.callNumber(order.callNumber.number))}
                                onClick={() => void collect(order)}
                              >
                                {t.orders.collect}
                              </Button>
                            ),
                          },
                  },
                ]
              : []),
          ]}
        />
      )}
    </>
  );
}
