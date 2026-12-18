import { accept, deciderFor } from '@makan/contracts';
import type { contactRecords } from './contacts.ts';
import type { declared } from './manifest.ts';
import { SupplierNoticeAddressed, SupplierNoticeNotSent, SupplierNoticeSent, SupplierNoticeSettingsSet } from './messages.ts';

const { on } = deciderFor<typeof declared, (typeof contactRecords)[number]>();

/** The message handlers, spread into the procurement decider: settings are kept as given, each addressed message is logged before it is sent, and each reported message is logged as it came. */
export const messageHandlers = {
  'set supplier notice settings': on('set supplier notice settings', {
    load: () => ({}),
    decide: (_state, command) => accept([SupplierNoticeSettingsSet.emit(command.body, {})]),
  }),

  'address supplier notice': on('address supplier notice', {
    load: () => ({}),
    decide: (_state, command) => accept([SupplierNoticeAddressed.emit(command.body, {})]),
  }),

  'record supplier notice': on('record supplier notice', {
    load: () => ({}),
    decide(_state, command) {
      const { purchaseOrderId, message, delivery } = command.body;
      if (delivery.status === 'sent') return accept([SupplierNoticeSent.emit({ purchaseOrderId, message, supplierContactId: delivery.supplierContactId, channel: delivery.channel }, {})]);
      return accept([SupplierNoticeNotSent.emit({ purchaseOrderId, message, supplierContactId: delivery.supplierContactId, channel: delivery.channel, reason: delivery.reason }, {})]);
    },
  }),
};
