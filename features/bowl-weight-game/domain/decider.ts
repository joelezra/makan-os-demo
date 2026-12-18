import { CalendarDate, GROUP_ROW, accept, deciderFor, marketOf, recordIdOf, refuse, row, wallClockAt, type Actor, type Instant, type MarketFacts } from '@makan/contracts';
import { market } from '../../organisation/domain/index.ts';
import { BowlWeightGuessed, GameChallengeOpened, GamePageOpened, GameSettingsSet, TongPickWeightsSet, type LeaderboardSlot } from './events.ts';
import type { declared } from './manifest.ts';
import { gameChallenges, gameGuesses, gameMembers, gamePlayers, gameSettings, tongPickWeights } from './projections.ts';
import { DEFAULT_GAME_SETTINGS, closenessOf, periodStart } from './values.ts';

const { on, define } = deciderFor<typeof declared>();

const marketRow = row(market, GROUP_ROW);

const memberOf = (actor: Actor) => (actor.kind === 'member' ? actor.memberId : null);

const localDay = (at: Instant, local: MarketFacts) => wallClockAt(at, local.utcOffsetMinutes);

/** Pure: state in through `load`, a decision out. */
export const decider = define({
  'set tong pick weights': on('set tong pick weights', {
    load: () => ({}),
    decide: (_state, command) => accept([TongPickWeightsSet.emit({ weights: command.body.weights }, {})]),
  }),

  'set game settings': on('set game settings', {
    load: () => ({}),
    decide: (_state, command) => accept([GameSettingsSet.emit(command.body, {})]),
  }),

  'open game page': on('open game page', {
    load: (command) => ({ market: marketRow, challenge: row(gameChallenges, command.body.challengeCode ?? '') }),
    decide(state, command) {
      const { visitorId, source, device } = command.body;
      const date = CalendarDate.parse(localDay(command.issuedAt, marketOf(state.market?.market)).date);
      return accept([GamePageOpened.emit({ visitorId, memberId: memberOf(command.actor), source, challengeCode: state.challenge?.code ?? null, device, date }, {})]);
    },
  }),

  'guess bowl weight': on('guess bowl weight', {
    load: (command) => ({ market: marketRow, weights: row(tongPickWeights, GROUP_ROW), settings: row(gameSettings, GROUP_ROW), player: row(gamePlayers, command.body.visitorId), member: row(gameMembers, memberOf(command.actor) ?? ''), challenge: row(gameChallenges, command.body.challengeCode ?? '') }),
    decide(state, command) {
      const { visitorId, round, picks, guessGrams, nickname, tracking } = command.body;
      const grams = state.weights?.grams;
      if (grams === undefined || Object.keys(grams).length === 0) return refuse('no tong pick weights');
      if (picks.length === 0) return refuse('bowl of zero');
      const weighed = [];
      for (const pick of picks) {
        const gramsPerPick = grams[pick.menuItemId];
        if (gramsPerPick === undefined) return refuse('not in the game', { menuItemId: pick.menuItemId });
        weighed.push({ menuItemId: pick.menuItemId, picks: pick.picks, gramsPerPick, grams: gramsPerPick * pick.picks });
      }
      const settings = state.settings ?? { ...DEFAULT_GAME_SETTINGS, menuItemIds: [] };
      const memberId = memberOf(command.actor);
      const day = localDay(command.issuedAt, marketOf(state.market?.market));
      if (round === 'practice') {
        const used = state.player?.practiceDate === day.date ? state.player.practiceUsed : 0;
        if (used >= settings.practiceRounds) return refuse('no practice rounds left', { practiceRounds: settings.practiceRounds });
      } else {
        if (settings.realRoundFor === 'members only' && memberId === null) return refuse('not a member');
        const played = memberId === null ? { date: state.player?.realDate, used: state.player?.realUsed ?? 0 } : { date: state.member?.realDate, used: state.member?.realUsed ?? 0 };
        if (played.date === day.date && played.used >= settings.realRounds) return refuse('no real rounds left', { realRounds: settings.realRounds });
      }
      const bowlGrams = weighed.reduce((sum, line) => sum + line.grams, 0);
      const offByGrams = Math.abs(guessGrams - bowlGrams);
      const leaderboard: LeaderboardSlot | null = round === 'real' ? { period: settings.leaderboardPeriod, startsOn: CalendarDate.parse(periodStart(settings.leaderboardPeriod, day)) } : null;
      return accept([
        BowlWeightGuessed.emit(
          {
            guessId: recordIdOf(command.commandId),
            visitorId,
            memberId,
            round,
            picks: weighed,
            bowlGrams,
            guessGrams,
            offByGrams,
            closenessBp: closenessOf(offByGrams, bowlGrams),
            nickname,
            challengeCode: state.challenge?.code ?? null,
            date: CalendarDate.parse(day.date),
            leaderboard,
            tracking,
          },
          {},
        ),
      ]);
    },
  }),

  'open game challenge': on('open game challenge', {
    load: (command) => ({ challenge: row(gameChallenges, command.body.code), guess: row(gameGuesses, command.body.guessId ?? '') }),
    decide(state, command) {
      const { visitorId, code } = command.body;
      if (state.challenge !== undefined) return refuse('game challenge code taken');
      const guess = state.guess !== undefined && state.guess.visitorId === visitorId && state.guess.round === 'real' ? state.guess : undefined;
      const toBeat = guess === undefined ? null : { nickname: guess.nickname, offByGrams: guess.offByGrams, closenessBp: guess.closenessBp };
      return accept([GameChallengeOpened.emit({ code, visitorId, memberId: memberOf(command.actor), guessId: guess?.guessId ?? null, toBeat }, {})]);
    },
  }),
});
