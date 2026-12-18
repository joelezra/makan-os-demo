/**
 * How the kitchen display fits the screen it is on, from the board's own size
 * in dp: a 7" tablet, Kampong Mala's 3:2 tablet, or a 32" TV read from 2 m.
 * One rule for every part (kds.tsx): the type grows with the screen's short
 * side, an order column or a team card is never narrower than its type needs,
 * and as many fit across as that allows; ticket order never changes.
 */
import type { KdsTextSize } from './kds.tsx';

/** The text size picked on the board: large draws every word a quarter bigger. */
const TEXT: Readonly<Record<KdsTextSize, number>> = { standard: 1, large: 1.25 };
/** The short side the board's type is drawn for at 1x (an 8" tablet); a bigger screen scales up to MOST_SCALE, read from across a kitchen. */
const BASE_SHORT = 800;
const MOST_SCALE = 1.6;
/** An order column's and a team card's narrowest width at 1x: a buzzer, Takeaway, the placed time and the timer side by side in its header. */
const COLUMN_MIN = 236;
/** On a short screen an order column is wider, so an item's name and what goes in it take fewer lines and a whole item fits under the header. */
const COMPACT_COLUMN_MIN = 300;
/** The most order columns across: past this a cook no longer scans the row in one look. */
const MOST_ACROSS = 8;
/** The all-day panel beside a team's cards, and the cards' padding and gap, at 1x. */
const ALL_DAY = 268;
const CARD_PAD = 12;
const CARD_GAP = 10;
/** The narrowest board, at 1x, whose top bar holds the place before the screen's name ("Kitchen · Soup") beside the brand, counts and clock. */
const PLACE_FROM = 1000;
/** The narrowest board, at 1x, whose top bar holds the brand block beside the screen's name, the counts, the wait, the clock and both buttons at their widest (large text's "Standard text"). */
const BRAND_FROM = 960;
/** Below this height the bars draw tighter, so an order column keeps room for a whole item. */
const COMPACT_BELOW = 700;

export interface KdsLayout {
  /** Every size in the board multiplies by this: the screen's scale times the text size. */
  readonly scale: number;
  /** How many order columns share the width: as many as fit at columnMin. */
  readonly across: number;
  readonly columnMin: number;
  readonly cardMin: number;
  /** A short screen: tighter bars and wider order columns. */
  readonly compact: boolean;
  /** Room in the top bar for the place before the screen's name; without it the bar shows the name alone, never cut. */
  readonly place: boolean;
  /** Room in the top bar for the brand block; without it the bar leaves the brand out, so the screen's name is never cut. */
  readonly brand: boolean;
  /** A team's screen: the cards per row and each one's width, filling the row beside the all-day panel. */
  readonly team: { readonly cards: number; readonly cardWidth: number; readonly cardRow: number; readonly gap: number; readonly allDay: number; readonly pad: number };
}

export function kdsLayout(width: number, height: number, textSize: KdsTextSize): KdsLayout {
  // Nothing measured yet (the first frame): the tablet's layout.
  if (width <= 0 || height <= 0) return kdsLayout(1280, 800, textSize);
  const screen = Math.min(MOST_SCALE, Math.max(1, Math.min(width, height) / BASE_SHORT));
  const scale = Math.round(screen * TEXT[textSize] * 100) / 100;
  const compact = height < COMPACT_BELOW;
  const columnMin = (compact ? COMPACT_COLUMN_MIN : COLUMN_MIN) * scale;
  const cardMin = COLUMN_MIN * scale;
  const across = Math.min(MOST_ACROSS, Math.max(1, Math.floor(width / columnMin)));
  const allDay = ALL_DAY * scale;
  const pad = CARD_PAD * scale;
  const gap = CARD_GAP * scale;
  const cardRow = Math.max(cardMin, width - allDay - 2 * pad);
  const cards = Math.max(1, Math.floor((cardRow + gap) / (cardMin + gap)));
  const cardWidth = (cardRow - gap * (cards - 1)) / cards;
  return {
    scale,
    across,
    columnMin,
    cardMin,
    compact,
    place: width / scale >= PLACE_FROM,
    brand: width / scale >= BRAND_FROM,
    team: { cards, cardWidth, cardRow, gap, allDay, pad },
  };
}
