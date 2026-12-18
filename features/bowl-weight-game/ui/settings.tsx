import { useEffect, useState } from 'react';
import { Button, ChoiceField, Form, Notice, Row, Screen, Section, SelectField, Stack, Table, Text, TextField, Unanswered, canIssue, command, currentStaff, fieldProblem, newCommandId, sayNoAnswer, toSignIn, type PageProps, type Problem, type SignedIn } from '@makan/command-center/kit';
import { DEFAULT_GAME_SETTINGS, LEADERBOARD_PERIODS, PRACTICE_ROUNDS_BOUNDS, REAL_ROUNDS_BOUNDS, TONG_PICK_GRAMS_BOUNDS, type routes } from '../domain/values.ts';
import { CRM, GAME_REWARDS_A_DAY_BOUNDS, MAX_GAME_REWARD_TIERS } from '../../crm/domain/values.ts';
import { MENU } from '../../menu-catalogue/domain/values.ts';
import { t } from './strings.ts';
import { crm, game, menu, type CrmRow, type GameRow, type MenuRow } from './reads.ts';

type Period = (typeof LEADERBOARD_PERIODS)[number];
type Campaign = CrmRow<typeof CRM.campaigns>;

interface Loaded {
  readonly ingredients: readonly MenuRow<typeof MENU.menuItems>[];
  readonly grams: Readonly<Record<string, number>>;
  readonly settings: GameRow<'game-settings'> | undefined;
  readonly campaigns: readonly Campaign[];
  readonly rewards: CrmRow<typeof CRM.gameRewards> | undefined;
}

type Read = Loaded | 'not allowed' | 'failed' | undefined;

async function load(groupId: string): Promise<Exclude<Read, undefined>> {
  const [items, weights, settings, campaigns, rewards] = await Promise.all([
    menu.show(groupId, MENU.menuItems),
    game.show(groupId, 'tong-pick-weights'),
    game.show(groupId, 'game-settings'),
    crm.show(groupId, CRM.campaigns, { limit: 500 }),
    crm.show(groupId, CRM.gameRewards),
  ]);
  const answers = [items, weights, settings, campaigns, rewards];
  if (answers.some((answer) => answer.outcome === 'unauthenticated')) {
    toSignIn();
    return 'failed';
  }
  if (answers.some((answer) => answer.outcome === 'not allowed')) return 'not allowed';
  if (items.outcome !== 'rows' || weights.outcome !== 'rows' || settings.outcome !== 'rows' || campaigns.outcome !== 'rows' || rewards.outcome !== 'rows') return 'failed';
  return {
    ingredients: items.rows.filter((item) => item.active && item.price?.section === 'ingredient').sort((a, b) => a.name.localeCompare(b.name)),
    grams: weights.rows[0]?.grams ?? {},
    settings: settings.rows[0],
    campaigns: campaigns.rows.filter((row) => row.endedAt === null && row.campaign.distribution.kind === 'by game'),
    rewards: rewards.rows[0],
  };
}

function wholeIn(typed: string, bounds: { readonly min: number; readonly max: number }): number | null {
  const digits = typed.trim();
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return value >= bounds.min && value <= bounds.max ? value : null;
}

function basisPointsOf(typed: string): number | null {
  const text = typed.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const bp = Math.round(Number(text) * 100);
  return bp <= 10_000 ? bp : null;
}

const percentText = (bp: number) => String(bp / 100);

function failureOf(outcome: Awaited<ReturnType<typeof command>>, refused: Readonly<Record<string, string>> = {}): string | null {
  if (outcome.outcome === 'accepted') return null;
  if (outcome.outcome === 'unauthenticated') {
    toSignIn();
    return t.settings.saveFailed;
  }
  if (outcome.outcome === 'not allowed') return t.settings.notAllowed;
  if (outcome.outcome === 'refused') return refused[outcome.refusal] ?? t.settings.saveFailed;
  return t.settings.saveFailed;
}

interface TierDraft {
  readonly within: string;
  readonly offerId: string;
}

/** `/bowl-weight-game/settings` (routes.settings): the owner sets grams per kiap, how the game runs and its rewards (J02). */
export default function SettingsPage({ groupId }: PageProps<typeof routes.settings>) {
  const words = t.settings;
  const [staff, setStaff] = useState<SignedIn | null>(null);
  const [read, setRead] = useState<Read>();
  const reload = () =>
    load(groupId).then(setRead, () => {
      setRead('failed');
    });

  useEffect(() => {
    void currentStaff().then(setStaff);
    void reload();
  }, [groupId]);

  if (typeof read !== 'object')
    return (
      <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
        {read === undefined && <Text tone="muted">{words.loading}</Text>}
        {read === 'failed' && <Notice tone="error">{words.loadFailed}</Notice>}
        {read === 'not allowed' && <Notice tone="info">{words.notAllowed}</Notice>}
      </Screen>
    );
  const mayChange = staff === null || canIssue(staff, 'bowl-weight-game', 'set-game-settings');
  return (
    <Screen kind="office" configures title={words.title} lead={words.lead} staff={{ groupId, who: staff }}>
      {!mayChange && <Notice tone="info">{words.notAllowed}</Notice>}
      <WeightsSection groupId={groupId} loaded={read} onSaved={reload} />
      <RulesSection groupId={groupId} loaded={read} onSaved={reload} />
      <RewardsSection groupId={groupId} loaded={read} onSaved={reload} />
    </Screen>
  );
}

