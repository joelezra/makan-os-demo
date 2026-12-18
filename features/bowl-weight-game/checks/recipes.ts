import { recipe } from '@makan/cli/kit';

const enoki = '0b7f3c1e-6a3d-4c55-9a0e-2f3d4c5b6a71';
const tofu = '5d2e8a90-1b4c-4e7f-8a6d-9c0b1a2e3f40';
const visitor = '019b1a2c-3d4e-7f00-8a1b-2c3d4e5f6a7b';

const weights = JSON.stringify({ weights: [{ menuItemId: enoki, grams: 12 }, { menuItemId: tofu, grams: 30 }] });
const bowl = (round: string, guessGrams: number) =>
  JSON.stringify({ visitorId: visitor, round, picks: [{ menuItemId: enoki, picks: 3 }, { menuItemId: tofu, picks: 2 }], guessGrams, nickname: { first: 'Spicy', second: 'Bear' }, tracking: { millis: 21000, taps: 9, undos: 1 } });

const playTheGame = recipe('set up the bowl weight game and play it', {
  intent: 'Set the tong pick weight of two ingredients and the game settings, practise twice, then guess for real and read the leaderboard.',
  files: {
    'weights.json': weights,
    'practice.json': bowl('practice', 100),
    'real.json': bowl('real', 96),
  },
  steps: [
    { line: 'bowl-weight-game set-tong-pick-weights --from weights.json', expect: 'accepted', events: ['tong pick weights set'] },
    { line: 'bowl-weight-game set-game-settings --practice-rounds 2 --real-rounds 1 --leaderboard-period week --real-round-for anyone', expect: 'accepted', events: ['game settings set'] },
    { line: 'bowl-weight-game show game-settings', expect: 'rows', row: { practiceRounds: 2, leaderboardPeriod: 'week' } },
    { line: 'bowl-weight-game guess-bowl-weight --from practice.json --as customer', expect: 'accepted', events: ['bowl weight guessed'] },
    { line: 'bowl-weight-game guess-bowl-weight --from practice.json --as customer', expect: 'accepted', events: ['bowl weight guessed'] },
    { line: 'bowl-weight-game guess-bowl-weight --from practice.json --as customer', expect: { refused: 'no practice rounds left', detail: { practiceRounds: 2 } } },
    { line: 'bowl-weight-game guess-bowl-weight --from real.json --as customer', expect: 'accepted', events: ['bowl weight guessed'], capture: { guessId: 'events.0.payload.guessId' } },
    { line: 'bowl-weight-game guess-bowl-weight --from real.json --as customer', expect: { refused: 'no real rounds left', detail: { realRounds: 1 } } },
    { line: 'bowl-weight-game show game-guesses --guess-id {guessId}', expect: 'rows', row: { guessId: '{guessId}', bowlGrams: 96, offByGrams: 0, round: 'real' } },
    { line: 'bowl-weight-game show game-leaderboard --period week', expect: 'rows' },
  ],
});

export const recipes = [playTheGame];
