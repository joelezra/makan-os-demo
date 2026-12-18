import { addDaysToDate, defineRoutes } from '@makan/contracts/client';

/** The range the business may set one tong pick's grams in; code keeps only the range (J02). */
export const TONG_PICK_GRAMS_BOUNDS = { min: 1, max: 500 } as const;

/** How many practice rounds a player gets each day: none to two, two by default (Joel, 2026-12-12). */
export const PRACTICE_ROUNDS_BOUNDS = { min: 0, max: 2, byDefault: 2 } as const;

/** How many real rounds a player gets each day, a member counted across every browser they sign in on: one by default, so a reward is won once a day at most. */
export const REAL_ROUNDS_BOUNDS = { min: 1, max: 5, byDefault: 1 } as const;

/** The guesses the game takes, in grams. */
export const GUESS_GRAMS_BOUNDS = { min: 1, max: 10_000 } as const;

export const MAX_GAME_INGREDIENTS = 60;
export const MAX_TONG_PICKS = 50;
export const MAX_ROUND_MILLIS = 60 * 60_000;
export const MAX_TAPS = 1_000;

/** The feature's names another feature's check reads by (F04): crm's game check plays a round. */
export const GAME = { feature: 'bowl-weight-game', guessBowlWeight: 'guess bowl weight', bowlWeightGuessed: 'bowl weight guessed' } as const;

export const ROUNDS = ['practice', 'real'] as const;
export const LEADERBOARD_PERIODS = ['day', 'week', 'month'] as const;
/** Who may play the real round, the one that can win: members only (they join or sign in first), or anyone (only members can still claim a reward). */
export const REAL_ROUND_FOR = ['members only', 'anyone'] as const;
export const GAME_SOURCES = ['qr', 'link', 'game challenge'] as const;
export const DEVICE_CLASSES = ['phone', 'tablet', 'desktop'] as const;

/** The settings a group runs on before it sets its own. */
export const DEFAULT_GAME_SETTINGS = { practiceRounds: PRACTICE_ROUNDS_BOUNDS.byDefault, realRounds: REAL_ROUNDS_BOUNDS.byDefault, leaderboardPeriod: 'week', realRoundFor: 'members only' } as const;

/** How many rows a leaderboard period keeps: the closest guesses, ties to the earlier. */
export const LEADERBOARD_SIZE = 50;

/** Eight letters and digits a person can read off a screen, with no 0, O, 1, I or L. */
export const GAME_CHALLENGE_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{8}$/;

/** A guess's closeness in basis points of the bowl's weight: 0 is exact, 10 000 is off by the whole bowl or more. */
export const CLOSENESS_SCALE = 10_000;

export const NICKNAME_FIRSTS = ['Spicy', 'Numbing', 'Fiery', 'Crispy', 'Sneaky', 'Lucky', 'Mighty', 'Golden', 'Saucy', 'Zesty', 'Steady', 'Hungry', 'Speedy', 'Chill', 'Bold', 'Jolly'] as const;
export const NICKNAME_SECONDS = ['Bear', 'Lotus', 'Tofu', 'Enoki', 'Broccoli', 'Fishball', 'Noodle', 'Potato', 'Cabbage', 'Mushroom', 'Corn', 'Quail Egg', 'Luncheon', 'Kangkung', 'Beancurd', 'Chilli'] as const;

/** The game's pages: its settings in the command center, and the game on the ordering site. */
export const routes = defineRoutes({
  settings: { path: '/bowl-weight-game/settings', access: 'staff', intent: 'The owner sets the tong pick weight of each ingredient and how the game runs.' },
  results: { path: '/bowl-weight-game/results', access: 'staff', intent: 'The owner sees plays, guesses, who came in through game challenges, and the leaderboard.' },
  play: { path: '/play/:groupId', access: 'public', entry: 'site', intent: 'A player builds a bowl by tong picks, guesses its weight, sees how close they were, and shares or challenges friends.' },
});

/** Monday 1 to Sunday 7 for a YYYY-MM-DD date: integer calendar math (Sakamoto), so a page needs no clock or time zone to find a week's start. */
export function weekdayOf(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const y = month < 3 ? year - 1 : year;
  const offset = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4][month - 1] ?? 0;
  const sunday0 = (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + offset + day) % 7;
  return sunday0 === 0 ? 7 : sunday0;
}

export function periodStart(period: (typeof LEADERBOARD_PERIODS)[number], day: { readonly date: string; readonly weekday: number }): string {
  switch (period) {
    case 'day':
      return day.date;
    case 'week':
      return addDaysToDate(day.date, 1 - day.weekday);
    case 'month':
      return `${day.date.slice(0, 8)}01`;
  }
}

/** How close a guess was, in basis points of the bowl's weight: 0 is exact; off by the whole bowl or more is the scale. */
export const closenessOf = (offByGrams: number, bowlGrams: number): number => Math.min(CLOSENESS_SCALE, Math.round((offByGrams * CLOSENESS_SCALE) / bowlGrams));
