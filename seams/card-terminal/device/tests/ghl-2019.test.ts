import { describe, expect, it } from 'vitest';
import { sen } from '@makan/contracts';
import { batchCloseAnswerOf, chargeAnswerOf, ghlAnswers, requestFrame, voidAnswerOf, type GhlAnswer, type GhlFrame } from '../ghl-2019.ts';
import { answer, cardApproved, walletApproved, type AnswerFields } from '../../port/tests/contract.ts';

/**
 * The GHL ECR v1.0.17 frames as the outlet's X990 (PayHereDirect UOB
 * 02.00.01, protocol 4 over USB) speaks them: a 35-byte request and a 106-byte
 * answer with no terminal id, merchant id or batch (findings of 15 and 18 Nov,
 * makan-os-chief items/kiosk-payments/test-log.md). Every card number here is
 * made up: a test range, last 4 0000.
 */
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

const one = (frames: readonly GhlFrame[]): GhlAnswer => {
  expect(frames).toHaveLength(1);
  const [frame] = frames;
  if (frame?.kind !== 'answer') throw new Error(`expected an answer, got ${JSON.stringify(frame)}`);
  return frame.answer;
};
const read = (bytes: Uint8Array) => one(ghlAnswers().push(bytes));

describe('a request frame', () => {
  it('is the document\'s worked example: a sale of RM12.28 by cashier "  10", check 00 CD CF CE CD DD D7 CE', () => {
    expect(hex(requestFrame({ command: 'sale', amount: sen(1228), invoice: '000000', cashier: '  10' }))).toBe(
      '02 30 32 30 30 30 30 30 30 30 30 30 31 32 32 38 30 30 30 30 30 30 20 20 31 30 00 cd cf ce cd dd d7 ce 03',
    );
  });

  it('settles with a zero amount and invoice, and voids by the sale\'s invoice', () => {
    expect(hex(requestFrame({ command: 'settlement', amount: sen(0), invoice: '000000', cashier: '  10' }).subarray(26, 34))).toBe('00 ca cf cf cf df df ce');
    const voiding = requestFrame({ command: 'void', amount: sen(0), invoice: '000123', cashier: '  10' });
    expect(String.fromCharCode(...voiding.subarray(1, 26))).toBe('022000000000000000123  10');
    expect(hex(voiding.subarray(26, 34))).toBe('00 cd cc cd cc df df ce');
  });

  it('refuses what the frame cannot carry: an amount past 12 digits or under zero, an invoice not 6 digits, a cashier not 4 printable characters', () => {
    const sale = { command: 'sale', amount: sen(10), invoice: '000000', cashier: 'A1B2' } as const;
    expect(() => requestFrame({ ...sale, amount: -1 as never })).toThrow('amount');
    expect(() => requestFrame({ ...sale, amount: 1_000_000_000_000 as never })).toThrow('amount');
    expect(() => requestFrame({ ...sale, amount: 10.5 as never })).toThrow('amount');
    expect(() => requestFrame({ ...sale, invoice: '12345' })).toThrow('invoice');
    expect(() => requestFrame({ ...sale, cashier: 'A1B' })).toThrow('cashier');
    expect(() => requestFrame({ ...sale, cashier: 'A1\u0003B' })).toThrow('cashier');
  });
});

