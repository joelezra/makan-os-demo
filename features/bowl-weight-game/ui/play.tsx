import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { command, locale, newCommandId, publicLink, publicPath, reader, rowsOf, Unanswered, type PageProps, type ShownRow } from '@makan/command-center/kit/site';
import { BowlView, GameBanner, GameButton, GameHeading, GameLink, GameNotice, GameRow, GameScreen, GameStack, GameSteps, GameText, GameTitle, GuessInput, IngredientGrid, IngredientTile, LeaderboardList, ResultCard, RevealPanel, TierLadder, grams, percent } from '@makan/command-center/kit/site/game';
import type { feature as gameFeature } from '../domain/index.ts';
import type { feature as crmFeature } from '../../crm/domain/index.ts';
import type { feature as menuFeature } from '../../menu-catalogue/domain/index.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { CRM, memberPassKey, routes as crmRoutes } from '../../crm/domain/values.ts';
import { CLOSENESS_SCALE, DEFAULT_GAME_SETTINGS, GAME_CHALLENGE_CODE_PATTERN, GUESS_GRAMS_BOUNDS, MAX_ROUND_MILLIS, MAX_TAPS, MAX_TONG_PICKS, NICKNAME_FIRSTS, NICKNAME_SECONDS, periodStart, routes } from '../domain/values.ts';
import { t } from './play-strings.ts';


const game = reader<typeof gameFeature>('bowl-weight-game');
const crm = reader<typeof crmFeature>(CRM.feature);
const menu = reader<typeof menuFeature>(MENU.feature);

type Settings = ShownRow<typeof gameFeature, 'game-settings'>;
type Rewards = ShownRow<typeof crmFeature, typeof CRM.gameRewards>;
type Challenge = ShownRow<typeof gameFeature, 'game-challenges'>;
type BoardRow = ShownRow<typeof gameFeature, 'game-leaderboard'>;
type Period = Settings['leaderboardPeriod'];
type Round = 'practice' | 'real';
type Nickname = { readonly first: (typeof NICKNAME_FIRSTS)[number]; readonly second: (typeof NICKNAME_SECONDS)[number] };

interface Ingredient {
  readonly menuItemId: string;
  readonly name: string;
  readonly hue: number;
}

interface Result {
  readonly guessId: string;
  readonly round: Round;
  readonly guessGrams: number;
  readonly bowlGrams: number;
  readonly offByGrams: number;
  readonly closenessBp: number;
  readonly date: string;
  readonly leaderboard: { readonly period: Period; readonly startsOn: string } | null;
}

interface KeptResult extends Result {
  readonly claimed: boolean;
}

type Loaded = { readonly state: 'loading' } | { readonly state: 'unknown group' } | { readonly state: 'failed' } | { readonly state: 'ready'; readonly settings: Settings; readonly ingredients: readonly Ingredient[]; readonly rewards: Rewards | null; readonly challenge: Challenge | null };

type Phase = { readonly name: 'intro' } | { readonly name: 'round'; readonly round: Round } | { readonly name: 'reveal'; readonly result: Result };


function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

const keys = {
  visitor: (groupId: string) => `makan.game-visitor.${groupId}`,
  nickname: (groupId: string) => `makan.game-nickname.${groupId}`,
  mine: (groupId: string) => `makan.game-mine.${groupId}`,
  kept: (groupId: string) => `makan.game-kept.${groupId}`,
};

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function visitorOf(groupId: string): string {
  const kept = read(keys.visitor(groupId));
  if (kept !== null && UUID_V7.test(kept)) return kept;
  const made = newCommandId();
  keep(keys.visitor(groupId), made);
  return made;
}

function pickOne<T>(list: readonly T[]): T {
  const one = list[Math.floor(Math.random() * list.length)];
  if (one === undefined) throw new Error('picked from an empty list');
  return one;
}

const freshNickname = (): Nickname => ({ first: pickOne(NICKNAME_FIRSTS), second: pickOne(NICKNAME_SECONDS) });

function nicknameOf(groupId: string): Nickname {
  const [first, second] = (read(keys.nickname(groupId)) ?? '').split('|');
  const one = NICKNAME_FIRSTS.find((word) => word === first);
  const two = NICKNAME_SECONDS.find((word) => word === second);
  if (one !== undefined && two !== undefined) return { first: one, second: two };
  const made = freshNickname();
  keep(keys.nickname(groupId), `${made.first}|${made.second}`);
  return made;
}

