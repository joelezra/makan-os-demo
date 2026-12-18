import { useEffect, useState } from 'react';
import { Kpi, KpiRow, Notice, Screen, Section, Table, Text, currentStaff, marketFormat, toSignIn, type PageProps, type SignedIn } from '@makan/command-center/kit';
import { DEFAULT_GAME_SETTINGS, periodStart, type routes, weekdayOf } from '../domain/values.ts';
import { t } from './strings.ts';
import { game, type GameRow } from './reads.ts';

interface Loaded {
  readonly opens: readonly GameRow<'game-page-opens'>[];
  readonly guesses: readonly GameRow<'game-guesses'>[];
  readonly leaderboard: GameRow<'game-leaderboard'> | undefined;
  readonly challenges: readonly GameRow<'game-challenges'>[];
}

type Read = Loaded | 'failed' | undefined;

const format = marketFormat();

async function load(groupId: string): Promise<Exclude<Read, undefined>> {
  const settings = await game.show(groupId, 'game-settings');
  if (settings.outcome === 'unauthenticated') {
    toSignIn();
    return 'failed';
  }
  if (settings.outcome !== 'rows') return 'failed';
  const period = settings.rows[0]?.leaderboardPeriod ?? DEFAULT_GAME_SETTINGS.leaderboardPeriod;
  const today = format.today();
  const [opens, guesses, leaderboard, challenges] = await Promise.all([
    game.show(groupId, 'game-page-opens', { limit: 14 }),
    game.show(groupId, 'game-guesses', { limit: 50 }),
    game.show(groupId, 'game-leaderboard', { period, startsOn: periodStart(period, { date: today, weekday: weekdayOf(today) }) }),
    game.show(groupId, 'game-challenges', { limit: 50 }),
  ]);
  if ([opens, guesses, leaderboard, challenges].some((answer) => answer.outcome === 'unauthenticated')) {
    toSignIn();
    return 'failed';
  }
  if (opens.outcome !== 'rows' || guesses.outcome !== 'rows' || leaderboard.outcome !== 'rows' || challenges.outcome !== 'rows') return 'failed';
  return { opens: opens.rows, guesses: guesses.rows, leaderboard: leaderboard.rows[0], challenges: challenges.rows };
}

const nicknameOf = (nickname: { readonly first: string; readonly second: string }) => `${nickname.first} ${nickname.second}`;

/** `/bowl-weight-game/results` (routes.results): who opened the game and from where, the latest guesses, the leaderboard now and the challenges sent. */
export default function ResultsPage({ groupId }: PageProps<typeof routes.results>) {
  const words = t.results;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [read, setRead] = useState<Read>();

  useEffect(() => {
    void currentStaff().then(setStaff);
    void load(groupId).then(setRead, () => {
      setRead('failed');
    });
  }, [groupId]);

  if (typeof read !== 'object')
    return (
      <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
        {read === undefined && <Text tone="muted">{words.loading}</Text>}
        {read === 'failed' && <Notice tone="error">{words.loadFailed}</Notice>}
      </Screen>
    );
  const real = read.guesses.filter((guess) => guess.round === 'real');
  const totals = read.opens.reduce((sum, day) => ({ opens: sum.opens + day.opens, challenge: sum.challenge + day.bySource['game challenge'] }), { opens: 0, challenge: 0 });
  return (
    <Screen kind="office" title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      <KpiRow>
        <Kpi label={words.opens.opens} value={format.count(totals.opens)} />
        <Kpi label={words.opens.challenge} value={format.count(totals.challenge)} />
        <Kpi label={words.guesses.rounds.real} value={format.count(real.length)} />
      </KpiRow>
      <Section title={words.opens.title}>
        {read.opens.length === 0 ? (
          <Text tone="muted">{words.opens.empty}</Text>
        ) : (
          <Table
            rows={read.opens}
            keyOf={(day) => day.date}
            columns={[
              { label: words.opens.date, cell: (day) => ({ text: format.day(day.date), nowrap: true }) },
              { label: words.opens.opens, cell: (day) => ({ text: format.count(day.opens), tone: 'figures' }) },
              { label: words.opens.qr, cell: (day) => ({ text: format.count(day.bySource.qr), tone: 'figures' }) },
              { label: words.opens.link, cell: (day) => ({ text: format.count(day.bySource.link), tone: 'figures' }) },
              { label: words.opens.challenge, cell: (day) => ({ text: format.count(day.bySource['game challenge']), tone: 'figures' }) },
            ]}
          />
        )}
      </Section>
      <Section title={words.leaderboard.title}>
        {read.leaderboard === undefined || read.leaderboard.entries.length === 0 ? (
          <Text tone="muted">{words.leaderboard.empty}</Text>
        ) : (
          <Table
            rows={read.leaderboard.entries.map((entry, at) => ({ ...entry, rank: at + 1 }))}
            keyOf={(entry) => entry.guessId}
            columns={[
              { label: words.leaderboard.rank, cell: (entry) => ({ text: format.count(entry.rank), tone: 'figures' }) },
              { label: words.leaderboard.player, cell: (entry) => ({ text: nicknameOf(entry.nickname) }) },
              { label: words.leaderboard.offBy, cell: (entry) => ({ text: words.grams(entry.offByGrams), tone: 'figures', note: words.percent(entry.closenessBp) }) },
            ]}
          />
        )}
      </Section>
      <Section title={words.guesses.title}>
        {read.guesses.length === 0 ? (
          <Text tone="muted">{words.guesses.empty}</Text>
        ) : (
          <Table
            rows={read.guesses}
            keyOf={(guess) => guess.guessId}
            columns={[
              { label: words.guesses.when, cell: (guess) => ({ text: format.dateTime(guess.guessedAt), nowrap: true }) },
              { label: words.guesses.round, cell: (guess) => ({ text: words.guesses.rounds[guess.round] }) },
              { label: words.guesses.player, cell: (guess) => ({ text: nicknameOf(guess.nickname) }) },
              { label: words.guesses.bowl, cell: (guess) => ({ text: words.grams(guess.bowlGrams), tone: 'figures' }) },
              { label: words.guesses.guess, cell: (guess) => ({ text: words.grams(guess.guessGrams), tone: 'figures' }) },
              { label: words.guesses.offBy, cell: (guess) => ({ text: words.grams(guess.offByGrams), tone: 'figures', note: words.percent(guess.closenessBp) }) },
            ]}
          />
        )}
      </Section>
      <Section title={words.challenges.title}>
        {read.challenges.length === 0 ? (
          <Text tone="muted">{words.challenges.empty}</Text>
        ) : (
          <Table
            rows={read.challenges}
            keyOf={(challenge) => challenge.code}
            columns={[
              { label: words.challenges.code, cell: (challenge) => ({ text: challenge.code, nowrap: true }) },
              { label: words.challenges.toBeat, cell: (challenge) => (challenge.toBeat === null ? { text: '–', tone: 'muted' } : { text: nicknameOf(challenge.toBeat.nickname), note: words.grams(challenge.toBeat.offByGrams) }) },
              { label: words.challenges.cameIn, cell: (challenge) => ({ text: format.count(challenge.cameIn), tone: 'figures' }) },
              { label: words.challenges.played, cell: (challenge) => ({ text: format.count(challenge.played), tone: 'figures' }) },
            ]}
          />
        )}
      </Section>
    </Screen>
  );
}