describe('an answer frame', () => {
  it('reads a terminal timeout with nobody at the terminal: CT, no payer (check pinned: ff ed ee 9d 8b ff fe ee)', () => {
    const bytes = answer({ code: 'CT', gross: 10, cashier: '  10' });
    expect(hex(bytes.subarray(97, 105))).toBe('ff ed ee 9d 8b ff fe ee');
    expect(read(bytes)).toMatchObject({ command: 'sale', code: 'CT', cardType: '00', payer: undefined, approvalCode: undefined, gross: 10, net: 0, trace: '000001', terminalInvoice: '000000', cashier: '  10' });
  });

  it('reads a card approval: the scheme, the card name and only the last 4 digits', () => {
    const got = read(answer(cardApproved));
    expect(got).toMatchObject({
      command: 'sale',
      code: '00',
      cardType: '05',
      cardName: 'MASTER',
      payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '0000' },
      approvalCode: '770926',
      gross: 10,
      net: 0,
      trace: '000006',
      terminalInvoice: '000004',
    });
  });

  it('keeps no card digit but the last 4, and no expiry, anywhere in what it returns (T17)', () => {
    const got = read(answer(cardApproved));
    const kept = JSON.stringify(got, (_key, value: unknown) => (value instanceof Uint8Array ? String.fromCharCode(...value) : value));
    expect(kept).not.toContain('411111');
    expect(kept).not.toContain('1228');
  });

  it('reads a wallet paid by the terminal\'s QR: the wallet\'s name and its reference in full, no approval code', () => {
    expect(read(answer(walletApproved))).toMatchObject({
      cardType: '11',
      payer: { kind: 'wallet', walletName: 'TNGWALLET', walletReference: 'EPA000000001' },
      approvalCode: undefined,
      terminalInvoice: '000005',
    });
  });

  it('reads a card the terminal refused (CT with a card): the payer is named, so the diner tried', () => {
    expect(read(answer({ code: 'CT', card: '411111XXXXXX0000', expiry: '1228', cardType: '04', cardName: 'VISA', trace: '000005', invoice: '000004' }))).toMatchObject({
      code: 'CT',
      payer: { kind: 'card', scheme: 'visa', last4: '0000' },
    });
  });

  it('reads the void, settlement and check digit answers', () => {
    expect(read(answer({ ...cardApproved, command: '023', approval: '' }))).toMatchObject({ command: 'void', code: '00', terminalInvoice: '000004' });
    expect(read(answer({ command: '051', trace: '000001' }))).toMatchObject({ command: 'settlement', code: '00' });
    expect(read(answer({ code: 'CD' }))).toMatchObject({ command: 'sale', code: 'CD' });
  });

  it('names every card type the document lists, and an unknown one unknown', () => {
    const schemes = ['04', '05', '06', '07', '08', '09', '10', '03'].map((cardType) => {
      const got = read(answer({ ...cardApproved, cardType }));
      return got.payer?.kind === 'card' ? got.payer.scheme : got.payer?.kind;
    });
    expect(schemes).toEqual(['visa', 'mastercard', 'diners', 'amex', 'mydebit', 'jcb', 'unionpay', 'unknown']);
  });

  it('scrubs the frame it hands on for hashing: card number, expiry and check zeroed, so two cards with the same answer scrub alike', () => {
    const first = read(answer(cardApproved));
    const second = read(answer({ ...cardApproved, card: '522222XXXXXX0000', expiry: '0130' }));
    expect(first.scrubbed).toHaveLength(106);
    expect(Array.from(first.scrubbed.subarray(6, 32)).every((b) => b === 0x30)).toBe(true);
    expect(Array.from(first.scrubbed.subarray(97, 105)).every((b) => b === 0)).toBe(true);
    expect(first.scrubbed).toEqual(second.scrubbed);
    expect(first.scrubbed).not.toEqual(read(answer({ ...cardApproved, gross: 20 })).scrubbed);
  });

  it('calls a frame with a wrong check unreadable once the next answer shows where it ended, and never reads its fields', () => {
    const bytes = answer(cardApproved);
    bytes[100] = (bytes[100] ?? 0) ^ 0x01;
    const stream = ghlAnswers();
    // Alone it could still be the start of a 135-byte answer: held, never read.
    expect(stream.push(bytes)).toEqual([]);
    expect(stream.push(answer({ code: 'CT' })).map((f) => (f.kind === 'answer' ? f.answer.code : f.why))).toEqual(['check digit', 'CT']);
  });

  it('calls a frame unreadable when a numeric field is not a number or the command is not an answer', () => {
    expect(ghlAnswers().push(answer({ ...cardApproved, trace: '00X006' }))).toEqual([{ kind: 'unreadable', why: 'trace' }]);
    expect(ghlAnswers().push(answer({ command: '020' }))).toEqual([{ kind: 'unreadable', why: 'command' }]);
  });
});

