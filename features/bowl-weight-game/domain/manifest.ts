import { declareFeature, defineFeature } from '@makan/contracts';
import { GuessBowlWeight, OpenGameChallenge, OpenGamePage, SetGameSettings, SetTongPickWeights, commands } from './commands.ts';
import { decider } from './decider.ts';
import { BowlWeightGuessed, GameChallengeOpened, GamePageOpened, GameSettingsSet, TongPickWeightsSet, events } from './events.ts';
import { projections } from './projections.ts';

/**
 * The bowl weight game: a player builds a bowl by tong picks, each pick of an
 * ingredient adding the grams the business set for it, and guesses the whole
 * bowl's weight. The cloud weighs it; the closer the guess, the rarer the
 * reward, which crm gives as a voucher of a game campaign (`collect game reward`).
 */
export const declared = declareFeature(commands, events)({
  name: 'bowl-weight-game',
  pillar: 'CRM',
  intent: "A game on the ordering site: build a bowl by tong picks, guess its weight, and win a reward the closer the guess; shared by result card, leaderboard and game challenge links.",
  commands: {
    'set tong pick weights': { command: SetTongPickWeights, emits: ['tong pick weights set'], refuses: [] },
    'set game settings': { command: SetGameSettings, emits: ['game settings set'], refuses: [] },
    'open game page': { command: OpenGamePage, emits: ['game page opened'], refuses: [], publicLimit: { max: 3_000, windowMs: 10 * 60_000 }, deferred: true },
    'guess bowl weight': {
      command: GuessBowlWeight,
      emits: ['bowl weight guessed'],
      refuses: ['no tong pick weights', 'bowl of zero', 'not in the game', 'no practice rounds left', 'no real rounds left', 'not a member'],
      publicLimit: { max: 1_200, windowMs: 10 * 60_000 },
    },
    'open game challenge': { command: OpenGameChallenge, emits: ['game challenge opened'], refuses: ['game challenge code taken'], publicLimit: { max: 600, windowMs: 10 * 60_000 } },
  },
  events: {
    'tong pick weights set': TongPickWeightsSet,
    'game settings set': GameSettingsSet,
    'game page opened': GamePageOpened,
    'bowl weight guessed': BowlWeightGuessed,
    'game challenge opened': GameChallengeOpened,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [], seams: [], consumes: [] });