interface SectionProps {
  readonly groupId: string;
  readonly loaded: Loaded;
  readonly onSaved: () => Promise<void>;
}

function WeightsSection({ groupId, loaded, onSaved }: SectionProps) {
  const words = t.settings.weights;
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(loaded.ingredients.map((item) => [item.itemId, loaded.grams[item.itemId] === undefined ? '' : String(loaded.grams[item.itemId])])));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const submit = async () => {
    const weights: { menuItemId: string; grams: number }[] = [];
    for (const item of loaded.ingredients) {
      const text = typed[item.itemId]?.trim() ?? '';
      if (text === '') continue;
      const grams = wholeIn(text, TONG_PICK_GRAMS_BOUNDS);
      if (grams === null) {
        setProblem(item.itemId);
        return;
      }
      weights.push({ menuItemId: item.itemId, grams });
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const failed = failureOf(await command(groupId, 'bowl-weight-game', 'set-tong-pick-weights', { weights }, newCommandId()));
      if (failed !== null) setFailure(failed);
      else {
        setSaved(true);
        await onSaved();
      }
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.settings.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const inGame = loaded.ingredients.filter((item) => (typed[item.itemId]?.trim() ?? '') !== '').length;
  return (
    <Section title={words.title} lead={words.lead}>
      {loaded.ingredients.length === 0 ? (
        <Text tone="muted">{words.empty}</Text>
      ) : (
        <Form label={words.title} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure} onSubmit={() => void submit()}>
          <Text tone="muted">{words.inGame(inGame)}</Text>
          <Table
            rows={loaded.ingredients}
            keyOf={(item) => item.itemId}
            columns={[
              { label: words.ingredient, cell: (item) => ({ text: item.name }) },
              {
                label: words.grams,
                cell: (item) => ({
                  text: (
                    <TextField
                      label={words.gramsOf(item.name)}
                      width="short"
                      inputMode="numeric"
                      value={typed[item.itemId] ?? ''}
                      error={problem === item.itemId ? fieldProblem(words.invalid(TONG_PICK_GRAMS_BOUNDS.min, TONG_PICK_GRAMS_BOUNDS.max)) : undefined}
                      onChange={(event) => {
                        setTyped({ ...typed, [item.itemId]: event.target.value });
                      }}
                    />
                  ),
                }),
              },
            ]}
          />
          {saved && <Text tone="muted">{t.settings.saved}</Text>}
        </Form>
      )}
    </Section>
  );
}

function RulesSection({ groupId, loaded, onSaved }: SectionProps) {
  const words = t.settings.rules;
  const now = loaded.settings ?? { ...DEFAULT_GAME_SETTINGS, menuItemIds: [] };
  const [practice, setPractice] = useState(String(now.practiceRounds));
  const [real, setReal] = useState(String(now.realRounds));
  const [period, setPeriod] = useState<Period>(now.leaderboardPeriod);
  const [signIn, setSignIn] = useState<'yes' | 'no'>(now.realRoundFor === 'members only' ? 'yes' : 'no');
  const [problems, setProblems] = useState<{ practice?: Problem; real?: Problem }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  const submit = async () => {
    const practiceRounds = wholeIn(practice, PRACTICE_ROUNDS_BOUNDS);
    const realRounds = wholeIn(real, REAL_ROUNDS_BOUNDS);
    setProblems({ ...(practiceRounds === null && { practice: fieldProblem(words.practiceHint) }), ...(realRounds === null && { real: fieldProblem(words.realHint) }) });
    if (practiceRounds === null || realRounds === null) return;
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const failed = failureOf(await command(groupId, 'bowl-weight-game', 'set-game-settings', { practiceRounds, realRounds, leaderboardPeriod: period, realRoundFor: signIn === 'yes' ? 'members only' : 'anyone' }, newCommandId()));
      if (failed !== null) setFailure(failed);
      else {
        setSaved(true);
        await onSaved();
      }
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.settings.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={words.title} lead={words.lead}>
      <Form label={words.title} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure} onSubmit={() => void submit()}>
        <TextField label={words.practiceRounds} hint={words.practiceHint} width="short" inputMode="numeric" value={practice} error={problems.practice} onChange={(event) => { setPractice(event.target.value); }} />
        <TextField label={words.realRounds} hint={words.realHint} width="short" inputMode="numeric" value={real} error={problems.real} onChange={(event) => { setReal(event.target.value); }} />
        <ChoiceField legend={words.period} look="list" value={period} onValue={setPeriod} options={LEADERBOARD_PERIODS.map((value) => ({ value, label: words.periods[value] }))} />
        <ChoiceField
          legend={words.signIn}
          hint={words.signInHint}
          look="chips"
          value={signIn}
          onValue={setSignIn}
          options={[
            { value: 'yes', label: words.yes },
            { value: 'no', label: words.no },
          ]}
        />
        {saved && <Text tone="muted">{t.settings.saved}</Text>}
      </Form>
    </Section>
  );
}