const nameOf = (nickname: { readonly first: string; readonly second: string }) => `${nickname.first} ${nickname.second}`;

function mineOf(groupId: string): readonly string[] {
  return (read(keys.mine(groupId)) ?? '').split(',').filter((id) => UUID_V7.test(id));
}

function today(): { readonly date: string; readonly weekday: number } {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return { date: `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, weekday: now.getDay() === 0 ? 7 : now.getDay() };
}

function keptOf(groupId: string): KeptResult | null {
  try {
    const kept = JSON.parse(read(keys.kept(groupId)) ?? 'null') as KeptResult | null;
    return kept !== null && typeof kept.guessId === 'string' && kept.date === today().date ? kept : null;
  } catch {
    return null;
  }
}

const passOf = (groupId: string): string | null => read(memberPassKey(groupId));

const deviceClass = (): 'phone' | 'tablet' | 'desktop' => (window.innerWidth < 600 ? 'phone' : window.innerWidth < 1024 ? 'tablet' : 'desktop');

const CODE_LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function newChallengeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => CODE_LETTERS[byte % CODE_LETTERS.length] ?? '2').join('');
}

const tierOf = (rewards: Rewards | null, closenessBp: number) => rewards?.tiers.find((tier) => closenessBp <= tier.withinBp);

const shareOfScale = (bp: number) => percent(bp / CLOSENESS_SCALE);

function sayOutcome(outcome: unknown): string {
  if (outcome instanceof Unanswered) return t.refused.offline;
  if (typeof outcome === 'object' && outcome !== null && 'outcome' in outcome && outcome.outcome === 'rate limited') return t.refused.busy;
  return t.refused.generic;
}

const as = (pass: string | null) => (pass === null ? undefined : { pass });


export default function PlayPage({ params: { groupId }, query }: PageProps<typeof routes.play>) {
  const askedCode = query.get('c');
  const challengeCode = askedCode !== null && GAME_CHALLENGE_CODE_PATTERN.test(askedCode) ? askedCode : null;
  const cameFromQr = query.get('s') === 'qr';
  const [visitorId] = useState(() => visitorOf(groupId));
  const [nickname, setNickname] = useState<Nickname>(() => nicknameOf(groupId));
  const [pass, setPass] = useState<string | null>(() => passOf(groupId));
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [phase, setPhase] = useState<Phase>({ name: 'intro' });
  const [notice, setNotice] = useState<string | null>(null);
  const [kept, setKept] = useState<KeptResult | null>(() => keptOf(groupId));
  const [slot, setSlot] = useState<{ readonly period: Period; readonly startsOn: string } | null>(null);
  const [mine, setMine] = useState<readonly string[]>(() => mineOf(groupId));

  useEffect(() => {
    const again = () => {
      setPass(passOf(groupId));
      setKept(keptOf(groupId));
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [groupId]);

  useEffect(() => {
    let live = true;
    const load = async (): Promise<Loaded> => {
      const [settingsAnswer, menuAnswer, rewardsAnswer, challengeAnswer] = await Promise.all([
        game.show(groupId, 'game-settings'),
        menu.show(groupId, MENU.orderingSiteMenu),
        crm.show(groupId, CRM.gameRewards),
        challengeCode === null ? null : game.show(groupId, 'game-challenges', { code: challengeCode }),
      ]);
      if (settingsAnswer.outcome === 'unknown group') return { state: 'unknown group' };
      const settings = rowsOf(settingsAnswer)[0] ?? { ...DEFAULT_GAME_SETTINGS, menuItemIds: [] };
      const items = rowsOf(menuAnswer)[0]?.menuItems ?? [];
      const language = locale();
      const ingredients = settings.menuItemIds.flatMap((menuItemId, hue) => {
        const item = items.find((each) => each.itemId === menuItemId);
        if (item === undefined) return [];
        const local = language === 'zh' ? item.nameZh : language === 'ms' ? item.nameMs : null;
        return [{ menuItemId, name: local ?? item.name, hue }];
      });
      const rewards = rowsOf(rewardsAnswer)[0] ?? null;
      const challenge = challengeAnswer?.outcome === 'rows' ? (challengeAnswer.rows[0] ?? null) : null;
      return { state: 'ready', settings, ingredients, rewards, challenge };
    };
    load().then(
      (next) => {
        if (live) setLoaded(next);
      },
      () => {
        if (live) setLoaded({ state: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [groupId, challengeCode]);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const source = challengeCode !== null ? 'game challenge' : cameFromQr ? 'qr' : 'link';
    const body = { visitorId, source, device: deviceClass(), ...(challengeCode !== null && { challengeCode }) };
    const send = (withPass: string | null): Promise<void> =>
      command(groupId, 'bowl-weight-game', 'open-game-page', body, newCommandId(), as(withPass)).then(
        (outcome) => (outcome.outcome === 'unauthenticated' && withPass !== null ? send(null) : undefined),
        () => undefined,
      );
    void send(passOf(groupId));
  }, [groupId, visitorId, challengeCode, cameFromQr]);

  const start = useCallback((round: Round) => {
    setNotice(null);
    setPhase({ name: 'round', round });
  }, []);

  const guessed = useCallback(
    (result: Result) => {
      if (result.round === 'real') {
        const nextMine = [...mineOf(groupId), result.guessId].slice(-20);
        keep(keys.mine(groupId), nextMine.join(','));
        setMine(nextMine);
        const keptNow: KeptResult = { ...result, claimed: false };
        keep(keys.kept(groupId), JSON.stringify(keptNow));
        setKept(keptNow);
        if (result.leaderboard !== null) setSlot(result.leaderboard);
      }
      setPhase({ name: 'reveal', result });
    },
    [groupId],
  );

  const refusedRound = useCallback((text: string) => {
    setNotice(text);
    setPhase({ name: 'intro' });
  }, []);

  const claimed = useCallback(() => {
    setKept((before) => {
      if (before === null) return before;
      const after = { ...before, claimed: true };
      keep(keys.kept(groupId), JSON.stringify(after));
      return after;
    });
  }, [groupId]);

  const home = useCallback(() => {
    setPhase({ name: 'intro' });
  }, []);

  if (loaded.state !== 'ready') {
    const line = loaded.state === 'loading' ? t.loading : loaded.state === 'unknown group' ? t.unknownGroup : t.refused.generic;
    return (
      <GameScreen title={t.tabTitle} band={t.band}>
        <GameTitle>{t.intro.title}</GameTitle>
        <GameText tone="big">{line}</GameText>
      </GameScreen>
    );
  }

  const { settings, ingredients, rewards, challenge } = loaded;
  if (ingredients.length === 0) {
    return (
      <GameScreen title={t.tabTitle} band={t.band}>
        <GameTitle>{t.intro.title}</GameTitle>
        <GameText tone="big">{t.notSetUp}</GameText>
      </GameScreen>
    );
  }

  const joinHref = publicPath(crmRoutes.join, { groupId }, { s: 'bowl-weight-game' });
  const boardSlot = slot ?? { period: settings.leaderboardPeriod, startsOn: periodStart(settings.leaderboardPeriod, today()) };
  const board = <Leaderboard groupId={groupId} slot={boardSlot} mine={mine} />;

  switch (phase.name) {
    case 'intro':
      return (
        <GameScreen title={t.tabTitle} band={t.band}>
          <GameTitle kicker={t.intro.kicker}>{t.intro.title}</GameTitle>
          {challenge === null ? null : <GameBanner>{challenge.toBeat === null ? t.challenge.open : t.challenge.toBeat(nameOf(challenge.toBeat.nickname), grams(challenge.toBeat.offByGrams))}</GameBanner>}
          {notice === null ? null : <GameNotice tone="warn">{notice}</GameNotice>}
          <Unclaimed groupId={groupId} visitorId={visitorId} kept={kept} rewards={rewards} pass={pass} joinHref={joinHref} onClaimed={claimed} />
          <GameText>{t.intro.lead}</GameText>
          <GameSteps steps={t.intro.steps} />
          <GameStack gap="tight">
            {settings.realRoundFor === 'members only' && pass === null ? (
              <>
                <GameLink href={joinHref} newTab>
                  {t.intro.joinToPlay}
                </GameLink>
                <GameText tone="muted">{t.intro.membersOnly}</GameText>
              </>
            ) : (
              <GameButton
                onClick={() => {
                  start('real');
                }}
              >
                {t.intro.real}
              </GameButton>
            )}
            {settings.practiceRounds > 0 ? (
              <GameButton
                look="secondary"
                onClick={() => {
                  start('practice');
                }}
              >
                {t.intro.practice(settings.practiceRounds)}
              </GameButton>
            ) : null}
          </GameStack>
          <GameRow>
            <GameText tone="muted">{t.intro.playingAs(nameOf(nickname))}</GameText>
            <GameButton
              look="quiet"
              onClick={() => {
                const next = freshNickname();
                keep(keys.nickname(groupId), `${next.first}|${next.second}`);
                setNickname(next);
              }}
            >
              {t.intro.newName}
            </GameButton>
          </GameRow>
          {rewards === null ? null : (
            <GameStack gap="tight">
              <GameHeading>{t.rewards.heading}</GameHeading>
              <Ladder rewards={rewards} reached={undefined} />
            </GameStack>
          )}
          {board}
        </GameScreen>
      );
    case 'round':
      return <RoundPlay key={phase.round} groupId={groupId} visitorId={visitorId} round={phase.round} ingredients={ingredients} nickname={nickname} challengeCode={challengeCode} pass={pass} onGuessed={guessed} onRefused={refusedRound} onLeave={home} />;
    case 'reveal':
      return <Reveal groupId={groupId} visitorId={visitorId} result={phase.result} settings={settings} rewards={rewards} nickname={nickname} pass={pass} kept={kept} joinHref={joinHref} board={board} onClaimed={claimed} onPlay={start} onHome={home} />;
  }
}

function Ladder({ rewards, reached }: { readonly rewards: Rewards; readonly reached: Rewards['tiers'][number] | undefined }) {
  return <TierLadder label={t.rewards.heading} tiers={rewards.tiers.map((tier) => ({ key: `${tier.offerId}-${String(tier.withinBp)}`, name: tier.name, note: t.rewards.within(shareOfScale(tier.withinBp)), reached: tier === reached }))} />;
}


function RoundPlay(props: {
  readonly groupId: string;
  readonly visitorId: string;
  readonly round: Round;
  readonly ingredients: readonly Ingredient[];
  readonly nickname: Nickname;
  readonly challengeCode: string | null;
  readonly pass: string | null;
  readonly onGuessed: (result: Result) => void;
  readonly onRefused: (text: string) => void;
  readonly onLeave: () => void;
}) {
  const { ingredients, round } = props;
  const [picks, setPicks] = useState<Readonly<Record<string, number>>>({});
  const [step, setStep] = useState<'build' | 'guess'>('build');
  const [guess, setGuess] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const tracking = useRef({ started: performance.now(), taps: 0, undos: 0 });

  const total = Object.values(picks).reduce((sum, n) => sum + n, 0);
  const lines = ingredients.flatMap((ingredient) => {
    const n = picks[ingredient.menuItemId] ?? 0;
    return n > 0 ? [{ key: ingredient.menuItemId, hue: ingredient.hue, picks: n }] : [];
  });
  const change = (menuItemId: string, by: 1 | -1) => {
    tracking.current.taps += 1;
    if (by === -1) tracking.current.undos += 1;
    setPicks((before) => {
      const next = Math.max(0, Math.min(MAX_TONG_PICKS, (before[menuItemId] ?? 0) + by));
      const rest = Object.fromEntries(Object.entries(before).filter(([id]) => id !== menuItemId));
      return next === 0 ? rest : { ...rest, [menuItemId]: next };
    });
  };

  const canGuess = guess !== null && guess >= GUESS_GRAMS_BOUNDS.min;
  const lockIn = async () => {
    if (busy || guess === null || !canGuess) return;
    setBusy(true);
    setProblem(null);
    const body = {
      visitorId: props.visitorId,
      round,
      picks: lines.map((line) => ({ menuItemId: line.key, picks: line.picks })),
      guessGrams: guess,
      nickname: props.nickname,
      ...(props.challengeCode !== null && { challengeCode: props.challengeCode }),
      tracking: { millis: Math.min(MAX_ROUND_MILLIS, Math.round(performance.now() - tracking.current.started)), taps: Math.min(MAX_TAPS, tracking.current.taps), undos: Math.min(MAX_TAPS, tracking.current.undos) },
    };
    try {
      const outcome = await command(props.groupId, 'bowl-weight-game', 'guess-bowl-weight', body, newCommandId(), as(props.pass));
      if (outcome.outcome === 'accepted') {
        const event = outcome.events.find((each) => each.kind === 'bowl weight guessed');
        if (event !== undefined) {
          props.onGuessed({ ...(event.payload as Omit<Result, 'round'>), round });
          return;
        }
      }
      if (outcome.outcome === 'refused') {
        const refusal = outcome.refusal;
        if (refusal === 'no practice rounds left') { props.onRefused(t.refused.noPractice); return; }
        if (refusal === 'no real rounds left') { props.onRefused(t.refused.noReal); return; }
        if (refusal === 'not a member') { props.onRefused(t.refused.notMember); return; }
        if (refusal === 'no tong pick weights' || refusal === 'not in the game') { props.onRefused(t.refused.notSetUp); return; }
      }
      if (outcome.outcome === 'unauthenticated') { props.onRefused(t.refused.notMember); return; }
      setProblem(sayOutcome(outcome));
    } catch (failure) {
      setProblem(sayOutcome(failure));
    }
    setBusy(false);
  };

  const kicker = round === 'practice' ? t.build.practiceKicker : t.build.realKicker;
  const bowl = <BowlView picks={lines} caption={t.build.bowl(total)} />;

  if (step === 'guess') {
    return (
      <GameScreen title={t.tabTitle} band={kicker}>
        <GameTitle kicker={kicker}>{t.guess.title}</GameTitle>
        {bowl}
        <GuessInput label={t.guess.label} value={guess} onValue={setGuess} min={GUESS_GRAMS_BOUNDS.min} max={GUESS_GRAMS_BOUNDS.max} steps={{ by: 10, less: t.guess.less(10), more: t.guess.more(10) }} />
        {problem === null ? null : <GameNotice tone="warn">{problem}</GameNotice>}
        <GameButton disabled={busy || !canGuess} onClick={() => void lockIn()}>
          {busy ? t.guess.sending : t.guess.submit}
        </GameButton>
        <GameButton
          look="quiet"
          disabled={busy}
          onClick={() => {
            setStep('build');
          }}
        >
          {t.guess.back}
        </GameButton>
      </GameScreen>
    );
  }

  return (
    <GameScreen title={t.tabTitle} band={kicker}>
      <GameTitle kicker={kicker}>{t.build.title}</GameTitle>
      <GameText tone="muted">{t.build.lead}</GameText>
      {bowl}
      <IngredientGrid>
        {ingredients.map((ingredient) => {
          const n = picks[ingredient.menuItemId] ?? 0;
          return (
            <IngredientTile
              key={ingredient.menuItemId}
              name={ingredient.name}
              picks={n}
              hue={ingredient.hue}
              pickLabel={t.build.pick(ingredient.name, n)}
              undoLabel={t.build.undo(ingredient.name)}
              onPick={() => {
                change(ingredient.menuItemId, 1);
              }}
              onUndo={() => {
                change(ingredient.menuItemId, -1);
              }}
            />
          );
        })}
      </IngredientGrid>
      <GameButton
        disabled={total === 0}
        onClick={() => {
          setStep('guess');
        }}
      >
        {t.build.next}
      </GameButton>
      <GameButton look="quiet" onClick={props.onLeave}>
        {t.build.leave}
      </GameButton>
    </GameScreen>
  );
}


function Reveal(props: {
  readonly groupId: string;
  readonly visitorId: string;
  readonly result: Result;
  readonly settings: Settings;
  readonly rewards: Rewards | null;
  readonly nickname: Nickname;
  readonly pass: string | null;
  readonly kept: KeptResult | null;
  readonly joinHref: string;
  readonly board: ReactNode;
  readonly onClaimed: () => void;
  readonly onPlay: (round: Round) => void;
  readonly onHome: () => void;
}) {
  const { result, rewards, settings } = props;
  const tier = tierOf(rewards, result.closenessBp);
  const loosest = rewards?.tiers.at(-1);
  const real = result.round === 'real';
  const bowl = grams(result.bowlGrams);
  const kicker = real ? t.reveal.realKicker : t.reveal.practiceKicker;
  const won = tier === undefined ? (loosest === undefined ? null : <GameNotice>{t.reveal.noReward(shareOfScale(loosest.withinBp))}</GameNotice>) : real ? <GameNotice tone="win">{t.reveal.won(tier.name)}</GameNotice> : <GameNotice>{t.reveal.wouldWin(tier.name)}</GameNotice>;
  return (
    <GameScreen title={t.tabTitle} band={kicker}>
      <GameTitle kicker={kicker}>{result.offByGrams === 0 ? t.reveal.spotOn : t.reveal.title}</GameTitle>
      <ResultCard kicker={t.card.kicker} big={result.offByGrams === 0 ? bowl : grams(result.offByGrams)} line={result.offByGrams === 0 ? t.card.exact(bowl) : t.card.line(bowl)} sub={nameOf(props.nickname)} />
      <RevealPanel labels={t.reveal.labels} guessGrams={result.guessGrams} bowlGrams={result.bowlGrams} offByGrams={result.offByGrams} closeness={1 - result.closenessBp / CLOSENESS_SCALE} />
      {won}
      {real && tier !== undefined ? <Claim groupId={props.groupId} visitorId={props.visitorId} guessId={result.guessId} pass={props.pass} claimed={props.kept?.guessId === result.guessId && props.kept.claimed} joinHref={props.joinHref} onClaimed={props.onClaimed} /> : null}
      {rewards === null ? null : <Ladder rewards={rewards} reached={tier} />}
      <ShareChallenge groupId={props.groupId} visitorId={props.visitorId} result={result} pass={props.pass} />
      <GameStack gap="tight">
        {real ? null : (
          <GameButton
            onClick={() => {
              props.onPlay('real');
            }}
          >
            {t.reveal.playReal}
          </GameButton>
        )}
        {!real && settings.practiceRounds > 0 ? (
          <GameButton
            look="secondary"
            onClick={() => {
              props.onPlay('practice');
            }}
          >
            {t.reveal.playAgain}
          </GameButton>
        ) : null}
        <GameButton look="quiet" onClick={props.onHome}>
          {t.reveal.home}
        </GameButton>
      </GameStack>
      {props.board}
    </GameScreen>
  );
}

function Claim(props: { readonly groupId: string; readonly visitorId: string; readonly guessId: string; readonly pass: string | null; readonly claimed: boolean; readonly joinHref: string; readonly onClaimed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (props.claimed) {
    return (
      <GameStack gap="tight">
        <GameNotice tone="win">{t.claim.done}</GameNotice>
        <GameLink look="secondary" href={publicPath(crmRoutes.member, { groupId: props.groupId })}>
          {t.claim.vouchers}
        </GameLink>
      </GameStack>
    );
  }
  const { pass } = props;
  if (pass === null) {
    return (
      <GameStack gap="tight">
        <GameLink href={props.joinHref} newTab>
          {t.claim.joinToClaim}
        </GameLink>
        <GameText tone="muted">{t.claim.joinNote}</GameText>
      </GameStack>
    );
  }
  const claim = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const outcome = await command(props.groupId, CRM.feature, CRM.collectGameReward, { guessId: props.guessId, visitorId: props.visitorId }, newCommandId(), { pass });
      if (outcome.outcome === 'accepted' || (outcome.outcome === 'refused' && outcome.refusal === 'guess already collected')) {
        props.onClaimed();
        return;
      }
      if (outcome.outcome === 'refused') setProblem(t.claim.refused[outcome.refusal] ?? t.refused.generic);
      else if (outcome.outcome === 'unauthenticated') setProblem(t.refused.notMember);
      else setProblem(sayOutcome(outcome));
    } catch (failure) {
      setProblem(sayOutcome(failure));
    }
    setBusy(false);
  };
  return (
    <GameStack gap="tight">
      {problem === null ? null : <GameNotice tone="warn">{problem}</GameNotice>}
      <GameButton disabled={busy} onClick={() => void claim()}>
        {busy ? t.claim.sending : t.claim.button}
      </GameButton>
    </GameStack>
  );
}

function Unclaimed(props: { readonly groupId: string; readonly visitorId: string; readonly kept: KeptResult | null; readonly rewards: Rewards | null; readonly pass: string | null; readonly joinHref: string; readonly onClaimed: () => void }) {
  const { kept } = props;
  if (kept === null || kept.claimed) return null;
  const tier = tierOf(props.rewards, kept.closenessBp);
  if (tier === undefined) return null;
  return (
    <GameStack gap="tight">
      <GameNotice tone="win">{t.intro.unclaimed(tier.name)}</GameNotice>
      <Claim groupId={props.groupId} visitorId={props.visitorId} guessId={kept.guessId} pass={props.pass} claimed={false} joinHref={props.joinHref} onClaimed={props.onClaimed} />
    </GameStack>
  );
}

function ShareChallenge(props: { readonly groupId: string; readonly visitorId: string; readonly result: Result; readonly pass: string | null }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ readonly tone: 'info' | 'warn'; readonly text: string } | null>(null);
  const made = useRef<string | null>(null);
  const { result } = props;

  const linkCode = async (): Promise<string | null> => {
    if (made.current !== null) return made.current;
    for (let tries = 0; tries < 3; tries += 1) {
      const code = newChallengeCode();
      const body = { visitorId: props.visitorId, code, ...(result.round === 'real' && { guessId: result.guessId }) };
      const outcome = await command(props.groupId, 'bowl-weight-game', 'open-game-challenge', body, newCommandId(), as(props.pass));
      if (outcome.outcome === 'accepted') {
        made.current = code;
        return code;
      }
      if (!(outcome.outcome === 'refused' && outcome.refusal === 'game challenge code taken')) return null;
    }
    return null;
  };

  const share = async () => {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      const code = await linkCode();
      if (code === null) {
        setSaid({ tone: 'warn', text: t.share.failed });
        return;
      }
      const url = publicLink(routes.play, { groupId: props.groupId }, { c: code });
      const text = result.round === 'real' ? t.share.text(grams(result.offByGrams), grams(result.bowlGrams)) : t.share.textNoGuess;
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: t.share.title, text, url });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setSaid({ tone: 'info', text: t.share.copied });
    } catch (failure) {
      setSaid({ tone: 'warn', text: failure instanceof Unanswered ? t.refused.offline : t.share.failed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <GameStack gap="tight">
      <GameButton look="secondary" disabled={busy} onClick={() => void share()}>
        {busy ? t.share.sending : t.share.button}
      </GameButton>
      {said === null ? null : <GameNotice tone={said.tone}>{said.text}</GameNotice>}
    </GameStack>
  );
}

function Leaderboard({ groupId, slot, mine }: { readonly groupId: string; readonly slot: { readonly period: Period; readonly startsOn: string }; readonly mine: readonly string[] }) {
  const [row, setRow] = useState<BoardRow | null | undefined>(undefined);
  const latest = mine.at(-1);
  useEffect(() => {
    let live = true;
    game.show(groupId, 'game-leaderboard', { period: slot.period, startsOn: slot.startsOn }).then(
      (answer) => {
        if (live) setRow(answer.outcome === 'rows' ? (answer.rows[0] ?? null) : null);
      },
      () => {
        if (live) setRow(null);
      },
    );
    return () => {
      live = false;
    };
  }, [groupId, slot.period, slot.startsOn, latest]);
  if (row === undefined) return null;
  const entries = row?.entries ?? [];
  const own = entries.findIndex((entry) => mine.includes(entry.guessId));
  const ranked = entries.map((entry, index) => ({ entry, rank: index + 1 }));
  const shown = own >= 10 ? [...ranked.slice(0, 10), ...ranked.slice(own, own + 1)] : ranked.slice(0, 10);
  const heading = t.board.heading[slot.period];
  return (
    <GameStack gap="tight">
      <GameHeading>{heading}</GameHeading>
      {shown.length === 0 ? (
        <GameText tone="muted">{t.board.empty}</GameText>
      ) : (
        <LeaderboardList
          label={heading}
          rows={shown.map(({ entry, rank }) => {
            const you = mine.includes(entry.guessId);
            return { key: entry.guessId, rank, name: you ? `${nameOf(entry.nickname)} (${t.board.you})` : nameOf(entry.nickname), note: t.board.offBy(grams(entry.offByGrams)), you };
          })}
        />
      )}
    </GameStack>
  );
}
