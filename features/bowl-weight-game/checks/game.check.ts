import { randomUUID } from 'node:crypto';
import { RecordId, uuidV7 } from '@makan/contracts';
import { defineChecks, kindsOf, payloadOf, type CheckContext } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const customer = { kind: 'customer' } as const;
const tracking = { millis: 21_000, taps: 9, undos: 1 } as const;
const nickname = { first: 'Spicy', second: 'Bear' } as const;

/** A fresh player browser's id, as the game page mints one. */
export const aVisitor = (): string => uuidV7(crypto.getRandomValues(new Uint8Array(16)), Date.now());

function aGameChallengeCode(): string {
  const letters = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => letters[byte % letters.length]).join('');
}

/** Two ingredients of the game, 12 g and 30 g a pick, practice rounds and the real round open to anyone (no sign-in): what the checks play on. */
export async function aGame(t: CheckContext<typeof feature>): Promise<{ readonly enoki: string; readonly tofu: string }> {
  const enoki = randomUUID();
  const tofu = randomUUID();
  t.expect(kindsOf(await t.run('set tong pick weights', { weights: [{ menuItemId: enoki, grams: 12 }, { menuItemId: tofu, grams: 30 }] }))).toEqual(['tong pick weights set']);
  t.expect(kindsOf(await t.run('set game settings', { practiceRounds: 2, realRounds: 1, leaderboardPeriod: 'week', realRoundFor: 'anyone' }))).toEqual(['game settings set']);
  return { enoki, tofu };
}

