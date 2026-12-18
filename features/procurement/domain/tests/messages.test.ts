import { describe, expect, it } from 'vitest';
import { Email, Phone, type ProjectionsReader, type RecordsReader } from '@makan/contracts';
import { outboundMessageEmulator } from '../../../../seams/outbound-message/emulator/index.ts';
import { notifySupplierContacts, sendSupplierNotice } from '../messages-process.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const orderId = '0192a1b2-0000-7000-8000-00000000a001';
const supplierId = '0192a1b2-0000-7000-8000-00000000b001';
const meiLing = '0192a1b2-0000-7000-8000-00000000f0a1';
const raju = '0192a1b2-0000-7000-8000-00000000f0a2';
const removed = '0192a1b2-0000-7000-8000-00000000f0a3';
const elsewhere = '0192a1b2-0000-7000-8000-00000000f0a4';

const contactRows = [
  { supplierContactId: meiLing, supplierId, removed: false },
  { supplierContactId: raju, supplierId, removed: false },
  { supplierContactId: removed, supplierId, removed: true },
  { supplierContactId: elsewhere, supplierId: '0192a1b2-0000-7000-8000-00000000b002', removed: false },
];

const contactRecords: Readonly<Record<string, object>> = {
  [meiLing]: { supplierId, name: 'Mei Ling', email: Email.parse('orders@ahseng.example.com'), whatsapp: Phone.parse('+60123450101') },
  [raju]: { supplierId, name: 'Raju', email: Email.parse('raju@ahseng.example.com'), whatsapp: null },
};

const deps = (over: { way?: 'portal' | 'outside portal' | null; settings?: object; contacts?: readonly object[] } = {}) => {
  const adapter = outboundMessageEmulator();
  const projections = {
    get: (projection: { name: string }) => {
      if (projection.name === 'purchase-orders') return Promise.resolve({ purchaseOrderId: orderId, supplierId, number: 7, way: over.way === undefined ? 'portal' : over.way });
      if (projection.name === 'supplier-notice-settings') return Promise.resolve(over.settings);
      return Promise.resolve(undefined);
    },
    list: (_projection: unknown, _group: unknown, page: { after?: string }) => Promise.resolve(page.after === undefined ? (over.contacts ?? contactRows) : []),
  } as unknown as ProjectionsReader;
  const records = { get: (_record: unknown, _group: unknown, id: string) => Promise.resolve(contactRecords[id] ?? null) } as unknown as RecordsReader;
  return { adapter, projections, records };
};

const event = (kind: string, payload: object = {}) => ({ kind, groupId, eventId: '0192a1b2-0000-7000-8000-00000000e001', payload: { purchaseOrderId: orderId, ...payload } }) as never;

const sentOnPortal = event('purchase order sent', { supplierId, way: 'portal', pricesShown: true });

const addressed = (supplierContactId: string, channel: 'email' | 'whatsapp', eventId = '0192a1b2-0000-7000-8000-00000000e0a1') =>
  ({ kind: 'supplier notice addressed', groupId, eventId, payload: { purchaseOrderId: orderId, message: 'new order', supplierContactId, channel } }) as never;

