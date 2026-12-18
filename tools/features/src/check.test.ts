import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { z } from 'zod';
import { GROUP_KIND, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, defineProcess, defineSeam, personal, type Registry } from '@makan/contracts';
import { REPO_ROOT, filesUnder } from './files.ts';
import { layout } from './layout.ts';
import { featureNames, literalRule } from './literals.ts';
import { avoidedTerms, namesRule, personalRule, scenariosRule, termsRule } from './manifest.ts';
import { newFeature, newSeam } from './new.ts';
import { floorRule, journeyList, journeyReport, journeyRule, journeys, pendingRecipes, pendingRule, stepAsserts } from './journeys.ts';
import type { Surface, User } from './journeys-table.ts';
import { parityLedger, parityProofRule, parityRule, paritySummary, type ParityRow } from './parity.ts';
import { pillarRule } from './pillars.ts';
import { glossaryOf, glossaryRule, readGlossary } from './glossary.ts';
import { screenLines, screenReport, screenTags, tagsIn } from './screens.ts';
import { librariesOf, posVerify, runVerify, verifiable, verifyLanes, verifyRule, type Library, type Verifiable, type VerifyOnce, type VerifyReport } from './verify.ts';

/**
 * The rules of `pnpm features check` that read what features declare
 * (F01's names, F04, F07, F08, F09, F10, T05), each on a fixture registry built
 * here, so the probe of each is the smallest declaration that breaks it.
 * The rules that read files are proven on the probe tree
 * (tools/boundaries/src/probes.test.ts).
 */
const Who = z.string().brand<'Who'>();
const Spoken = defineEvent({ kind: 'channel opened', version: 1, intent: 'x', payload: z.object({ who: Who }), traits: GROUP_KIND });
// A schema built past the type check, as a dynamic one would be.
(Spoken.payload as unknown as { shape: Record<string, unknown> }).shape['who'] = personal(z.string());
const Speak = defineCommand({ kind: 'open channel', intent: 'x', actorKinds: ['staff'], schema: z.object({}) });
const bell = defineSeam<object>()('bell', ['rings', 'jams']);
const ring = defineProcess({ name: 'ring-bell', intent: 'x', on: [Spoken], seam: bell, issues: [], react: () => Promise.resolve([]), fallback: () => [] });
const declared = declareFeature([Speak] as const, [Spoken] as const)({
  name: 'talk',
  pillar: 'none',
  intent: 'x',
  commands: { 'open channel': { command: Speak, emits: ['channel opened'], refuses: [] } },
  events: { 'channel opened': Spoken },
});
const { on, define } = deciderFor<typeof declared>();
const talk = defineFeature(declared, {
  decider: define({ 'open channel': on('open channel', { load: () => ({}), decide: () => accept([Spoken.emit({ who: Who.parse('x') }, {})]) }) }),
  records: [],
  projections: [],
  processes: [ring],
  seams: [bell],
  consumes: [],
});
const registry = buildRegistry([talk]);
const rules = (findings: readonly { rule: string; message: string }[]) => findings.map((f) => `${f.rule} ${f.message}`);