export const gameChecks = defineChecks(feature, (check) => [
  check('the cloud weighs a bowl by its tong picks: two practice rounds a day, then the real round counts on the leaderboard', { writes: true }, async (t) => {
    const { enoki, tofu } = await aGame(t);
    const settings = await t.show('game-settings');
    t.expect(settings[0]).toMatchObject({ practiceRounds: 2, leaderboardPeriod: 'week', realRoundFor: 'anyone', menuItemIds: [enoki, tofu] });
    t.expect(JSON.stringify(settings).includes('"grams"')).toBe(false);
    t.expect((await t.show('tong-pick-weights'))[0]).toMatchObject({ grams: { [enoki]: 12, [tofu]: 30 } });

    const visitorId = aVisitor();
    const picks = [{ menuItemId: enoki, picks: 3 }, { menuItemId: tofu, picks: 2 }];
    const guess = (round: 'practice' | 'real', guessGrams = 100) => t.run('guess bowl weight', { visitorId, round, picks, guessGrams, nickname, tracking }, customer);
    t.expect(payloadOf(await guess('practice'), 'bowl weight guessed')).toMatchObject({ round: 'practice', bowlGrams: 96, guessGrams: 100, offByGrams: 4, closenessBp: 417, leaderboard: null });
    t.expect(kindsOf(await guess('practice', 90))).toEqual(['bowl weight guessed']);
    t.expect(await guess('practice')).toBeRefused('no practice rounds left');
    t.expect((await t.show('game-players', { visitorId }))[0]).toMatchObject({ practiceUsed: 2, realRounds: 0 });

    const real = payloadOf(await guess('real', 96), 'bowl weight guessed');
    t.expect(real).toMatchObject({ round: 'real', bowlGrams: 96, offByGrams: 0, closenessBp: 0, leaderboard: { period: 'week' } });
    const slot = real['leaderboard'] as { readonly period: string; readonly startsOn: string };
    const [board] = await t.show('game-leaderboard', { period: slot.period, startsOn: slot.startsOn });
    t.expect(((board?.['entries'] ?? []) as readonly Record<string, unknown>[]).some((entry) => entry['guessId'] === real['guessId'])).toBe(true);
    t.expect((await t.show('game-guesses', { guessId: real['guessId'] }))[0]).toMatchObject({ visitorId, round: 'real', offByGrams: 0 });
    t.expect(await guess('real')).toBeRefused('no real rounds left');
    t.expect((await t.show('game-players', { visitorId }))[0]).toMatchObject({ realUsed: 1, realRounds: 1 });
  }),

  check('a guess refuses an ingredient not in the game, an empty bowl, and any bowl while no ingredient has a tong pick weight', { writes: true }, async (t) => {
    const { enoki } = await aGame(t);
    const visitorId = aVisitor();
    const guess = (picks: { menuItemId: string; picks: number }[]) => t.run('guess bowl weight', { visitorId, round: 'real', picks, guessGrams: 50, nickname, tracking }, customer);
    const stranger = randomUUID();
    t.expect(await guess([{ menuItemId: stranger, picks: 1 }])).toBeRefused('not in the game');
    t.expect(await guess([])).toBeRefused('bowl of zero');
    await t.run('set tong pick weights', { weights: [] });
    t.expect(await guess([{ menuItemId: enoki, picks: 1 }])).toBeRefused('no tong pick weights');
    await aGame(t);
  }),

  check('with sign-in before the real round, a customer who is not a member may practise but not play the real round', { writes: true }, async (t) => {
    const { tofu } = await aGame(t);
    await t.run('set game settings', { practiceRounds: 1, realRounds: 1, leaderboardPeriod: 'day', realRoundFor: 'members only' });
    const visitorId = aVisitor();
    const guess = (round: 'practice' | 'real') => t.run('guess bowl weight', { visitorId, round, picks: [{ menuItemId: tofu, picks: 1 }], guessGrams: 25, nickname, tracking }, customer);
    t.expect(kindsOf(await guess('practice'))).toEqual(['bowl weight guessed']);
    t.expect(await guess('practice')).toBeRefused('no practice rounds left');
    t.expect(await guess('real')).toBeRefused('not a member');
    await aGame(t);
  }),

  check('a game challenge link carries the guess to beat, counts who came in by it and who played, and its code is taken once', { writes: true }, async (t) => {
    const { enoki } = await aGame(t);
    const challenger = aVisitor();
    const picks = [{ menuItemId: enoki, picks: 5 }];
    const real = payloadOf(await t.run('guess bowl weight', { visitorId: challenger, round: 'real', picks, guessGrams: 66, nickname, tracking }, customer), 'bowl weight guessed');
    const code = aGameChallengeCode();
    t.expect(payloadOf(await t.run('open game challenge', { visitorId: challenger, code, guessId: String(real['guessId']) }, customer), 'game challenge opened')).toMatchObject({ code, guessId: real['guessId'], toBeat: { nickname, offByGrams: 6, closenessBp: 1000 } });
    t.expect(await t.run('open game challenge', { visitorId: aVisitor(), code }, customer)).toBeRefused('game challenge code taken');

    const friend = aVisitor();
    t.expect(kindsOf(await t.run('open game page', { visitorId: friend, source: 'game challenge', challengeCode: code, device: 'phone' }, customer))).toEqual([]);
    const played = payloadOf(await t.run('guess bowl weight', { visitorId: friend, round: 'real', picks, guessGrams: 60, nickname: { first: 'Lucky', second: 'Tofu' }, challengeCode: code, tracking }, customer), 'bowl weight guessed');
    t.expect((await t.show('game-challenges', { code }))[0]).toMatchObject({ code, toBeat: { offByGrams: 6 }, cameIn: 1, played: 1 });
    t.expect((await t.show('game-players', { visitorId: friend }))[0]).toMatchObject({ cameInBy: code, realRounds: 1 });

    const stranger = aVisitor();
    const nobodys = aGameChallengeCode();
    t.expect(kindsOf(await t.run('open game page', { visitorId: stranger, source: 'link', challengeCode: nobodys, device: 'desktop' }, customer))).toEqual([]);
    await t.run('guess bowl weight', { visitorId: stranger, round: 'practice', picks, guessGrams: 50, nickname, tracking }, customer);
    t.expect((await t.show('game-players', { visitorId: stranger }))[0]).toMatchObject({ cameInBy: null });
    t.expect(await t.show('game-challenges', { code: nobodys })).toEqual([]);
    t.expect(((await t.show('game-page-opens', { date: String(played['date']) }))[0]?.['opens'] as number) >= 2).toBe(true);
  }),
  check("a member's real rounds count across every browser they play in: a second browser of the same member is refused 'no real rounds left'", { writes: true }, async (t) => {
    const { tofu } = await aGame(t);
    await t.run('set game settings', { practiceRounds: 0, realRounds: 1, leaderboardPeriod: 'day', realRoundFor: 'members only' });
    const member = { kind: 'member', memberId: RecordId.parse(aVisitor()) } as const;
    const guess = (visitorId: string) => t.run('guess bowl weight', { visitorId, round: 'real', picks: [{ menuItemId: tofu, picks: 2 }], guessGrams: 55, nickname, tracking }, member);
    t.expect(payloadOf(await guess(aVisitor()), 'bowl weight guessed')).toMatchObject({ memberId: member.memberId, bowlGrams: 60, offByGrams: 5 });
    t.expect(await guess(aVisitor())).toBeRefused('no real rounds left');
    t.expect((await t.show('game-members', { memberId: member.memberId }))[0]).toMatchObject({ realUsed: 1 });
    await aGame(t);
  }),
]);
