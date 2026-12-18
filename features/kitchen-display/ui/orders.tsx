import { useCallback, useEffect, useState } from 'react';
import { ActionList, ActionRow, Button, ChoiceField, Chip, DetailSheet, Form, Loading, Notice, SheetBody, TextAreaField, fieldProblem, type PageProps } from '@makan/command-center/kit';
import { PRIORITY_REASONS, REASON_MOST, type routes } from '../domain/values.ts';
import { KitchenPage, issue, rows, type At, type KitchenRow } from './kitchen.tsx';
import { t } from './strings.ts';

type Reason = (typeof PRIORITY_REASONS)[number];

/** A `kitchen-queue` row: one KDS's queue. */
type QueueRow = KitchenRow<'kitchen-queue'>;

/** An open order on one KDS's queue. */
type QueuedOrder = QueueRow['orders'][number];


/** An `order-priorities` row: a manager's priority on an order, now or taken off. */
type PriorityRow = KitchenRow<'order-priorities'>;

/** An open order of the outlet, once however many of its KDSes hold it: the kitchen is behind on it if any is, and it is first if any KDS put it first. */
interface Order extends QueuedOrder {
  readonly reason: PriorityRow['reason'] | null;
}

/** How often the list reads the queues again while it is open. */
const READ_EVERY_MS = 15_000;

/** Where an order stands in the kitchen's queue (K26, K27): cooking, put first, or waiting. A priority the kitchen screen has not taken yet still puts the order first. */
const bandOf = (order: Order): number => (order.started ? 0 : order.prioritised ? 1 : 2);

/** The outlet's open orders across its kitchen screens, in the order the kitchen makes them: cooking, then put first, then waiting, each by its place on the kitchen screen's queue, then by deadline. */
async function ordersOf(at: At): Promise<readonly Order[]> {
  const [queues, priorities] = await Promise.all([rows(at.groupId, 'kitchen-queue'), rows(at.groupId, 'order-priorities', { outletId: at.outlet.outletId, limit: 500 })]);
  const screens = new Set<string>(at.screens.map((screen) => screen.stationId));
  const reasons = new Map(priorities.filter((row) => row.outletId === at.outlet.outletId && row.prioritised).map((row) => [row.ticketId, row.reason]));
  const byTicket = new Map<string, QueuedOrder>();
  for (const queue of queues.filter((row) => screens.has(row.stationId)))
    for (const order of queue.orders) {
      const seen = byTicket.get(order.ticketId);
      byTicket.set(order.ticketId, seen === undefined ? order : { ...seen, started: seen.started || order.started, prioritised: seen.prioritised || order.prioritised, predictedMiss: seen.predictedMiss || order.predictedMiss, position: Math.min(seen.position, order.position) });
    }
  return [...byTicket.values()]
    .map((order) => ({ ...order, prioritised: order.prioritised || reasons.has(order.ticketId), reason: reasons.get(order.ticketId) ?? null }))
    .sort((a, b) => bandOf(a) - bandOf(b) || a.position - b.position || a.deadline.localeCompare(b.deadline));
}

/** `/kitchen` (routes.orders): the outlet's open kitchen orders; a manager puts one first (`prioritise order`) or takes its priority off (`unprioritise order`). */
export default function OrdersPage({ groupId }: PageProps<typeof routes.orders>) {
  return (
    <KitchenPage groupId={groupId} here="orders" title={t.orders.title} lead={t.orders.lead}>
      {(at) => <Orders at={at} />}
    </KitchenPage>
  );
}