describe('the answer stream', () => {
  it('cuts two answers out of one chunk, and one answer out of three chunks', () => {
    const frames = ghlAnswers().push(Uint8Array.from([...answer({ code: 'CT' }), ...answer(cardApproved)]));
    expect(frames.map((f) => (f.kind === 'answer' ? f.answer.code : f.kind))).toEqual(['CT', '00']);

    const stream = ghlAnswers();
    const bytes = answer(walletApproved);
    expect(stream.push(bytes.subarray(0, 1))).toEqual([]);
    expect(stream.push(bytes.subarray(1, 60))).toEqual([]);
    expect(stream.held()).toBe(60);
    expect(one(stream.push(bytes.subarray(60)))).toMatchObject({ terminalInvoice: '000005' });
    expect(stream.held()).toBe(0);
  });

  it('skips bytes before an STX, and a 106-byte run that does not end in ETX, then reads the next answer', () => {
    const broken = answer(cardApproved);
    broken[105] = 0x00;
    const frames = ghlAnswers().push(Uint8Array.from([0x00, 0x41, ...broken, ...answer({ code: 'CT' })]));
    expect(frames.map((f) => (f.kind === 'answer' ? f.answer.code : f.why))).toEqual(['CT']);
  });

  it('commits to an answer only once its check passes: stray bytes, or a fragment that starts with STX, never hold a whole answer back', () => {
    const ct = answer({ code: 'CT' });
    const stray = Uint8Array.from([0x30, 0x32, 0x31, 0x09, 0x09, 0x09, 0x09, 0x09, 0x09, 0x09]);
    expect(one(ghlAnswers().push(Uint8Array.from([...stray, ...ct])))).toMatchObject({ code: 'CT' });
    // Half a frame left from a replug or a restart mid-read, then the real answer: fewer than 135 bytes in all.
    const fragment = Uint8Array.from([0x02, 0x30, 0x32, 0x31, 0x09, 0x09, 0x09, 0x09, 0x09, 0x09]);
    const stream = ghlAnswers();
    expect(one(stream.push(Uint8Array.from([...fragment, ...ct])))).toMatchObject({ code: 'CT' });
    expect(stream.held()).toBe(0);
  });
});

describe('an answer frame, further', () => {
  it('refuses a card answer whose middle digits arrive unmasked: no payer, no hash, unreadable (T17)', () => {
    expect(ghlAnswers().push(answer({ ...cardApproved, card: '4111111111110000' }))).toEqual([{ kind: 'unreadable', why: 'card number not masked' }]);
    expect(ghlAnswers().push(answer({ ...cardApproved, card: '0000' }))).toEqual([{ kind: 'unreadable', why: 'card number not masked' }]);
  });

  it('reads the document\'s 135-byte answer when the 106-byte one does not close, with its terminal, merchant and batch', () => {
    const long = { terminalId: '90000001', merchantId: '000000000000001', batch: '000002' };
    const bytes = answer({ ...cardApproved, long });
    expect(bytes).toHaveLength(135);
    const got = read(bytes);
    expect(got).toMatchObject({ code: '00', terminalId: '90000001', merchantId: '000000000000001', batch: '000002', terminalInvoice: '000004' });
    expect(Array.from(got.scrubbed.subarray(126, 134)).every((b) => b === 0)).toBe(true);
    expect(read(answer(cardApproved))).toMatchObject({ terminalId: undefined, merchantId: undefined, batch: undefined });
  });
});

