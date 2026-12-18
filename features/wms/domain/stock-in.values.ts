
/**
 * Where a supplier delivery's quantities came from (decision D-045): counted
 * at the door, or taken from the supplier's document when it is keyed after
 * the fact. Set by the way in the person used (receiving at the door, or
 * keying invoices), never a box that defaults, so the share counted stays a
 * measure of receiving and a match of invoice against delivery proves
 * something. The list is closed (decision D-068): a third way, such as a
 * label the system read and the person approved (D-067), arrives with an
 * identity upcast of the events, which keeps every stored value as it is.
 */
export const QUANTITIES_FROM = ['counted', 'document'] as const;

/** The supplier's document a delivery is keyed from or checked against (decision D-045). */
export const DOCUMENT_KINDS = ['invoice', 'delivery order', 'other'] as const;

/** Why part of a delivery line was turned away at the door (Joel's WMS ask, 7 Dec): what supplier performance reads. Short (the document said more than came) is not a reason: it is the document quantity less what came and what was turned away (decision D-065). */
export const REJECT_REASONS = ['damaged', 'expired', 'wrong item', 'poor quality', 'not cold enough', 'other'] as const;

/** What a piece of a movement's proof is (decision D-067, board task #409, reserved): a photo or a voice message. */
export const PROOF_KINDS = ['photo', 'voice'] as const;

/** What a photo shows (D-067, D-068): the whole item, its label, the supplier's document, or a reading (a scale, a thermometer). A voice message shows none. */
export const PROOF_SHOWS = ['item', 'label', 'document', 'reading'] as const;

/** At most 10 photos and one voice message on one movement as a person gives it (Joel, task #409): the commands' rule, never the kept event's. */
export const MOST_PROOF = { photo: 10, voice: 1 } as const;

/**
 * The bounds on one movement: lines per movement, base units and sen per
 * line (10 tonnes in grams; RM 1,000,000), packs counted on a line, and the
 * longest of each text it carries, in characters.
 */
export const MOST_MOVEMENT_LINES = 500;
export const MOST_LINE_UNITS = 10_000_000;
export const MOST_LINE_SEN = 100_000_000;
export const MOST_PACK_COUNT = 100_000;
export const MOST_STOCK_IN_CHARS = { documentNumber: 40, supplierItemCode: 40, lot: 40 } as const;

/**
 * The most proof a kept movement holds (decision D-068): a bound on the
 * event's size only, never the business rule, so a rule Joel sets later (per
 * movement, or per line on a long delivery) needs no new event version. Four
 * pieces for each line of the longest movement: room for three photos and a
 * voice message on every line. Fixed rather than counted from the movement's
 * own lines, since three per line plus one would refuse a one-line delivery
 * with today's 10 photos and a voice message.
 */
export const MOST_PROOF_KEPT = 4 * MOST_MOVEMENT_LINES;

/**
 * A supplier document's number as a duplicate is judged (decision D-065 pick
 * 8): case, spaces and punctuation aside, so `DO-4471`, `DO 4471` and
 * `do4471` are one number; leading zeros kept, so `0012` and `12` are two.
 */
export const documentNumberFold = (documentNumber: string): string => documentNumber.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
