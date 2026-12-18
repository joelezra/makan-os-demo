/**
 * Curlec's bodies as its API docs print them (curlec.com/docs, read
 * 2026-12-04), so the fake gateway answers in the documented shape. No Curlec
 * keys exist yet: none of these was recorded from Curlec test mode. When the
 * test keys arrive, record the same calls there and replace these.
 *
 * Personal fields the docs fill (email, contact) are blanked.
 */

/** POST /v1/orders, Success (docs/api/orders/create.md), currency MYR as in its request. */
export const ORDER_CREATED = {
  amount: 5000,
  amount_due: 5000,
  amount_paid: 0,
  attempts: 0,
  created_at: 1756455561,
  currency: 'MYR',
  entity: 'order',
  id: 'order_RB58MiP5SPFYyM',
  notes: { key1: 'value3', key2: 'value2' },
  offer_id: null,
  receipt: 'receipt#1',
  status: 'created',
};

/** payment.authorized by card, its payment entity (docs/webhooks/payments.md). */
export const PAYMENT_AUTHORIZED_CARD = {
  id: 'pay_DESp9bgForNoUd',
  entity: 'payment',
  amount: 100,
  currency: 'MYR',
  status: 'authorized',
  order_id: 'order_DESoU0U4ikYA19',
  invoice_id: null,
  international: false,
  method: 'card',
  amount_refunded: 0,
  refund_status: null,
  captured: false,
  description: null,
  card_id: 'card_DESp9fNnu0RoNc',
  card: { id: 'card_DESp9fNnu0RoNc', entity: 'card', name: '', last4: '0153', network: 'Visa', type: 'debit', issuer: null, international: false, sub_type: 'business' },
  bank: null,
  wallet: null,
  email: '',
  contact: '',
  notes: [] as unknown,
  fee: null,
  tax: null,
  error_code: null,
  error_description: null,
  error_source: null,
  error_step: null,
  error_reason: null,
  created_at: 1567674599,
};

/** payment.failed by FPX, its payment entity (docs/webhooks/payments.md). */
export const PAYMENT_FAILED_FPX = {
  id: 'pay_DEAU825sJlCbGa',
  entity: 'payment',
  amount: 50000,
  currency: 'MYR',
  status: 'failed',
  order_id: 'order_DEATVTRRctwEGb',
  invoice_id: null,
  international: false,
  method: 'fpx',
  amount_refunded: 0,
  refund_status: null,
  captured: false,
  description: null,
  card_id: null,
  bank: 'PHBM',
  wallet: null,
  email: '',
  contact: '',
  notes: [] as unknown,
  fee: null,
  tax: null,
  error_code: 'BAD_REQUEST_ERROR',
  error_description: 'Payment failed',
  error_source: 'bank',
  error_step: 'payment_authorization',
  error_reason: 'payment_failed',
  acquirer_data: { bank_transaction_id: null },
  created_at: 1567610214,
};

/** POST /v1/payments/:id/refund with X-Refund-Idempotency, Success (docs/api/refunds/normal-refunds-idempotent.md). */
export const REFUND_PROCESSED = {
  id: 'rfnd_FP8QHiV938haTz',
  entity: 'refund',
  amount: 500100,
  receipt: 'Receipt No. 31',
  currency: 'MYR',
  payment_id: 'pay_29QQoUBi66xm2f',
  notes: {},
  acquirer_data: { arn: null },
  created_at: 1597078866,
  batch_id: null,
  status: 'processed',
  speed_processed: 'normal',
  speed_requested: 'normal',
};

/** A refused capture (docs/api/payments/capture.md, Errors) in the documented error shape (docs/api/orders/create.md, Failure). */
export const CAPTURE_REFUSED = {
  error: { code: 'BAD_REQUEST_ERROR', description: 'This payment has already been captured', source: 'business', step: 'payment_initiation', reason: 'input_validation_failed', metadata: {} },
};

/** The same refund key with another body (docs/api/refunds/normal-refunds-idempotent.md, Failure). */
export const REFUND_KEY_REUSED = {
  error: { code: 'BAD_REQUEST_ERROR', description: 'Different request with the same idempotency key has already been processed.', source: 'NA', step: 'NA', reason: 'NA', metadata: {} },
};

/**
 * payment.authorized by FPX, byte for byte as docs/webhooks/payments.md prints
 * it (whitespace removed; its bank transaction id made up), and its X-Razorpay-Signature under the secret
 * `fixture-webhook-secret`, computed apart from the adapter:
 *   openssl dgst -sha256 -hmac fixture-webhook-secret body.txt  (body.txt: the string, no newline)
 */
export const WEBHOOK_SECRET = 'fixture-webhook-secret';
export const WEBHOOK_AUTHORIZED_FPX =
  '{"entity":"event","account_id":"acc_BFQ7uQEaa7j2z7","event":"payment.authorized","contains":["payment"],"payload":{"payment":{"entity":{"id":"pay_DESlfW9H8K9uqM","entity":"payment","amount":100,"currency":"MYR","status":"authorized","order_id":"order_DESlLckIVRkHWj","invoice_id":null,"international":false,"method":"fpx","amount_refunded":0,"refund_status":null,"captured":false,"description":null,"card_id":null,"bank":"PHBM","wallet":null,"email":"","contact":"","notes":[],"fee":null,"tax":null,"error_code":null,"error_description":null,"error_source":null,"error_step":null,"error_reason":null,"acquirer_data":{"bank_transaction_id":"BTX00042"},"created_at":1567674599}}},"created_at":1567674606}';
export const WEBHOOK_AUTHORIZED_FPX_SIGNATURE = '97a059a42c4374c4741886821a521e270d7a67019d88f0469b2cf27ee46a5c8d';

/** A payment.downtime.started event: signed, but about no payment (docs/webhooks/payments.md lists it). */
export const WEBHOOK_DOWNTIME = '{"entity":"event","account_id":"acc_BFQ7uQEaa7j2z7","event":"payment.downtime.started","contains":["payment.downtime"],"payload":{"payment.downtime":{"entity":{"id":"down_F7LroRQAAFuswd","entity":"payment.downtime","method":"fpx","status":"started"}}},"created_at":1567674606}';