function RewardsSection({ groupId, loaded, onSaved }: SectionProps) {
  const words = t.settings.rewards;
  const set = loaded.rewards;
  const [campaignId, setCampaignId] = useState(set?.campaignId ?? loaded.campaigns[0]?.campaignId ?? '');
  const [tiers, setTiers] = useState<readonly TierDraft[]>(set?.tiers.map((tier) => ({ within: percentText(tier.withinBp), offerId: tier.offerId })) ?? [{ within: '5', offerId: '' }]);
  const [claims, setClaims] = useState(String(set?.rewardsADay ?? GAME_REWARDS_A_DAY_BOUNDS.byDefault));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saved, setSaved] = useState(false);

  if (loaded.campaigns.length === 0)
    return (
      <Section title={words.title} lead={words.lead}>
        <Text tone="muted">{words.noCampaign}</Text>
      </Section>
    );
  const campaign = loaded.campaigns.find((row) => row.campaignId === campaignId);
  const offers = campaign?.offers ?? [];

  const submit = async () => {
    const parsed = tiers.map((tier) => ({ withinBp: basisPointsOf(tier.within), offerId: tier.offerId }));
    if (parsed.some((tier) => tier.withinBp === null)) { setProblem(words.invalidWithin); return; }
    if (parsed.some((tier) => tier.offerId === '')) { setProblem(words.noOffer); return; }
    if (parsed.some((tier, at) => at > 0 && (tier.withinBp ?? 0) <= (parsed[at - 1]?.withinBp ?? -1))) { setProblem(words.notGrowing); return; }
    const rewardsADay = wholeIn(claims, GAME_REWARDS_A_DAY_BOUNDS);
    if (rewardsADay === null) { setProblem(words.rewardsHint); return; }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    setSaved(false);
    try {
      const failed = failureOf(await command(groupId, CRM.feature, CRM.setGameRewards, { campaignId, tiers: parsed, rewardsADay }, newCommandId()), words.refused);
      if (failed !== null) setFailure(failed);
      else {
        setSaved(true);
        await onSaved();
      }
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.settings.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const change = (at: number, next: Partial<TierDraft>) => {
    setTiers(tiers.map((tier, index) => (index === at ? { ...tier, ...next } : tier)));
  };

  return (
    <Section title={words.title} lead={words.lead}>
      <Form label={words.title} submit={words.save} busy={busy} busyLabel={words.saving} failure={failure ?? problem} onSubmit={() => void submit()}>
        <SelectField
          label={words.campaign}
          value={campaignId}
          onChange={(event) => {
            setCampaignId(event.target.value);
            setTiers(tiers.map((tier) => ({ ...tier, offerId: '' })));
          }}
        >
          {loaded.campaigns.map((row) => (
            <option key={row.campaignId} value={row.campaignId}>
              {row.campaign.name}
            </option>
          ))}
        </SelectField>
        {tiers.map((tier, at) => (
          <Stack key={at} gap="tight">
            <Text>{words.tier(at + 1)}</Text>
            <Row gap="normal">
              <TextField label={words.within} hint={words.withinHint} width="short" inputMode="decimal" value={tier.within} onChange={(event) => { change(at, { within: event.target.value }); }} />
              <SelectField label={words.offer} value={tier.offerId} onChange={(event) => { change(at, { offerId: event.target.value }); }}>
                <option value="">{words.noOffer}</option>
                {offers.map((offer) => (
                  <option key={offer.offer.offerId} value={offer.offer.offerId}>
                    {offer.name}
                  </option>
                ))}
              </SelectField>
            </Row>
            {tiers.length > 1 && (
              <Button type="button" variant="secondary" onClick={() => { setTiers(tiers.filter((_, index) => index !== at)); }}>
                {words.removeTier}
              </Button>
            )}
          </Stack>
        ))}
        {tiers.length < MAX_GAME_REWARD_TIERS && (
          <Button type="button" variant="secondary" onClick={() => { setTiers([...tiers, { within: '', offerId: '' }]); }}>
            {words.addTier}
          </Button>
        )}
        <TextField label={words.rewardsADay} hint={words.rewardsHint} width="short" inputMode="numeric" value={claims} onChange={(event) => { setClaims(event.target.value); }} />
        {saved && <Text tone="muted">{t.settings.saved}</Text>}
      </Form>
    </Section>
  );
}
