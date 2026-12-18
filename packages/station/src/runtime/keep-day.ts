import type { Station } from './boot.ts';

/** How often an idle station asks for the manager's orders (business-day-close.md section 3). */
export const ORDER_POLL_MS = 30_000;

/** The longest delay a timer keeps (2^31-1 ms, about 24.8 days); a longer one fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/**
 * Keep an idle station's business day (section 3): every 30 s it answers the
 * manager's orders it holds, and at the open day's end (`endsAt`) it closes
 * and opens the next day, with no command from a diner. Every command runs
 * the same steps first, so this only matters while nobody taps the kiosk: a
 * manager's close at 22:00 is then applied within 30 s as the manager's, not
 * found at the next tap as an order for an ended day. Returns the stop.
 * A failed round is reported to `onError` and tried again at the next poll.
 */
export function keepDayRunning(station: Pick<Station, 'context' | 'executor'>, onError: (error: unknown) => void = () => undefined): () => void {
  let dayEnd: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const round = () => {
    station.executor.keepDay().then(schedule, (error: unknown) => {
      onError(error);
      // A failed round arms no timer: the 30 s poll tries again, so a step that keeps failing at the day's end never spins.
      disarm();
    });
  };
  function disarm() {
    if (dayEnd !== undefined) clearTimeout(dayEnd);
    dayEnd = undefined;
  }
  /**
   * The timer at the open day's end, set again after every round (the day may
   * have moved on). Only for an end still in the future: a round that left
   * the end behind (a day that could not roll yet) is retried by the poll,
   * never at once in a loop.
   */
  function schedule() {
    if (stopped) return;
    disarm();
    const { endsAt } = station.context();
    if (endsAt === null) return;
    const wait = Date.parse(endsAt) - Date.now();
    if (wait <= 0) return;
    dayEnd = setTimeout(round, Math.min(LONGEST_TIMER_MS, wait));
  }
  const poll = setInterval(round, ORDER_POLL_MS);
  schedule();
  return () => {
    stopped = true;
    clearInterval(poll);
    if (dayEnd !== undefined) clearTimeout(dayEnd);
  };
}
