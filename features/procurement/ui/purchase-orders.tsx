import { useMemo, useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Text, TextField, ToSignIn, Toast, Unanswered, fieldProblem, issuer, marketFormat, newCommandId, reader, sayFailure, sayNoAnswer, toSignIn, useShown, useStaffSession, type MarketFormat, type PageProps, type Problem, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as wmsFeature } from '../../wms/domain/index.ts';
import { WMS_SET_UP } from '../../wms/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { DEFAULT_ORDER_SETTINGS, MOST_ORDER_CHARS, orderNumberOf, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('procurement');
const sends = issuer<typeof feature>('procurement');
const wms = reader<typeof wmsFeature>(WMS_SET_UP.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type OrderRow = ShownRow<typeof feature, 'purchase-orders'>;
type ItemRow = ShownRow<typeof wmsFeature, typeof WMS_SET_UP.stockItems>;
type WarehouseRow = ShownRow<typeof wmsFeature, typeof WMS_SET_UP.stockLocations>;
type SupplierRow = ShownRow<typeof wmsFeature, typeof WMS_SET_UP.suppliers>;
type OrderState = OrderRow['state'];
type BaseUnit = ItemRow['baseUnit'];

const STATE_TONE = { raised: 'neutral', sent: 'warn', 'change proposed': 'brand', confirmed: 'ok', withdrawn: 'muted', closed: 'muted' } as const satisfies Record<OrderState, string>;
const UNIT_STAFF_TYPE = { gram: { label: 'kg', per: 1000 }, millilitre: { label: 'L', per: 1000 }, piece: { label: 'pcs', per: 1 } } as const satisfies Record<BaseUnit, { readonly label: string; readonly per: number }>;
const LIST = { limit: 500 } as const;
const REREADS = ['purchase-orders'] as const;

interface Names {
  readonly warehouses: ReadonlyMap<string, string>;
  readonly suppliers: ReadonlyMap<string, string>;
  readonly items: ReadonlyMap<string, ItemRow>;
}

/** `/purchasing/orders` (routes.purchaseOrders): the group's purchase orders (procurement.md 4, 5.1), newest first, each opened to act on it, and a new order raised at a warehouse. */
export default function PurchaseOrdersPage({ groupId }: PageProps<typeof routes.purchaseOrders>) {
  const words = t.staff;
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const orders = useShown(reads, groupId, 'purchase-orders', LIST);
  const settings = useShown(reads, groupId, 'purchase-order-settings');
  const locations = useShown(wms, groupId, WMS_SET_UP.stockLocations, LIST);
  const supplierRows = useShown(wms, groupId, WMS_SET_UP.suppliers, LIST);
  const itemRows = useShown(wms, groupId, WMS_SET_UP.stockItems, LIST);
  const market = useShown(organisation, groupId, ORGANISATION.market);
  const format = marketFormat(marketOf(market.rows[0]?.market));
  const signOffAboveSen = (settings.rows[0] ?? DEFAULT_ORDER_SETTINGS).signOffAboveSen;
  const [open, setOpen] = useState<string | null>(null);
  const [raising, setRaising] = useState(false);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);

  const warehouses = useMemo(() => locations.rows.filter((row) => row.place.kind === 'warehouse'), [locations.rows]);
  const names: Names = useMemo(
    () => ({
      warehouses: new Map(locations.rows.map((row) => [row.stockLocationId, row.name])),
      suppliers: new Map(supplierRows.rows.map((row) => [row.supplierId, row.name])),
      items: new Map<string, ItemRow>(itemRows.rows.map((row) => [row.stockItemId, row])),
    }),
    [locations.rows, supplierRows.rows, itemRows.rows],
  );
  const newestFirst = useMemo(() => [...orders.rows].reverse(), [orders.rows]);
  const opened = open === null ? null : (orders.rows.find((row) => row.purchaseOrderId === open) ?? null);
  const needsSignOff = (row: OrderRow) => row.state === 'raised' && !row.signedOff && signOffAboveSen !== null && row.totalSen > signOffAboveSen;

  const done = (text: string) => {
    setOpen(null);
    setRaising(false);
    setSaid({ at: Date.now(), text });
  };

  if (orders.state === 'signed out') return <Screen kind="office" title={words.title} staff={{ groupId, who: staff }}><ToSignIn /></Screen>;

  return (
    <Screen
      kind="office"
      wide
      title={words.title}
      lead={words.lead}
      staff={{ groupId, who: staff }}
      actions={
        sends.canIssue(staff, 'raise purchase order') ? (
          <Button
            icon="plus"
            onClick={() => {
              setOpen(null);
              setRaising(true);
            }}
          >
            {words.raise}
          </Button>
        ) : undefined
      }
    >
      {orders.state === 'reading' && orders.rows.length === 0 && <Loading label={t.loading} />}
      {orders.state === 'failed' && <Notice tone="error" action={<Button variant="secondary" onClick={orders.reread}>{t.retry}</Button>}>{words.loadFailed}</Notice>}
      {orders.state === 'rows' && orders.rows.length === 0 && (
        <Section>
          <Text tone="muted">{words.empty}</Text>
        </Section>
      )}
      {newestFirst.length > 0 && (
        <RecordTable
          rows={newestFirst}
          keyOf={(row) => row.purchaseOrderId}
          selected={opened?.purchaseOrderId ?? null}
          open={{
            label: (row) => t.orders.open(orderNumberOf(row.number, row.trading)),
            onOpen: (row) => {
              setRaising(false);
              setOpen(row.purchaseOrderId);
            },
          }}
          columns={[
            { label: t.orders.columns.number, cell: (row) => <Text inline tone="strong">{orderNumberOf(row.number, row.trading)}</Text> },
            { label: words.columns.supplier, cell: (row) => names.suppliers.get(row.supplierId) ?? '', wrap: true },
            { label: words.columns.warehouse, cell: (row) => names.warehouses.get(row.stockLocationId) ?? '', wrap: true },
            { label: t.orders.columns.wantedBy, cell: (row) => format.day(row.wantedBy) },
            { label: t.orders.columns.state, cell: (row) => (needsSignOff(row) ? <Chip tone="warn">{words.needsSignOff}</Chip> : <Chip tone={STATE_TONE[row.state]}>{words.states[row.state]}</Chip>) },
            { label: t.orders.columns.total, cell: (row) => format.money(row.totalSen) },
          ]}
        />
      )}
      <DetailSheet
        open={raising || opened !== null}
        onClose={() => {
          setOpen(null);
          setRaising(false);
        }}
        title={raising ? words.raiseTitle : opened === null ? '' : orderNumberOf(opened.number, opened.trading)}
      >
        {raising && (
          <SheetBody>
            <OrderForm groupId={groupId} format={format} warehouses={warehouses.filter((row) => row.endedAt === null)} suppliers={supplierRows.rows.filter((row) => row.endedAt === null)} items={itemRows.rows.filter((row) => row.endedAt === null)} onDone={done} />
          </SheetBody>
        )}
        {opened !== null && <OrderSheet key={opened.purchaseOrderId} groupId={groupId} staff={staff} format={format} order={opened} names={names} changeItems={itemRows.rows.filter((row) => row.endedAt === null)} needsSignOff={needsSignOff(opened)} onDone={done} />}
      </DetailSheet>
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

const quantityOf = (format: MarketFormat, baseUnit: BaseUnit, baseUnits: number) => `${format.count(baseUnits / UNIT_STAFF_TYPE[baseUnit].per)} ${UNIT_STAFF_TYPE[baseUnit].label}`;

async function issued(answer: ReturnType<typeof sends.issue>, refusedHere: Readonly<Record<string, string | undefined>> = {}): Promise<string | null> {
  const answered = await answer;
  if (answered instanceof Unanswered) return sayNoAnswer(answered);
  if (answered.outcome === 'accepted') return null;
  if (answered.outcome === 'unauthenticated') {
    toSignIn();
    return t.staff.failed;
  }
  if (answered.outcome === 'refused') return refusedHere[answered.refusal] ?? t.staff.refused[answered.refusal] ?? sayFailure(answered);
  return sayFailure(answered);
}

type Act = 'sign off' | 'send portal' | 'send outside' | 'confirm' | 'agree' | 'turn down' | 'withdraw' | 'close';

function OrderSheet({ groupId, staff, format, order, names, changeItems, needsSignOff, onDone }: { readonly groupId: string; readonly staff: SignedIn | null; readonly format: MarketFormat; readonly order: OrderRow; readonly names: Names; readonly changeItems: readonly ItemRow[]; readonly needsSignOff: boolean; readonly onDone: (text: string) => void }) {
  const words = t.staff;
  const number = orderNumberOf(order.number, order.trading);
  const [asking, setAsking] = useState<'turn down' | 'withdraw' | 'close' | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<Act | null>(null);
  const [failure, setFailure] = useState<string>();
  const may = (kind: Parameters<typeof sends.canIssue>[1]) => sends.canIssue(staff, kind);
  const itemOf = (stockItemId: string) => names.items.get(stockItemId);

  const act = async (what: Act, reason?: string) => {
    setBusy(what);
    setFailure(undefined);
    const purchaseOrderId = order.purchaseOrderId;
    const id = newCommandId();
    const options = { rereads: REREADS };
    const answer =
      what === 'sign off' ? sends.issue(groupId, 'sign off purchase order', { purchaseOrderId }, id, options)
      : what === 'send portal' ? sends.issue(groupId, 'send purchase order', { purchaseOrderId, way: 'portal' }, id, options)
      : what === 'send outside' ? sends.issue(groupId, 'send purchase order', { purchaseOrderId, way: 'outside portal' }, id, options)
      : what === 'confirm' ? sends.issue(groupId, 'confirm purchase order', { purchaseOrderId }, id, options)
      : what === 'agree' ? sends.issue(groupId, 'agree proposed change', { purchaseOrderId }, id, options)
      : what === 'turn down' ? sends.issue(groupId, 'turn down proposed change', { purchaseOrderId, reason: reason ?? '' }, id, options)
      : what === 'withdraw' ? sends.issue(groupId, 'withdraw purchase order', { purchaseOrderId, reason: reason ?? '' }, id, options)
      : sends.issue(groupId, 'close purchase order', { purchaseOrderId, reason: reason ?? '' }, id, options);
    const problem = await issued(answer, what === 'agree' ? words.refusedAgree : undefined);
    setBusy(null);
    if (problem === null) onDone(words.done[what](number));
    else setFailure(problem);
  };

  const button = (what: Act, kind: Parameters<typeof sends.canIssue>[1], variant: 'primary' | 'secondary' = 'secondary') =>
    may(kind) && (
      <Button key={what} variant={variant} busy={busy === what} busyLabel={words.working} disabled={busy !== null} onClick={() => void act(what)}>
        {words.acts[what]}
      </Button>
    );
  const asks = (what: 'turn down' | 'withdraw' | 'close', kind: Parameters<typeof sends.canIssue>[1]) =>
    may(kind) && (
      <Button
        key={what}
        variant="secondary"
        disabled={busy !== null}
        onClick={() => {
          setAsking(what);
        }}
      >
        {words.acts[what]}
      </Button>
    );

  const proposal = order.proposal;
  if (changing)
    return (
      <SheetBody>
        <OrderForm
          groupId={groupId}
          format={format}
          warehouses={[]}
          suppliers={[]}
          items={changeItems}
          changing={order}
          onDone={onDone}
          onCancel={() => {
            setChanging(false);
          }}
        />
      </SheetBody>
    );
  return (
    <>
      {needsSignOff && (
        <SheetBody>
          <Notice tone="warning">{words.signOffNeeded}</Notice>
        </SheetBody>
      )}
      {order.reason !== null && (
        <SheetBody>
          <Notice tone="info">{words.reason(order.reason)}</Notice>
        </SheetBody>
      )}
      <DetailSection title={t.order.details}>
        <DetailFacts
          items={[
            { label: words.columns.supplier, value: names.suppliers.get(order.supplierId) ?? '' },
            { label: words.columns.warehouse, value: names.warehouses.get(order.stockLocationId) ?? '' },
            { label: t.order.wantedBy, value: format.day(order.wantedBy) },
            { label: words.status, value: words.states[order.state] },
            ...(order.way === null ? [] : [{ label: words.way, value: words.ways[order.way] }]),
            { label: words.raisedAt, value: format.dateTime(order.raisedAt) },
            { label: t.order.total, value: format.money(order.totalSen) },
          ]}
        />
      </DetailSection>
      <DetailSection title={t.order.lines}>
        <RecordTable
          rows={order.lines}
          keyOf={(line) => String(line.lineNumber)}
          columns={[
            { label: t.order.columns.item, cell: (line) => `${itemOf(line.stockItemId)?.code ?? ''} ${itemOf(line.stockItemId)?.name ?? ''}`.trim(), wrap: true },
            { label: t.order.columns.quantity, cell: (line) => quantityOf(format, line.baseUnit, line.baseUnits) },
            { label: t.order.columns.price, cell: (line) => format.money(line.costSen) },
          ]}
        />
      </DetailSection>
      {proposal !== null && (
        <DetailSection title={words.proposal}>
          <DetailFacts
            items={[
              { label: t.order.wantedBy, value: format.day(proposal.wantedBy) },
              ...proposal.lines.map((proposed) => {
                const line = order.lines.find((held) => held.lineNumber === proposed.lineNumber);
                return { label: line === undefined ? String(proposed.lineNumber) : (itemOf(line.stockItemId)?.name ?? String(proposed.lineNumber)), value: line === undefined ? String(proposed.baseUnits) : quantityOf(format, line.baseUnit, proposed.baseUnits) };
              }),
            ]}
          />
        </DetailSection>
      )}
      <DetailSection title={words.actions}>
        {asking === null ? (
          <Row gap="tight">
            {order.state === 'raised' && needsSignOff && button('sign off', 'sign off purchase order', 'primary')}
            {order.state === 'raised' && !needsSignOff && button('send portal', 'send purchase order', 'primary')}
            {order.state === 'raised' && !needsSignOff && button('send outside', 'send purchase order')}
            {order.state === 'sent' && order.way === 'outside portal' && button('confirm', 'confirm purchase order', 'primary')}
            {order.state === 'change proposed' && button('agree', 'agree proposed change', 'primary')}
            {order.state === 'change proposed' && asks('turn down', 'turn down proposed change')}
            {(order.state === 'raised' || order.state === 'sent' || order.state === 'confirmed') && may('change purchase order') && (
              <Button
                key="change"
                variant="secondary"
                disabled={busy !== null}
                onClick={() => {
                  setChanging(true);
                }}
              >
                {words.change}
              </Button>
            )}
            {(order.state === 'raised' || order.state === 'sent' || order.state === 'change proposed' || order.state === 'confirmed') && asks('withdraw', 'withdraw purchase order')}
            {(order.state === 'sent' || order.state === 'change proposed' || order.state === 'confirmed') && asks('close', 'close purchase order')}
          </Row>
        ) : (
          <ReasonForm
            what={asking}
            busy={busy === asking}
            onCancel={() => {
              setAsking(null);
            }}
            onSubmit={(reason) => void act(asking, reason)}
          />
        )}
        {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      </DetailSection>
    </>
  );
}

function ReasonForm({ what, busy, onCancel, onSubmit }: { readonly what: 'turn down' | 'withdraw' | 'close'; readonly busy: boolean; readonly onCancel: () => void; readonly onSubmit: (reason: string) => void }) {
  const words = t.staff;
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<Problem>();
  return (
    <Form
      onSubmit={() => {
        if (reason.trim() === '') {
          setProblem(fieldProblem(words.needReason));
          return;
        }
        onSubmit(reason.trim());
      }}
      submit={words.acts[what]}
      busy={busy}
      busyLabel={words.working}
      also={
        <Button variant="secondary" onClick={onCancel}>
          {words.cancel}
        </Button>
      }
    >
      <TextField
        label={words.reasonLabel[what]}
        maxLength={MOST_ORDER_CHARS.reason}
        value={reason}
        error={problem}
        onChange={(event) => {
          setReason(event.currentTarget.value);
        }}
      />
    </Form>
  );
}

interface LineTyped {
  readonly key: number;
  readonly lineNumber: number | null;
  readonly stockItemId: string;
  readonly quantity: string;
  readonly cost: string;
  readonly costTyped: boolean;
  readonly kept: { readonly stockItemId: string; readonly quantity: string; readonly baseUnits: number; readonly costSen: number; readonly pack: { readonly name: string; readonly count: number } | null } | null;
}

const baseUnitsOf = (quantity: string, baseUnit: BaseUnit): number | null => {
  const amount = Number(quantity.trim());
  if (quantity.trim() === '' || !Number.isFinite(amount) || amount <= 0) return null;
  const units = amount * UNIT_STAFF_TYPE[baseUnit].per;
  const whole = Math.round(units);
  return Math.abs(units - whole) <= 1e-9 * Math.max(1, units) ? whole : null;
};

const costFollowing = (line: LineTyped, quantity: string, baseUnit: BaseUnit | undefined): string => {
  if (line.costTyped || line.kept === null || baseUnit === undefined || line.kept.stockItemId !== line.stockItemId || line.kept.baseUnits === 0) return line.cost;
  const baseUnits = baseUnitsOf(quantity, baseUnit);
  return baseUnits === null ? line.cost : (Math.round((line.kept.costSen * baseUnits) / line.kept.baseUnits) / 100).toFixed(2);
};

const typedOf = (line: OrderRow['lines'][number], key: number): LineTyped => {
  const quantity = String(line.baseUnits / UNIT_STAFF_TYPE[line.baseUnit].per);
  return { key, lineNumber: line.lineNumber, stockItemId: line.stockItemId, quantity, cost: (line.costSen / 100).toFixed(2), costTyped: false, kept: { stockItemId: line.stockItemId, quantity, baseUnits: line.baseUnits, costSen: line.costSen, pack: line.keyed === null ? null : { name: line.keyed.pack, count: line.keyed.count } } };
};

function OrderForm({ groupId, format, warehouses, suppliers, items, changing, onDone, onCancel }: { readonly groupId: string; readonly format: MarketFormat; readonly warehouses: readonly WarehouseRow[]; readonly suppliers: readonly SupplierRow[]; readonly items: readonly ItemRow[]; readonly changing?: OrderRow; readonly onDone: (text: string) => void; readonly onCancel?: () => void }) {
  const words = t.staff;
  const [stockLocationId, setStockLocationId] = useState(changing?.stockLocationId ?? (warehouses.length === 1 ? (warehouses[0]?.stockLocationId ?? '') : ''));
  const [supplierId, setSupplierId] = useState<string>(changing?.supplierId ?? '');
  const [wantedBy, setWantedBy] = useState<string>(changing?.wantedBy ?? '');
  const [lines, setLines] = useState<readonly LineTyped[]>(changing === undefined ? [{ key: 0, lineNumber: null, stockItemId: '', quantity: '', cost: '', costTyped: false, kept: null }] : changing.lines.map((line, index) => typedOf(line, index)));
  const [problems, setProblems] = useState<Readonly<Record<string, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const byId = useMemo(() => new Map<string, ItemRow>(items.map((item) => [item.stockItemId, item])), [items]);
  const set = (key: number, change: Partial<LineTyped>) => {
    setLines((now) => now.map((line) => (line.key === key ? { ...line, ...change } : line)));
  };

  const submit = async () => {
    const found: Record<string, Problem> = {};
    if (stockLocationId === '') found['warehouse'] = fieldProblem(words.pick.warehouse);
    if (supplierId === '') found['supplier'] = fieldProblem(words.pick.supplier);
    if (wantedBy === '') found['wantedBy'] = fieldProblem(t.order.badDay);
    const given = lines.flatMap((line) => {
      const item = byId.get(line.stockItemId);
      if (item === undefined) {
        found[`item-${String(line.key)}`] = fieldProblem(words.pick.item);
        return [];
      }
      const amount = Number(line.quantity.trim());
      const baseUnits = baseUnitsOf(line.quantity, item.baseUnit);
      const costSen = format.parseMoney(line.cost);
      if (line.quantity.trim() === '' || !Number.isFinite(amount) || amount <= 0) found[`quantity-${String(line.key)}`] = fieldProblem(words.pick.quantity);
      else if (baseUnits === null) found[`quantity-${String(line.key)}`] = fieldProblem(words.pick.quantityWhole[item.baseUnit]);
      if (costSen === null) found[`cost-${String(line.key)}`] = fieldProblem(words.pick.cost);
      const pack = line.kept !== null && line.kept.stockItemId === line.stockItemId && line.kept.quantity === line.quantity.trim() ? line.kept.pack : null;
      return costSen === null || baseUnits === null ? [] : [{ lineNumber: line.lineNumber, stockItemId: item.stockItemId, baseUnits, pack, costSen }];
    });
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const answer =
      changing === undefined
        ? sends.issue(groupId, 'raise purchase order', { stockLocationId, supplierId, wantedBy, lines: given.map((line) => ({ stockItemId: line.stockItemId, baseUnits: line.baseUnits, pack: line.pack, costSen: line.costSen })) }, newCommandId(), { rereads: REREADS })
        : sends.issue(groupId, 'change purchase order', { purchaseOrderId: changing.purchaseOrderId, wantedBy, lines: given }, newCommandId(), { rereads: REREADS });
    const problem = await issued(answer, changing === undefined ? undefined : words.refusedChange);
    setBusy(false);
    if (problem === null) onDone(changing === undefined ? words.raised : words.changed(orderNumberOf(changing.number, changing.trading)));
    else setFailure(problem);
  };

  return (
    <Form
      onSubmit={() => void submit()}
      submit={changing === undefined ? words.raise : words.saveChange}
      busy={busy}
      busyLabel={words.working}
      failure={failure}
      also={
        onCancel === undefined ? undefined : (
          <Button variant="secondary" onClick={onCancel}>
            {words.cancel}
          </Button>
        )
      }
    >
      {changing !== undefined && <Text tone="muted">{changing.state === 'raised' ? words.changeLead : words.changeLeadSent}</Text>}
      {changing === undefined && (
        <SelectField
          label={words.columns.warehouse}
          value={stockLocationId}
          error={problems['warehouse']}
          onChange={(event) => {
            setStockLocationId(event.currentTarget.value);
          }}
        >
          <option value="">{words.choose}</option>
          {warehouses.map((row) => (
            <option key={row.stockLocationId} value={row.stockLocationId}>
              {row.name}
            </option>
          ))}
        </SelectField>
      )}
      {changing === undefined && (
        <SelectField
          label={words.columns.supplier}
          value={supplierId}
          error={problems['supplier']}
          onChange={(event) => {
            setSupplierId(event.currentTarget.value);
          }}
        >
          <option value="">{words.choose}</option>
          {suppliers.map((row) => (
            <option key={row.supplierId} value={row.supplierId}>
              {row.name}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label={t.order.wantedBy}
        type="date"
        width="short"
        value={wantedBy}
        error={problems['wantedBy']}
        onChange={(event) => {
          setWantedBy(event.currentTarget.value);
        }}
      />
      {lines.map((line, index) => {
        const item = byId.get(line.stockItemId);
        return (
          <Section key={line.key} title={words.line(index + 1)} look="inset">
            <SelectField
              label={t.order.columns.item}
              value={line.stockItemId}
              error={problems[`item-${String(line.key)}`]}
              onChange={(event) => {
                set(line.key, { stockItemId: event.currentTarget.value });
              }}
            >
              <option value="">{words.choose}</option>
              {items.map((row) => (
                <option key={row.stockItemId} value={row.stockItemId}>
                  {`${row.code} ${row.name}`}
                </option>
              ))}
            </SelectField>
            <TextField
              label={words.quantityIn(item === undefined ? '' : UNIT_STAFF_TYPE[item.baseUnit].label)}
              inputMode="decimal"
              width="short"
              value={line.quantity}
              error={problems[`quantity-${String(line.key)}`]}
              onChange={(event) => {
                set(line.key, { quantity: event.currentTarget.value, cost: costFollowing(line, event.currentTarget.value, item?.baseUnit) });
              }}
            />
            <TextField
              label={words.costIn(format.facts.currency.symbol)}
              hint={words.costHint}
              inputMode="decimal"
              width="short"
              value={line.cost}
              error={problems[`cost-${String(line.key)}`]}
              onChange={(event) => {
                set(line.key, { cost: event.currentTarget.value, costTyped: true });
              }}
            />
            {lines.length > 1 && (
              <Button
                variant="secondary"
                onClick={() => {
                  setLines((now) => now.filter((held) => held.key !== line.key));
                }}
              >
                {words.removeLine}
              </Button>
            )}
          </Section>
        );
      })}
      <Button
        variant="secondary"
        icon="plus"
        onClick={() => {
          setLines((now) => [...now, { key: Math.max(...now.map((held) => held.key)) + 1, lineNumber: null, stockItemId: '', quantity: '', cost: '', costTyped: false, kept: null }]);
        }}
      >
        {words.addLine}
      </Button>
    </Form>
  );
}
