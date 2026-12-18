/**
 * The stock ledger (fnb-pos docs/spec/wms.md 7.3): what one stock item is at
 * one stock location, as running totals, so stock on hand and stock value
 * read from a row and never from every movement since the first day. A
 * quantity is a whole number of the item's base unit and a value whole sen;
 * the cost per unit is worked out from them and never stored. Stock in
 * (an opening balance, a delivery) only adds; what takes stock out at its
 * weighted average, and what sets it to a count, join with the movements
 * that need them (transfers, waste, counts).
 */
export type Position = { readonly baseUnits: number; readonly valueSen: number };

export const EMPTY: Position = { baseUnits: 0, valueSen: 0 };

/** Stock in: the units and their cost join what is held. */
export const add = (position: Position, baseUnits: number, costSen: number): Position => ({ baseUnits: position.baseUnits + baseUnits, valueSen: position.valueSen + costSen });

/** Stock out at a cost already decided, as the movement keeps it: the units and that cost leave what is held. */
export const remove = (position: Position, baseUnits: number, costSen: number): Position => ({ baseUnits: position.baseUnits - baseUnits, valueSen: position.valueSen - costSen });

/**
 * Stock out at the weighted average: what `baseUnits` of what is held cost,
 * in whole sen rounded half up, and what is left. Taking all of it takes all
 * of its value, so a location that holds none of an item holds RM 0.00 of it,
 * and the cost one location gives up is the cost another takes on, to the sen.
 */
export const take = (position: Position, baseUnits: number): { readonly left: Position; readonly costSen: number } => {
  if (baseUnits > position.baseUnits) throw new Error('wms: take more than is held');
  const costSen = baseUnits === position.baseUnits ? position.valueSen : Number((2n * BigInt(position.valueSen) * BigInt(baseUnits) + BigInt(position.baseUnits)) / (2n * BigInt(position.baseUnits)));
  return { left: remove(position, baseUnits, costSen), costSen };
};

/** What a day's sales took of one stock item: what is left, the base units taken, their cost in sen, and how many of them were not on hand. */
export type Used = { readonly left: Position; readonly baseUnits: number; readonly costSen: number; readonly shortBaseUnits: number };

const halfUp = (units: number, valueSen: number, perUnits: number): number => Number((2n * BigInt(valueSen) * BigInt(units) + BigInt(perUnits)) / (2n * BigInt(perUnits)));

/**
 * Stock a day's sales used (wms.md 5): taken at the weighted average like any
 * stock out while there is enough on hand. Sales are never refused for stock,
 * since they happened: past what is on hand they take it all the same, what
 * is held at its value and the rest at the last known average (`last`, the
 * position the item last held above zero; none known, RM 0.00), leaving the
 * item below zero, short by what was not there.
 */
export const use = (position: Position, baseUnits: number, last: Position | undefined): Used => {
  if (baseUnits <= position.baseUnits) {
    const { left, costSen } = take(position, baseUnits);
    return { left, baseUnits, costSen, shortBaseUnits: 0 };
  }
  const onHand = Math.max(position.baseUnits, 0);
  const shortBaseUnits = baseUnits - onHand;
  const heldSen = onHand > 0 ? position.valueSen : 0;
  const shortSen = last !== undefined && last.baseUnits > 0 && last.valueSen >= 0 ? halfUp(shortBaseUnits, last.valueSen, last.baseUnits) : 0;
  const costSen = heldSen + shortSen;
  return { left: remove(position, baseUnits, costSen), baseUnits, costSen, shortBaseUnits };
};

/**
 * Stock found by a count: what `baseUnits` more than was held is worth (wms.md
 * 4.5, a default until the accountant rules). Above zero, at the weighted
 * average held before, in whole sen rounded half up. At or below zero, what
 * was counted at the last known average (`last`; none known, RM 0.00), plus
 * the value that brings what was below zero back to nothing.
 */
export const gain = (position: Position, baseUnits: number, last: Position | undefined): number => {
  if (position.baseUnits > 0) return halfUp(baseUnits, position.valueSen, position.baseUnits);
  const counted = position.baseUnits + baseUnits;
  const known = last !== undefined && last.baseUnits > 0 && last.valueSen >= 0 ? halfUp(counted, last.valueSen, last.baseUnits) : 0;
  return known - position.valueSen;
};
