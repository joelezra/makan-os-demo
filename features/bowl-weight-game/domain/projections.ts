import { z } from 'zod';
import { CalendarDate, GROUP_ROW, Instant, MenuItemId, RecordId, defineProjection } from '@makan/contracts';
import { DeviceClass, GameChallengeCode, GameSource, LeaderboardPeriod, Nickname, Round, RealRoundFor } from './commands.ts';
import { BowlWeightGuessed, GameChallengeOpened, GamePageOpened, GameSettingsSet, TongPickWeightsSet } from './events.ts';
import { DEFAULT_GAME_SETTINGS, LEADERBOARD_SIZE } from './values.ts';

/** The grams per pick of each ingredient in the game. Never public: the browser must not learn them before a guess. */
export const tongPickWeights = defineProjection({
  name: 'tong-pick-weights',
  intent: 'The grams one tong pick adds, per ingredient in the game.',
  consumes: [TongPickWeightsSet],
  row: z.object({ grams: z.record(MenuItemId, z.number().int().min(1)), setAt: Instant }),
  keyOf: () => GROUP_ROW,
  apply: (_row, event) => ({ grams: Object.fromEntries(event.payload.weights.map((weight) => [weight.menuItemId, weight.grams])), setAt: event.eventTime }),
});

export const GameSettingsRow = z.object({
  practiceRounds: z.number().int().min(0),
  realRounds: z.number().int().min(1),
  leaderboardPeriod: LeaderboardPeriod,
  realRoundFor: RealRoundFor,
  menuItemIds: z.array(MenuItemId),
});
export type GameSettingsRow = z.infer<typeof GameSettingsRow>;

const unset = (): GameSettingsRow => ({ ...DEFAULT_GAME_SETTINGS, menuItemIds: [] });

/** How the game runs and which ingredients are in it: public, since the game page reads it with no sign-in. */
export const gameSettings = defineProjection({
  name: 'game-settings',
  intent: 'How the game runs, and the ingredients in it, with no weights.',
  public: true,
  consumes: [GameSettingsSet, TongPickWeightsSet],
  row: GameSettingsRow,
  keyOf: () => GROUP_ROW,
  apply: (row, event) => {
    const before = row ?? unset();
    if (event.kind === 'tong pick weights set') return { ...before, menuItemIds: event.payload.weights.map((weight) => weight.menuItemId) };
    const { practiceRounds, realRounds, leaderboardPeriod, realRoundFor } = event.payload;
    return { ...before, practiceRounds, realRounds, leaderboardPeriod, realRoundFor };
  },
});

const GameGuessRow = z.object({
  guessId: RecordId,
  visitorId: RecordId,
  memberId: RecordId.nullable(),
  round: Round,
  bowlGrams: z.number().int().min(1),
  guessGrams: z.number().int().min(1),
  offByGrams: z.number().int().min(0),
  closenessBp: z.number().int().min(0),
  nickname: Nickname,
  date: CalendarDate,
  guessedAt: Instant,
});
type GameGuessRow = z.infer<typeof GameGuessRow>;

/** One row per guess: what claiming its reward reads, and the owner's results. Not public: the guessing browser has its guess from the command's answer. */
export const gameGuesses = defineProjection({
  name: 'game-guesses',
  intent: 'Every guess with its bowl weight, how far off it was and how close.',
  order: 'descending',
  query: z.object({ guessId: RecordId }).partial(),
  consumes: [BowlWeightGuessed],
  row: GameGuessRow,
  keyOf: (event) => event.payload.guessId,
  apply: (_row, event) => {
    const { guessId, visitorId, memberId, round, bowlGrams, guessGrams, offByGrams, closenessBp, nickname, date } = event.payload;
    return { guessId, visitorId, memberId, round, bowlGrams, guessGrams, offByGrams, closenessBp, nickname, date, guessedAt: event.eventTime };
  },
});

const GamePlayerRow = z.object({
  visitorId: RecordId,
  memberId: RecordId.nullable(),
  practiceDate: CalendarDate.nullable(),
  practiceUsed: z.number().int().min(0),
  realDate: CalendarDate.nullable(),
  realUsed: z.number().int().min(0),
  realRounds: z.number().int().min(0),
  cameInBy: GameChallengeCode.nullable(),
});
type GamePlayerRow = z.infer<typeof GamePlayerRow>;

const counted = (date: string | null, used: number, today: string) => (date === today ? used : 0) + 1;

/** One row per browser that played: the practice and real rounds used today, which the decider holds to the settings. */
export const gamePlayers = defineProjection({
  name: 'game-players',
  intent: 'Each player browser: the practice and real rounds it used today, its real rounds in all, and the game challenge that brought it in.',
  query: z.object({ visitorId: RecordId }).partial(),
  consumes: [GamePageOpened, BowlWeightGuessed],
  row: GamePlayerRow,
  keyOf: (event) => event.payload.visitorId,
  apply: (row, event) => {
    const before = row ?? { visitorId: event.payload.visitorId, memberId: null, practiceDate: null, practiceUsed: 0, realDate: null, realUsed: 0, realRounds: 0, cameInBy: null };
    const memberId = event.payload.memberId ?? before.memberId;
    if (event.kind === 'game page opened') return { ...before, memberId, cameInBy: before.cameInBy ?? event.payload.challengeCode };
    const { round, date } = event.payload;
    if (round === 'real') return { ...before, memberId, realDate: date, realUsed: counted(before.realDate, before.realUsed, date), realRounds: before.realRounds + 1 };
    return { ...before, memberId, practiceDate: date, practiceUsed: counted(before.practiceDate, before.practiceUsed, date) };
  },
});