describe('features check: what features declare', () => {
  it('F01: every feature folder registers a manifest of its name, and every manifest has its folder', () => {
    expect(rules(namesRule(registry, ['talk']))).toEqual([]);
    expect(rules(namesRule(registry, ['shout']))).toEqual(["F01 registers no feature named 'shout'", "F01 registers 'talk', which has no folder features/talk"]);
  });

  it('F04: a declared name as a literal outside its folder, or the feature as a path segment (the CLI naming it by registry.feature, review L4); not inside the folder, not a module specifier', () => {
    const names = featureNames(registry);
    const findings = literalRule(
      [
        { path: 'packages/cloud/src/http/limits.ts', text: "export const route = '/api/g/:groupId/talk/open-channel';\nexport const kind = 'open channel';\nexport const event = `channel opened`;" },
        { path: 'packages/cloud/tests/x.test.ts', text: "it('names ring-bell', () => undefined); const p = 'ring-bell';" },
        { path: 'packages/cli/src/main.ts', text: "registry.feature('talk');" },
        { path: 'features/talk/ui/page.tsx', text: "export const kind = 'open channel';" },
        { path: 'packages/domain/src/x.ts', text: "import { feature } from '../../../features/talk/domain/index.ts';\nexport const word = 'talkative';" },
      ],
      names,
    );
    expect(findings.map((f) => `${f.file}:${String(f.line)} ${f.message}`)).toEqual([
      "packages/cloud/src/http/limits.ts:1 the literal '/api/g/:groupId/talk/open-channel' has talk as a path segment, outside features/talk",
      "packages/cloud/src/http/limits.ts:2 the literal 'open channel' is one of talk's declared names, outside features/talk",
      "packages/cloud/src/http/limits.ts:3 the literal 'channel opened' is one of talk's declared names, outside features/talk",
      "packages/cloud/tests/x.test.ts:1 the literal 'ring-bell' is one of talk's declared names, outside features/talk",
      "packages/cli/src/main.ts:1 the literal 'talk' is the feature name itself, outside features/talk",
    ]);
    expect(findings.find((f) => f.file.endsWith('x.test.ts'))?.fix).toBe("in a test, spell a made-up name no feature has ('kds', 'till', 'bar'), or read talk's from the registry");
    expect(findings.find((f) => f.file.endsWith('main.ts'))?.fix).toMatch(/^declare it in features\/talk/);
  });

  it("F04: an actor kind is the kit's word, not a feature's fact, even where a feature names a record the same", () => {
    const withMember = { features: [{ name: 'club', commands: {}, events: {}, records: [{ name: 'member' }, { name: 'loyalty card' }], projections: [], processes: [] }] } as unknown as Registry;
    const findings = literalRule([{ path: 'packages/cloud/src/auth/actor.ts', text: "const kind = 'member';\nconst record = 'loyalty card';" }], featureNames(withMember));
    expect(findings.map((f) => f.message)).toEqual(["the literal 'loyalty card' is one of club's declared names, outside features/club"]);
  });

  it('F04: a feature named after an actor kind is found by its declared names and as a route segment, never as the bare kind or a word', () => {
    // `member` stands for such a feature (the repo's own is `staff`, whose route spelled here would be flagged in this file).
    const club = { features: [{ name: 'member', commands: { 'enrol someone': {} }, events: {}, records: [], projections: [], processes: [] }] } as unknown as Registry;
    const findings = literalRule([{ path: 'packages/cloud/src/auth/actor.ts', text: "const kind = 'member';\nconst route = '/api/g/:groupId/member/x';\nconst command = 'enrol someone';\nconst prose = 'ask any member for help';\nconst cookie = /makan_member=/;" }], featureNames(club));
    expect(findings.map((f) => f.line)).toEqual([2, 3]);
    expect(findings.map((f) => f.message.split(',')[0])).toEqual(["the literal '/api/g/:groupId/member/x' has member as a path segment", "the literal 'enrol someone' is one of member's declared names"]);
  });

  it('F18: a WMS feature and a POS, KDS or CRM feature never import each other, in any surface; either may import a kernel feature or itself', () => {
    const editions = { features: [{ name: 'stock', pillar: 'WMS' }, { name: 'till', pillar: 'POS' }, { name: 'bar', pillar: 'KDS' }, { name: 'core', pillar: 'none' }] } as unknown as Registry;
    const findings = pillarRule(
      [
        { path: 'features/stock/domain/setup.ts', text: "import { z } from 'zod';\nimport { Code } from '../../till/domain/index.ts';\nimport { Firm } from '../../core/domain/index.ts';" },
        { path: 'features/stock/cloud/tests/x.test.ts', text: "import type { Ticket } from '../../../bar/domain/index.ts';" },
        { path: 'features/till/ui/page.tsx', text: "export { Shelf } from '../../stock/domain/values.ts';\nconst later = import('../../stock/domain/index.ts');" },
        { path: 'features/bar/domain/x.ts', text: "import { Sale } from '../../till/domain/index.ts';\nimport { Part } from './part.ts';" },
        { path: 'features/core/checks/recipes.ts', text: "import { Code } from '../../till/domain/index.ts';\nimport { Shelf } from '../../stock/domain/index.ts';" },
        { path: 'packages/domain/src/features.gen.ts', text: "import { feature } from '../../../features/stock/domain/index.ts';" },
      ],
      editions,
    );
    expect(findings.map((f) => `${f.file}:${String(f.line)} ${f.message.slice(0, f.message.indexOf(':'))}`)).toEqual([
      'features/stock/domain/setup.ts:2 features/stock (pillar WMS) imports features/till (pillar POS)',
      'features/stock/cloud/tests/x.test.ts:1 features/stock (pillar WMS) imports features/bar (pillar KDS)',
      'features/till/ui/page.tsx:1 features/till (pillar POS) imports features/stock (pillar WMS)',
      'features/till/ui/page.tsx:2 features/till (pillar POS) imports features/stock (pillar WMS)',
    ]);
    expect(findings.every((f) => f.rule === 'F18')).toBe(true);
  });

  it('F18: a feature that needs several pillars may import features of each of them and kernel ones; no feature lacking one of them imports it', () => {
    const editions = { features: [{ name: 'stock', pillar: 'WMS' }, { name: 'till', pillar: 'POS' }, { name: 'bar', pillar: 'KDS' }, { name: 'core', pillar: 'none' }, { name: 'bridge', pillar: ['WMS', 'POS'] }] } as unknown as Registry;
    const findings = pillarRule(
      [
        { path: 'features/bridge/domain/fold.ts', text: "import { Shelf } from '../../stock/domain/index.ts';\nimport { Sale } from '../../till/domain/index.ts';\nimport { Firm } from '../../core/domain/index.ts';\nimport { Ticket } from '../../bar/domain/index.ts';" },
        { path: 'features/stock/domain/x.ts', text: "import { Fold } from '../../bridge/domain/index.ts';" },
        { path: 'features/till/domain/x.ts', text: "import { Fold } from '../../bridge/domain/index.ts';" },
        { path: 'features/core/domain/x.ts', text: "import { Fold } from '../../bridge/domain/index.ts';" },
      ],
      editions,
    );
    expect(findings.map((f) => `${f.file}:${String(f.line)} ${f.message.slice(0, f.message.indexOf(':'))}`)).toEqual([
      'features/bridge/domain/fold.ts:4 features/bridge (pillar WMS and POS) imports features/bar (pillar KDS)',
      'features/stock/domain/x.ts:1 features/stock (pillar WMS) imports features/bridge (pillar WMS and POS)',
      'features/till/domain/x.ts:1 features/till (pillar POS) imports features/bridge (pillar WMS and POS)',
      'features/core/domain/x.ts:1 features/core (pillar none) imports features/bridge (pillar WMS and POS)',
    ]);
  });

  it('T05: no personal field in an event payload or a projection row, even in a schema built past the types', () => {
    expect(rules(personalRule(registry))).toEqual(["T05 event 'channel opened' holds the personal field who"]);
  });

  it("F07: names use CONTEXT.md's words", () => {
    expect(rules(termsRule(registry, avoidedTerms()))).toEqual([
      "F07 command 'open channel' uses an avoided term from CONTEXT.md: 'channel' (say 'Order source'), 'channel' (say 'Ordering site'), 'channel' (say 'Dining mode'), 'channel' (say 'Fulfilment')",
      "F07 event 'channel opened' uses an avoided term from CONTEXT.md: 'channel' (say 'Order source'), 'channel' (say 'Ordering site'), 'channel' (say 'Dining mode'), 'channel' (say 'Fulfilment')",
    ]);
    expect(rules(termsRule(registry, [{ term: 'Order source', avoid: ['channel'] }, { term: 'Channel', avoid: ['pipe'] }]))).toEqual([]);
    // A word inside a term the name spells is that term's: 'open' inside Open channel, 'lock' inside Weight lock.
    expect(rules(termsRule(registry, [{ term: 'Open channel', avoid: [] }, { term: 'Order source', avoid: ['open'] }]))).toEqual([]);
    const locks = { features: [{ name: 'scale', commands: { 'release weight lock': {} }, events: {}, projections: [], records: [] }] } as unknown as Registry;
    expect(rules(termsRule(locks, [{ term: 'Weight lock', avoid: [] }, { term: 'Token register', avoid: ['lock'] }]))).toEqual([]);
    expect(rules(termsRule(locks, [{ term: 'Token register', avoid: ['lock'] }]))).toEqual(["F07 command 'release weight lock' uses an avoided term from CONTEXT.md: 'lock' (say 'Token register')"]);
    expect(rules(termsRule(registry, [{ term: 'Token register', avoid: ['channel'] }, { term: 'Channel opened', avoid: [] }]))).toEqual(["F07 command 'open channel' uses an avoided term from CONTEXT.md: 'channel' (say 'Token register')"]);
    const scale = { features: [{ name: 'scale', commands: { 'captured weight lock': {} }, events: {}, projections: [], records: [] }] } as unknown as Registry;
    expect(rules(termsRule(scale, [{ term: 'Weight lock', avoid: ['captured weight'] }]))).toEqual(["F07 command 'captured weight lock' uses an avoided term from CONTEXT.md: 'captured weight' (say 'Weight lock')"]);
  });

  it('F19: every declared command, event, projection, record and refusal has a row in docs/glossary, under its feature and its kind', () => {
    const shop = { features: [{ name: 'shop', commands: { 'open shop': { refuses: ['shop open', 'unknown shop'] }, 'shut shop': { refuses: ['unknown shop'] } }, events: { 'shop opened': {} }, projections: [{ name: 'open-shops' }], records: [{ name: 'shop' }] }] } as unknown as Registry;
    const page = (feature: string, sections: Readonly<Record<string, readonly string[]>>) =>
      ['# Shops', '', `## Feature \`${feature}\``, ...Object.entries(sections).flatMap(([heading, names]) => ['', `### ${heading}`, '', '| Name | Meaning |', '|---|---|', ...names.map((name) => `| \`${name}\` | means it |`)])].join('\n');
    const whole = { Commands: ['open shop', 'shut shop'], Events: ['shop opened'], Projections: ['open-shops'], Records: ['shop'], Refusals: ['shop open', 'unknown shop'] };
    expect(rules(glossaryRule(shop, glossaryOf([page('shop', whole)])))).toEqual([]);
    expect(rules(glossaryRule(shop, glossaryOf([page('shop', { ...whole, Refusals: ['unknown shop'], Events: [] })])))).toEqual(["F19 event 'shop opened' has no row in docs/glossary", "F19 refusal 'shop open' has no row in docs/glossary"]);
    expect(rules(glossaryRule(shop, glossaryOf([page('shop', { ...whole, Events: [], Records: ['shop opened', 'shop'] })])))).toEqual(["F19 event 'shop opened' has no row in docs/glossary"]);
    expect(rules(glossaryRule(shop, glossaryOf([page('till', whole), `${page('shop', {})}\n\n## Terms\n\n### Commands\n\n| \`open shop\` | x |`])))).toHaveLength(7);
    expect(rules(glossaryRule(shop, glossaryOf([page('shop', { Commands: whole.Commands, Events: whole.Events }), page('shop', { Projections: whole.Projections, Records: whole.Records, Refusals: whole.Refusals })])))).toEqual([]);
  });

  it('F19: the repository glossary is read from every file in docs/glossary, and a root without one has none', () => {
    expect([...readGlossary(REPO_ROOT).values()].filter((kinds) => (kinds.get('command')?.size ?? 0) > 0).length).toBeGreaterThan(1);
    expect(readGlossary(join(REPO_ROOT, 'tools')).size).toBe(0);
  });

  it('F08: every scenario a seam declares is armable on its emulator', () => {
    const scripted = { arm: (scenario: string) => (scenario === 'rings' ? undefined : (() => { throw new Error('no script'); })()) };
    expect(rules(scenariosRule(registry, { bell: scripted }))).toEqual(["F08 the emulator of 'bell' has no script for the scenario 'jams'"]);
    expect(rules(scenariosRule(registry, {}))).toEqual(["F08 the seam 'bell' has no emulator"]);
  });

  it("F09: a step asserts a promise by its events, a row, no such row, a refusal, or what the printer inbox shows; `printed` on another line asserts nothing", () => {
    expect(stepAsserts({ line: 'seam printer inbox --key {askedId}', printed: { kind: 'receipt' } })).toBe(true);
    expect(stepAsserts({ line: 'talk show channels', printed: { kind: 'receipt' } })).toBe(false);
    expect(stepAsserts({ line: 'seam scale inbox --key {askedId}', printed: 'nothing' })).toBe(false);
    expect(stepAsserts({ line: 'talk open', events: [] })).toBe(false);
    expect(stepAsserts({ line: 'talk open', events: ['channel opened'] })).toBe(true);
    expect(stepAsserts({ line: 'talk show channels', noRow: {} })).toBe(true);
    expect(stepAsserts({ line: 'talk open', expect: { refused: 'closed' } })).toBe(true);
    expect(stepAsserts({ line: 'talk open', expect: 'accepted' })).toBe(false);
  });

  it("F09: `printed: 'nothing'` alone asserts nothing (an event that never prints holds it); it counts only beside a printed document", () => {
    const nothing = { line: 'seam printer inbox --key {askedId} --at 2026-11-18T12:00:00+08:00', printed: 'nothing' } as const;
    const receipt = { line: 'seam printer inbox --key {paidId}', printed: { kind: 'receipt' } } as const;
    expect([{ line: 'talk open' }, nothing].some(stepAsserts)).toBe(false);
    expect([receipt, nothing].some(stepAsserts)).toBe(true);
  });

  it("F09: a recipe proves a journey the product lists, of its own feature, asserting its promise; the report says which journeys a passing recipe proves", () => {
    const list = [
      { id: 'talk.open-a-channel', name: 'a channel opens' },
      { id: 'talk.close-a-channel', name: 'a channel closes' },
      { id: 'talk.mute-a-channel', name: 'a channel mutes' },
      { id: 'shout.be-heard', name: 'a shout is heard' },
    ];
    const declared = [
      { feature: 'talk', recipe: 'open one', journey: 'talk.open-a-channel', asserts: true },
      { feature: 'talk', recipe: 'close one', journey: 'talk.close-a-channel', asserts: true },
      { feature: 'talk', recipe: 'mute one, accepted only', journey: 'talk.mute-a-channel', asserts: false },
      { feature: 'talk', recipe: 'a typo', journey: 'talk.open-a-chanel', asserts: true },
      { feature: 'talk', recipe: 'borrowed', journey: 'shout.be-heard', asserts: true },
      { feature: 'talk', recipe: 'no journey', asserts: false },
    ];
    expect(rules(journeyRule(declared, list))).toEqual([
      "F09 recipe 'mute one, accepted only' proves 'talk.mute-a-channel' but asserts nothing it promises: commands accepted are not a journey held",
      "F09 recipe 'a typo' proves 'talk.open-a-chanel', which tools/features/journeys.gen.json does not list",
      "F09 recipe 'borrowed' proves 'shout.be-heard', a journey of another feature",
    ]);
    const report = journeyReport(declared, list, (_feature, recipe) => recipe !== 'close one');
    expect(report.proven.map((j) => `${j.id} by ${j.recipe}`)).toEqual(['talk.open-a-channel by talk: open one', 'shout.be-heard by talk: borrowed']);
    expect(report.unproven.map((j) => j.id)).toEqual(['talk.close-a-channel', 'talk.mute-a-channel']);
    expect(journeys().length).toBeGreaterThan(0);
  });


  it('F11: passing recipes prove at least the committed floor of journeys (journeys.floor.json provenFloor)', () => {
    const journey = (id: string) => ({ id, name: id });
    const report = { proven: [{ ...journey('talk.open-a-channel'), recipe: 'talk: open one' }], unproven: [journey('talk.close-a-channel')] };
    expect(floorRule(report, 1)).toEqual([]);
    expect(rules(floorRule(report, 2))).toEqual(['F11 1 journeys proven by a passing recipe, below the committed floor of 2 (provenFloor)']);
    expect(journeyList().provenFloor).toBeGreaterThan(0);
  });

  it('F17: a proven journey a person sees on a screen has a test tagged with its id on that surface; a report, never a finding', () => {
    const seen = (id: string, surface: Exclude<Surface, 'none'>, user: Exclude<User, 'none'>) => ({ id, name: id, surface, user });
    const proven = [
      seen('talk.order', 'unattended station', 'customer'),
      seen('talk.pay', 'unattended station', 'customer'),
      seen('talk.fire', 'KDS display', 'cook'),
      seen('talk.bump', 'KDS display', 'cook'),
      seen('talk.close', 'command center', 'outlet manager'),
      seen('talk.menu', 'customer page', 'customer'),
      seen('talk.count', 'member page', 'customer'),
      { id: 'talk.nightly', name: 'talk.nightly', surface: 'none', user: 'none' } as const,
    ];
    const tags = [
      ...tagsIn('features/talk/e2e/order.station.spec.ts', "test('orders', journey('talk.order'), body);"),
      ...tagsIn('features/talk/e2e/pay.station.spec.ts', "test.skip('pays', journey('talk.pay'), body);"),
      ...tagsIn('features/talk/e2e/fire.station.spec.ts', "test('fires', journey('talk.fire'), body);"),
      ...tagsIn('features/talk/e2e/bump.spec.ts', "test('bumps', journey('talk.bump'), body);"),
      ...tagsIn('features/talk/e2e/close.station.spec.ts', "test('closes', journey('talk.close'), body);"),
      ...tagsIn('features/talk/e2e/menu.spec.ts', "test('menu', journey('talk.menu'), body);"),
      ...tagsIn('packages/command-center/e2e/count.spec.ts', "test('counts', journey('talk.count'), body);"),
    ];
    // Only proven journeys are passed in: an unproven one is out, its building task adds the test.
    const report = screenReport(true, proven, tags);
    expect(report).toEqual({
      surfaces: true,
      covered: 4,
      uncovered: [
        { ...seen('talk.pay', 'unattended station', 'customer'), elsewhere: [] },
        { ...seen('talk.bump', 'KDS display', 'cook'), elsewhere: ['features/talk/e2e/bump.spec.ts'] },
        { ...seen('talk.close', 'command center', 'outlet manager'), elsewhere: ['features/talk/e2e/close.station.spec.ts'] },
      ],
    });
    expect(screenLines(report)).toEqual([
      'screens: 4 of 7 approved journeys a passing recipe proves and a person sees on a screen have a test tagged with their id on that surface; 3 have none (F17, report only)',
      '  no screen test  talk.pay (unattended station, customer): talk.pay',
      '  no screen test  talk.bump (KDS display, cook): talk.bump - tagged only in features/talk/e2e/bump.spec.ts, the wrong surface',
      '  no screen test  talk.close (command center, outlet manager): talk.close - tagged only in features/talk/e2e/close.station.spec.ts, the wrong surface',
    ]);
    expect(screenReport(false, proven, tags)).toEqual({ surfaces: false });
    expect(screenLines({ surfaces: false })).toEqual(['screens: the vendored Journeys table has no Surface and User columns yet, so no journey is checked for a screen test (F17, report only)']);
  });

  it('F17: a tag counts in a test or describe call Playwright runs, with literal ids, and in no skipped one; the spec file says which surface', () => {
    const ids = (file: string, source: string) => tagsIn(file, source).map((tag) => `${tag.test} ${tag.journey}`);
    const spec = 'features/till/e2e/a.spec.ts';
    const one = "test('a', journey('till.a'), body);";
    expect(ids(spec, "test('a', journey('till.a', 'till.b'), async () => {});")).toEqual(['browser till.a', 'browser till.b']);
    expect(ids(spec, "test.describe('d', journey('till.a'), () => { test('t', journey('till.b'), body); });")).toEqual(['browser till.a', 'browser till.b']);
    expect(ids('packages/command-center/e2e/s/b.station.spec.ts', one)).toEqual(['station till.a']);
    expect(ids(spec, "test.fixme('a', journey('till.a'), body); test.fail('b', journey('till.b'), body); test.describe.skip('d', () => { test('t', journey('till.c'), body); });")).toEqual([]);
    expect(ids(spec, "const tag = journey('till.a'); test('a', tag, body); test('b', journey(ID), body); it('c', journey('till.c'), body); test('d', other(journey('till.d')), body);")).toEqual([]);
    expect(ids('features/till/e2e/a.dev.spec.ts', one)).toEqual([]);
    expect(ids('features/till/e2e/a.drill.spec.ts', one)).toEqual([]);
    expect(ids('features/till/tests/a.spec.ts', one)).toEqual([]);
    expect(screenTags(REPO_ROOT, filesUnder(REPO_ROOT)).length).toBeGreaterThan(0);
    const root = mkdtempSync(join(tmpdir(), 'features-screens-'));
    try {
      mkdirSync(join(root, 'features/till/e2e'), { recursive: true });
      writeFileSync(join(root, 'features/till/e2e/a.station.spec.ts'), one);
      expect(screenTags(root, ['features/till/e2e/a.station.spec.ts', 'features/till/e2e/deleted.spec.ts']).map((tag) => `${tag.test} ${tag.journey}`)).toEqual(['station till.a']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('F14: a parity row claimed built names a proof, every proof is a listed journey, and a passing recipe proves it', () => {
    const open = { id: 'talk.open-a-channel', name: 'x' };
    const close = { id: 'talk.close-a-channel', name: 'x' };
    const list = [open, close];
    const row = (id: string, status: ParityRow['status'], proof: readonly string[]): ParityRow => ({ id, area: 'Talk', capability: id, restosuite: 'x', feedme: 'x', status, ours: '', priority: 'met', gap: '', proof: [...proof] });
    const rows = [row('open', 'built', ['talk.open-a-channel']), row('claimed', 'built', []), row('typo', 'partial', ['talk.open-a-chanel']), row('half', 'partial', ['talk.close-a-channel']), row('later', 'none', [])];
    expect(rules(parityRule(rows, list))).toEqual(["F14 'claimed' is built but names no proof", "F14 'typo' names the proof 'talk.open-a-chanel', which tools/features/journeys.gen.json does not list"]);
    const report = { proven: [{ ...open, recipe: 'talk: open one' }], unproven: [close] };
    expect(rules(parityProofRule(rows, report))).toEqual(["F14 'typo' (partial) rests on 'talk.open-a-chanel', which no passing recipe proves", "F14 'half' (partial) rests on 'talk.close-a-channel', which no passing recipe proves"]);
    expect(paritySummary(rows)).toBe('parity: 5 capabilities (2 built, 2 partial, 1 none); open by priority: 0 p1, 0 p2, 0 p3');
    expect(rules(parityRule(parityLedger(), journeys()))).toEqual([]);
  });

  it("F10: a feature's verify passes, exercises everything, and has a check and a recipe", async () => {
    const green: VerifyReport = { passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] } };
    expect(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], () => green))).toEqual([]);
    const red: VerifyReport = { passed: [], failed: [{ name: 'b', error: 'boom' }], skipped: [], unexercised: ['command open channel'], recipes: { passed: [], failed: [] } };
    expect(rules(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], () => red)))).toEqual([
      'F10 no check passed: a feature has at least one',
      'F10 no recipe: a feature shows how to drive it by hand',
      "F10 check 'b' failed: boom",
      'F10 no passing check exercised command open channel',
    ]);
    expect(rules(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], () => ({ broken: 'exit 5: bug' }))))).toEqual(['F10 pos talk verify gave no report: exit 5: bug']);
  });

  it("F10: a process proven elsewhere holds only by a test file under the feature's own folder that names it", async () => {
    const proven = (testFile: string): VerifyReport => ({ passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] }, provenElsewhere: [{ process: 'post-channel', testFile, why: 'live only' }] });
    const files: Readonly<Record<string, string>> = { 'features/talk/cloud/tests/post.test.ts': 'describe(postChannel.name)', 'features/talk/cloud/tests/other.test.ts': 'describe("other")' };
    const readFile = (file: string) => files[file];
    const judged = async (testFile: string) => rules(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], () => proven(testFile)), { readFile }));
    expect(await judged('features/talk/cloud/tests/post.test.ts')).toEqual([]);
    expect(await judged('features/talk/cloud/tests/gone.test.ts')).toEqual(['F10 process post-channel is proven elsewhere by features/talk/cloud/tests/gone.test.ts, which does not exist']);
    expect(await judged('features/talk/cloud/tests/other.test.ts')).toEqual(['F10 process post-channel is proven elsewhere by features/talk/cloud/tests/other.test.ts, which never names it']);
    expect(await judged('features/chat/cloud/tests/post.test.ts')).toEqual(['F10 process post-channel is proven elsewhere by features/chat/cloud/tests/post.test.ts, outside features/talk/']);
  });

  it('F10: verify runs three times on one fresh state folder, the later runs without recipes; a check or crowd that passes only on a fresh emulator is a finding naming its run', async () => {
    const calls: (readonly string[])[] = [];
    const folders = new Set<string>();
    // A check that takes a fixed pass, and a crowd a fixed phone: each passes on a fresh folder and fails on one it ran on before.
    const fixedIds: VerifyOnce = (_feature, _lanes, args) => {
      calls.push(args);
      const folder = args[args.indexOf('--state') + 1] ?? '';
      const kept = folders.has(folder) && existsSync(folder);
      folders.add(folder);
      return Promise.resolve({ passed: kept ? ['a'] : ['a', 'b'], failed: kept ? [{ name: 'b', error: 'refused: pass taken' }] : [], skipped: [], unexercised: [], recipes: { passed: kept ? [] : ['r'], failed: [] }, crowds: { failed: kept ? [{ name: 'rush', error: 'phone taken' }] : [] } });
    };
    const reports = await runVerify([{ feature: 'talk', recipes: 1 }], posVerify('/repo', fixedIds));
    expect(calls.map((args) => args.filter((arg) => !folders.has(arg)))).toEqual([['--state'], ['--state', '--no-recipes'], ['--state', '--no-recipes']]);
    expect(folders.size).toBe(1);
    expect([...folders].some((folder) => existsSync(folder))).toBe(false);
    expect(rules(verifyRule(reports))).toEqual([
      "F10 check 'b' failed: run 2 of 3 on one kept emulator: refused: pass taken",
      "F10 check 'b' failed: run 3 of 3 on one kept emulator: refused: pass taken",
      "F10 crowd 'rush' failed: run 2 of 3 on one kept emulator: phone taken",
      "F10 crowd 'rush' failed: run 3 of 3 on one kept emulator: phone taken",
    ]);
    expect(reports.get('talk')).toMatchObject({ recipes: { passed: ['r'] } });
    const fresh: VerifyOnce = () => Promise.resolve({ passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] } });
    expect(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], posVerify('/repo', fresh)))).toEqual([]);
    const alwaysFails: VerifyOnce = () => Promise.resolve({ passed: ['a'], failed: [{ name: 'b', error: 'boom' }], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] }, crowds: { failed: [{ name: 'rush', error: 'down' }] } });
    expect(rules(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], posVerify('/repo', alwaysFails))))).toEqual(["F10 check 'b' failed: boom", "F10 crowd 'rush' failed: down"]);
    const skipsOnKept: VerifyOnce = (_feature, _lanes, args) => Promise.resolve({ passed: ['a'], failed: [], skipped: [], unexercised: args.includes('--no-recipes') ? ['command join', 'command open channel'] : ['command open channel'], recipes: { passed: ['r'], failed: [] } });
    const skipped = verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], posVerify('/repo', skipsOnKept)));
    expect(skipped.map(({ fix }) => fix.startsWith('run `pnpm pos talk verify` 3 times in a row'))).toEqual([false, true, true]);
    expect(rules(skipped)).toEqual([
      'F10 no passing check exercised command open channel',
      'F10 no passing check exercised command join (run 2 of 3 on one kept emulator)',
      'F10 no passing check exercised command join (run 3 of 3 on one kept emulator)',
    ]);
    let run = 0;
    const brokenAgain: VerifyOnce = (feature, lanes, args) => (++run === 2 ? Promise.resolve({ broken: 'exit 5: bug' }) : fresh(feature, lanes, args));
    expect(rules(verifyRule(await runVerify([{ feature: 'talk', recipes: 1 }], posVerify('/repo', brokenAgain))))).toEqual(['F10 pos talk verify gave no report: run 2 of 3 on one kept emulator: exit 5: bug']);
    expect(run).toBe(2);
  });

  it('F10: a declared library needs unit tests instead of a check and a recipe, and declares no command, projection or process', async () => {
    const empty: VerifyReport = { passed: [], failed: [], skipped: [], unexercised: [], recipes: { passed: [], failed: [] } };
    const reports = await runVerify([{ feature: 'rules', recipes: 1 }], () => empty);
    const tested: Library = { tested: true, declares: [] };
    expect(verifyRule(reports, { libraries: new Map([['rules', tested]]) })).toEqual([]);
    expect(rules(verifyRule(reports, { libraries: new Map([['rules', { tested: false, declares: [] }]]) }))).toEqual(['F10 a library has no unit tests of its own']);
    expect(rules(verifyRule(reports, { libraries: new Map([['rules', { tested: true, declares: ['command open channel', 'projection channels', 'process reminder'] }]]) }))).toEqual([
      'F10 a library declares command open channel',
      'F10 a library declares projection channels',
      'F10 a library declares process reminder',
    ]);
    expect(rules(verifyRule(reports, { libraries: new Map([['other', tested]]) }))).toEqual(['F10 no check passed: a feature has at least one', 'F10 no recipe: a feature shows how to drive it by hand']);
  });

  it('F10: a library is judged without a verify: it has nothing to verify, and a verify process costs a CI runner about 1 GB', () => {
    const tested: Library = { tested: true, declares: [] };
    expect(verifyRule(new Map(), { libraries: new Map([['rules', tested]]) })).toEqual([]);
    expect(rules(verifyRule(new Map(), { libraries: new Map([['rules', { tested: false, declares: ['command open channel'] }]]) }))).toEqual(['F10 a library has no unit tests of its own', 'F10 a library declares command open channel']);
    expect(verifiable(['talk', 'rules'], new Map([['rules', tested]]))).toEqual(['talk']);
  });

  it('F10: only a declaration makes a library, never an empty manifest', () => {
    const bare = (name: string, library: boolean) => {
      const declaration = declareFeature([], [])({ name, pillar: 'none', intent: 'x', commands: {}, events: {}, ...(library ? { library: true as const } : {}) });
      return defineFeature(declaration, { decider: deciderFor<typeof declaration>().define({}), records: [], projections: [], processes: [], seams: [], consumes: [] });
    };
    const registry = buildRegistry([bare('rules', true), bare('blank', false), { ...talk, library: true }]);
    const files = ['features/rules/domain/tests/rules.test.ts', 'features/blank/domain/tests/blank.test.ts'];
    expect([...librariesOf(registry, files)]).toEqual([
      ['rules', { tested: true, declares: [] }],
      ['talk', { tested: false, declares: ['command open channel', 'process ring-bell'] }],
    ]);
    expect([...librariesOf(registry, ['features/rules/domain/tests/fixtures.ts'])][0]).toEqual(['rules', { tested: false, declares: [] }]);
    expect(verifiable(['rules', 'blank', 'talk'], librariesOf(registry, files))).toEqual(['blank']);
  });

  // Shaped like the recipes the features declared on main, 7 Dec 2026: 63, 31, 21, 14, 10, 8, 3, 3, 2 and 1 (156).
  const declared = [
    { feature: 'day', recipes: 3 },
    { feature: 'till', recipes: 31 },
    { feature: 'rewards', recipes: 63 },
    { feature: 'survey', recipes: 3 },
    { feature: 'kds', recipes: 21 },
    { feature: 'feed', recipes: 1 },
    { feature: 'menu', recipes: 8 },
    { feature: 'branches', recipes: 14 },
    { feature: 'crew', recipes: 10 },
    { feature: 'tokens', recipes: 2 },
  ];

  it("F10: the verifies never hold more recipe lanes at once than the budget, each feature runs once, and they report in the features' order", async () => {
    const green: VerifyReport = { passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] } };
    for (const lanes of [1, 2, 3, 4, 8, 12]) {
      for (const pace of [(recipes: number) => recipes, () => 5, (recipes: number) => (recipes * 7) % 11]) {
        let inUse = 0;
        let most = 0;
        const runs: string[] = [];
        const verify = async (feature: string, recipeLanes: number) => {
          runs.push(feature);
          inUse += recipeLanes;
          most = Math.max(most, inUse);
          await new Promise((resolve) => setTimeout(resolve, pace(declared.find((d) => d.feature === feature)?.recipes ?? 0)));
          inUse -= recipeLanes;
          return { ...green, passed: [feature] };
        };
        const reports = await runVerify(declared, verify, lanes);
        expect(most, `${String(lanes)} lanes`).toBe(lanes);
        expect(runs.toSorted()).toEqual(declared.map((d) => d.feature).toSorted());
        expect([...reports].map(([feature, report]) => [feature, 'passed' in report ? report.passed : []])).toEqual(declared.map((d) => [d.feature, [d.feature]]));
      }
    }
  });

  it('F10: the verifies start most recipes first, each on its share of the lanes by recipe count, one at least and no more than the lanes', async () => {
    const green: VerifyReport = { passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: ['r'], failed: [] } };
    const started = async (features: readonly Verifiable[], lanes: number) => {
      const starts: [string, number][] = [];
      await runVerify(features, (feature, recipeLanes) => (starts.push([feature, recipeLanes]), green), lanes);
      return starts;
    };
    expect(await started(declared, 8)).toEqual([
      ['rewards', 3],
      ['till', 2],
      ['kds', 1],
      ['branches', 1],
      ['crew', 1],
      ['menu', 1],
      ['day', 1],
      ['survey', 1],
      ['tokens', 1],
      ['feed', 1],
    ]);
    const alike = (names: readonly string[]) => names.map((feature) => ({ feature, recipes: 5 }));
    expect(await started(alike(['a', 'b', 'c']), 12)).toEqual([['a', 4], ['b', 4], ['c', 4]]);
    expect(await started(alike(['a', 'b']), 2)).toEqual([['a', 1], ['b', 1]]);
    expect(await started(alike(['a']), 8)).toEqual([['a', 8]]);
    expect(await started([{ feature: 'a', recipes: 0 }], 4)).toEqual([['a', 1]]);
  });

  it('F10: as many verifies at once as the CPUs allow and the memory holds, about 1.5 GB each: the CI runner has 6 GB', () => {
    const gb = 1024 ** 3;
    expect(verifyLanes({ cpus: 16, constrained: 6 * gb, total: 64 * gb })).toBe(4);
    expect(verifyLanes({ cpus: 16, constrained: 2 * gb, total: 64 * gb })).toBe(1);
    expect(verifyLanes({ cpus: 16, constrained: 1 * gb, total: 64 * gb })).toBe(1);
    expect(verifyLanes({ cpus: 15, constrained: 0, total: 48 * gb })).toBe(15);
    expect(verifyLanes({ cpus: 15, constrained: undefined, total: 48 * gb })).toBe(15);
    expect(verifyLanes({ cpus: 8, constrained: 0, total: 6 * gb })).toBe(4);
    expect(verifyLanes({ cpus: 8, constrained: 2 ** 62, total: 6 * gb })).toBe(4);
    // ubicloud-standard-8, the features job's runner: 8 vCPUs, 32 GB.
    expect(verifyLanes({ cpus: 8, constrained: 0, total: 32 * gb })).toBe(8);
  });

  it("F15: each declared pending recipe of an asked feature is a finding that says whether its run held, unless pending is allowed (the push tier), where it is still listed; it counts as the feature's recipe for F10", async () => {
    const declaredRecipes = [
      { feature: 'talk', recipe: 'quantities', pending: 'talk.quantities', asserts: true },
      { feature: 'talk', recipe: 'done', pending: 'talk.done', asserts: true },
      { feature: 'talk', recipe: 'open', journey: 'talk.open', asserts: true },
      { feature: 'menu', recipe: 'price', pending: 'menu.price', asserts: true },
      { feature: 'kds', recipe: 'bump', pending: 'kds.bump', asserts: true },
    ];
    expect(pendingRecipes(declaredRecipes)).toEqual([
      { feature: 'talk', name: 'quantities', journey: 'talk.quantities' },
      { feature: 'talk', name: 'done', journey: 'talk.done' },
      { feature: 'menu', name: 'price', journey: 'menu.price' },
      { feature: 'kds', name: 'bump', journey: 'kds.bump' },
    ]);
    const shape: VerifyReport = { passed: ['a'], failed: [], skipped: [], unexercised: [], recipes: { passed: [], failed: [], pending: [{ name: 'quantities', journey: 'talk.quantities', holds: false }, { name: 'done', journey: 'talk.done', holds: true }] } };
    const reports = await runVerify([{ feature: 'talk', recipes: 3 }, { feature: 'kds', recipes: 1 }], (feature) => (feature === 'talk' ? shape : { broken: 'exit 1' }));
    const asked = ['talk', 'kds'];
    const listed = [
      { feature: 'talk', name: 'quantities', journey: 'talk.quantities', holds: false },
      { feature: 'talk', name: 'done', journey: 'talk.done', holds: true },
      { feature: 'kds', name: 'bump', journey: 'kds.bump', holds: false },
    ];
    const refused = pendingRule(declaredRecipes, reports, asked, false);
    expect(refused.pending).toEqual(listed);
    expect(rules(refused.findings)).toEqual([
      "F15 recipe 'quantities' is pending: it will prove 'talk.quantities' and does not hold yet",
      "F15 recipe 'done' is pending: it will prove 'talk.done' and already holds",
      "F15 recipe 'bump' is pending: it will prove 'kds.bump' and does not hold yet",
    ]);
    expect(pendingRule(declaredRecipes, reports, asked, true)).toEqual({ pending: listed, findings: [] });
    expect(verifyRule(await runVerify([{ feature: 'talk', recipes: 3 }], () => shape))).toEqual([]);
  });
});

