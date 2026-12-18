import { z } from 'zod';
import { CalendarDate, GROUP_KIND, MenuItemId, RecordId, defineEvent } from '@makan/contracts';
import { DeviceClass, GameChallengeCode, GameSource, GuessGrams, LeaderboardPeriod, Nickname, Round, RoundTracking, SetGameSettings, TongPickGrams, TongPickWeight } from './commands.ts';
import { CLOSENESS_SCALE } from './values.ts';

export const TongPickWeightsSet = defineEvent({
  kind: 'tong pick weights set',
  version: 1,
  intent: 'The tong pick weight of every ingredient in the game, as now set.',
  payload: z.object({ weights: z.array(TongPickWeight) }),
  traits: GROUP_KIND,
});

export const GameSettingsSet = defineEvent({
  kind: 'game settings set',
  version: 1,
  intent: 'How the game runs, as now set.',
  payload: SetGameSettings.schema,
  traits: GROUP_KIND,
});

export const GamePageOpened = defineEvent({
  kind: 'game page opened',
  version: 1,
  intent: 'A player opened the game: where they came in from, the game challenge that brought them, and the day, in the market\'s calendar.',
  payload: z.object({ visitorId: RecordId, memberId: RecordId.nullable(), source: GameSource, challengeCode: GameChallengeCode.nullable(), device: DeviceClass, date: CalendarDate }),
  traits: GROUP_KIND,
});

const WeighedPicks = z.object({ menuItemId: MenuItemId, picks: z.number().int().min(1), gramsPerPick: TongPickGrams, grams: z.number().int().min(1) });

/** The leaderboard period a real round counts in: its kind and its first day. */
export const LeaderboardSlot = z.object({ period: LeaderboardPeriod, startsOn: CalendarDate });
export type LeaderboardSlot = z.infer<typeof LeaderboardSlot>;

export const BowlWeightGuessed = defineEvent({
  kind: 'bowl weight guessed',
  version: 1,
  intent: "A player's guess and the bowl's real weight: how far off and how close it was, the round, the day, and the leaderboard period a real round counts in.",
  payload: z.object({
    guessId: RecordId,
    visitorId: RecordId,
    memberId: RecordId.nullable(),
    round: Round,
    picks: z.array(WeighedPicks).min(1),
    bowlGrams: z.number().int().min(1),
    guessGrams: GuessGrams,
    offByGrams: z.number().int().min(0),
    closenessBp: z.number().int().min(0).max(CLOSENESS_SCALE),
    nickname: Nickname,
    challengeCode: GameChallengeCode.nullable(),
    date: CalendarDate,
    leaderboard: LeaderboardSlot.nullable(),
    tracking: RoundTracking,
  }),
  traits: GROUP_KIND,
});

export const GameChallengeOpened = defineEvent({
  kind: 'game challenge opened',
  version: 1,
  intent: "A player made a game challenge link: its code, the player, and the player's real round it was sent from, if any, with what a friend has to beat.",
  payload: z.object({ code: GameChallengeCode, visitorId: RecordId, memberId: RecordId.nullable(), guessId: RecordId.nullable(), toBeat: z.object({ nickname: Nickname, offByGrams: z.number().int().min(0), closenessBp: z.number().int().min(0).max(CLOSENESS_SCALE) }).nullable() }),
  traits: GROUP_KIND,
});

export const events = [TongPickWeightsSet, GameSettingsSet, GamePageOpened, BowlWeightGuessed, GameChallengeOpened] as const;
