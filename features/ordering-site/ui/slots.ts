import type { DinerViewRow, PickupSlotRow, SettingsRow } from '../domain/index.ts';

type Settings = NonNullable<SettingsRow['settings']>;
type SlotSettings = NonNullable<Settings['pickupSlots']>;

/** One pickup slot the start screen offers: its start as the market's clock reads it (`HH:MM`), the instant `start online draft` names, and whether paid orders filled it. */
export interface PickupSlot {
  readonly time: string;
  readonly slotStart: string;
  readonly full: boolean;
}

/** An outlet the site takes pickup orders at now: its settings are saved, open and taking pickup. */
export function takesPickup(row: SettingsRow): boolean {
  return row.settings !== null && row.settings.open && row.settings.pickup;
}

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * Today's pickup slots of an outlet (U11): every `slotMinutes` from `from`
 * while before `until`, none starting sooner than `leadMinutes` after `now`,
 * each full once `pickup-slots` counts `ordersPerSlot` paid orders in it.
 * `today` is the market's calendar date and `offset` its UTC offset
 * (`+08:00`), both from the kit's market format, so a slot's instant is
 * written in the outlet's own clock.
 */
export function pickupSlotsOf(slots: SlotSettings, taken: readonly PickupSlotRow[], now: Date, today: string, offset: string): readonly PickupSlot[] {
  const earliest = now.getTime() + slots.leadMinutes * 60_000;
  const held = new Map(taken.map((row) => [Date.parse(row.slotStart), row.orders]));
  const out: PickupSlot[] = [];
  for (let at = minutesOf(slots.from); at < minutesOf(slots.until); at += slots.slotMinutes) {
    const time = timeOf(at);
    const slotStart = `${today}T${time}:00${offset}`;
    const instant = Date.parse(slotStart);
    if (instant < earliest) continue;
    const orders = held.get(instant) ?? 0;
    out.push({ time, slotStart, full: slots.ordersPerSlot !== null && orders >= slots.ordersPerSlot });
  }
  return out;
}

/** The `when` a draft is started with: as soon as the kitchen can, or a slot's start. */
export type When = DinerViewRow['when'];