describe('pnpm features pending', () => {
  /** A repository whose one feature declares `recipes` in its checks entry, as the checks module exports them. */
  const tree = (recipes: string): string => {
    const root = mkdtempSync(join(tmpdir(), 'features-pending-'));
    mkdirSync(join(root, 'features/talk/checks'), { recursive: true });
    writeFileSync(join(root, 'features/talk/checks/index.ts'), `export const checks = { recipes: ${recipes} };\n`);
    execFileSync('git', ['init', '-q'], { cwd: root });
    return root;
  };
  /** The guard run as the gate runs a step (tools/gate/src/main.ts runGate: `pnpm run <script>`), so what the root `pending` script runs is pinned by what it does. */
  const run = (root: string) => {
    const done = spawnSync('pnpm', ['run', 'pending', root], { cwd: REPO_ROOT, encoding: 'utf8' });
    return { code: done.status, lines: `${done.stdout}${done.stderr}`.split('\n') };
  };

  it("is red with one line while a tree declares a pending recipe, so the gate's unit and browser jobs, which run it first, can never be green beside a `check` F15 fails", () => {
    const root = tree("[{ name: 'open', journey: 'talk.open', steps: [] }, { name: 'quantities', pending: 'talk.quantities', steps: [] }]");
    try {
      const { code, lines } = run(root);
      expect(code).toBe(1);
      expect(lines).toContain("pending recipe: check cannot pass, so the unit and browser tests were not run (talk recipe 'quantities' will prove talk.quantities)");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('is green when no recipe is pending', () => {
    const root = tree("[{ name: 'open', journey: 'talk.open', steps: [] }]");
    try {
      const { code, lines } = run(root);
      expect(code).toBe(0);
      expect(lines).toContain('features pending: none');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('pnpm features new', () => {
  it('copies the template with its word renamed in every file and path, and a FEATURE.md to write', () => {
    const root = mkdtempSync(join(tmpdir(), 'features-new-'));
    try {
      cpSync(join(REPO_ROOT, 'features/_template'), join(root, 'features/_template'), { recursive: true });
      execFileSync('git', ['init', '-q'], { cwd: root });
      const created = newFeature(root, 'sample-2');
      expect(created).toContain('features/sample-2/domain/manifest.ts');
      expect(created).toContain('features/sample-2/checks/tally.check.ts');
      const commands = readFileSync(join(root, 'features/sample-2/domain/commands.ts'), 'utf8');
      expect(commands).toContain("kind: 'add to sample-2 tally'");
      expect(commands).toContain('export const AddToSample2Tally');
      expect(commands).not.toMatch(/template/i);
      expect(readFileSync(join(root, 'features/sample-2/FEATURE.md'), 'utf8')).toMatch(/^# sample-2\n/);
      const unparsable = created
        .filter((file) => /\.tsx?$/.test(file))
        .filter((file) => (ts.transpileModule(readFileSync(join(root, file), 'utf8'), { fileName: file, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve } }).diagnostics ?? []).length > 0);
      expect(unparsable).toEqual([]);
      expect(() => newFeature(root, 'sample-2')).toThrow('features/sample-2 exists');
      expect(() => newFeature(root, 'Gift')).toThrow("'Gift' is not a feature name");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('pnpm features new-seam', () => {
  it('copies the seam template with its word renamed in every file, path and setting, and its native line in seams/package.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'seams-new-'));
    try {
      cpSync(join(REPO_ROOT, 'seams/_template'), join(root, 'seams/_template'), { recursive: true });
      cpSync(join(REPO_ROOT, 'seams/package.json'), join(root, 'seams/package.json'));
      execFileSync('git', ['init', '-q'], { cwd: root });
      const created = newSeam(root, 'cash-drawer');
      expect(created).toEqual(expect.arrayContaining(['seams/cash-drawer/port/index.ts', 'seams/cash-drawer/port/tests/contract.ts', 'seams/cash-drawer/emulator/index.ts', 'seams/cash-drawer/device/index.ts', 'seams/package.json']));
      const port = readFileSync(join(root, 'seams/cash-drawer/port/index.ts'), 'utf8');
      expect(port).toContain("export const cashDrawer = defineSeam<CashDrawerAdapter>()('cash drawer', CASH_DRAWER_SCENARIOS);");
      const device = readFileSync(join(root, 'seams/cash-drawer/device/index.ts'), 'utf8');
      expect(device).toContain("from '#cash-drawer/native'");
      expect(device).toContain('CASH_DRAWER_ADDRESS');
      for (const file of created.filter((path) => path.startsWith('seams/cash-drawer/'))) expect(readFileSync(join(root, file), 'utf8')).not.toMatch(/template/i);
      expect(readFileSync(join(root, 'seams/package.json'), 'utf8')).toContain('"#cash-drawer/native": { "react-native": "./cash-drawer/device/native.ts", "default": "./cash-drawer/device/native.web.ts" },');
      expect(() => newSeam(root, 'cash-drawer')).toThrow('seams/cash-drawer exists');
      expect(() => newSeam(root, 'Drawer')).toThrow("'Drawer' is not a seam name");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the templates', () => {
  /** Surfaces a template leaves out, each with why: everything else layout.json names, a new unit copies from its template. */
  const LEFT_OUT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    features: { cloud: 'a feature reaches the cloud through its manifest; few features hold cloud code', e2e: 'a browser test needs a page to click, which a new feature has not drawn' },
    seams: { adapters: 'the cloud seams (one-time code, media store) predate the template; a station seam is the paved path' },
  };

  it('each holds every surface layout.json names, but those left out with a reason', () => {
    for (const [rootName, root] of Object.entries(layout.roots)) {
      if (root.template === undefined) continue;
      const missing = Object.keys(root.surfaces).filter((surface) => LEFT_OUT[rootName]?.[surface] === undefined && !existsSync(join(REPO_ROOT, rootName, root.template ?? '', surface)));
      expect(missing, `${rootName}/${root.template} lacks surfaces`).toEqual([]);
    }
  });
});