describe('what an answer means to the port', () => {
  const hash = 'a'.repeat(64);
  const of = (fields: AnswerFields) => read(answer(fields));
  const charged = (fields: AnswerFields) => chargeAnswerOf(of(fields), { requested: sen(10), frameHash: hash });

  it('00 on a sale is an approval with both amounts as the terminal gave them, and the hash handed in', () => {
    expect(charged(cardApproved)).toEqual({
      outcome: 'approved',
      approval: {
        terminalId: undefined,
        merchantId: undefined,
        batch: undefined,
        terminalInvoice: '000004',
        trace: '000006',
        approvalCode: '770926',
        payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '0000' },
        requested: 10,
        gross: 10,
        net: 0,
        responseCode: '00',
        frameHash: hash,
      },
    });
  });

  it('00 with nobody named as payer cannot be read as an approval: unresolved', () => {
    expect(charged({ gross: 10 })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });

  it('CT is nothing presented, CD not sent, BT unresolved on a bank timeout', () => {
    expect(charged({ code: 'CT', gross: 10 })).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: undefined } });
    expect(charged({ code: 'CD' })).toEqual({ outcome: 'not sent', why: 'check digit rejected' });
    expect(charged({ code: 'BT', gross: 10 })).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
  });

  it('CT after the diner tried a card names it, by card name only: a refused card is nothing presented', () => {
    expect(charged({ code: 'CT', card: '411111XXXXXX0000', expiry: '1228', cardType: '04', cardName: 'VISA' })).toEqual({ outcome: 'declined', decline: { kind: 'nothing presented', presented: { kind: 'card', name: 'VISA' } } });
  });

  it('CT after the diner showed a wallet (a QR shown) is unresolved, never a decline: the wallet payment may still complete (G55)', () => {
    expect(charged({ code: 'CT', cardType: '11', cardName: 'DUITNOW QR' })).toEqual({ outcome: 'unresolved', why: 'wallet presented' });
    // The wallet type alone says a wallet was shown: a blank display name is no decline either.
    expect(charged({ code: 'CT', cardType: '11', cardName: '' })).toEqual({ outcome: 'unresolved', why: 'wallet presented' });
  });

  it('only the known no-money host codes decline; every other code, approvals by another name included, stays unresolved', () => {
    const declining = ['05', '12', '13', '14', '41', '43', '51', '54', '55', '57', '61', '62', '65', '75', '91', '96'];
    for (const code of declining) expect(charged({ code, gross: 10 })).toEqual({ outcome: 'declined', decline: { kind: 'host', code } });
    for (const code of ['01', '08', '10', '11', '16', '99', 'XY', '  ']) expect(charged({ code, gross: 10 })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });

  it('a decline carrying an approval code is not trusted as a decline: unresolved', () => {
    expect(charged({ ...cardApproved, code: '05' })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
    expect(charged({ ...cardApproved, code: 'CT' })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });

  it('an answer to another command never reads as a sale\'s', () => {
    expect(charged({ ...cardApproved, command: '023' })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });

  it('a void: 00 voided, CT not finished, CD not sent, BT and unknown codes unresolved, known codes refused', () => {
    const voided = (fields: AnswerFields) => voidAnswerOf(of({ ...fields, command: '023' }), hash);
    expect(voided({ ...cardApproved, approval: '' })).toEqual({ outcome: 'voided', terminalInvoice: '000004', batch: undefined, payer: { kind: 'card', scheme: 'mastercard', schemeName: 'MASTER', last4: '0000' }, gross: 10, frameHash: hash });
    expect(voided({ code: 'CT' })).toEqual({ outcome: 'not finished' });
    expect(voided({ code: 'CD' })).toEqual({ outcome: 'not sent', why: 'check digit rejected' });
    expect(voided({ code: 'BT' })).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
    expect(voided({ code: '12' })).toEqual({ outcome: 'refused', code: '12' });
    expect(voided({ code: '08' })).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
    expect(voidAnswerOf(of(cardApproved), hash)).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });

  it('a settlement: 00 closed, CD not sent, BT unresolved, any other code failed', () => {
    const closed = (fields: AnswerFields) => batchCloseAnswerOf(of({ ...fields, command: '051' }));
    expect(closed({})).toEqual({ outcome: 'closed', terminalId: undefined, merchantId: undefined, batch: undefined });
    expect(closed({ long: { terminalId: '90000001', merchantId: '000000000000001', batch: '000002' } })).toEqual({ outcome: 'closed', terminalId: '90000001', merchantId: '000000000000001', batch: '000002' });
    expect(closed({ code: 'CD' })).toEqual({ outcome: 'not sent', why: 'check digit rejected' });
    expect(closed({ code: 'BT' })).toEqual({ outcome: 'unresolved', why: 'bank timeout' });
    expect(closed({ code: '91' })).toEqual({ outcome: 'failed', code: '91' });
    expect(batchCloseAnswerOf(of(cardApproved))).toEqual({ outcome: 'unresolved', why: 'answer unreadable' });
  });
});
