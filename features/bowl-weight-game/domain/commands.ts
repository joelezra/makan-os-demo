import { z } from 'zod';
import { MenuItemId, OPERATIONS_GATE, RecordId, defineCommand } from '@makan/contracts';
import { DEVICE_CLASSES, GAME_SOURCES, GAME_CHALLENGE_CODE_PATTERN, LEADERBOARD_PERIODS, REAL_ROUND_FOR, NICKNAME_FIRSTS, NICKNAME_SECONDS, PRACTICE_ROUNDS_BOUNDS, ROUNDS, TONG_PICK_GRAMS_BOUNDS, MAX_GAME_INGREDIENTS, MAX_TONG_PICKS, GUESS_GRAMS_BOUNDS, MAX_ROUND_MILLIS, MAX_TAPS, REAL_ROUNDS_BOUNDS } from './values.ts';

/** Grams one tong pick of an ingredient adds to the bowl: whole grams, in the range the business may set (J02). */
export const TongPickGrams = z.number().int().min(TONG_PICK_GRAMS_BOUNDS.min).max(TONG_PICK_GRAMS_BOUNDS.max);

/** One ingredient's tong pick weight: the menu item (an ingredient listing's PLU) and its grams per pick. */
export const TongPickWeight = z.object({ menuItemId: MenuItemId, grams: TongPickGrams });
export type TongPickWeight = z.infer<typeof TongPickWeight>;

const IngredientPicks = z.object({ menuItemId: MenuItemId, picks: z.number().int().min(1).max(MAX_TONG_PICKS) });
type IngredientPicks = z.infer<typeof IngredientPicks>;

/** The player's guess of the whole bowl's weight, in grams. */
export const GuessGrams = z.number().int().min(GUESS_GRAMS_BOUNDS.min).max(GUESS_GRAMS_BOUNDS.max);

/** A practice round (no reward, off the leaderboard) or the real round. */
export const Round = z.enum(ROUNDS);
export type Round = z.infer<typeof Round>;

export const LeaderboardPeriod = z.enum(LEADERBOARD_PERIODS);
export const RealRoundFor = z.enum(REAL_ROUND_FOR);
export type LeaderboardPeriod = z.infer<typeof LeaderboardPeriod>;

/** Where a player came in from: the game's own QR, a plain link, or a friend's game challenge. */
export const GameSource = z.enum(GAME_SOURCES);
export type GameSource = z.infer<typeof GameSource>;

/** The kind of device, never the device itself: what the page tells from the screen size. */
export const DeviceClass = z.enum(DEVICE_CLASSES);

/** A game challenge's code, carried by its link: random, made in the challenger's browser. */
export const GameChallengeCode = z.string().regex(GAME_CHALLENGE_CODE_PATTERN).brand<'GameChallengeCode'>();
export type GameChallengeCode = z.infer<typeof GameChallengeCode>;

/** A generated leaderboard name: two words from the lists in values.ts, never free text (T02). */
export const Nickname = z.object({ first: z.enum(NICKNAME_FIRSTS), second: z.enum(NICKNAME_SECONDS) });
export type Nickname = z.infer<typeof Nickname>;

/** What the page measured about one round, sent with the guess: no request per tap. */
export const RoundTracking = z.object({ millis: z.number().int().min(0).max(MAX_ROUND_MILLIS), taps: z.number().int().min(0).max(MAX_TAPS), undos: z.number().int().min(0).max(MAX_TAPS) });
export type RoundTracking = z.infer<typeof RoundTracking>;

export const SetTongPickWeights = defineCommand({
  kind: 'set tong pick weights',
  intent: 'Set the grams one tong pick adds for each ingredient in the game; the list is replaced whole, and an ingredient left out is not in the game.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    weights: z
      .array(TongPickWeight)
      .max(MAX_GAME_INGREDIENTS)
      .refine((weights) => new Set(weights.map((weight) => weight.menuItemId)).size === weights.length, 'one weight per ingredient'),
  }),
});

export const SetGameSettings = defineCommand({
  kind: 'set game settings',
  intent: 'Set how the game runs: the practice rounds and real rounds a player gets each day, the leaderboard period, and whether a player signs in before a real round.',
  actorKinds: ['staff'],
  staff: OPERATIONS_GATE,
  schema: z.object({
    practiceRounds: z.number().int().min(PRACTICE_ROUNDS_BOUNDS.min).max(PRACTICE_ROUNDS_BOUNDS.max),
    realRounds: z.number().int().min(REAL_ROUNDS_BOUNDS.min).max(REAL_ROUNDS_BOUNDS.max),
    leaderboardPeriod: LeaderboardPeriod,
    realRoundFor: RealRoundFor,
  }),
});

export const OpenGamePage = defineCommand({
  kind: 'open game page',
  intent: 'A player opened the game: where they came in from, the game challenge that brought them if any, and the kind of device.',
  actorKinds: ['customer', 'member'],
  schema: z.object({ visitorId: RecordId, source: GameSource, challengeCode: GameChallengeCode.optional(), device: DeviceClass }),
});

export const GuessBowlWeight = defineCommand({
  kind: 'guess bowl weight',
  intent: "A player guesses the weight of the bowl they built by tong picks; the cloud weighs it from the tong pick weights, which never reach the player's browser.",
  actorKinds: ['customer', 'member'],
  schema: z.object({
    visitorId: RecordId,
    round: Round,
    picks: z
      .array(IngredientPicks)
      .max(MAX_GAME_INGREDIENTS)
      .refine((picks) => new Set(picks.map((pick) => pick.menuItemId)).size === picks.length, 'one line per ingredient'),
    guessGrams: GuessGrams,
    nickname: Nickname,
    challengeCode: GameChallengeCode.optional(),
    tracking: RoundTracking,
  }),
});

export const OpenGameChallenge = defineCommand({
  kind: 'open game challenge',
  intent: "A player makes a game challenge link to send friends, from their real round if they name it: whoever opens it is recorded as brought in by it.",
  actorKinds: ['customer', 'member'],
  schema: z.object({ visitorId: RecordId, code: GameChallengeCode, guessId: RecordId.optional() }),
});

export const commands = [SetTongPickWeights, SetGameSettings, OpenGamePage, GuessBowlWeight, OpenGameChallenge] as const;