describe('notify-supplier-contacts addresses one message to each current contact of the supplier, by each channel the settings name', () => {
  it('addresses a new order by email to every current contact and on WhatsApp to each who gave a number, each keyed by contact and channel, and sends nothing itself', async () => {
    const at = deps();
    const commands = await notifySupplierContacts.react(sentOnPortal, at);
    expect(commands).toEqual([
      { kind: 'address supplier notice', body: { purchaseOrderId: orderId, message: 'new order', supplierContactId: meiLing, channel: 'email' }, key: `${meiLing} email` },
      { kind: 'address supplier notice', body: { purchaseOrderId: orderId, message: 'new order', supplierContactId: meiLing, channel: 'whatsapp' }, key: `${meiLing} whatsapp` },
      { kind: 'address supplier notice', body: { purchaseOrderId: orderId, message: 'new order', supplierContactId: raju, channel: 'email' }, key: `${raju} email` },
    ]);
    expect(at.adapter.observed()).toEqual([]);
  });

  it('reports once, naming no contact, when WhatsApp alone is on and no current contact gave a number', async () => {
    const whatsAppOnly = { 'new order': { email: false, whatsapp: true }, 'order changed': { email: true, whatsapp: true }, 'change answered': { email: true }, reminder: { email: false, whatsapp: true }, 'invoice disputed': { email: true, whatsapp: true }, 'invoice signed off': { email: true } };
    expect(await notifySupplierContacts.react(sentOnPortal, deps({ settings: whatsAppOnly, contacts: [contactRows[1] as object] }))).toEqual([
      { kind: 'record supplier notice', body: { purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: null, channel: null, reason: 'no contact on record' } } },
    ]);
  });

  it('tells no one of an order sent outside the portal, or changed when it never went on the portal', async () => {
    expect(await notifySupplierContacts.react(event('purchase order sent', { supplierId, way: 'outside portal', pricesShown: true }), deps())).toEqual([]);
    expect(await notifySupplierContacts.react(event('purchase order changed', { wantedBy: '2099-02-01', lines: [] }), deps({ way: null }))).toEqual([]);
  });

  it('answers a proposed change by email alone by default, and addresses nothing a setting turned off', async () => {
    const answered = await notifySupplierContacts.react(event('proposed change turned down', { reason: 'We need the full 480' }), deps());
    expect(answered.map((command) => command.body)).toEqual([
      { purchaseOrderId: orderId, message: 'change answered', supplierContactId: meiLing, channel: 'email' },
      { purchaseOrderId: orderId, message: 'change answered', supplierContactId: raju, channel: 'email' },
    ]);
    const off = { 'new order': { email: false, whatsapp: false }, 'order changed': { email: true, whatsapp: true }, 'change answered': { email: true }, reminder: { email: false, whatsapp: true }, 'invoice disputed': { email: true, whatsapp: true }, 'invoice signed off': { email: true } };
    expect(await notifySupplierContacts.react(sentOnPortal, deps({ settings: off }))).toEqual([]);
  });

  it('reports once when the supplier has no current contact, and a timeout as one report naming no contact, since nothing was sent', async () => {
    expect(await notifySupplierContacts.react(sentOnPortal, deps({ contacts: [contactRows[2] as object] }))).toEqual([
      { kind: 'record supplier notice', body: { purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: null, channel: null, reason: 'no contact on record' } } },
    ]);
    expect(notifySupplierContacts.fallback(sentOnPortal)).toEqual([{ kind: 'record supplier notice', body: { purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: null, channel: null, reason: 'timed out' } } }]);
  });
});

describe('send-supplier-notice sends each addressed message on its own and reports it', () => {
  it('sends one message with the order number and the portal link alone, keyed by the addressed event, and reports it sent', async () => {
    const at = deps();
    const keyed = '0192a1b2-0000-7000-8000-00000000e0b7';
    expect(await sendSupplierNotice.react(addressed(meiLing, 'whatsapp', keyed), at)).toEqual([
      { kind: 'record supplier notice', body: { purchaseOrderId: orderId, message: 'new order', delivery: { status: 'sent', supplierContactId: meiLing, channel: 'whatsapp' } } },
    ]);
    expect(at.adapter.observed().map(({ channel, orderNumber, link, idempotencyKey }) => ({ channel, orderNumber, link, idempotencyKey }))).toEqual([{ channel: 'whatsapp', orderNumber: 'PO-000007', link: `http://localhost/supplier/${groupId}`, idempotencyKey: keyed }]);
  });

  it('reports a failed send with its reason, and a contact with no number or no record as not on record', async () => {
    const down = deps();
    down.adapter.arm('service-down');
    expect((await sendSupplierNotice.react(addressed(meiLing, 'email'), down))[0]?.body).toEqual({ purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: meiLing, channel: 'email', reason: 'service down' } });
    expect((await sendSupplierNotice.react(addressed(raju, 'whatsapp'), deps()))[0]?.body).toEqual({ purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: raju, channel: 'whatsapp', reason: 'no contact on record' } });
    expect((await sendSupplierNotice.react(addressed(removed, 'email'), deps()))[0]?.body).toEqual({ purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: removed, channel: 'email', reason: 'no contact on record' } });
  });

  it('reports a timeout for its own contact and channel alone, so the other messages keep their reports', () => {
    expect(sendSupplierNotice.fallback(addressed(raju, 'email'))).toEqual([
      { kind: 'record supplier notice', body: { purchaseOrderId: orderId, message: 'new order', delivery: { status: 'not delivered', supplierContactId: raju, channel: 'email', reason: 'timed out' } } },
    ]);
  });
});