function Orders({ at }: { readonly at: At }) {
  const [orders, setOrders] = useState<readonly Order[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [putting, setPutting] = useState<Order | null>(null);
  const [takingOff, setTakingOff] = useState<string | null>(null);
  const [failure, setFailure] = useState<string>();

  const load = useCallback(() => {
    ordersOf(at).then(
      (read) => {
        setOrders(read);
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

  if (failed && orders === null) return <Notice tone="error">{t.common.loadFailed}</Notice>;
  if (orders === null) return <Loading label={t.common.loading} />;

  const takeOff = async (order: Order) => {
    setTakingOff(order.ticketId);
    setFailure(undefined);
    const issued = await issue(at.groupId, 'unprioritise-order', { outletId: at.outlet.outletId, ticketId: order.ticketId });
    setTakingOff(null);
    if (issued.kind === 'done') load();
    else setFailure(issued.words);
  };

  return (
    <>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {orders.length === 0 ? (
        <Notice tone="info">{t.orders.empty}</Notice>
      ) : (
        <ActionList label={t.orders.title}>
          {orders.map((order) => (
            <ActionRow
              key={order.ticketId}
              title={t.orders.buzzer(order.callNumber, order.online)}
              line={t.orders.line(t.dining[order.dining], at.format.time(order.deadline))}
              chips={
                <>
                  {order.prioritised && <Chip tone="brand">{t.orders.prioritised(order.reason === null ? null : order.reason.reason === 'other' && order.reason.note !== null ? order.reason.note : t.reasons[order.reason.reason])}</Chip>}
                  <Chip tone={order.started ? 'ok' : 'neutral'}>{order.started ? t.orders.cooking : t.orders.waiting}</Chip>
                  {order.predictedMiss && <Chip tone="warn">{t.orders.late}</Chip>}
                </>
              }
              action={
                order.prioritised ? (
                  <Button type="button" variant="secondary" aria-label={t.orders.unprioritiseOf(order.callNumber, order.online)} busy={takingOff === order.ticketId} onClick={() => void takeOff(order)}>
                    {t.orders.unprioritise}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={t.orders.prioritiseOf(order.callNumber, order.online)}
                    onClick={() => {
                      setPutting(order);
                    }}
                  >
                    {t.orders.prioritise}
                  </Button>
                )
              }
            />
          ))}
        </ActionList>
      )}
      <DetailSheet
        open={putting !== null}
        onClose={() => {
          setPutting(null);
        }}
        title={putting === null ? '' : t.orders.sheetTitle(putting.callNumber, putting.online)}
      >
        {putting !== null && (
          <SheetBody>
            <PrioritiseForm
              at={at}
              order={putting}
              onDone={() => {
                setPutting(null);
                load();
              }}
            />
          </SheetBody>
        )}
      </DetailSheet>
    </>
  );
}

/** Why the order goes first: a reason from the list, and a short note only for Other (K27). */
function PrioritiseForm({ at, order, onDone }: { readonly at: At; readonly order: Order; readonly onDone: () => void }) {
  const [reason, setReason] = useState<Reason>(PRIORITY_REASONS[0]);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    const trimmed = note.trim();
    if (reason === 'other' && (trimmed === '' || trimmed.length > REASON_MOST)) {
      setProblem(trimmed === '' ? t.orders.noteNeeded : t.refused['note too long']);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const issued = await issue(at.groupId, 'prioritise-order', { outletId: at.outlet.outletId, ticketId: order.ticketId, reason, ...(reason === 'other' && { note: trimmed }) });
    setBusy(false);
    // Another manager put it first meanwhile: it is first, as asked.
    if (issued.kind === 'done' || (issued.kind === 'refused' && issued.refusal === 'already prioritised')) onDone();
    else if (issued.kind === 'refused' && issued.refusal.startsWith('note')) setProblem(issued.words);
    else setFailure(issued.words);
  };

  return (
    <Form label={t.orders.sheetTitle(order.callNumber, order.online)} onSubmit={() => void save()} submit={t.orders.putFirst} busy={busy} busyLabel={t.orders.putting} failure={failure}>
      <ChoiceField
        legend={t.orders.reason}
        look="list"
        options={PRIORITY_REASONS.map((value) => ({ value, label: t.reasons[value] }))}
        value={reason}
        onValue={(value) => {
          setReason(value);
          setProblem(undefined);
        }}
      />
      {reason === 'other' && (
        <TextAreaField
          label={t.orders.note}
          hint={t.orders.noteHint}
          value={note}
          maxLength={REASON_MOST}
          error={problem === undefined ? undefined : fieldProblem(problem)}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      )}
    </Form>
  );
}
