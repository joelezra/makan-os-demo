/**
 * GHL ECR v1.0.17 answers as the outlet's X990 sends them, for the frame tests
 * and the adapter's fake line. Every card number here is made up: a test
 * range, last 4 0000.
 */
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** The check rule, as the terminal applies it: XOR of 8-byte blocks after 0xFF padding of 1 to 8 bytes (a whole block when the length is already a multiple of 8). */
function check(payload: Uint8Array): Uint8Array {
  const padded = new Uint8Array(payload.length + 8 - (payload.length % 8)).fill(0xff);
  padded.set(payload);
  const out = new Uint8Array(8);
  for (let at = 0; at < padded.length; at += 1) out[at % 8] = (out[at % 8] ?? 0) ^ (padded[at] ?? 0);
  return out;
}

export interface AnswerFields {
  command?: string;
  code?: string;
  card?: string;
  expiry?: string;
  cardType?: string;
  approval?: string;
  gross?: number;
  net?: number;
  trace?: string;
  invoice?: string;
  cashier?: string;
  cardName?: string;
  /** The document's 135-byte answer: terminal id, merchant id and batch after the card name. */
  long?: { readonly terminalId: string; readonly merchantId: string; readonly batch: string };
}

/** A 106-byte answer (STX, 96-byte payload, 8-byte check, ETX), or 135 bytes with `long`. */
export function answer(fields: AnswerFields = {}): Uint8Array {
  const card = fields.card ?? '';
  const payload = ascii(
    (fields.command ?? '021') +
      (fields.code ?? '00') +
      String(card.length).padStart(2, '0') +
      card.padEnd(20, '0') +
      (fields.expiry ?? '0000') +
      (fields.cardType ?? '00') +
      (fields.approval ?? '').padEnd(8, ' ') +
      String(fields.gross ?? 0).padStart(12, '0') +
      String(fields.net ?? 0).padStart(12, '0') +
      (fields.trace ?? '000001') +
      (fields.invoice ?? '000000') +
      (fields.cashier ?? 'A1B2') +
      (fields.cardName ?? '').padStart(15, ' ') +
      (fields.long === undefined ? '' : fields.long.terminalId.padStart(8, ' ') + fields.long.merchantId.padStart(15, ' ') + fields.long.batch),
  );
  if (payload.length !== (fields.long === undefined ? 96 : 125)) throw new Error(`answer payload is ${String(payload.length)} bytes`);
  return Uint8Array.from([0x02, ...payload, ...check(payload), 0x03]);
}

export const cardApproved: AnswerFields = { card: '411111XXXXXX0000', expiry: '1228', cardType: '05', approval: '770926', gross: 10, net: 0, trace: '000006', invoice: '000004', cardName: 'MASTER' };
export const walletApproved: AnswerFields = { card: 'EPA000000001', cardType: '11', gross: 10, net: 0, trace: '000014', invoice: '000005', cardName: 'TNGWALLET' };
