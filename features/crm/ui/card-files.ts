import { saveQrZip } from '@makan/command-center/kit';
import { CASH_CARD_SHEET_HEADER, type CashCardLine } from '../domain/values.ts';

/**
 * A cash voucher run's files for the printer: one ZIP holding a QR picture
 * per card, named by the card's serial with the serial printed under the
 * code, and codes.csv, a line per card. Made in the browser from codes the
 * page holds (a run just made, or a codes file the manager picked) and
 * handed to the person as a download: the codes go nowhere else.
 */

/** The ZIP's name, from the run's serial prefix: KM-CV- gives KM-CV-cards.zip. */
export const cardFilesName = (prefix: string) => `${prefix.replace(/-+$/, '')}-cards.zip`;

/** Hands the person the ZIP of `cards`, a run's cards that are not voided, with the run's last day on each line of its codes.csv. */
export async function saveCardFiles(run: { readonly prefix: string; readonly lastDay: string }, cards: readonly CashCardLine[]): Promise<void> {
  const sheet = `${[CASH_CARD_SHEET_HEADER, ...cards.map((card) => `${card.serial},${card.qrText},${run.lastDay}`)].join('\n')}\n`;
  await saveQrZip(
    cardFilesName(run.prefix),
    cards.map((card) => ({ name: card.serial, value: card.qrText })),
    { 'codes.csv': sheet },
  );
}
