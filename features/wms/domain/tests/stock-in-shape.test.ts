import { describe, expect, it } from 'vitest';
import { declared } from '../manifest.ts';
import { SupplierDeliveryRecorded, stockMovements, stockOnHand, supplierDocumentKey } from '../stock-in.ts';

const command = (kind: keyof typeof declared.commands) => declared.commands[kind].command.schema;
const OpeningBalanceRecorded = declared.events['opening balance recorded'];
const id = (n: number) => `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const line = { stockItemId: id(1), baseUnits: 20_000, costSen: 64_000 };
const delivery = { stockLocationId: id(2), supplierId: id(3), documentKind: 'delivery order', documentNumber: 'DO-4471', quantitiesFrom: 'counted', lines: [line] };

const keptLine = (lineNumber: number, extra: object = {}) => ({
  lineNumber,
  ...line,
  baseUnit: 'gram',
  keyed: null,
  supplierItemCode: null,
  documentBaseUnits: null,
  lot: null,
  expiry: null,
  rejected: null,
  unitPrice: null,
  taxSen: null,
  taxType: null,
  classification: null,
  purchaseOrderLineId: null,
  ...extra,
});
const kept = (lines: readonly object[], extra: object = {}) => ({
  ...delivery,
  movementId: id(4),
  outletId: id(5),
  trading: 'live',
  legalEntityId: id(6),
  day: '2027-01-11',
  documentDate: null,
  documentTotalSen: null,
  purchaseOrderId: null,
  supplierNoticeId: null,
  proof: [],
  suggestionId: null,
  receivedAt: null,
  lines,
  ...extra,
});
const keeps = (payload: object) => SupplierDeliveryRecorded.payload.safeParse(payload).success;

const openingKept = (lines: readonly object[], extra: object = {}) => ({ movementId: id(4), stockLocationId: id(2), outletId: null, trading: 'live', legalEntityId: id(6), day: '2027-01-11', proof: [], suggestionId: null, receivedAt: null, lines, ...extra });
const openingLine = (lineNumber: number, extra: object = {}) => ({ lineNumber, ...line, baseUnit: 'gram', keyed: null, lot: null, expiry: null, ...extra });
const opens = (payload: object) => OpeningBalanceRecorded.payload.safeParse(payload).success;

const media = (n: number, extension: string) => `0192a1b2-0000-7000-8000-${String(n).padStart(12, '0')}.${extension}`;
const photos = (count: number) => Array.from({ length: count }, (_, index) => ({ mediaId: media(index + 1, 'jpg'), kind: 'photo', shows: index % 2 === 0 ? 'item' : 'label', lineNumber: 1 }));
const voice = { mediaId: media(99_999, 'webm'), kind: 'voice', shows: null, lineNumber: null };

describe('wms stock-in schemas (shape)', () => {
  it('a delivery says where its quantities came from: never defaulted (decision D-045)', () => {
    expect(command('record supplier delivery').safeParse(delivery).success).toBe(true);
    const parsed = command('record supplier delivery').safeParse({ ...delivery, quantitiesFrom: undefined });
    expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([['quantitiesFrom']]);
    expect(command('record supplier delivery').safeParse({ ...delivery, quantitiesFrom: 'guessed' }).success).toBe(false);
  });

  it('a delivery states its supplier document, or says it had none; its date and total optional', () => {
    expect(command('record supplier delivery').parse(delivery)).toMatchObject({ documentDate: null, documentTotalSen: null });
    expect(command('record supplier delivery').safeParse({ ...delivery, documentKind: undefined }).success).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, documentNumber: ' ' }).success).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, documentNumber: '--' }).success).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, documentKind: null, documentNumber: null }).success).toBe(true);
  });

  it('a line is keyed in base units and sen; zero passes the schema so the decider refuses it in plain words', () => {
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [{ ...line, baseUnits: 0 }] }).success).toBe(true);
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [{ ...line, baseUnits: 1.5 }] }).success).toBe(false);
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [{ ...line, costSen: 640.5 }] }).success).toBe(false);
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [] }).success).toBe(false);
  });

  it("the kept delivery reserves what later records read (Joel's ask of 7 Dec, D-045, D-065): each null until it is known", () => {
    expect(keeps(kept([keptLine(1)]))).toBe(true);
    expect(keeps(kept([keptLine(1, { purchaseOrderLineId: undefined })]))).toBe(false);
    expect(keeps(kept([keptLine(1)], { legalEntityId: undefined }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { documentTotalSen: undefined }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { supplierNoticeId: id(10) }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { supplierNoticeId: undefined }))).toBe(false);
  });

  it('a kept line keeps its cost before tax, the tax apart, and the printed unit price beside them (D-065 picks 2, 5)', () => {
    const printed = keptLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 2 }, taxSen: 3_840, unitPrice: { hundredthsSen: 3_200_000, perBaseUnits: 10_000, pack: 'carton' } });
    expect(keeps(kept([printed], { documentTotalSen: 67_840 }))).toBe(true);
    expect(keeps(kept([keptLine(1, { unitPrice: { hundredthsSen: 320_000, perBaseUnits: 1_000, pack: null } })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { unitPrice: { hundredthsSen: 320_000, perBaseUnits: 0, pack: null } })]))).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [{ ...line, unitPrice: { hundredthsSen: 320_000, per: { baseUnits: 1_000 } } }] }).success).toBe(true);
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [{ ...line, unitPrice: { hundredthsSen: 3_200_000, per: { pack: 'carton' } } }] }).success).toBe(true);
  });

  it("the kept event keeps a weighed carton's pack count beside a per-carton price (D-065 pick 5)", () => {
    const weighed = { ...line, baseUnits: 19_850, costSen: 64_000, pack: { name: 'carton', count: 2 }, unitPrice: { hundredthsSen: 3_200_000, per: { pack: 'carton' } } };
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [weighed] }).success).toBe(true);
    const keptWeighed = keptLine(1, { baseUnits: 19_850, costSen: 64_000, keyed: { pack: 'carton', perPack: 10_000, count: 2 }, unitPrice: { hundredthsSen: 3_200_000, perBaseUnits: 10_000, pack: 'carton' } });
    expect(keeps(kept([keptWeighed]))).toBe(true);
  });

  it('a partial rejection: the document said 10 kg, 8 kg came in, 2 kg was turned away (D-065 pick 3)', () => {
    const partial = { ...line, baseUnits: 8_000, costSen: 25_600, documentBaseUnits: 10_000, rejected: { baseUnits: 2_000, reason: 'damaged' } };
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [partial] }).success).toBe(true);
    expect(keeps(kept([keptLine(1, partial)]))).toBe(true);
  });

  it('a kept line of nothing taken in holds only when part was turned away or the document said more (D-059, D-065 pick 3)', () => {
    const turnedAway = keptLine(1, { baseUnits: 0, costSen: 0, rejected: { baseUnits: 2_000, reason: 'not cold enough' } });
    expect(keeps(kept([turnedAway]))).toBe(true);
    expect(keeps(kept([keptLine(1, { baseUnits: 0, costSen: 0, documentBaseUnits: 5_000 })]))).toBe(true);
    expect(keeps(kept([{ ...turnedAway, rejected: null }]))).toBe(false);
    expect(keeps(kept([{ ...turnedAway, costSen: 15_000 }]))).toBe(false);
  });

  it('a free line: taken in at RM 0.00 is kept and adds its quantity', () => {
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [{ ...line, costSen: 0 }] }).success).toBe(true);
    expect(keeps(kept([keptLine(1, { costSen: 0 })]))).toBe(true);
  });

  it('a pack count of zero passes the command so the decider refuses it as `quantity of zero`, and is never kept (D-061)', () => {
    const zeroPack = { ...line, pack: { name: 'carton', count: 0 } };
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [zeroPack] }).success).toBe(true);
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: [zeroPack] }).success).toBe(true);
    expect(keeps(kept([keptLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 0 } })]))).toBe(false);
    expect(keeps(kept([keptLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 2 } })]))).toBe(true);
  });

  it('a kept line turned away whole carries no pack (D-061)', () => {
    const turnedAway = keptLine(1, { baseUnits: 0, costSen: 0, rejected: { baseUnits: 10_000, reason: 'not cold enough' } });
    expect(keeps(kept([turnedAway]))).toBe(true);
    expect(keeps(kept([{ ...turnedAway, keyed: { pack: 'carton', perPack: 5_000, count: 2 } }]))).toBe(false);
  });

  it('a pack whose size later changes: each kept line keeps the size it was keyed at, and its base units stay the authority', () => {
    expect(keeps(kept([keptLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 2 } })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { keyed: { pack: 'carton', perPack: 12_000, count: 2 }, baseUnits: 24_000 })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 2 }, baseUnits: 19_850 })]))).toBe(true);
  });

  it('a delivery with no paper (a cash or market purchase) is kept with no document; quantities from a document, or a number, need its kind (D-065 pick 4)', () => {
    expect(keeps(kept([keptLine(1)], { documentKind: null, documentNumber: null }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { documentKind: 'other', documentNumber: null }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { documentKind: null, documentNumber: 'R-12' }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { documentKind: null, documentNumber: null, quantitiesFrom: 'document' }))).toBe(false);
  });

  it('the same item twice on one delivery: two lots, two numbered lines', () => {
    const lots = [
      { ...line, lot: 'L2401', expiry: '2027-02-10' },
      { ...line, baseUnits: 10_000, costSen: 32_000, lot: 'L2402', expiry: '2027-02-20' },
    ];
    expect(command('record supplier delivery').safeParse({ ...delivery, lines: lots }).success).toBe(true);
    expect(keeps(kept([keptLine(1, lots[0]), keptLine(2, lots[1])]))).toBe(true);
  });

  it('kept lines are numbered from 1 in order (D-065 pick 6)', () => {
    expect(keeps(kept([keptLine(1), keptLine(1)]))).toBe(false);
    expect(keeps(kept([keptLine(2)]))).toBe(false);
    expect(keeps(kept([keptLine(0)]))).toBe(false);
  });

  it('the kept event holds what the command holds: a purchase order line with its order, at most 500 lines; a lot and an expiry each on its own, the pair rule being the decider\'s (D-065 pick 7)', () => {
    expect(keeps(kept([keptLine(1, { lot: 'L2401', expiry: null })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { lot: null, expiry: '2027-02-10' })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { purchaseOrderLineId: id(7) })]))).toBe(false);
    expect(keeps(kept([keptLine(1, { purchaseOrderLineId: id(7) })], { purchaseOrderId: id(8) }))).toBe(true);
    expect(keeps(kept(Array.from({ length: 501 }, (_, index) => keptLine(index + 1))))).toBe(false);
  });

  it('every movement keeps room for phone receiving: photo and voice proof, the suggestion approved, when it was taken in (D-067, task #409)', () => {
    expect(keeps(kept([keptLine(1)], { proof: [...photos(10), voice], suggestionId: id(9), receivedAt: '2027-01-12T02:15:00.000Z' }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { proof: [{ ...voice, mediaId: 'not-a-medium' }] }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { proof: [{ ...photos(1)[0], lineNumber: 2 }] }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { proof: undefined }))).toBe(false);
    expect(opens(openingKept([openingLine(1)], { proof: photos(2) }))).toBe(true);
  });

  it('the command takes at most 10 photos and one voice message; the kept event bounds only its size, so a later rule needs no new version (D-068)', () => {
    const given = (proof: readonly object[], lines: readonly object[] = [line]) => command('record supplier delivery').safeParse({ ...delivery, lines, proof }).success;
    expect(command('record supplier delivery').parse(delivery)).toMatchObject({ proof: [] });
    expect(given([...photos(10), voice])).toBe(true);
    expect(given(photos(11))).toBe(false);
    expect(given([voice, { ...voice, mediaId: media(99_998, 'webm') }])).toBe(false);
    expect(given([{ ...photos(1)[0], lineNumber: 2 }])).toBe(false);
    expect(given([{ ...photos(1)[0], lineNumber: 2 }], [line, line])).toBe(true);
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [line], proof: photos(11) }).success).toBe(false);
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [line], proof: [...photos(10), voice] }).success).toBe(true);

    const perLine = (count: number) => Array.from({ length: count }, (_, index) => ({ ...photos(1)[0], mediaId: media(index + 1, 'jpg'), lineNumber: (index % 500) + 1 }));
    const longest = Array.from({ length: 500 }, (_, index) => keptLine(index + 1));
    expect(keeps(kept([keptLine(1)], { proof: photos(11) }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { proof: [voice, { ...voice, mediaId: media(99_998, 'webm') }] }))).toBe(true);
    expect(keeps(kept(longest, { proof: perLine(2_000) }))).toBe(true);
    expect(keeps(kept(longest, { proof: perLine(2_001) }))).toBe(false);
  });

  it('a photo shows the item, its label, the document or a reading, or says nothing; a voice message shows nothing; a medium appears once (D-068)', () => {
    const photo = photos(1)[0];
    for (const shows of ['item', 'label', 'document', 'reading', null]) expect(keeps(kept([keptLine(1)], { proof: [{ ...photo, shows }] }))).toBe(true);
    expect(keeps(kept([keptLine(1)], { proof: [{ ...photo, shows: 'face' }] }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { proof: [{ ...voice, shows: 'item' }] }))).toBe(false);
    expect(keeps(kept([keptLine(1)], { proof: [photo, { ...photo, shows: 'label' }] }))).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, proof: [photo, photo] }).success).toBe(false);
    expect(command('record supplier delivery').safeParse({ ...delivery, proof: [{ ...voice, shows: 'reading' }] }).success).toBe(false);
  });

  it('a kept line stamps the base unit its quantity is in (D-068)', () => {
    expect(keeps(kept([keptLine(1, { baseUnit: 'piece' })]))).toBe(true);
    expect(keeps(kept([keptLine(1, { baseUnit: undefined })]))).toBe(false);
    expect(keeps(kept([keptLine(1, { baseUnit: 'kilogram' })]))).toBe(false);
    expect(opens(openingKept([openingLine(1, { baseUnit: undefined })]))).toBe(false);
  });

  it('stock on hand and the movements behind it read page by page: up to 500 rows after a key, 100 when none is named (D-068)', () => {
    for (const list of [stockOnHand, stockMovements]) {
      expect(list.query.parse({})).toMatchObject({ limit: 100 });
      expect(list.query.parse({ stockLocationId: id(2), limit: 500, after: id(7) })).toMatchObject({ limit: 500, after: id(7) });
      expect(list.query.safeParse({ limit: 501 }).success).toBe(false);
      expect(list.query.safeParse({ limit: 0 }).success).toBe(false);
    }
  });

  it('a kept opening balance line holds stock: zero base units is never kept, a pack count of zero neither', () => {
    expect(opens(openingKept([openingLine(1)]))).toBe(true);
    expect(opens(openingKept([openingLine(1, { baseUnits: 0, costSen: 0 })]))).toBe(false);
    expect(opens(openingKept([openingLine(1, { keyed: { pack: 'carton', perPack: 10_000, count: 0 } })]))).toBe(false);
  });

  it('kept opening balance lines are numbered from 1 in order', () => {
    expect(opens(openingKept([openingLine(1), openingLine(2, { stockItemId: id(11) })]))).toBe(true);
    expect(opens(openingKept([openingLine(1), openingLine(1, { stockItemId: id(11) })]))).toBe(false);
    expect(opens(openingKept([openingLine(2)]))).toBe(false);
    expect(opens(openingKept([openingLine(0)]))).toBe(false);
  });

  it('an opening balance keeps the lot and expiry of stock already on the shelf (D-065 pick 7)', () => {
    const shelf = { ...line, lot: 'L2312', expiry: '2027-02-01' };
    expect(command('record opening balance').safeParse({ stockLocationId: id(2), lines: [shelf] }).success).toBe(true);
    expect(opens(openingKept([openingLine(1, shelf)]))).toBe(true);
    expect(opens(openingKept([openingLine(1, { ...shelf, lot: null })]))).toBe(true);
    expect(opens(openingKept([openingLine(1, { ...shelf, lot: undefined })]))).toBe(false);
  });

  it('a supplier document is one by its kind and its number, case, spaces and punctuation aside, leading zeros kept (D-065 pick 8)', () => {
    const key = (kind: string, number: string) => supplierDocumentKey('live', id(3), kind, number);
    expect(new Set([key('delivery order', 'DO-4471'), key('delivery order', 'DO 4471'), key('delivery order', 'do4471')]).size).toBe(1);
    expect(key('invoice', '0012')).not.toBe(key('delivery order', '0012'));
    expect(key('invoice', '0012')).not.toBe(key('invoice', '12'));
    expect(supplierDocumentKey('test', id(3), 'invoice', '0012')).not.toBe(key('invoice', '0012'));
  });
});