/** One row per member who played a real round signed in: the real rounds they used today, on any browser. */
export const gameMembers = defineProjection({
  name: 'game-members',
  intent: 'Each member who played signed in: the real rounds they used today on any browser.',
  query: z.object({ memberId: RecordId }).partial(),
  consumes: [BowlWeightGuessed],
  row: z.object({ memberId: RecordId, realDate: CalendarDate, realUsed: z.number().int().min(1) }),
  keyOf: (event) => (event.payload.round === 'real' ? event.payload.memberId : null),
  apply: (row, event) => {
    const { memberId, date } = event.payload;
    if (memberId === null) throw new Error('game-members: a guess with no member reached it');
    return { memberId, realDate: date, realUsed: counted(row?.realDate ?? null, row?.realUsed ?? 0, date) };
  },
});

const LeaderboardEntry = z.object({ guessId: RecordId, nickname: Nickname, closenessBp: z.number().int().min(0), offByGrams: z.number().int().min(0), bowlGrams: z.number().int().min(1), guessedAt: Instant });
type LeaderboardEntry = z.infer<typeof LeaderboardEntry>;

const ranked = (entries: readonly LeaderboardEntry[]): LeaderboardEntry[] => [...entries].sort((a, b) => a.closenessBp - b.closenessBp || a.offByGrams - b.offByGrams || a.guessedAt.localeCompare(b.guessedAt));

const leaderboardKey = (period: LeaderboardPeriod, startsOn: string): string => `${period}:${startsOn}`;

const gameLeaderboard = defineProjection({
  name: 'game-leaderboard',
  intent: 'The closest real guesses of each leaderboard period, by nickname.',
  public: true,
  query: z.object({ period: LeaderboardPeriod, startsOn: CalendarDate }).partial(),
  consumes: [BowlWeightGuessed],
  row: z.object({ period: LeaderboardPeriod, startsOn: CalendarDate, entries: z.array(LeaderboardEntry).max(LEADERBOARD_SIZE) }),
  keyOf: (event) => (event.payload.leaderboard === null ? null : leaderboardKey(event.payload.leaderboard.period, event.payload.leaderboard.startsOn)),
  apply: (row, event) => {
    const slot = event.payload.leaderboard;
    if (slot === null) throw new Error('game-leaderboard: a practice guess reached the leaderboard');
    const { guessId, nickname, closenessBp, offByGrams, bowlGrams } = event.payload;
    const entry = { guessId, nickname, closenessBp, offByGrams, bowlGrams, guessedAt: event.eventTime };
    return { period: slot.period, startsOn: slot.startsOn, entries: ranked([...(row?.entries ?? []), entry]).slice(0, LEADERBOARD_SIZE) };
  },
});

const ChallengerGuess = z.object({ nickname: Nickname, offByGrams: z.number().int().min(0), closenessBp: z.number().int().min(0) });
type ChallengerGuess = z.infer<typeof ChallengerGuess>;

/** One row per game challenge: the guess to beat, and how many came in and played through its link. Public by its code, which its link carries, so it names nobody. */
export const gameChallenges = defineProjection({
  name: 'game-challenges',
  intent: 'Each game challenge: the guess it was sent from, how many opened its link and how many of them played.',
  publicByKey: { field: 'code', limit: { max: 600, windowMs: 10 * 60_000 } },
  query: z.object({ code: GameChallengeCode }).partial(),
  consumes: [GameChallengeOpened, GamePageOpened, BowlWeightGuessed],
  row: z.object({ code: GameChallengeCode, toBeat: ChallengerGuess.nullable(), openedAt: Instant, cameIn: z.number().int().min(0), played: z.number().int().min(0) }),
  keyOf: (event) => (event.kind === 'game challenge opened' ? event.payload.code : event.payload.challengeCode),
  apply: (row, event) => {
    if (event.kind === 'game challenge opened') return row ?? { code: event.payload.code, toBeat: event.payload.toBeat, openedAt: event.eventTime, cameIn: 0, played: 0 };
    if (row === undefined) throw new Error('game-challenges: a page or a guess named a game challenge nobody opened');
    if (event.kind === 'game page opened') return { ...row, cameIn: row.cameIn + 1 };
    return { ...row, played: row.played + 1 };
  },
});

const Counts = <K extends string>(keys: readonly K[]) => z.object(Object.fromEntries(keys.map((key) => [key, z.number().int().min(0)])) as Record<K, z.ZodNumber>);

const gamePageOpens = defineProjection({
  name: 'game-page-opens',
  intent: 'How many opened the game each day, by where they came in from and by device.',
  order: 'descending',
  query: z.object({ date: CalendarDate }).partial(),
  consumes: [GamePageOpened],
  row: z.object({ date: CalendarDate, opens: z.number().int().min(0), bySource: Counts(GameSource.options), byDevice: Counts(DeviceClass.options) }),
  keyOf: (event) => event.payload.date,
  apply: (row, event) => {
    const { date, source, device } = event.payload;
    const before = row ?? { date, opens: 0, bySource: { qr: 0, link: 0, 'game challenge': 0 }, byDevice: { phone: 0, tablet: 0, desktop: 0 } };
    return { ...before, opens: before.opens + 1, bySource: { ...before.bySource, [source]: before.bySource[source] + 1 }, byDevice: { ...before.byDevice, [device]: before.byDevice[device] + 1 } };
  },
});

export const projections = [tongPickWeights, gameSettings, gameGuesses, gamePlayers, gameMembers, gameLeaderboard, gameChallenges, gamePageOpens] as const;
